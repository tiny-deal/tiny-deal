# Ninety-Nine

David Parlett's trick-taking game for three, invented in 1967. The hook is
that you **bid by discarding**: three of your twelve cards are set aside face
down, and which suits they are *is* your bid. Then you must win exactly that
many tricks — no more, no fewer.

The name is the most you can score in a single deal: nine tricks, plus thirty
for being the only player to make your bid, plus sixty for a revelation.

> Sourced from David Parlett's own description and the standard references,
> and checked against the canonical write-up at `pagat.com/exact/99.html` on
> 2026-10-16. Where this app plays differently, the point is marked
> **[house rule]**: the owner's rulings, the way the game is played in the
> owner's circle. They are all isolated in `src/engine/ninetyNine.ts`.

## The pack and the deal

Thirty-six cards: ace down to six in each suit, aces high. Three players,
twelve cards each, so the whole pack is dealt. The deal passes left.

## Bidding

Every player picks **three** cards from their twelve and sets them aside face
down. Those cards take no further part in the hand. The suits of the three
cards, added together, are the number of tricks you are contracting to win:

| Suit | Value |
|---|---|
| ♦ Diamonds | 0 |
| ♠ Spades | 1 |
| ♥ Hearts | 2 |
| ♣ Clubs | 3 |

So ♦♦♦ bids nothing, ♣♣♣ bids nine, and ♠♥♣ bids six. Every bid from 0 to 9
is reachable, and the cost of a bid is the three cards you give up to make it.

Bids are **secret**. You do not learn what anyone contracted for until the
hand is scored, unless they declare (below). Nine cards each remain, so there
are nine tricks and a bid of 9 means taking every one.

## Trump

- **First deal of a game: no trump.**
- **Every deal after that**, trump is set by how many players made their bid
  in the deal just finished:

| Made their bid | Trump |
|---|---|
| 0 | ♦ Diamonds |
| 1 | ♠ Spades |
| 2 | ♥ Hearts |
| 3 | ♣ Clubs |

The same ladder as the bid values, which is a nice piece of design: the suit
that was worth nothing to bid is the suit nobody managed.

A declaration (below) leaves trump as it is.

## Declaring and revealing

Before the first card is led, each player in turn beginning with the player
to the dealer's left may offer to raise the stakes on their own bid:

- **Declare** — turn your three bid cards face up, so everyone knows your
  contract. Worth **30**: to you if you make your bid, to *each* opponent if
  you do not.
- **Reveal** — as declaring, and you also play with your whole hand face up.
  Worth **60**, awarded the same way.

Only one offer stands. A revelation beats a declaration from any seat, and
between equal offers the player nearest the dealer's left stands.

**[house rule]** Everyone answers at once: declare, reveal or pass, without
hearing anyone else's answer. Then the precedence above decides, and everyone
hears all three answers. It is one decision per player per deal, so nobody
gets to raise after being overcalled, as Parlett's formal procedure allows.

A premium bid leaves trump alone, as in the standard rules (the owner,
2026-10-21: a premium bid changing trump was too confusing for a beginner).
Until then the app's house rule let the player whose offer stood name the
trump suit, a variation Parlett describes. It is back as a table rule, below.
Games recorded before the change replay under it.

### Table rules: Premium Bids

A table chooses at seating ([ADR 0010](decisions/0010-the-table-chooses-its-rules.md)):

- **On** (the usual): as above.
- **Off**: nobody declares or reveals. The bids are sealed and play begins.
- **Call Trump**: everyone who declares or reveals names a trump suit with
  their answer. The offer that stands sets trump for the deal; the others'
  suits come to nothing. If everyone passes, the deal's trump stands. The next
  deal's trump follows how many made their bid, as always.

## Play

The player to the dealer's left leads. Follow suit if you can; otherwise play
anything. There is no obligation to trump. The highest trump wins the trick,
or the highest card of the suit led if no trump was played. The winner leads
to the next.

## Scoring

Each deal, every player scores:

- **1 point per trick won**, whatever they bid.
- **A bonus if their tricks equal their bid exactly**, and how big it is
  depends on how many players managed it:

| Players who made their bid | Bonus each |
|---|---|
| 1 | 30 |
| 2 | 20 |
| 3 | 10 |

- **The declaration premium**, if there was one: 30 for a declaration or 60
  for a revelation, to the declarer if they made their bid, or to each of the
  other two players if they did not.

Missing your bid is not punished directly. You simply keep the tricks you won
and forgo the bonus — which is why bidding low and missing low is a slow way
to lose rather than a fast one.

The maximum is ninety-nine: nine tricks won (9), as the only player to make a
bid of nine (30), having revealed (60).

## Winning

First player to **100** or more, once a deal is complete, wins. **[house rule]**
A match is that one game: no bonus for reaching the target, and no rubber of
several games (a table is free to keep its own). The app keeps things moving
with short single-game matches. Parlett's older form, a fixed number of deals,
is not used either: a game that can end on any deal keeps the last few bids
interesting.

**[house rule]** When a deal ends, every player's bid cards are turned face
up before the next shuffle, whether or not they made their bid. (In the
standard rules only a player claiming success has to show them.)
