# The smoke suite

`npm test` covers the engines and the AIs, which are pure. Everything visual
is covered here: a headless browser drives the built site and asserts.

```sh
npm run smoke              # build, serve, run every probe
npm run smoke -- shell     # just the probes whose name starts with "shell"
```

It exits non-zero if anything failed and writes screenshots to
`scripts/smoke/out/` either way. Probes run side by side, `SMOKE_JOBS` at a
time (half the cores by default; the whole suite takes about 17 minutes on
four), the slowest first by their last time. `SMOKE_JOBS=1` runs them one by
one, to rule out a probe that fails only on a busy machine.

**Every game** is listed once, in `games.mjs` (a unit test holds it to the
app's `GAME_KEYS`). A probe that loops over it covers a new game the day the
game is added; prefer that to naming games in a probe. If a preview server is already listening on
port 4173 it is reused, so during a debugging session you can leave one
running and re-run the suite quickly.

| Probe | What it protects |
|---|---|
| `actions`    | Every action a player needs is on the felt and nothing covers it |
| `away` | Coming back to a table that went on without you (a hidden tab): it is drawn as it stands now, mid-hand or hands later, with nothing played out, and goes on from there; the demo too |
| `bower` | Euchre in four colours: the left bower takes trump's colour |
| `brand` | The tab icon, the manifest, the link preview and the wordmark |
| `canvas`     | The fixed canvas: no region on the table ever moves |
| `centred` | A person's name is centred on its label, and a count on its pile, in every game on every kind of table |
| `choices`    | Every surface, back, ink, face and colouring is drawn as asked, and your sheet changes the look live |
| `clutter` | Oh Sh*t at its most crowded, on a Pixel 7 and a small phone |
| `daily` | The daily moonshot: Home's row, the goal, every hand face up and readable, a lost try and trying again, the same answers to the same cards, a reload mid-try, and the known winning line winning in the browser; and the puzzles by number |
| `deal`       | A deal deals before it turns; no card appears before its flight |
| `dealer` | The Dealer deals, and the deal rotates |
| `demo` | The demo: every game played by itself past its first hand, solo and with Sam; the round of games from Home; one game again and again; pause, skip and stop; your own saves untouched and nothing sent |
| `draw`       | German Whist's drawn card does not teleport in ahead of its flight |
| `euchrehard` | Euchre's Hard is the engine on the beat and fetches no weights |
| `feedback` | Send feedback and the privacy page, in the gear sheet |
| `fiveRoom` | Five browsers play Oh Sh*t in one room, no AI |
| `clock` | The turn's clock: the ring on a slow player knocks, runs out and hands their seat to the AI, on both sides of the table, and a tap takes it back; in Hearts' pass one clock runs for everyone still choosing |
| `friend` | The pretend friend: what you see while another person dithers, changes a rule, drops out and returns, and while your own signal is gone; all in one page, no rooms API |
| `hearts`     | The pass moves three each way, the 2♣ opens, hearts break, a deal scores |
| `heartshard` | Hearts' Hard fetches its network on its first decision |
| `hover` | With a mouse, each card owns the sliver of it you can see |
| `insets` | Each phone browser's reported screen edges: no empty band above the table or under the scoreboard, and clear of a bar the page is drawn under |
| `kit`        | The two-seat kit on a German Whist deal: every place holds still, build tricks lie in their winners' places, then one heap, and all 52 cards stay on the table; then a Euchre hand's end, gathered into the next Dealer's pack, the puck sliding after |
| `knobs` | The lab's knob sheet: a game's Hard, knob by knob |
| `lab` | The lab's league table, on the real digest |
| `labbooks` | Game books in the lab's Reports tab |
| `labmode` | The lab's opponents at a solo table |
| `labnotebook` | The lab's Notebook tab |
| `labresults` | The lab's Results tab, at desktop and phone widths |
| `labtabs` | The lab's four tabs against a stand-in status function |
| `laydown` | Euchre's lay-down loner |
| `log` | The log sheet and line 2 |
| `lone` | A table is somewhere else: an invited match goes there for good, its link is the way back, and one that is gone says so |
| `look`       | The design's material: the fonts load from this site only, the drawn suits, baize, the back's ink, the accent only on a primary action, no card index covered in a hand |
| `ninetyNine` | Three cards set aside as a bid, a declaration round, a scored deal |
| `nnhard` | Ninety-Nine's Hard is the engine on the beat |
| `oceans` | Ocean's Eleven plays through on a phone: Flip, draw, fold |
| `houseRules` | House rules in the game's log: solo by address, two browsers in a room playing by them, and a room whose rules this build doesn't know saying so |
| `seats` | Oh Sh*t's Seats: alone at 4 and at 6, two browsers in a room of six then four, and never fewer chairs than people |
| `premiums` | Ninety-Nine's Premium Bids: Off, and Call Trump alone and in a two-browser room, the bid that stands setting the trump both see |
| `oceansRoom` | Two browsers in an Ocean's Eleven room: no Deal tap, both tap Flip, and the two screens agree |
| `ohSht` | Oh Sh*t plays through: a hand of three, the trump turned after the deal lands |
| `landing`    | Every game: on the frame a flight ends, a card lies exactly where it ended, at its size, angle and shadow, the same side up: played cards, gathered packets, German Whist's pairs, Ninety-Nine's bids, Ocean's Eleven's rows, all twelve cards of Hearts' pass. And no shadow on the trick changes as cards join it |
| `origins`    | Every game (games.mjs), watched: every anchor holds its place, no card shows before its flight lands, no console error; every deal leaves the pack where it is drawn; every hand's end lands on the pack; flights pass under the HUD |
| `passes`     | Euchre's "Pass" chips stay for the round of bidding, clear with it, and nothing lies on them |
| `gameover` | The game-over sheet on the arc of seats (Oh Sh*t's with four, five and six rows, Knockout Whist's with six) is whole at thirteen screen sizes, on felt and on wood, with a one-line and a two-line headline |
| `soloRecord` | A solo game's hands reach the records one after another, every write accepted (Euchre, Hearts, Ninety-Nine, Oh Sh*t) |
| `pastFirstHand` | Every game: watched by itself, and with two browsers in a room, it gets past its first hand; every button and card offered on the way can be tapped; then the game-over sheet is whole, in reach, and leads back to seating |
| `phase` | The phase label says what the table is doing, in every game that has one |
| `picker`     | The AI picker: an AI seat cycles its level on a tap, the game plays and names it so, and a reload keeps it |
| `pinned`     | Every name, chip line, phase label, pile, slot and felt button holds its few places through every game's reference match at three sizes: nothing slides a pixel or two (about 8 minutes) |
| `play`       | A Euchre hand plays through with no console error and no overflow |
| `premove`    | Queue, mark, cancel, and play-itself (German Whist and Euchre) |
| `privacy` | Recording: the disclosure, the three levels, what a solo game sends |
| `resume`     | A game comes back where you left it after a reload |
| `review` | The review page's reference match, stepped |
| `room`       | Two browsers play a room end to end |
| `schnapsen` | Schnapsen plays through: a deal, a draw from the talon, a marriage or exchange; the exchange's two cards are seen to cross |
| `seating`    | A room's seating: arrive seated, rename in place, vote, ready, countdown, the draw, stopping early |
| `sheet` | A sheet is as tall as its content, up to most of the screen |
| `shell`      | The app fits every viewport and never scrolls; the felt runs to the top and its band fits; no score column in the strip is clipped |
| `sort` | Sort my hand: trump first, or spades first |
| `splash` | Home: the wordmark, the games, a real match replaying behind |
| `walk` | The demo's walk through every way in and out of a game, a part at a time, and its Back, Pause and Next |
| `teach` | Teach me's cue band, shown at your move only |
| `trump` | The trump chip only repeats what the table already shows |
| `update` | The gear's About, and a newer build's dot and Refresh (needs `npm run smoke`'s stamped build) |
| `watch` | Watching the AIs play at your own table |
| `strength` | The strength dashboard, on made-up numbers, at desktop and phone widths |
| `usage` | The usage dashboard, on made-up numbers, at desktop and phone widths |
| `bell` | Two browsers at German Whist, with the table's bell and without: how long a move takes to reach the other screen, and that a table with no bell plays just the same |
| `costs` | The costs dashboard, on made-up numbers, at desktop and phone widths |
| `tv` | The TV page: empty until somebody plays, their hands as they come in, the queue, a click that picks a game, and coming back after a lost connection |
| `whole` | Every game, through its reference match, on three screens and every surface, and with the longest names: no name, chip, label, button or score is cut off or covered, no name or label crosses a card, every button that is on and every playable card has room for a finger |
| `whisthard` | German Whist's Hard plays a whole deal on the beat |
| `whistwide` | German Whist's table on a screen wider than tall |
| `xray` | X-ray's outlines draw over a game that still plays; a card landing off its place is called out, one landing on it is not; slower is slower |

Note what `resume` is for. Every other probe opens with `?seed=N`, which
starts that exact deal and never reads what was saved — so the restore path
had no cover here at all until it got its own probe.

## Writing one

A probe is a module in `probes/` with a default export of `{ name, run }`.
`run` is handed the shared browser and a `check(label, ok, detail)` that
records a failure instead of throwing, so one broken expectation does not hide
the rest. `lib.mjs` has the helpers: `open()` for a page with preferences
already set, `euchreStep()` to advance a hand, `uncovered()` to prove a button
is tappable, and `tapCard()` to tap a fanned card on the part of it
that shows (it throws, naming what covers it, when a player could not). For a
probe that loops over the games, `anyMove()` makes whatever move a table
offers, `quickContext()` runs whole hands at five times the speed, and
`roomsServer()` starts a rooms API of its own.

**Fix a visual bug, add a probe.** That is how these came to exist: each one
is a bug that got shipped once.
