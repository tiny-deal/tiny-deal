# Schnapsen (Sixty-Six) — house rules

The variant the engine implements. If the engine and this document disagree,
the document wins and the engine has a bug.

## Setup

- Two players. 20-card deck: A, 10, K, Q, J in each suit (no 9s or lower).
- Five cards each. The next card is turned face up as the **trump card**;
  the rest of the deck sits face down as the **talon**, the trump card
  tucked beneath it so it is the last card drawn.
- The non-dealer leads the first trick. The deal alternates each hand.

## Card values and rank

Within a suit, A beats 10 beats K beats Q beats J. Card points, which is
what a trick is worth and what 66 is counted in: A = 11, 10 = 10, K = 4,
Q = 3, J = 2 (120 in the pack).

## The open phase

While the talon (plus the trump card) still has cards left to draw, there is
**no obligation to follow suit or to trump** — play whatever you like. After
each trick, its winner draws the top card of the talon, then the loser draws
the next one; once the talon itself is empty, the one remaining draw is the
trump card, still going to whoever is due it. The winner of a trick leads
the next one.

Three things are only legal when leading, and only in the open phase:

- **A marriage**: holding the king and queen of a suit, lead one of the two
  and declare the marriage for 20 points (40 if it is the trump suit),
  scored immediately. Each suit's marriage can only be declared once a
  hand.
- **The trump exchange**: holding the jack of the trump suit, swap it for
  the exposed trump card.
- **Closing the talon**: stop all further drawing, from both sides, for the
  rest of the hand. Whoever closes is betting they can reach 66 before their
  opponent does with the cards already dealt.

## The endgame

Once nothing is left to draw — the talon and the trump card are both gone,
or a player has closed it — the normal trick-taking obligation applies:
follow suit if you can, and beat the card led if you're able to; failing
that, play trump if you have any; failing that, play anything.

## Winning a hand

The instant either player's running total (trick points plus marriages)
reaches 66, the hand ends there and they win it — announcing the claim is
not modelled; it happens the moment it is true. If a hand plays out to its
last trick without either side reaching 66, that trick is worth 10 extra
points, which decides it (with marriages folded in already, this is
overwhelmingly likely to be the everyday shape of a close hand's ending).

A closer who does not reach 66 before their opponent does — or before their
own cards run out — always loses the hand, whatever the raw point count
says: closing is a bet on getting there, not on the score.

## Scoring

Whoever wins a hand scores match ("game") points, checked against the
**loser's** total (or, when a close failed, the **closer's** total instead
— the punishment for a bad close):

| Loser's (or failed closer's) points | Game points |
|---|---|
| 0 | 3 |
| 1–32 | 2 |
| 33 or more | 1 |

First to **7** game points wins the match.

## Not played

No bidding, no partnerships. Two simplifications, made on purpose for this
first pass and named here rather than left silent:

- **66 is claimed automatically** the instant a hand's total reaches it,
  rather than being a bluffable announcement a player can get wrong.
- **Closing the talon has no minimum-strength precondition** — real tables
  sometimes require holding a marriage or a trump run before you may close;
  here, closing is legal any time it is your lead and the talon is not
  spent.
