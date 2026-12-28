# Euchre — house rules

The variant the engine implements. If the engine and this document disagree,
the document wins and the engine has a bug.

## Setup

- Four players in two partnerships: seats 0 and 2 (you and your partner)
  against seats 1 and 3. Play proceeds clockwise 0 → 1 → 2 → 3.
- 24-card deck: 9, 10, J, Q, K, A in each suit.
- The dealer deals five cards to each player. The remaining four form the
  **kitty**; its top card is turned face up (the **upcard**).
- The deal rotates clockwise each hand.

## Trump and the bowers

- The jack of the trump suit is the **right bower**, the highest trump.
- The jack of the other suit of the same colour is the **left bower**, the
  second-highest trump. It counts as a trump for every purpose, including
  following suit; it is *not* a member of its printed suit for the hand.
- Trump ranks: right, left, A, K, Q, 10, 9. Off-suits rank A K Q J 10 9.

## Bidding

**Round one**, starting left of the dealer: each player may **order up** the
upcard's suit as trump, or **pass**. If the dealer bids, it is called
*picking up*. When the upcard is ordered up or picked up, the dealer adds it
to their hand and discards one card face down.

**Round two**, if all four passed: the upcard is turned down and, starting
left of the dealer again, each player may **name** any suit other than the
upcard's suit, or pass. **Stick the dealer**: the dealer may not pass in
round two.

The player who names trump is the **maker**; their side must take at least
three of the five tricks.

**Calling a loner** (going alone): the maker may call a loner when bidding. Their partner's
cards are set aside and the hand is played three-handed.

**The lay-down loner** **[house rule]**: as play is about to begin (after
the Dealer's discard, when there is one), a loner its caller could *prove*
takes all five tricks is laid down instead of played. Every hand goes down
face up and the caller's side scores 4.

The proof uses only what the caller can see:
- their own five cards, trump, and where they sit in the first trick;
- the cards they know are out of play: a turned-down upcard, the upcard left
  in the kitty when the Dealer sits out, and their own discard as Dealer.

Every other card counts as unseen. The opponents are assumed to hold the
worst of the unseen cards for the caller, and to play them as badly for the
caller as the rules allow. So a lay-down is never luck. A hand that only
*happens* to sweep is played out as usual. About one deal in a hundred
gives some seat one, most often the Dealer, who has the upcard and a
discard. The auction reaches about a third of those, since an earlier seat
often bids first. Every AI level calls any lay-down it
can prove.

## Play

- The player left of the dealer leads the first trick (if that player is
  sitting out, the next player clockwise leads).
- Players must follow the suit led if able (remembering the left bower is a
  trump). Otherwise any card may be played.
- The highest trump wins the trick, else the highest card of the suit led.
  The winner leads the next trick.

## Scoring

| Result | Points |
|---|---|
| Makers take 3 or 4 tricks | 1 |
| Makers take all 5 | 2 |
| A loner takes 3 or 4 | 1 |
| A loner takes all 5 | 4 |
| Makers take fewer than 3 (**euchred**) | 2 to the defenders |

First side to **10** points wins the game.

## Not played

No farmer's hand, no defending alone, no Canadian loner, no redeals.
