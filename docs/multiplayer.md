# Multiplayer

Send someone a link, they take a seat, AI fills the rest. Still a static site,
still free.

> **Status: rooms v2 — one table for everyone ([`flows.md`](flows.md)).**
> A room is now shaped around its people, not its game: they arrive seated
> from a link, ready up and vote, and the room plays a sequence of games,
> each with its own seating and log. The server knows the *table's* rules
> (seating, how many sit ([ADR 0014](decisions/0014-the-table-chooses-its-seats.md)), the ballot, the draw, who deals first) but still no card game's.
> The stages below record how it got here. It supersedes the two-paragraph
> sketch that used to live in `architecture.md`, which assumed WebSockets and
> a server that knows the rules; both turned out to cost more than they are
> worth for a game you play with family on the sofa. See [Why not the
> obvious thing](#why-not-the-obvious-thing).

## The shape, in one paragraph

A game here is already `seed + dealer + a list of actions` — that is exactly
what `localStorage` saves and what `replayHearts(seed, dealer, actions)` takes.
So multiplayer is not "synchronise game state". It is **an append-only log per
game, and a table of people with tokens**. The server holds the logs and the
table; it does not know what a trick is, never validates a card, and shares
no card-game code with the engine. Every client keeps running the same pure
engine it runs today.

```
  browser A ─┐                  ┌─ GET  /rooms/7QK2M?game=2&since=41&token=…
  browser B ─┼─ Lambda (URL) ───┤  POST /rooms/7QK2M/actions {game:2, index:41, …}
  browser C ─┘       │          ├─ POST /rooms/7QK2M/table   {type:'ready', …}
                     │          └─ POST /rooms/7QK2M/join    {name, token?}
                     ▼
                  DynamoDB
        room#7QK2M | meta           {people[], games[], phase, statusQuo, …}
        room#7QK2M | act#002#000041 {seat, action}
```

## The bell

A log says what happened, not when to look. Phones used to look once a second; now the server rings a bell when
something happens and they look then ([ADR 0025](decisions/0025-a-bell-over-polling.md)).

```
  Ann's phone ── POST /actions ──▶ Lambda ──▶ DynamoDB       the move is kept first
                                     └──────▶ the bell ──▶ everyone listening to /rooms/7QK2M
  Bo's phone  ◀── "Ann did something" ──┘
  Bo's phone  ── GET /rooms/7QK2M?since=41 ──▶ Lambda         and then the usual poll
```

`src/rooms/bell.ts` is both ends of it; `useRoom` turns a ring into a poll; `nextLook` in `sync.ts` says how long to wait
when nothing rings. The bell is AWS AppSync Events (`infra/rooms.yaml`), and `devBell.ts` stands in for it in
`npm run rooms`, where `ROOMS_BELL=off` runs without one. The `bell` probe times a move between two browsers both ways.
Nobody rings at a table with nobody else there to hear it.

## The table, as the server keeps it

Everything below is pure and tested in `src/rooms/table.ts`, and the design
behind each rule is in [`flows.md`](flows.md).

- **People and roles.** Everyone who follows the link is a person, known by a
  token only their browser holds. Each is *seated*, *lapsed* (lost after 30 s
  quiet; sticky until they tap back), *watching* (arrived mid-game, or the game has no chair left; seated at
  the next seating with one free, ADR 0011) or a *ghost* (chose to watch).
- **Phases.** *Seating* between games, *playing* during one. Seating ends when
  every seated person is Ready and the resolving window (3 s, still open to
  shuffles) has passed; alone, Ready deals at once.
- **The ballot and the draw.** Every vote starts on the status quo; only games
  that seat everyone can win (the Snot Boogie rule); a disputed vote is always
  a lottery, M/N, rolled from the room's seed so every screen agrees.
- **Seating and the shuffle.** A seed draws who sits where; a shuffle picks a
  seed whose seating is not the same one turned round the table.
- **Who deals first.** The winner of the last game — the browser that reports
  the game over says who won; the server keeps the first report — else
  (the first game, or one stopped early) a seat drawn by lot from the game's
  seed.
- **No timers.** A sweep on every read and write does what time alone changes:
  losing a player, dealing after the window. The asker is marked as seen
  *before* the sweep, or showing up after a quiet spell would lose you.

## Why an append-only log is the whole trick

Appending is a conditional put on `SK = act#<nextIndex>` with
`attribute_not_exists(SK)`. That single condition buys, for free:

- **Ordering.** The index *is* the sequence. No timestamps, no clock skew.
- **Optimistic concurrency.** Two clients writing index 41 — one wins, the
  other gets a 409, re-reads, and sees what actually happened.
- **Idempotence.** A retry after a flaky mobile connection cannot double-play
  a card, because index 41 is already taken by the same action.

Reading is `Query SK BETWEEN act#<since> AND act#999999`, which returns only
what a client has not seen. Usually nothing, occasionally one action. The upper
bound is not decoration: sort keys compare as strings and `meta` sorts after
`act#…`, so an open-ended `>=` returned the room's meta item with every poll.
That shipped, and the first live `rooms:check` caught it.

## Who plays the AI seats

The log is the truth, and **it does not matter how an action was chosen**. That
turns out to settle a question that looked hard.

The designated runner is **the Dealer of the hand being played**, or, if
nobody is at the Dealer's seat, the first present player after it in rotation.
It computes moves for AI seats and appends them. The job rotates with the
deal, because when one browser has to do something for the table, it is the
Dealer's ([`flows.md`](flows.md): the table is egalitarian). If the Dealer
closes their laptop, the next seat round takes over — no election, no host,
nothing to stall.

The conditional append is the safety net that makes the handover free. If two
clients both decide they are the runner during a changeover, they both compute
a move and both post at index 41. One wins. The other gets a 409, re-polls,
sees the move that landed, and discards its own. Both clients are now in the
same state. They did not have to agree in advance, and the two moves did not
have to be identical.

> This is worth being precise about, because the first version of this note
> claimed multiplayer *required* the AI to be deterministic across machines.
> It does not. Determinism would make things tidier — one less wasted solve —
> but correctness comes from the conditional write, not from agreement.
> See [The clock in two solvers](#the-clock-in-two-solvers) for the related
> cleanup, which is now a nice-to-have rather than a blocker.

**Someone who walks away** is the same mechanism. The server stamps
`lastSeen` on a seat every time that seat polls. A seat quiet for 30 seconds
reads as `away`, and the runner starts playing it. In its last ten seconds
a poll says how long is left (`lostIn`), and the ring on their name runs out; then the strip
says who is covering: *"Sam is away. Gary is covering"* — and the moment they poll again the
seat is theirs. No background jobs, no cleanup timers: `away` is computed on
read from a timestamp.

**Someone who takes too long** ([ADR 0013](decisions/0013-turns-have-a-time-limit.md))
goes the same way. Each action is stored with when it landed (`at`), and a poll
says how long ago the table last moved on (`movedAgo`). The browsers know the
rules, so they know who owes what, and draw the clock; at the end any player's
says `timeup`, and the server marks the seat lost if its own clock agrees and
the log has not moved. In a round everyone answers at once the clock is one for all, from the round's start, and a
browser holding a choice the engine has not reached says `chosen` (that it has one, never what). Without a bell, polls come at least every two seconds while a clock runs.

**At what level** (plan 17): the runner plays each AI at its level as the
room says it stands — the table's cast, changed by any player at any time.
A change reaches the runner on its next poll, and a move it is still thinking
about is asked again at the new level. Each move it appends says which
algorithm chose it (`by` on the logged action), so the records never have to
work it out. The server keeps `by` only on a seat the AI is playing.

## What the server does and does not check

For a card game's moves, it checks two things:

1. The token belongs to someone at the table, and the seat is theirs — or one
   nobody is playing (an AI seat, or a lost player's), which is how any
   present player can move the AI along.
2. The index is the next one in that game's log.

It does **not** check that the card is legal, because it does not know the
rules. That is the honour-system decision, taken deliberately for v1:

- **What you lose.** Someone who opens devtools can read the seed out of the
  room metadata, replay the game locally, and see everyone's hand. A hostile
  client could also append an illegal action and desync the room.
- **What it buys.** Near-zero refactor, and therefore an actual working thing
  soon. The alternative is genuinely expensive — see below.
- **Why it is the right call here.** The threat model is family and a
  couple of friends. The thing that decides whether this is fun is whether
  the lobby and the reconnect feel good, not whether a determined guest can
  peek at your hearts.

### The upgrade path, and what it costs

Server-authoritative play means the server runs the engine, keeps the seed to
itself, and sends each client only `heartsView(state, seat)`. The engines are
pure with no DOM, so running them in a Lambda is genuinely trivial — that part
is a bundling change and nothing more.

The expensive part is on the client: **the four tables render from the full
`GameState`, not from a view.** `HeartsTable` reads `game.hands[seat].length`,
`game.taken`, `game.passing`, `game.received`, `game.heartsBroken`. A client
that is only allowed a view cannot do that.

The good news is that it is much closer than it looks. `HeartsView` already
carries `handSizes`, `taken`, `passed`, `received`, `heartsBroken`, `score`
and `results` — the AI has been consuming exactly this shape all along. What
is missing is about three fields (`handIndex`, `winner`, and the table's use
of `seed`). So the upgrade is "extend the views a little and have the tables
take a view-shaped prop", not a rewrite.

Keeping that path open costs one thing today: **the seed must live in room
metadata, not in the URL.** A `?room=` link, never a `?seed=` link.

## Money

Verified against current pricing rather than memory, because "free" is the
whole premise.

| Piece | Free allowance | What we would use |
|---|---|---|
| Lambda | 1M requests + 400k GB-s per month, [never expires](https://www.cloudzero.com/blog/lambda-pricing/) | ~120k requests/month at 50 games × 4 players × ~600 polls |
| Lambda Function URL | No charge beyond Lambda itself | — |
| DynamoDB | 25 GB + 25 WCU + 25 RCU, [always free](https://dynobase.dev/dynamodb-free-tier/) | 4 reads/sec per active room |

Expected cost: **$0**, and about a quarter of a cent for the bell in a long four-person game of Hearts (an estimate: 500
moves, each a message in and up to four out, at AppSync Events' $1 a million; its connections, at $0.08 a million minutes,
are next to nothing).

Two things that decide whether that holds:

- **The table must be provisioned, not on-demand.** The DynamoDB always-free
  tier applies only to provisioned capacity; an on-demand table is billed from
  its first read. This is easy to get wrong and expensive to notice late, so
  it goes in `infra/rooms.yaml` explicitly with a comment.
- **Polling has to stop.** A forgotten open tab polling forever is the one way
  this costs money. Stop on `visibilitychange`, stop when the game is over,
  and back off from 1s to 5s when nothing has happened for a while.

25 RCU covers roughly a dozen concurrent rooms with eventually-consistent
reads, which is more simultaneous friends than this is for.

## Why not the obvious thing

**Why not WebSockets?** (The bell is one, since ADR 0025, but only to say when to look: everything below is why it
carries nothing and polling stays.) They are what you reach for, and they are wrong here.
API Gateway's WebSocket free tier is twelve months, not always-free, and it
bills connection-minutes — you pay for people sitting and thinking. Polling
has no connection to lose when a phone locks on a commute, which is where this
gets played. The whole transport is a `fetch` in a `setTimeout`.

**Why not peer-to-peer?** WebRTC still needs a signalling server, so "no
backend" is an illusion, and it makes one browser the host — the host closes
the tab and the game dies. The log model has no host.

**Why not Cloudflare Durable Objects?** Genuinely a good fit, and if we were
starting from nothing I would weigh it seriously. But the account, the
CloudFormation stack, the OIDC deploy role and the whole `docs/deploy-aws.md`
walkthrough are already AWS. Adding a second cloud to a hobby project is a
real ongoing tax for a marginal technical win.

## The plan

Five stages, each shippable and each leaving the solo game working.

**1. Prerequisites — done.** `src/engine/spec.ts` defines `GameRecord` (seed,
first dealer, actions) and `GameSpec` (seats, `newGame`, `apply`, `replay`,
`record`); `src/ui/games.ts` holds the four instances. German Whist got an
`Action` wrapper so it presents as an action list like the others, though it
still records bare cards internally.

It paid for itself on the way past, which is how we knew the shape was right
rather than guessed: the four `initial()` functions and three `initialDealer()`
helpers became one `restoreSession` and one `dealerAtStart`, Euchre and
Ninety-Nine moved onto the same `sessionStore` the other two used, and the
change removed about 200 lines net. `record(state)` — "replay this and you get
this state back" — is the property every action crossing the wire will rest
on, and it is now asserted per game.

**2. The backend — done.** `infra/rooms.yaml`: one DynamoDB table
(provisioned), one Lambda, one Function URL with CORS pinned to the site
origin, and an *optional* concurrency cap, off by default. Walkthrough in [`deploy-aws.md`](deploy-aws.md#the-rooms-stack-multiplayer).

Three things went differently from this plan, all for the better:

- **Five routes, not four.** Opening a room, polling it, taking a seat,
  starting, appending. A poll returns the seats *and* whatever is new, so a
  client gets everything it needs per tick in one request.
- **Its own deploy role, not an extra statement on the site's.** The rooms
  stack is self-contained and deletable, and a mistake in it cannot break the
  deploy that publishes the game.
- **The logic is not in the Lambda.** `src/rooms/` holds it, written against a
  `RoomStore` interface: `dynamo.ts` is the real one, `memory.ts` backs the
  tests and a local dev server. So `npm run rooms` serves the identical API
  from memory, and stages 3 and 5 need no AWS account at all. 34 tests.

That cap started out hard-coded at 5 and failed the stack on first creation:
AWS refuses a reservation that drops the account's *unreserved* concurrency
below its floor, and this account's entire Lambda quota is 10. The guardrail
was stricter than the account only in theory — in practice the account was
already the tighter ceiling, so the fix costs nothing. Worth remembering as a
shape: **a limit you impose can be less safe than the limit you already have,
if imposing it is what breaks.**

The stack ships a placeholder handler that answers 503, because
CloudFormation caps inline function code at 4 KB; the deploy workflow bundles
the real one with esbuild and publishes it. Every rooms step in that workflow
is skipped while its three variables are blank, so the site stays publishable
whether or not any of this exists.

**3. The client — the room half done.** Three pieces, split the way the rest
of the code is: the reasoning pure and tested, the React thin.

- `src/rooms/client.ts` — the five routes, typed, over an injected `fetch`.
  Its tests drive it against the real `handle()` and the in-memory store, so
  the client and server are checked against each other, not against mocks.
- `src/rooms/sync.ts` — the per-tick decisions: folding a poll into a
  contiguous log (duplicates dropped, nothing past a gap), the 1s → 5s
  backoff, who runs the unattended seats, and keeping the old `room` object
  when a poll says nothing new, so a quiet room costs no render.
- `src/ui/useRoom.ts` — the poll loop, serialised appends (two of ours can
  never race each other for an index), and the seat token in `localStorage`.
  Polling stops while the tab is hidden and when the caller says the game is
  over, and resumes at once when the tab comes back. If that look brings more
  than a trick (`wasAway`), the table is drawn afresh from the log, as after a
  reload, rather than playing out what was missed. So it is after a lost signal.

It was driven in two real browsers against `npm run rooms` before it was
committed: seats, start, both clients converging after a race, the loser
retrying, a hidden tab going quiet, an expired room reading as gone.

Then **each game's controller gained one branch**, and it turned on one
finding: every engine deals by absolute seat, and every table is drawn from
seat 0's chair (`YOU = 0`). In a room you might be seat 2. Rather than teach
four tables a `me`, a room client holds its game *rotated* so that its own
seat is 0:

- `src/engine/rotate.ts` relabels each game's state so a chosen seat is 0 —
  every seat-bearing field, Euchre's team-indexed ones swapping on an odd
  turn. Its tests play whole games with the easy AI and check every state:
  each seat's hand, score and legal cards follow it round the table, turning
  back is exact, and every field of every state is named, so an engine that
  grows one fails until someone decides whether it carries a seat. Breaking
  any single field was checked to fail them.
- `rotatedSpec` wraps a `GameSpec`: turn the state back, apply, turn it round
  again. The engine only ever sees the real table, which matters because the
  next hand is dealt by absolute seat. Actions carry no seat, so the log is
  the same from every chair.
- `src/ui/useRoomLink.ts` is the branch itself. Your actions apply at once
  (optimistically) and are sent at the index they were chosen for; everyone
  else's apply as they arrive, one at a time and only while the table is
  idle, through the controller's own `apply`, so they animate like local
  ones. If someone else won an index you had played, the log wins and the
  game is rebuilt from it. `reconcile()` in `src/rooms/sync.ts` makes that
  call, comparing actions with their keys sorted — DynamoDB does not keep
  key order, which the first live check showed and no local test could.
- The AI runs only for the seats this browser is the runner for, and nobody
  moves while the log holds something not yet shown.

`?room=CODE` opens the room's game once it has started and this browser
holds a seat; until then it says what it is waiting for. The `room` smoke
probe runs the API locally and plays a Hearts room from two browsers — host at
seat 0, guest at seat 2, the AI at 1 and 3 — through the pass and three tricks,
checking that each sees its own hand, the host's browser plays the AI, both
agree with the log, and a reload rejoins the same seat and hand. Euchre,
Ninety-Nine and German Whist rooms share every line of that path except the
rotation, which the unit tests cover; none has been played in a browser yet.

**4. The felt — done, and to be replaced.** [`flows.md`](flows.md) now
settles how seating should work (arrive seated, everyone readies, the shuffle,
next-game anarchy, the Dealer, Ghosts), and it differs from what is below in
most respects: there is no Host with a Start button, and no picking a seat.
What follows describes the lobby as built.

 A lobby laid out as the table it will be:
`src/ui/Lobby.tsx`, its own classes in `lobby.css`. Your seat is at the
bottom, the others where they will sit; open seats say the AI takes them if
nobody does; the room code and *Invite* (the share sheet on a phone, the
clipboard elsewhere) sit in the middle, where the cards will go. A name is
asked for before you can sit, and remembered for next time. The host's one
button is *Start*, and the line under it says what starting will do.

- **Getting in:** *Play with friends* in a game's settings opens a room for
  that game and goes to its lobby. It only appears when the build knows a
  rooms API.
- **Names in the game:** each game names its seats through one object,
  `SEAT_NAME`, and a room writes its players into it (`roomNames.ts`) — "You",
  the names they typed, and the compass names for AI seats. Labels, logs and
  narration all read it, so they agree without a dozen files changing. Safe
  because exactly one game is mounted per page load.
- **Away:** a player who has gone quiet leads the strip's second line —
  *"Miriam is away. Gary is covering"*, Gary being on the seat too — and the moment they poll again
  the seat is theirs. Reclaiming is automatic; nothing to tap.
- **Getting out:** in a room, settings offer *Leave room* instead of a new
  game, and the felt's own "new game" at the end does the same.

Not done, on purpose: moving seats once seated, kicking a player, and a way
back into a room from another device (the seat token lives in one browser).
None has been needed yet.

**5. Probes — mostly done.** The `room` probe runs the rooms API locally and
drives two browsers through the lobby and into a Hearts game: 30 checks,
from the lobby fitting a phone to both browsers agreeing with the log and a
reload rejoining the same seat. Still unprobed: an away seat being covered and
reclaimed in the browser (the rules for it are unit-tested), and rooms for
the other three games.

**Then: game records.** Every game, solo and room, kept anonymously for
studying play. Decided and specified in [`records.md`](records.md); it is
built after the lobby.

## A pretend friend

For judging how the table behaves while somebody else is thinking, dithering or gone, without a second phone
(`src/ui/friend/`, pre-release only). `?friend` on any game's address, or *Pretend friend* in Player Settings, More,
opens a table with Sam at it. The rooms API runs inside the page (`handle()` over the in-memory store), and Sam speaks
to it as a browser does, so everything on your side is the real thing: polling, the log, a lost seat. It is this
build's own server, so a branch preview's room changes work in it at once; the real rooms API changes only on `main`.
Nothing at that table is recorded or sent. Invited tables last as long as the tab, so their links work in it; any other starts again on a reload.

Sam runs a script: a name, or steps parted by `;`, times in seconds.

- By address: `hearts?friend=drops`, `hearts?friend=wait 3;rule to 100;ready`. The tab remembers it until `?friend=off`.
- `hearts?friend=invited` starts you alone: Sam comes a few seconds after you copy the link or show the code, as a friend would.
- From the tab under the felt's top band, which also has every step as a button.
- In a probe or a console: `__friend.run('dither')` starts a script; `__friend.tell('quiet')` does a step now.

| Steps | |
|---|---|
| `ready` `unready` `rule` `rule to 100` `level` `shuffle` `ghost` `sit` | at seating |
| `take` `leave` | take an AI's seat in the hand being played; go, the AI taking over at once |
| `think 2 8` `hold` `go` | how long Sam takes over each move; do nothing, until time runs out; move now, or take the seat back |
| `quiet` `back` | Sam's signal goes, and returns (30 seconds loses the seat) |
| `youquiet` `youback` `lag 2` | yours does; every request takes 2 seconds |
| `stop` `unstop` `onward` | vote to end the game; take it back; Next game |
| `wait 5` `until turn` `repeat` | pace; `until` also takes `seating`, `playing`, `over`, `youready`, `youunready`, `away` |

`&rules=pace:fast` makes the waits short. The named scripts are in `script.ts`; `late` is the one that runs out of time. To see it happen to you, don't move. Unless told `unready`, Sam is Ready shortly after you are. Sam plays at Easy, and
so do the AIs in any hand Sam deals, because the Dealer's browser is the one that moves them.

## Known limits, written down on purpose

- A hostile client can desync a room by appending an illegal action. Fixed by
  the server-authoritative upgrade, not before.
- The seed is readable by anyone in the room. Same.
- Rooms are ephemeral: a TTL of a few hours, because we chose "same sitting"
  over correspondence play. Coming back tomorrow is a different design, and a
  bigger one — it needs a way to tell someone it is their turn. (A room's
  *game* outlives it, anonymously, once records exist: see
  [`records.md`](records.md). The room itself, with the names typed into it,
  still expires.)
- No accounts. Names typed into a room live only as long as the room and are
  never recorded.

## The clock in two solvers

Unrelated to correctness above, but found while designing this and worth
fixing: `EuchreSolver` and `HeartsEndgame` both take a wall-clock deadline
(`src/ai/euchre/solver.ts`, `src/ai/hearts/endgame.ts`). A fast machine solves
a position exactly where a slow one times out and falls back, so the same
position can give different answers on different hardware — and on the same
hardware under load.

It does not break multiplayer, because the log records the action and not the
reasoning. It does mean the arena and the tests are not quite as reproducible
as they read, and in a room it means an occasional wasted solve. German
Whist's solver is node-budget only and has no such problem; the node budget is
the honest bound, and the worker watchdog in `useAiWorker` already covers the
case the clock was guarding against.
