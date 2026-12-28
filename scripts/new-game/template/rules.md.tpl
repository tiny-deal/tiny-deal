# __Label__

> **TODO: the rules.** This stub describes what `npm run new-game` made: whist
> with spades always trump. Write the game's own rules here before changing
> the engine, name the source they were checked against, and mark every point
> where this app plays differently **[house rule]**. Delete this note when it
> is true: `npm run game-check -- __key__` looks for it.

## Players and the pack

__SEATS__ players. __PACK_WORDS__ In each suit the cards rank A K Q J 10
down, aces high.

## The deal

The whole pack is dealt one card at a time, __HAND__ cards each. The deal
passes to the left each hand.

## The play

The player to the Dealer's left leads to the first trick. Follow suit if you
can; if you cannot, play any card. Spades are trump: the highest spade wins
the trick, or, with none in it, the highest card of the suit led. The winner
leads to the next.

## Scoring

A point for each trick. The first to __GAME_TO__, counted at the end of a hand, wins;
a tie at the top is a shared win.
