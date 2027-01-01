# Architecture

The short version: **a pure game engine, with everything else layered on top.**

```
┌───────────────────────────────────────────────────────────────┐
│  UI (React, src/ui)                                           │
│  renders GameState, sends card plays, paces the table         │
│        │                          ▲                           │
│        │ viewFor(state, AI)       │ card                      │
│        ▼                          │                           │
│  AI worker (one per game) ────────┘  off the main thread      │
│        │                                                      │
│        ▼                                                      │
│  AI (src/ai): heuristics, exact solver, difficulty levels     │
│  sees ONLY a PlayerView, never the full state                 │
└───────────────────────────────────────────────────────────────┘
                     │ uses
                     ▼
┌───────────────────────────────────────────────────────────────┐
│  Engine (src/engine): cards, seeded RNG, four rule sets       │
│  pure functions, immutable state, no DOM, no timers           │
└───────────────────────────────────────────────────────────────┘
```

## Engine (`src/engine`)

- `cards.ts` — cards are two-character strings (`"AS"`, `"TD"`). Cheap to
  compare, serialise and read in a debugger.
- `rng.ts` — mulberry32, seedable. A deal is fully determined by its seed.
- `germanWhist.ts`, `euchre.ts`, `ninetyNine.ts`, `hearts.ts` — one file per
  game, each the same shape: `newXGame`, `legalCards`, `applyAction`,
  `replayX`, `xView`. Every function returns a new state.

- `spec.ts` — `GameRecord` and `GameSpec`: the four games behind one shape, so
  that nothing outside `src/engine` has to name four of them. Four functions
  and a seat count; no knowledge of what a trick is.

**seed + dealer + the list of actions is the complete record of a game.** That
is what goes to localStorage, what `?seed=N` links carry, and what makes
multiplayer cheap (see [`multiplayer.md`](multiplayer.md)). German Whist
records bare `moves: Card[]` internally because it predates the others, but
its spec presents it as an action list like the rest.

`spec.record(state)` must replay to the state it came from. Storage has always
relied on that; multiplayer will rely on it per action, so `src/ui/games.test.ts`
asserts it for all four games rather than trusting they happen to agree.

Each game's view function is its information boundary. It returns only what
that seat is entitled to know — own hand, public tricks, hand *sizes* rather
than hands, and the `unseen` set — and the games differ in what that means:
Ninety-Nine must also hide undeclared bids, Hearts must hide what three cards
each seat chose to pass until the pass resolves. AI agents receive a view and
nothing else, so cheating is impossible by construction rather than by
discipline.

The tables, by contrast, render from the full state, not a view. That is fine
for a solo game and is the one thing standing between us and cheat-proof
multiplayer; [`multiplayer.md`](multiplayer.md) works through what it would
cost.

## AI (`src/ai`)

Every game's levels are one shared engine playing out imagined deals. A game
gives it a directory of its own (`src/ai/<game>/`): a heuristic, its named
knobs and a player. German Whist, which came first, also has files at the
top level: among them `solver.ts`, exact for the whole second half of a deal
(once the stock is gone every card is known), which the analysis uses too.

How each game's Hard got here, engine by engine with the numbers, is in
[`archive/ai-history.md`](archive/ai-history.md), and the experiments in
[`notebook.md`](notebook.md). The networks and the searches there still run
in the Lab and the league.

### The shared engine (`src/ai/engine`, since 2026-10-17)

Every game's Easy, Medium and Hard are one engine at three presets (backlog
phase A; `docs/plans/19-one-engine.md`; since 2026-10-18 for Easy and
Medium). The app asks `src/ai/onBeat.ts` (`levelOnBeat`) for a game's level
on the beat. Two knobs every game shares make a level weaker the way a
person is: *reads the table* (off, the imagined deals forget what play has
shown) and *slips* (`choose` in `pimc.ts`: a move that looked nearly as good
is played now and then, one that looked far worse almost never). A decision reaches it as a **problem**:
the candidates, the imagined deals that fit the deciding seat's view, and a
judge of one candidate in one deal. `pimc.ts` evaluates the candidates on
the same deals (with a clock, and racing, when asked), halves them over
rounds of fresh deals, and picks the best. It never draws from the random
stream itself: the deals and judges do, in the order it reaches them. That
is how a game's player on the engine can spend the stream exactly as the
game's own search did. Each game supplies `knobs.ts` (its named knobs and
its presets, plain data) and `player.ts` (each of its decisions put to the
engine, driven by the knobs). German Whist's (`src/ai/germanWhist/`) and
Ninety-Nine's players carry their Hards' league fingerprints exactly (Hard
v6 and Hard v2; notebook 176), so they are the same players; so do Euchre's
and Hearts' search Hards (notebook 178–179). A judge may leave a deal out,
which drops the deal whole, as Euchre's solver does over its budget. `best`
takes a game's own order for ties: the cheapest card in Euchre, the card
first voted for in Hearts' endgame. Schnapsen's player is its first search:
32 imagined deals an action, each played out by its Medium heuristic, judged
by the hand's game points. It has a league of its own (`src/league/schnapsen.ts`).

**Hard on the beat** (`src/ai/onBeat.ts`). The app's Hard in every game is
the engine at the game's Hard preset, and the beat it is asked in (the time
an AI seat is shown thinking; `useAiWorker` sends it as `budgetMs`) is its
clock: 80% of it. A clock stops judging once the next deal, at the average
so far, would end late, after a floor of deals, every candidate still judged
on the same deals; a decision weighing several things in turn gives each a
share. Hearts' Hard is its network search on the same clock (notebook 180).
`scripts/bench/beat.mjs` times it all at 4× CPU against each beat. The
networks the other games' Hards used are Lab engines now. The knob sheet
(the Lab's Knobs tab; `src/ui/tuned.ts`) plays turned knobs in a solo
table's Hard seats, recorded as `tuned`.

## The demo (`src/ui/demo`)

The app playing itself for as long as it is left open, for watching how it all moves and hangs together (pre-release
only). `/?demo` goes round every game; `hearts?demo` plays Hearts again and again; `hearts?demo=all` goes round them all
from Hearts; `?demo=off` stops it. So does *Demo* in Player Settings, More, and its own tab under the band pauses it, skips
a game, keeps it on one, or turns X-ray on. The tab remembers, and a reload goes on from where it was.

It is a player and not a replay: it reads whose move it is from the table's log (`owed.ts`), decides as an Easy AI would
(`friend/brain.ts`), and taps what is on the screen (`taps.ts`), its fingertip drawn. So Home, a game's choices, seating,
the deal and the podium are all the real ones, at your own speed and look, and the log is opened once a game. Sam sits at
every other table; `&friend` or `&friend=<script>` puts Sam at all of them, and `&friend=off` at none. It goes with `?xray`, which stays on from game to game.

It deals by house rules as any table does: `knockout-whist?demo&rules=dog:card` by those, and `?demo&rules=each` by each of
a game's in turn, the usual ones first. Its panel offers the same for the game on the table, and its tab says which are being
played when they aren't the usual.

To start where something happens, `&from=<step>` plays on live from that step of the game's reference match, with or
without the demo: `knockout-whist?demo&friend=off&from=29&rules=dog:card` starts as two players are dealt a dog's life.
With `seed=<n>` it is that seed's game instead, played up to the step by Easy in every seat: `knockout-whist?demo&friend=off&rules=dog:card&seed=1071&from=25`
starts at the last trick of a hand you take nothing in, and your one card is played, and wins, in the next hand's first trick.

**`?demo=tour` is the multiplayer interaction demo loop** (`tour.ts`): instead of playing games through, it walks each game's
ways in and out, in six parts.

| `&part=` | |
|---|---|
| 1 | Play, go Home, resume |
| 2 | Invite Sam to a hand: Sam sits, leaves, comes back by the link, leaves for good; nothing of it left to resume |
| 3 | A table from the start: the link, the QR code, Table Rules both ways, a short match played out, a second one |
| 4 | You leave and Sam stays; the link brings you back |
| 5 | You are the guest: a link to a table, one to a hand being played, and one to a table that has packed up |
| 6 | House rules kept and not overwritten by a table's, a refresh, Play now over a paused match, Rematch |

Each part starts from Home with nothing left over, so it can be watched by itself. Three buttons beside the tab are a music
player's: back to the start of this part (again at once, the one before), pause, and on to the next; the panel lists them.
Every part is a list of steps, each a thing to reach ("until this is so") rather than taps to make, since most end on
another page. It opens tables as `?friend=invited` does, and puts nothing on your clipboard. A new way in or out of a game
is a step here. The `walk` probe runs it.

Its games are kept in the tab (`storage.ts`), so yours are where you left them, and none are recorded. A table it can't
move on for two minutes is left for the next game, and the console says so. A new game needs nothing if its moves are a
button or a card; for anything more, add its action to `taps.ts` (the `demo` probe fails while it has to guess).

## X-ray (`src/ui/xray`)

A debugging view for the pre-release site and previews: outlines and small names drawn over the running app. `?xray`
turns it on (`?xray=slow` four times slower, `?xray=boxes` with every element outlined, `?xray=off`), and so does Player
Settings, More; the tab remembers. The released site has no way in.

- **What it outlines:** cards (green; dotted where one is hidden because a flight is showing it), places
  (`data-anchor`, blue, by name), movement (flights pink with their path, a dot a frame; anything else sliding or fading,
  yellow), and optionally every box by its class.
- **Where a flight and its card don't meet** it says by how much, in red: at take-off against where the card was last
  seen lying, at landing against where the card then lies, in pixels, degrees, size, and frames with no card at all
  (ADR 0007). A flight tagged as a whole pack, or fading into a hidden hand, isn't judged.
- It reads the page and never the game, so a new game needs nothing for it. It measures every frame, which makes the
  browser work harder: don't judge smoothness, or run `scripts/bench/frames.mjs`, with it on.
- *Slower* stretches the table's timing (`timingFor`). The few beats written as plain milliseconds, and a room's turn
  clock, keep their usual pace.

## Analysis (`src/analysis`)

`analyzeGame(seed, firstLeader, moves)` grades every scoring-phase decision
for both players. For each legal card it plays the deal out with best play by
both sides (see `lines.ts`) and records **where the deal ends**, e.g. 5–8.
Everything shown to the player is in those terms, because "this card ends the
deal 5–8, that one 6–7" is what a person actually cares about; the solver's
raw "tricks I can force" number is kept in the data but not surfaced. The
played card is compared with the best by the mover's final margin:

| mark | meaning |
|---|---|
| `??` blunder | turned a won deal into a lost one |
| `?` mistake | the margin got two or more tricks worse |
| `?!` inaccuracy | the margin got one trick worse |

The UI draws the human's final score under best play after each move as an
eval graph. A whole game grades in well under
a second in the worker. The build phase is deliberately *not* graded by this
module: judging it with hindsight would be misleading, and the honest version
needs sampling over the cards the player could not see (the AI roadmap, archive/ai-history.md).

The UI lets you click any trick to see the position before it, both hands
face up, the best plays outlined and the played and best cards badged with
the final score they lead to. Arrow keys step one card at a time, showing
each completed trick before the board clears; Escape returns to the live
table. The score box follows the reviewed position.

### Explanations (`lines.ts`, `explain.ts`)

For every graded move the analyser also produces two **principal
variations**: best play by both sides after the card that was played, and
after the best card. Ties are broken the way a person would play (lead the top
of a sequence, win or discard as cheaply as possible) so the lines read
naturally. `explainMove` then pattern-matches the position and the two lines
against a small vocabulary of trick-taking motifs and writes a beginner's
explanation:

| motif | typical headline |
|---|---|
| ruffed | The AI has no clubs left and trumps A♣. |
| draw-trumps | Draw the AI's trumps first with A♥, so your winners can't be trumped. |
| win-available | You could have won this trick with A♠. |
| should-duck | Winning now with K♠ costs more than it gains. Duck with 2♠. |
| overkill | 9♠ wins this trick just as well. Playing A♠ wastes a card you need later. |
| discard | This trick is lost either way, but throwing 9♠ costs later. |
| lead-high / lead-low | From spades, lead A♠ first, not 3♠. |
| cash-winner | Cash 6♣ now while it is a sure winner. |
| wrong-suit | Lead 10♠ (spades) rather than 5♥ (hearts). |

Every explanation also names the first trick where the two lines part and
the final score each line reaches. In review, each trick of either line is
clickable and the table shows that hypothetical position.

Everything is deterministic and grounded in solver output, so it is always
right about *what* happens. A prose layer (an LLM narrating the lines and
motif tags) was considered and shelved; it would be the first component to
need a backend.

## UI (`src/ui`)

Each game owns a controller, a table, a narration module, a log and a worker;
everything else is shared.

- **Per game.** `useGame.ts` + `Table.tsx` (German Whist), and
  `euchre/`, `ninetyNine/`, `hearts/` for the rest. A controller owns the
  state, persists it, drives its AI worker, and paces the table (a completed
  trick lingers ~1.1 s before it is swept; the AI takes at least ~0.45 s so
  plays are followable). A table is presentation and motion only.
- `GameShell.tsx` — `useShell` owns what every game needs and none should
  repeat (preferences, the window title, timing, which sheet is open, the card
  fitter); `ShellFrame` lays out the result. Two halves because a game builds
  its controller from the timing, between them.
- `useAiWorker.ts` — the channel to a game's worker: one long-lived listener
  keyed by request id, a thinking beat held apart from the reply, and a
  watchdog that plays a cheap fallback and replaces a wedged worker. Every
  part of it is a bug that shipped once.
- `motion/useTableMotion.ts` — the motion context, the hidden-card set, the
  fan's FLIP, the tapped-from map, anchor lookups and `dealRound`, in one
  hook. Four hand-assembled copies meant four chances to get the ordering
  rules wrong, and they were got wrong more than once.
- `games.ts` — the four `GameSpec` instances, where each game's session is
  stored, and the `restoreSession` / `persistSession` pair every controller
  uses. This replaced four `initial()` functions and three `initialDealer()`
  helpers that were the same modular arithmetic written three ways.
- `seatText.ts` — a seat and its verb, agreeing. "You deal", not "You deals",
  which three games shipped.
- `analysisWorker.ts` — the parked post-game grading, and all it still does.
  `analysisPanels.tsx` holds its UI.
- `Felt.tsx`, `Strip.tsx`, `Sheet.tsx`, `Settings.tsx`, `CardView.tsx` —
  the shell's furniture: the felt runs to the top of the screen with a thin
  band for the game's name and settings (docs/flows.md). `Seating.tsx` is
  a game's one screen, alone or at a table (ADR 0023), with `RulesSheet.tsx` and `InvitePanel.tsx` behind its buttons. `useFitCards.ts` sizes the cards (below).
- `styles/`: split by what each file styles. `base` (tokens and plain
  controls), `shell` (the felt, its band, the strip), `surfaces` (the felts and
  tables you can play on), `cards`, `motion`; `table` (what every table shares)
  and `kit` (the places and pieces it is built from), with one file per game
  beside them; `felt` (what lies on it), `gameover`, `settings` (the sheets),
  `seating` and `splash`; `notes` (writing on wood and vinyl) and
  `log`; then `analysis` and `lab`. `index.css` imports them in cascade order,
  so a later file may override an earlier one. A look is changed in the rule
  that draws it, never in a layer over the top. `styles.test.ts` fails on a
  rule for a class the app doesn't write, and on a game's file that styles
  anything but its own table.

### Verifying

`npm test` covers the engines and the AIs, which are pure. Everything visual
is covered by `npm run smoke`: a headless browser drives the built site and
asserts, one probe per property worth protecting (see
`scripts/smoke/README.md`). `npm run lint` adds the react-hooks rules, which
is where this codebase's worst bugs have come from. All three gate the deploy.

### The shell

The app is one column that fills the viewport and never scrolls: a thin top
bar (game switch, settings gear), the stage, and a fixed-height strip. The
table fills the stage. The strip carries one line of scoreboard (score, trump
and who made it, hand or trick number, stock) and up to two lines of what
just happened or what is wanted now; tapping it opens the game log as a
sheet over the felt. The gear opens settings the same way. Anything the
player must do (play, bid, turn the pile, next hand, new deal) lives on the
felt itself.

Because every table row is a multiple of the card width plus constants,
there is one largest card width at which the table's natural height and
width fit the stage. `useFitCards` finds it by bisection on the real layout
(measuring the table with `height: auto` and transforms suppressed, since
cards mid-slide would count as overflow), writes it to `--card-w`, and
re-runs on resize. Width limits are expressed in CSS where the layout knows
them: a legibility floor on the 13-card fan, and a minimum trick column for
the Euchre cross.

`?seed=N` in the URL starts that exact deal (the "copy deal link" button), so
two people can play the same cards and compare.

### The fixed canvas

The playing surface is a fixed canvas. Every region a game needs (each seat's
cards, the stock or kitty, the played pile, the trick area, the ledger, the
status line) reserves its **maximum** size up front, so nothing on the table
moves when a pile appears, a hand shrinks, a phase changes, or a status line
grows. Cards may slide around on the surface; the surface itself never
reflows. This forces some discipline about what earns a place on the table,
which is the point.

Two corollaries. The table's height follows from its rows rather than from
the viewport: a viewport-based height only squeezes the flexible middle row
on short windows and slides one region over another. And a slot that can
hold a card is always card-sized, whether it shows a dashed outline or the
card itself. The probe scripts in `scripts/smoke/` measure both.

Actions a player needs between hands (next hand, new deal, replay) live in
the table's own status row, so a phone player never scrolls to the side
panel to keep playing.

### Premoves

Off your turn, tapping a card queues it (lichess style): it lifts with a
grey ring and the status row says so. When your turn arrives and the table is
quiet, `usePremove` waits one card-flight so the play that made it your turn
has landed, then plays the queued card through the normal path. A queued
card that turns out to be illegal (you must follow suit) is dropped silently,
as is one that leaves the hand or outlives its deal. Tapping the queued card
cancels it; with confirm-plays on, the button reads *Premove* off-turn.

## Motion (`src/ui/motion/Motion.tsx`)

All four tables animate from the same small layer. A **flight** is a card (or a
back) travelling between two measured screen rectangles in a fixed overlay,
using CSS transitions (the FLIP technique); the real card in the DOM is
hidden meanwhile so the eye follows one object. Tables mark anchors with
`data-anchor` (seats, trick slots, the hand, the stock or kitty) and react to
**table events** the controllers emit after each action: play, sweep (the
finished trick gathers to its winner), draw (German Whist's face-up and
face-down cards leaving the stock), pick-up and discard (Euchre), and deal.
Controllers gate the AI and the human while an animation phase is running,
so nothing moves under a card in flight.

A flight must hand over to the resting card with nothing to see. It is laid out
at the size it lands at (`Flight.size`), leaves and lands at the exact place and
angle a card lies at (`lieOf`), and carries the shadow it has at each end
(`castsOf`; the `--elev-*` tokens themselves), passing from one to the other by
opacity alone. Cards taken off the table together (a trick, an Ocean's Eleven
row) go through `gatherPacket`: square up, turn and travel as one, without stopping. The `landing`
probe holds every game to it.

Nothing on the felt is timed (ADR 0005): what a seat said is a chip drawn
from the state for as long as it holds (Euchre's "Pass" for the round of
bidding), or it is line two of the strip and the log. Euchre's **ledger** is one line derived from state telling the
hand's story ("East dealt · turned A♠ · You passed · West ordered it up ·
East discarded"), which is what answers "who called it?" mid-hand.

Every duration comes from one timing table scaled by a **Speed** preference
(fast / normal / slow). `prefers-reduced-motion` collapses flights to
instant. The engines know nothing about any of this; replay and analysis are
untouched.

## Deployment

Static site on AWS: S3 + CloudFront, published by GitHub Actions through an
OIDC-assumed IAM role. One template (`infra/site.yaml`), two stacks: the
pre-release site, which every push to `main` reaches (`deploy.yml`), and the
released one at tiny-deal.net (tiny-deal.com redirects there), which only a hand-run release reaches
(`release.yml`), with the rooms function's `live` alias moved to the same
commit. Each build writes `version.json`, so an open tab offers a refresh
when a newer one ships. See `docs/deploy-aws.md` for the walkthrough. Cost
for hobby traffic: zero, and the rooms function has a budget off switch.

### Multiplayer, when we get there

Designed, not built: [`multiplayer.md`](multiplayer.md).

The short version, which is not what this section used to say. Because a game
is already `seed + dealer + actions`, the server can be an **append-only log
with seat tokens** that knows none of the rules — a Lambda behind a Function
URL and one DynamoDB table, polled rather than pushed. That is cheaper than
the WebSocket-plus-shared-engine sketch that stood here, and it stays inside
the always-free tier.

The cost is that clients replay the whole game locally, so the honour system
replaces the anti-cheat property the solo game gets for free. The upgrade to a
server that hands out views is real but not cheap, because the tables render
from full state; the doc works through exactly what it would take.

## Euchre (`src/engine/euchre.ts`, `src/ai/euchre`, `src/ui/euchre`)

The second game, built to the same pattern:

- **Engine**: pure state machine over `Action`s (`pass`, `orderUp`,
  `discard`, `call`, `play`, `next`). Seed + dealer + action list define a
  whole game to 10. Bowers are handled through `effectiveSuit`, so the left
  bower follows as a trump everywhere. `euchreView` exposes only what a seat
  knows, including which suits each seat has shown void in.

The UI follows the platform design language (see below): play first, state
and score always visible, hand history understated, and the end-of-game
options in the order new game, share.

## Design language

The default experience of every game assumes the player knows the rules and
wants to play. The table is clean and self-explanatory, game state and score
are always visible, and hand history is shown quietly. When a game ends the
options are: deal a new game, or share it by link. (Replaying the same deal
was dropped on 2026-10-03; see flows.md.) One
succinct analysis-based tip belongs on that screen, with an offer to step
into full analysis for those who want to go deeper. Analysis and review are
opt-in depth, not the default face of the app. German Whist's analysis and
review are currently switched off by the `analysis` flag in
`src/ui/features.ts`; the code and tests stay, and flipping the flag brings
the panels, the review cursor and the arrow keys back.

## Ninety-Nine (`src/engine/ninetyNine.ts`, `src/ai/ninetyNine`, `src/ui/ninetyNine`)

Three-handed, and the third game is where the platform's shape got tested.
Rules: [`rules-ninety-nine.md`](rules-ninety-nine.md).

Two things about it are unlike the other two, and both were worth having:

**A bid is three cards, face down.** Nobody learns anyone else's contract
unless they declare, so `ninetyNineView` has to hide bids as carefully as it
hides hands — and the AI has to guess at what the other two are trying to do.
`assumedNeeds` treats an unknown contract as a middling three.

**You must take *exactly* your bid**, so wanting a trick and wanting to avoid
one are equally common. Every decision in `heuristic.ts` is the same shape:
`need` tricks still wanted against `left` cards still held, then win this
trick or duck it, then with which card. The sampling agent rates each legal
card by how often it lands the contract across imagined deals, which is the
Euchre pattern with a different question at the end.

## Hearts (`src/engine/hearts.ts`, `src/ai/hearts`, `src/ui/hearts`)

Four-handed and the first **avoidance** game here: you want the lowest score,
not the most tricks. Rules: [`rules-hearts.md`](rules-hearts.md), including
the two house rules the owner asked for (the J♦ pays 10 back, and a game is
played to 50).

Two things about it are unlike the other three.

**Every rule is about what you may not do.** Follow suit, no points on the
first trick, no heart led before hearts break — and each falls away if obeying
it would leave you nothing to play. `legalFrom` applies them in that order,
which is why it is not a filter chain: following suit outranks the first-trick
points ban, so a forced Q♠ on trick one is legal.

**The pass is simultaneous.** Four seats choose three cards without seeing
each other, so the state holds four selections and resolves them in one
action — twelve cards move at once. `turn` during the pass means only "who the
table is waiting on", and whoever ends up holding the 2♣ leads, which the pass
often changes. On the table, your three leave from wherever you last tapped
them and the three you are given arrive hidden and fly into the places they
will occupy.

**Its AI has its own engine** ([ADR 0016](decisions/0016-hearts-has-its-own-engine.md)).
`src/ai/hearts/native` is C++, committed as `hearts.wasm`: it imagines deals,
has a small network play each out, and solves the last four tricks.
`engine.ts` writes a view into it and reads each card's points back;
`brain.ts` makes the levels, which forget and misjudge by `knobs.ts`.
`engineBrowser.ts` and `engineFile.ts` load it in the app and in Node.
`lab/hearts` builds it, makes its training positions and trains its network.

## Adding games

[`new-game.md`](new-game.md): `npm run new-game` makes one that plays, and
`npm run game-check` says what it still lacks.

### House rules

A game's options, and the version of its rules, travel in its own log
([ADR 0008](decisions/0008-house-rules-in-the-log.md);
`src/engine/houseRules.ts`). To add one:

1. **Declare it** beside the engine: a key, a label, its choices and the
   default (`HEARTS_HOUSE`, `OCEANS_HOUSE`), and a `note` for the menu if the
   choices need explaining or someone is owed credit. The default is what every log so
   far already means, so it never changes. A new usual for new games is a new
   version and the rule's `since` (Spades, to 300). A choice no longer offered
   moves to `retired`, so a game already going by it plays on.
2. **Read it**: the engine keeps `state.rules`, deals by it (`newGame`'s last
   argument) and puts it in the view, so the AI plays by it. The rotation
   carries it.
3. **A game's first rule** also wraps its spec in `withHouseRules`
   (`src/engine/specs.ts`, or the engine file for a game made by `new-game`).
   The app, the rooms and the records all read it from there.

**How many sit** is the rule `seats` ([ADR 0014](decisions/0014-the-table-chooses-its-seats.md)):
the game's `fewest` and `most` in `src/rooms/protocol.ts`, an `at(seats)` on
its spec, and a table drawn for each size. Five and six sit at the kit's arc of seats
(`src/ui/kit/ArcTable.tsx`), Oh Sh\*t's at four too. Oh Sh\*t is the one to copy; look
at a size with `oh-sht?stage=clutter&seats=6`. A game's own size is
`specAt(spec, seats)`, never a constant.

`src/ui/houseRules.test.ts` then plays every declared rule at random: the
record, every chair, the server's replay, and the AI at every level. It can't
see a table or a line of text that still says the old rule: search for those.
Check too whether the AI's networks learnt the game without it (Ocean's
Eleven has a second pair, for when nothing is wild).

A declared rule is in the game's rules menu (`RulesSheet.tsx`): alone, as your
house rules for that game (`myRules.ts`); at a table, for anyone playing to
change ([ADR 0010](decisions/0010-the-table-chooses-its-rules.md)).
A table opens with a copy of its opener's.
The room keeps the choices and each game it draws carries them.

**Open one by address**, on any build but the released site: `/hearts?rules=jack:off`,
`/oceans-eleven?rules=wild:none`, several with commas. A table this tab opens
starts with them. The table's sheet says them.

**Changing a released game's rules.** Give the game a new rules version (add it
to `versions`; the engine reads `state.rules.version`, absent for 1): new games
open their log with it, and games already going play on by the old one for as
long as the engine keeps it. A build that doesn't know the version says *refresh
to keep playing*. Only builds since ADR 0008 can say so, so release the reader
before the first game that needs it.

Without a version, a game is its seed, its first Dealer and
its actions, so a rule change changes what an old log replays to. A saved
game is in its store (`games.ts`): bump the store's key (`…:v1` to `…:v2`) and
old saves are dropped rather than replayed wrong. A record names the build it
was played on (`appVersion`, records.md), so the records can be split at the
change. A room whose players are on two builds can disagree; the newer build
puts a dot on the gear (useUpdate.ts), so say in the change's notes that
everyone at a table should refresh.
