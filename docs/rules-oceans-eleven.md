# Ocean’s Eleven — house rules

The variant the engine implements (`src/engine/oceans.ts`, hands compared by
`src/engine/poker.ts`). If the engine and this document disagree, the
document wins and the engine has a bug. The game is Eliott Adkins’, as
written up on Pagat (*Invented Games → Ocean’s Eleven*); house rules and
clarifications are marked **(house)**.

## Setup

- Two players, each with their own shuffled 52-card pack, face down: their
  **deck**. Nobody deals to anybody; each player only ever turns up their
  own cards.
- **Twos are wild.** Every other card ranks as in poker, ace high (and low
  in A-2-3-4-5).
- The object is to win **six hands** (the best of eleven).

## A hand

1. Both players turn up the top card of their deck. Each player’s face-up
   cards are their **row**.
2. The rows are compared as poker hands (below). The player who is
   **behind** chooses:
   - **Draw**: turn up their next card onto their row, and compare again; or
   - **Fold**: the other player wins the hand.
3. If the rows are **equal**, both players turn up a card, and compare again.
   This is not a choice.
4. The hand is over when someone folds. Every card in both rows is
   discarded, face up, and never comes back. The winner scores a hand.

The write-up calls them *deal* and *concede*; the table says Draw and Fold
(the engine's actions keep the write-up's names).

A player who is behind (or tied) and has no cards left must fold. Once a
player has won five hands, the other may not fold: they draw until they
are ahead, or out of cards.

When one player is out of cards, the other wins each following hand by
turning up a single card, as long as their deck lasts. If both are out, the
player who has won more hands wins the game; equal is a **draw**.

**(house)** Whenever both players owe a card (the first cards of every hand,
and every tie), the cards turn up only once **both have tapped Flip**: each
says they are ready, in either order. An AI says so after a beat. Nobody
deals to anybody in this game, so there is no Dealer's tap, not even for a
room's first hand: the game starts, and each hand after it, when both are ready.

**(house)** When a deck runs out, nobody has a choice left, so every hand
still to play is decided at once: the other deck turns up one card for each,
straight onto its owner's stack of hands won, until the game is won or that
deck runs out too.

## Comparing rows

Each row makes its **best five-card poker hand**: straight flush, four of a
kind, full house, flush, straight, three of a kind, two pair, a pair, high
card. A royal flush is the highest straight flush.

- **Fewer than five cards**: the missing cards count as worthless blanks,
  lower than any card, with no suit. So 5-5 is the lowest pair of fives,
  beaten by 5-5-3; and A-K-Q-J is only ace high, beaten by any pair.
  Straights and flushes need five real cards.
- **Wild twos** stand for any card, and rank exactly as the card they stand
  for. A row may not hold two identical cards, so there is no five of a
  kind, and a flush holds at most one ace.
- **More than five cards**, and the best hands equal: the cards left over
  make a second poker hand, which breaks the tie, and so on. A second hand
  beats no cards at all.

**(house)** Two clarifications the write-up leaves open:

- The first five are chosen to make the best hand; among equally good
  choices the engine keeps the wild cards back for the next hand, using a
  natural card where one does as well.
- *No identical cards* is held within each five-card hand. A wild card in a
  tie-breaking hand may stand for a card that is already in the row’s first
  hand. (This only ever matters on a tie of the first hands with wild cards
  left over, which is very rare.)

## Variants

*No wild cards* is a house rule (`wild: none`; architecture.md, *House rules*).
The others aren't built.

- **No wild cards**: Twos are natural. Nick Wedd finds it more interesting:
  fewer clear-cut decisions.
- **Jokers wild**: a 54-card pack each, the two Jokers wild, twos natural.
- **Three or more players**: the weakest row deals or concedes. The author
  thinks it is a two-player game.

Either of the first two would be a table option (a rules toggle) if the
owner wants it.
