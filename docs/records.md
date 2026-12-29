# Game records

Finished games are kept on the server so that play can be studied: how people
play these games, how they fare against the AIs, and eventually what good
play looks like. By default a record is **anonymous**: it is not linked to
you or your device. A player who wants their own stats can opt in to having
their games linked to their device, and nothing more.

This is a decision, not a sketch. It was taken on 2026-09-27, replacing the
2026-09-26 version (every game linked to a hashed ID by default, with a host
switch and a per-seat unlink). Check anything that touches recording against
it.

> **Status: live.** Solo sends each game as it goes, after every hand,
> unless you're Private; a room records itself the same way. Not yet built: the Keep-stats
> payoff ("Your stats") and the disclosure page. See
> [Build order](#build-order).

## The decision: three levels, per device

One setting, held by the browser, with the same three words everywhere.

| Level | Your solo games | A table you sit at | Your seat, when recorded |
| --- | --- | --- | --- |
| **Private** | never recorded | you vote not to record it | anonymous |
| **Default** | recorded | recorded, unless the vote says no | anonymous |
| **Keep stats** | recorded | recorded, unless the vote says no | linked to your device |

- **One rule covers solo and rooms:** a game is recorded unless at
  least half of its human players are Private. Solo, you are all of its
  players, so Private means your solo games never leave the device.
- **Only humans vote.** AIs are not players for this purpose.
- **Games are recorded as they go** (decided 2026-10-04: *"let's capture and
  update recordings of in-progress games instead of completed games only. I
  think that is still data worth getting. Maybe not sending the game record
  every single move, but maybe once any given hand is finished?"*). After
  every finished hand the game so far is written, and once more at its end.
  A game ended early or abandoned keeps every hand that was finished, marked
  incomplete; a hand left half-played is not recorded.
- **At a table, Keep stats and anonymous seats mix.** A Keep-stats player's
  seat carries their link; everyone else's is anonymous.
- **The felt shows only whether this game will be recorded**, never who is
  Private. Showing who opted out invites needling at a friendly table.
- **Keep stats buys you something visible:** your own stats, on your device,
  fetched with your own ID. That is also how a friend shows you theirs:
  there is no list of which ID belongs to whom, and there never should be.

## Disclosure

Laconic. Say what happens, clearly enough to be understood in one reading.
The notice, shown once where a player first meets a table, centered on the
table, in the owner's words (2026-10-18, their re-voicing of the bullets
that replaced *Sounds good* and *Choose* the day before; the lines on visits
are Claude's draft of 2026-12-28, and the first line is the owner's of 2026-12-29), with the vote's
rule put exactly ("at least half the people", not "a majority"):

> **Privacy notice**
>
> - We record the games you play, for AI tuning, usage research, and to make
>   the app better.
> - Records are anonymous. We don't keep names, only cards and game moves.
> - We count visits. Once a day, your browser tells us if you are new or coming
>   back, and if you played. It doesn't say who you are, and we keep only the
>   totals.
> - Turn on Keep stats to link your games to a random ID, so you can see
>   your stats in a future release. This will associate the ID with your
>   device's browser.
> - Private mode means your visits are never counted and your solo games are
>   never recorded.
> - If at least half the people at a multiplayer game are in Private mode,
>   the game is not recorded.
>
> Change privacy settings with the gear in the top right.
>
> **[Okay]**

*Okay* acknowledges; it does not agree to anything, since nothing here needs
consent (*Law, roughly*, below), and it keeps the Default level. Because it
is the only button, the notice names both other levels, so the choice is
said where the player reads, not only where they would have to look. The
Keep-stats ID is never called anonymous: it links games, which makes it
pseudonymous. *In a future release* stays until "Your stats" is built
(*Build order*), and comes out of the notice and the Keep-stats line with
it. Under the levels in Settings the notice is one line: *We record the
games you play, for AI tuning, usage research, and to make the app better.
Records are anonymous: we don't keep names, only cards and game moves. We also
count visits, and keep only the totals.*

The gear sheet's About has the privacy page (`src/ui/PrivacyPage.tsx`, in
the owner's words, 2026-10-18), which says the rest: what a record holds and
what it never does, the vote at a table, Keep stats and its deletion,
feedback, and what stays on the device.

One line under each level, in the same register:

- **Private** — Your visits are not counted and your solo games are not recorded. At a table, you vote not to
  record the game. If it is recorded anyway, your seat is anonymous.
- **Default** — Your games are recorded anonymously.
- **Keep stats** — Your games are recorded and linked to this device, so you
  can see your stats in a future release.

Leaving Keep stats offers two choices: **unlink my past games** (they stay in
the dataset, anonymous) or **delete them**. Anonymous games cannot be deleted
by anyone, because nothing ties them to a person; the disclosure page says
so.

The notice and the privacy page have to stay true. "Never recorded: …
anything about your device" holds today because:

- the site's CloudFront distribution does not write access logs, and the rooms
  Lambda logs only errors, never request details or IP addresses;
- the rooms table keeps a room's names and seat tokens only while the room
  lives (a six-hour expiry), to run it, and nothing from it reaches a record.

Adding access logs, analytics, or anything else that learns about a visitor
breaks that sentence. Change the sentence first, or don't add it.

## Visits are not records

A visit adds one to a day's and a week's totals (`visits#<site>` in the records
table) and leaves nothing else: no ID, no message, no address. What a browser
says, what it keeps, and why are ADR 0015
(`docs/decisions/0015-count-visits-not-visitors.md`). Read them with
`node scripts/records-pull.mjs visits`. They are never joined to records or to a
Keep-stats ID.

## Feedback is not a record

The gear sheet's *Send feedback* (`src/rooms/feedback.ts`; the owner,
2026-10-17: "feedback channel looks great") sends what the player wrote and
the details the sheet showed them before they sent it: the game, the app's
version and channel, the browser's own description of itself, the screen's
size, the language, how the page was laid out (its size, zoom, text and card
size, and where the hand's ends lie), and, only if they tick it, the game so far. Nothing
else, and nothing that says who sent it: no Keep-stats ID, no room code, no
name. There is no reply.

It is kept in the records table, apart by its key (`feedback#YYYY-MM`), by
date, never by time of day. It is never replayed into the dataset or
counted as a game, and it is read back only by `records-pull.mjs feedback`.

## The rules that make it safe

Each one is cheap now and expensive to retrofit.

1. **A Keep-stats ID is a secret the browser holds; the server keeps only its
   hash.** The browser generates a random ID the first time you choose Keep
   stats and sends it only to the records routes (and, at a table, to the room
   when you Ready, which hashes it on arrival). The dataset uses the hash as
   the player key. Nobody who can read the table, including an AWS read-only
   credential, can act as a player. The ID never appears in a room poll or in
   anything another player receives. Default and Private never generate one.
2. **An anonymous seat carries nothing.** Not a hash, not a per-game random
   token: `{ kind: 'human', playerHash: null }`. The seat's moves are in the
   record, as every seat's are; nothing else is.
3. **Deletion and unlinking work, for linked games.** Both prove the ID and
   act on everything under its hash: delete removes the records, unlink
   strips the hash from them and keeps them. Deletion is possible only
   because of rule 1.
4. **Every record is replayed before it is stored.** The endpoint is public,
   so the server bundles the pure engines and replays each record from its
   seed and actions, rejecting anything illegal. A dataset about good play is
   worthless if anyone can post junk into it. This is the first place the
   server knows the rules, and it is only here.
5. **Store the log, not conclusions.** A record is enough to recompute
   anything later, offline, with whatever analysis exists then:
   - the game, seed, first dealer, and every action with the seat that made it,
     and for an AI's move the algorithm that chose it (`by`, plan 17: *"associate
     each AI move with the AI algorithm that produced it so that we don't have
     to re-compute that when we mine these all later"*). Levels change mid-game
     by anarchy, so this, not the seat, is the truth. A forced move (an AI
     Dealer's deal) and a timed-out worker's German Whist fallback carry none;
     the other games' fallback is the Easy agent and says so;
     a German Whist game against the lab's opponents (a switch at `/lab`,
     src/ai/lab.ts) names its engine instead of a level, as the league names
     it: `hard@4`, `mo-ismcts/medium`, `hard@2+settled` or `bare/blind`, in
     every `by` and as the AI seat's level; a Ninety-Nine game against them
     (since 2026-10-16, notebook 169–174) names `hard@2` (Hard v2) or
     `hard@3` (Hard v3, the newest), as its league does (ids the record's
     game makes unambiguous); the server accepts these six and nothing else
     besides the five levels (the app offers only Easy, Medium
     and Hard since 2026-10-14, but a game played before that names Random or
     Chart, so the server still accepts all five);
   - each seat: human (and its hash, if Keep stats) or AI (and the level it
     started at);
   - the result, the **date only** with its time zone (US Eastern for every player, so
     it says nothing of them; a record with no zone is older and in UTC, and as the
     time was never kept it can't be moved), and the app version, so old games still
     replay after a rule change, and a level's games split by what the level
     was: Easy and Medium are the shared engine's presets from 2026-10-18
     (notebook 183), each game's own heuristics before; Hard is the engine
     from 2026-10-17 (notebook 181);
   - the site it was played on, `pre` (pre-release), `prod` (released) or
     `dev` (a local build), since 2026-10-24 (the owner: their own games
     are told apart by it while only they play on pre-release; a room's
     games carry the site of the browser that opened it). Not a person,
     only a place, the same for everyone on that site.

   The live page (ADR 0020) says when a game was last heard from, from AWS's own list of the last day's changes. No
   time goes into a record.

   Deliberately not stored: names, room codes (they get pasted into chats,
   which links a record to a conversation), seat tokens, exact times, and
   time spent per move.
6. **Written as it goes, hand by hand.** After every finished hand the game
   so far is written under one id, and once more when it ends (`complete`
   then turns true); German Whist, dealt once, is written at its end. The
   server keeps each write honest: the moves already stored must be the
   first moves of the new write, so a record only ever carries on, and a
   finished one never changes. Only the moves are compared, not `by`: a
   browser may learn who chose the last card after sending it. Until
   2026-12-29 `by` was compared too, so most solo games before that release
   stop after their first hand or two, `complete: false`, though they were
   played on. A game ended early stays as its finished
   hands left it, `complete: false`; it is not counted as resigned. The
   disclosure says *after every hand*, and changed with this rule (the
   notice is shown once more to everyone who saw the old one).
7. **A room game is recorded by the room, not by a browser.** The rooms server
   already holds the game's log and seating. When a hand ends (a browser says
   so: the server knows no rules) and at game over it writes the record
   itself, through the same replay check. Each player's level
   reaches the room the moment they arrive, and again whenever they change
   it — not gated to Ready, which stays simpler: a Private vote, or a
   Keep-stats hash. No client uploads a room game, so it is recorded once,
   not once per player.

A Keep-stats ID belongs to a browser, not a person: a phone and a laptop are
two players, a shared tablet mixes people, and clearing site data starts a
new one. Linking devices ("use my ID on this device", by a short code) may
come later, and the design leaves room for it.

## Law, roughly

Not legal advice. An anonymous record with no identifier, no name and no
exact time is not personal data under GDPR or UK GDPR, which is the point of
making it the default. A Keep-stats hash is pseudonymous, so it is personal
data. It is opted into, disclosed, limited to game moves, and can be deleted,
which is what those regimes ask for. US state laws like California's CCPA
apply only above business thresholds this project does not approach.

Matching a Keep-stats hash to a friend's device yourself, from the outside,
turns their data into data about a named person without their say. Don't:
ask them to show you their stats instead.

Grouping games by Keep-stats ID for the project's own analysis is within
what is disclosed ("associated with your device in our dataset"), and is
done privately (the owner, 2026-10-11; docs/lab-dashboard.md, private
views): `records-pull --pseudonyms` labels each ID by a letter, in memory,
into a file outside the repo; the hash is never printed or written. Nothing
grouped by ID is published: the strength dashboard's rows for single players
(ADR 0018) are behind the pre-release site's lock, with no letter and no count, and so is the
usage dashboard (ADR 0019), where each ID is a number and every game a dot.

## Build order

1. **The archive — done.** `RecordsTable` in `infra/rooms.yaml` (live), a
   `RecordStore` with memory and DynamoDB implementations
   (`src/rooms/records.ts`, `src/rooms/recordsDynamo.ts`), `POST /records`,
   `POST /records/delete` and `POST /records/unlink` in `src/rooms/api.ts`,
   server-side replay against the real engines, and the refusal of
   unfinished games. Anonymous seats already
   store `playerHash: null`. `RECORDS_TABLE` unset answers 503;
   `npm run rooms` always has a memory store.
2. **Solo, with the privacy setting — done.** The three levels in Settings
   (`src/ui/privacy.ts`), with the disclosure line and a one-time notice
   (`src/ui/Disclosure.tsx`); one write per finished solo game, none if
   Private (`src/ui/records.ts`, sent from `GameShell.tsx`); a Keep-stats ID,
   with *unlink* and *delete* when you leave that level.
3. **Rooms — done.** Your level reaches the room the moment you arrive, and
   again whenever you change it (`useRoom.ts`); the room writes the record
   itself at game over (`recordRoomGame` in `rooms.ts`), never a client;
   the felt's quiet "recorded" / "not recorded" mark in seating
   (`Seating.tsx`). Not yet built: the mark on the felt during a game itself
   (`playing`/`over`), and Solo Mode still isn't a table of AIs
   ([`flows.md`](flows.md)) — until it is, solo and rooms are two separate
   surfaces, each wired to the levels above on their own.
4. **Your stats.** The Keep-stats payoff: your games, win rate and scores, read
   back by your own ID. **Begun for the lab** (phase 2): `POST /records/mine`
   lists your games and `POST /records/mine/game` returns one whole, each
   proving the id in its body; a seat comes back as yours, someone else's or
   an AI, never with anyone's hash. An unfinished game with more than one
   person at it is held back until two days after its first write, since its
   seed would deal the hands still to come (a record has a date, never a
   time, so this is the nearest safe rule).
5. **The disclosure page:** what is kept, what is not, for how long
   (indefinitely), who can see it, and how to delete it.
