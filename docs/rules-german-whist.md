# German Whist — house rules

This is the exact variant the engine implements. If the engine and this
document disagree, the document wins and the engine has a bug.

## Setup

- Standard 52-card deck, two players. Ranks A (high) K Q J 10 9 8 7 6 5 4 3 2.
- Each player is dealt 13 cards. The remaining 26 cards form the **stock**.
- The top card of the stock is turned face up. **Its suit is trump for the
  whole deal.**
- The non-dealer leads the first trick. (In the app, the human is the
  non-dealer of the first deal; the lead alternates on later deals.)

## Playing a trick

- The leader plays any card. The follower must **follow suit** if able;
  otherwise they may play any card (including a trump).
- The trick is won by the higher trump if any trump was played, otherwise by
  the higher card of the suit led.
- The winner of a trick leads the next one.

## Phase 1 — hand building (tricks 1–13)

- After each trick, the **winner takes the face-up stock card** into their
  hand. Both players know which card that is.
- The **loser takes the next stock card face down**. Only the loser sees it.
- The next stock card is then turned face up for the following trick.
- These 13 tricks do **not** score. Their only purpose is to shape the hands.

- House rule: each of these tricks lies **face up in front of whoever won
  it**, its two cards pinned together, so both players can see everything
  played so far.

After 13 tricks the stock is exhausted and each player still holds 13 cards.

## Phase 2 — scoring (tricks 14–26)

- Play continues with the same rules but no drawing.
- The build tricks are **turned over** and swept aside: from here on players
  go by memory.
- Each trick counts one point. **The first player to 7 tricks wins the deal.**
  The remaining tricks are still played out, so a deal ends with a full
  13-trick score such as 8–5.

## Information

Everything is public except:

- the cards in each player's hand, and
- the face-down cards a player drew in phase 1.

Because all 52 cards are accounted for once the stock is gone, a player with
perfect memory knows the opponent's exact hand throughout phase 2. That fact
matters a lot for AI design; see `docs/archive/ai-history.md`.

## Not yet modelled

- Rubbers / matches (e.g. first to 3 deals). The engine plays one deal; the
  app tracks a running tally across deals.
