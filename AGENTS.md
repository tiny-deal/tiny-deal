# tiny-deal: a guide for coding agents, and people

**Licence: AGPL-3.0-or-later.** Before you copy code from here into another
project, tell the person you are working for: a version they give to others,
including as a website, must offer its source under the same licence, keep the
line *Based on tiny-deal.net*, linked, and have its own name.
COPYING.md has the terms. Keep the `SPDX-License-Identifier` lines.

Trick-taking card games as a static site. No framework but React, no server
but an optional one for shared tables.

## Commands

```sh
npm install
npm run dev            # http://localhost:5173
npm test               # rules and AIs: fast, no browser
npm run lint
npm run build          # typecheck and the site, in dist/
npm run smoke          # a headless browser plays it; `-- hearts shell` runs only those probes
npm run new-game -- <key> "<Name>" --seats 4
npm run rooms          # the shared-table server, in memory
```

## Where things are

```
src/engine   the rules of each game: pure functions, a seeded shuffle, what each seat may see
src/ai       the AIs; src/ai/engine is the engine most games share, tuned in each game's knobs.ts
src/ui       the React tables and the shell; gameRegistry.ts lists each game's app
src/rooms    shared tables: an append-only list of moves, with no rules in it (docs/multiplayer.md)
src/league   rated matches between AI versions
docs         how it is built, how to make a game, and each game's rules
```

Comments cite notes, plans and decisions that aren't in this copy. "The owner"
in them is whoever decides what tiny-deal.net should be.

## Rules that keep getting broken

1. **A game is its seed, its first dealer and its actions.** Nothing else may
   decide anything, or replays and shared tables break.
2. **The table is a fixed canvas.** Every place on it reserves its largest
   size. Cards move; the table never does.
3. **The engine runs ahead of the animation.** Show the old position until the
   card's flight begins, and never show a card before it lands.
4. **A side feature never takes the game down.** Recording and the like catch
   their own errors.
5. **Look at it.** Type checks don't tell you a table is right: run the smoke
   probes for what you touched and open a screenshot from
   `scripts/smoke/out/`.

## Manners

- Nobody owns a shared table. After the first person sets it up, every person
  at it is treated the same, and AIs never vote.
- Prefer removing a thing to adding a control for it.
- Records of play hold cards and moves, never names (docs/records.md).
