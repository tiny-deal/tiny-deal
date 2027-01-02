# Oh Sh\*t

The exact-bidding game: everyone bids how many tricks they will take, and
only an exact bid scores. Known as Oh Hell! in most books, and as Blob,
Blackout, Up and Down the River and Contract Whist elsewhere. **Oh Sh\*t** is
the name the owner's friends taught it under, and tiny-deal keeps their name
and their rules.

> The structure is the standard game, checked against `pagat.com/exact/ohhell.html`
> on 2026-10-18. Where this app plays differently, or picks one of the
> many variants, the point is marked **[house rule]**: the owner's rulings
> (2026-10-18), the way the game is played in the owner's circle. *"Because
> this app is prioritizing my own social circle first, we are keeping the
> name Oh Sh\*t and standardizing tiny deal to use our local house rules and
> scoring system by default."*

## Players and the pack

**[house rule]** Four, five or six players, as the table chooses (*Table
rules*, below); five unless it says otherwise. A standard 52-card pack; in each suit the cards rank
A K Q J 10 9 8 7 6 5 4 3 2, aces high.

## The hands: from three cards up

**[house rule]** The first hand is three cards each, then one more each hand
until the pack can deal no more evenly (the owner, 2027-01-01):

| Players | Hands | How many |
|---|---|---|
| 4 | 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13 | eleven |
| 5 | 3, 4, 5, 6, 7, 8, 9, 10 | eight |
| 6 | 3, 4, 5, 6, 7, 8 | six |

The sequence is one function in the engine (`handSizes`), and version 2 of the
game's rules. Version 1 went from one card up to ten, or eight with six
playing (2026-10-24), and a game begun by it is finished by it. Before that it
was ten down to one and back up, nineteen hands (2026-10-18): *"too long"*.

## The deal and trump

The deal passes to the left each hand. The Dealer deals the hand's cards one
at a time. **[house rule]** Trump is *"the first card on top of the deck
after the hands are dealt out"*: it is turned face up on the rest of the
pack, and its suit is trump for the hand. Five hands of ten (fifty cards) and six of eight (forty-eight) still
leave a card to turn. Four hands of thirteen are the whole pack: nothing is
left to turn, so **the last hand with four playing has no trump**, and the
highest card of the suit led wins every trick.

## Bidding

**[house rule]** The player to the Dealer's left bids first, out loud, then
each player in turn, the Dealer last. A bid is a number of tricks from zero to
the hand's size. Everyone bids; there is no pass, but zero is a bid.

Everything goes clockwise, to the left (the owner, 2026-10-18: *"Everything
(bidding, leading) goes clockwise like normal"*): the deal, the bidding and
the play.

**[house rule] Screw the Dealer** (stick the Dealer): the Dealer may not bid
the number that would make the bids add up to the hand's size, so every hand
is over-bid or under-bid and someone will miss. The Dealer always has a legal
bid. Bids are open and final once made.

## Play

**[house rule]** The player to the Dealer's left leads the first trick.
Players must follow suit if they can; a player who cannot may play any card,
trump or not. The highest trump wins the trick, or if none was played, the
highest card of the suit led. The winner leads the next trick.

## Scoring

**[house rule]** Make your bid exactly and you score **10 plus your bid**:
10 for a made zero, 11 for one, 12 for two, and so on. Miss it, over or under,
and you score nothing.

The score sheet is plain (the owner, 2026-10-24): each hand's bids, with the
running total beside each, a made bid a little brighter than a missed one.
(The paper sheet's 1 written before a made bid and its struck-through misses,
built first, were *"too cute"*.)

## Winning

The highest total after the last hand wins. **[house rule]** A tie for
the highest is a shared win (the owner, 2026-10-18), as in Hearts; Pagat's
variant of playing on with extra hands is not played.

## Table rules

Chosen at the table, before the deal (ADR 0010):

- **Seats**: 4, **5** or 6 (ADR 0014). Never fewer than the people sitting.
- **Scoring** (`scoring`): **Standard**, or Alternate.

### Scoring: Standard or Alternate

**Standard** is the scoring above, this app's own and the default.

**Alternate** is Matt Glassman's, and the menu credits him (in the log and the code it
is `glassman`). It comes from the posted draft of his book on the game,
which he calls Oh Hell (the owner, 2027-01-01; he also writes about it in
[On the properties of great card games](https://fivepoints.mattglassman.net/p/on-the-properties-of-great-card-games)):

- Every trick taken scores **1**, whether or not the bid is made.
- A made bid of one or more scores **10** more.
- A made zero scores **5 plus the cards dealt each** that hand: 8 in the first
  hand, 15 in a hand of ten.

So in a hand of eight, a made four scores 14, a bid of one that took two scores
2, a zero that took one scores 1, and a made zero scores 13. (One of the draft's
examples gives 2 points to a bid of two that took one; its rule says 1, and the
rule is what is played.)

Two things change at the table. A zero is worth less than the Standard 10 in
hands of three and four cards, the same in the hand of five, and more after it.
And a missed bid still has something to play for: every trick left is a point,
and the AIs go on taking them.

The draft counts a zero by the *round*, in a game whose first hand is one
card, so its round's number and its cards dealt are the same. Here the first
hand is three cards, and it is the cards dealt that count.

## Not played here

Simultaneous bidding, no-trump hands by choice, a fixed trump suit (Brad Wilson's version
has spades always trump), the one-card hand held to the forehead, jokers,
any other scoring system, and three players or seven. Table rules are where any
of these would come back.
