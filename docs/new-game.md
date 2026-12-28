# Making a game

```sh
npm run new-game -- spoons "Spoons" --seats 4    # 2, 3 or 4 seats; --short "…" for a long name
npm run dev                                      # http://localhost:5173/spoons
```

That makes a game that already plays: whist with spades trump, solo and at a
shared table, with its AIs, table, log and tests. Your work is to turn its
rules into your game's. A finished game close to yours is the other thing to
read: Hearts for a pass, Euchre for calling trump and partners, Oh Sh\*t for a
bid and five seats, Schnapsen for a stock.

1. **Rules**, `docs/rules-<key>.md`. Write them before the engine, from a
   source you name.
2. **Engine**, `src/engine/<game>.ts`: the state, `applyAction`, what a seat
   may see (`…View`), and `rotate…`. A new field in the state fails the game's
   test until you have said whether it holds a seat.
3. **AI**, `src/ai/<game>/player.ts`: how a hand is valued, and what a sensible
   player does with it. `knobs.ts` sets Easy, Medium and Hard. Then `npm run
   game-arena -- <key> hard easy easy easy 200`: Hard should win clearly more
   than its share.
4. **Table**, `src/ui/<game>/`. Most rule changes need nothing here.
   `useTrickTable` (`src/ui/kit/`) holds what every trick table does the same
   way. `use<Game>.ts` is the controller: a new kind of action needs a line
   there. CSS classes begin with the game's key.
5. **Words**: the log, the strip's line (`events.ts`) and the narration.
6. **Reference match**: name every decision a player can face in
   `referee.ts`, then `npx tsx scripts/reference-match.mts <key> 1000`. Run it
   again after any rule change.
7. **Check it**: `npm test`, `npm run lint`, then `npm run smoke -- origins
   look shell`.
8. **Show it on every build**: it starts behind a flag, `preview: true` on its
   line in `src/rooms/protocol.ts` and `scripts/smoke/games.mjs`.

**Another way to score** is usually a house rule, not a game: a choice at the
table that travels with the game (architecture.md, *House rules*). Try
`/spoons?rules=to:5`, which every new game has.

`npm test` plays a new game at random from every chair. It checks that the
game replays, that a view hides what it should, and that every AI only makes
legal moves (`src/testing/game.ts`).
