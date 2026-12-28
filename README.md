# tiny-deal

Small trick-taking card games for phone and desktop, played against AIs or at
a table with friends: German Whist, Euchre, Ninety-Nine, Hearts, Oh Sh\*t,
Knockout Whist, Spades and more. Free, no ads, nothing to sign up for. Play it at
[tiny-deal.net](https://tiny-deal.net).

The whole app is a static site. The games, their rules and their AIs run in
your browser. Only a shared table needs a server, and a small one:
it keeps a list of moves and knows no rules.

```sh
npm install
npm run dev        # http://localhost:5173, every game, solo
npm run rooms      # the shared-table server, on your own machine, in memory
VITE_ROOMS_URL=http://localhost:8787 npm run dev    # the app, using it
npm test
npm run build      # the static site, in dist/
```

## Take it

You may play it, read it, change it, host it, share it and charge for it. If
you give other people a version, including by putting it on a website, give
them that version's source under the same licence, and tell them where it is.
[COPYING.md](COPYING.md) has the terms.

Build your site with `VITE_SOURCE_URL=https://…` set to the address of **your**
source. The page, every script and About then say where it is.

Please give your version its own name, so that people know which table they
are sitting at.

## Make something of it

New games, other ways to score, a different look: this was built to be added
to. `npm run new-game -- mygame "My Game" --seats 4` makes a game that already
plays. [docs/new-game.md](docs/new-game.md) goes on from there, and
[AGENTS.md](AGENTS.md) is for you or your coding agent.

This repository is a copy, refreshed when tiny-deal.net has a new release. The
work happens elsewhere, so code proposals aren't open yet. Ideas are welcome:
in the app, open the gear, then *Send feedback*.

## How it was made

One person decided what it should be. AI wrote most of the code, mainly
Claude. The licence covers whatever rights there are in the result.
