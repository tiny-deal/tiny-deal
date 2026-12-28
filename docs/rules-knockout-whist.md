# Knockout Whist

The simplest trick game there is, and the one many people in Britain learn
first, often just as *Trumps*: follow suit if you can, take a trick or you are
out, and the last one in wins. No bids, no partners, no points. It is here to
teach what a trick is.

> Checked on 2026-12-24 against `pagat.com/whist/kowhist.html`, whose text the
> owner supplied. Where this app plays differently from its main rules, or
> picks among its variants, the point is marked **[house rule]**.

## Players and the pack

**[house rule]** Four, five or six players, the table's choice (`seats`; the
game itself takes two to seven). Four unless the table says otherwise. A standard
52-card pack; in each suit the cards rank A K Q J 10 9 8 7 6 5 4 3 2, aces
high.

## The hands: seven cards down to one

The first hand is seven cards each, and every hand after it is one card
shorter: 7, 6, 5, 4, 3, 2, 1. Seven hands at most.

## The deal

One card at a time, to the left, to everyone still in. The deal passes to the
left each hand, among the players still in only: anyone out is passed over, from
the hand that knocked them out. A player on a dog's life is still in, and deals
in their turn. The next player still in to the Dealer's left leads. (Games begun
before 2026-12-29 passed the deal to some who were out, and still replay so.)

## Trump

- **First hand:** the next card of the pack is turned face up, and its suit is
  trump.
- **Every hand after:** whoever took the most tricks in the last hand names
  trump, once they have seen their new cards. Any of the four suits; there is
  no playing without.
- **A tie** for the most tricks is cut for. The app draws one of those tied at
  random, and says who won the cut.

## The play

The player to the Dealer's left leads the first trick, any card. Follow suit if
you can; if you cannot, play any card, trump or not. The highest trump wins the
trick, or, with none in it, the highest card of the suit led. The winner leads
the next. Trump may be led at any time.

## Out

Take no trick in a hand and you are out. You are dealt no more cards, and watch
the rest. Several can go out in one hand. Out for good with only AIs left in, *Back to Table* ends the game there.

**[house rule]** Out at once is how the app plays unless the table says
otherwise, the simplest for a beginner. Pagat's main rules have the dog's life.

### The Dog's Life (a Table Rule, `dog`)

- **Off** (`off`): as above. Many play this way.
- **One card** (`card`): the first to take no trick is spared once. In the next
  hand they are dealt one card, and in each trick, when their turn comes, they
  either play it or *pass* and keep it for a later one. Asked to lead, they
  may pass too, and the next player leads. In the hand's last trick the card
  must be played. If it takes a trick they are back in, with a whole hand next
  time, and the player to their left leads the next trick. If not, they are
  out. Everyone who took nothing in that first hand gets one; after it, there
  are no more. In the one-card hand everybody has one card, so whoever is
  spared just before it plays it like anyone else, and it spares nobody.
- **Safe first hand** (`safe`): nobody goes out on the first hand. Whoever took
  nothing is dealt a whole hand again. From the second hand on, out is out.

## Winning

The last player in wins. The one-card hand has one trick, so it always settles
the game; it can be over sooner.

There are no points: the order of knockout is the score. The last one in is
1st, and everyone else is placed by the hand that put them out. Players one hand
puts out together share a place, behind everyone still in: two out while two
are left are both 3rd. The scoreboard says who is in, and crosses off who is out
with their place; the podium says which hand it was.

## Not played here

Pagat's other variants: the winner of a hand dealing and leading the next,
exchanging cards, no trump or cards ranked in reverse, a permanent highest
trump (2♦), the *rainbow*, the money version, and two, three or seven players.
Table rules (ADR 0010) are where any of these would come in.
