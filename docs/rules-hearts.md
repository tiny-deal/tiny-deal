# Hearts

The classic four-player **avoidance** game: every other game here is about
winning tricks, and this one is about not winning the wrong ones. You want the
*lowest* score, and almost every card you take is worth nothing at all — until
it isn't.

Hearts is played everywhere with slightly different scoring, so the variant
below is the one this table plays. The two the owner asked for are marked
**[house rule]**, and both live behind named constants in
`src/engine/hearts.ts`.

## The pack and the deal

A full pack of fifty-two, aces high. Four players, thirteen cards each, so the
whole pack is dealt and there are thirteen tricks. There is **no trump**. The
deal passes left.

## The pass

Before play, every player chooses **three** cards and passes them face down,
all four passes happening at once: you pick your three before you see what is
coming to you. The direction rotates with the deal:

| Hand | Pass |
|---|---|
| 1 | left |
| 2 | right |
| 3 | across |
| 4 | none — play the hand you were dealt |
| 5 | left again, and so on |

The hold on every fourth hand is what keeps the pass from being a solved
problem: you cannot count on getting rid of anything.

## Play

- The player holding the **2♣** leads it. Not a choice — the hand always opens
  with that exact card, which is why nobody is ever on lead by luck.
- Follow suit if you can. If you cannot, play anything, subject to the two
  restrictions below.
- The highest card of the suit led wins the trick, and that player leads to
  the next one.

### The first trick takes no points

You may not *discard* a heart or the Q♠ on the very first trick. If your hand
is nothing but hearts and the queen you are excused, but that is the only way
a point reaches the first trick.

### Hearts must be broken

You may not **lead** a heart until hearts have been "broken" — until a heart
has been discarded on some earlier trick. The Q♠ does not break hearts. If
hearts are unbroken and hearts are all you hold, you may lead one.

## Scoring

Each card taken in a trick is worth:

| Card | Points |
|---|---|
| Each ♥ | **1** (thirteen in all) |
| Q♠ | **13** |
| J♦ | **−10** &nbsp;**[house rule]** |

So a hand holds twenty-six penalty points and one ten-point prize. Low score
wins, and a hand where nothing goes wrong scores you nothing.

The J♦ is the "Omnibus" variant, and it is the card that makes the game
interesting to play against a computer: it is the one card everybody actively
*wants*, so the endgame is not purely defensive.

### Shooting the moon

Take **all thirteen hearts and the Q♠** in one hand and you have shot the
moon. Instead of twenty-six, you score **nothing** and each of the other three
players takes **26**.

The J♦ is scored separately and normally, whoever took it. **[house rule]** —
some tables require the jack too, or give it to the shooter regardless. Here
the moon is exactly the twenty-six penalty points, and the jack is just a
card: if you shoot the moon and someone else took the jack, they are ten
points better off than the other two.

A table can turn the J♦'s 10 off, and then it is a plain diamond: a house rule
(`jack: off`; architecture.md, *House rules*).

## The end of the game

The game is played **to 50** **[house rule]**: it ends when a hand finishes
with anyone on 50 or more, and whoever has the lowest total then wins. A table
may play to 27, 100, 150 or 200 instead (`to`; with the J♦ on, 200 is a long
evening). The
passes keep turning, left, right, across, hold, for as long as it lasts.

The owner (2026-10-03): *"we are now going to play hearts to 50, not 4
rounds."* The usual race to 100 ran much longer than every other game here.
Before this it was four hands whatever the score (tried and dropped the same
day), and before that ten hands or 100.

Ties are shared — with a −10 card in the pack, exact ties are common enough to
be worth saying out loud rather than breaking arbitrarily.
