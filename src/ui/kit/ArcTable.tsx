// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The kit's arc of seats, for a table of four to six (kit.css, arc.css): the others across the top in the order play goes
 * round from you, each in a column that stacks everything about them; the trick a pile in the middle (arcPile.ts), each
 * card slid in from its player's side and laid where it covers no card played before it; then the action row and you.
 * Oh Sh*t sits at it at every size, and Knockout Whist at five and six. A game supplies what goes in each place.
 */
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { Card } from '../../engine/cards';
import { CardView } from '../CardView';
import { pileSpot, ROOM, trickKey } from './arcPile';
import { SeatName } from './Kit';
import type { TrickPlay } from './trickView';

export function ArcTable({ root, className, label, seats, middle, actions, actionsClass = '', waitingOnYou, you }: {
  root: Ref<HTMLElement>;
  className: string;
  label: string;
  /** How many are at the table, you among them. */
  seats: number;
  middle: ReactNode;
  actions: ReactNode;
  actionsClass?: string;
  waitingOnYou: boolean;
  you: ReactNode;
}) {
  return (
    <section ref={root} className={`table kit kit--5 kit--of-${seats} ${className}`} aria-label={label} style={{ '--others': seats - 1 } as CSSProperties}>
      <div className="kit5__middle">{middle}</div>
      <div className={`kit__actions ${actionsClass}`}>{actions}</div>
      <div className={`kit__seat kit5__you ${waitingOnYou ? 'eseat--active' : ''}`}>{you}</div>
    </section>
  );
}

/** Another seat's column: its name, its backs, the Dealer's puck tucked just under them, its strip of won tricks, and whatever else lies there. */
export function ArcColumn({ seat, seats, name, waiting, dealer, backs, strip, children }: {
  seat: number;
  seats: number;
  name: string;
  waiting: boolean;
  dealer: boolean;
  backs: ReactNode;
  strip: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={`kit5__col kit5__col--${seat} ${seat === 1 ? 'kit5__col--first' : seat === seats - 1 ? 'kit5__col--last' : ''} ${waiting ? 'eseat--active' : ''}`} style={{ '--at': seat - 1 } as CSSProperties}>
      <SeatName name={name} seat={seat} waiting={waiting} textClass="kit5__name" />
      {backs}
      {/* The puck's line is held in every column, so nothing moves when the deal passes. */}
      <div className="kit5__puckline">
        {dealer && (
          <span className="kit-puck kit5__puck" title="Dealer" aria-label="Dealer">
            D
          </span>
        )}
      </div>
      <div className="kit5__strip">{strip}</div>
      {children}
    </div>
  );
}

/** What the pile is laid out from: the game as it stands, and the finished trick still on show. */
export interface ArcTrickOf {
  seed: number;
  handIndex: number;
  /** Who is asked first in the trick being played. */
  leader: number;
  trick: readonly TrickPlay[];
  tricks: readonly { readonly leader: number; readonly plays: readonly TrickPlay[] }[];
}

/** The trick, a pile in the middle. A seat that has not played keeps its place for the flight. */
export function ArcTrick({ seats, game, shownTrick, hidden }: { seats: number; game: ArcTrickOf; shownTrick: { readonly leader: number; readonly plays: readonly TrickPlay[] } | null; hidden: ReadonlySet<Card> }) {
  const plays = shownTrick ? shownTrick.plays : game.trick;
  // Which trick the pile is laid out for: the one lingering, the one being played, or between tricks the last one, so its
  // sweep leaves from where its cards lay. It is led by whoever first played to it: someone asked may have passed.
  const last = game.tricks[game.tricks.length - 1];
  const now = shownTrick
    ? { leader: shownTrick.leader, index: game.tricks.length - 1 }
    : game.trick.length > 0 || !last
      ? { leader: game.trick[0]?.seat ?? game.leader, index: game.tricks.length }
      : { leader: last.leader, index: game.tricks.length - 1 };
  const key = trickKey(game.seed, game.handIndex, now.index);
  return (
    <div className="kit5__trick">
      {Array.from({ length: seats }, (_, seat) => {
        const card = plays.find((p) => p.seat === seat)?.card;
        const spot = pileSpot(seats, now.leader, seat, key);
        return (
          // Later plays lie on top, flight or no flight (the card must not slip under the one it lands on); the pile is
          // laid so that a later card never covers an earlier one's index.
          <div
            key={seat}
            data-anchor={`slot-${seat}`}
            style={
              {
                left: `calc(var(--card-w) * ${(spot.x - ROOM.left).toFixed(3)})`,
                top: `calc(var(--card-w) * ${(spot.y - ROOM.top).toFixed(3)})`,
                rotate: `${spot.r.toFixed(2)}deg`,
                zIndex: 1 + plays.findIndex((p) => p.seat === seat),
              } as CSSProperties
            }
            className="kit5__slot"
          >
            {card ? <CardView card={card} size="table" ghost={hidden.has(card)} /> : <div className="slot" />}
          </div>
        );
      })}
    </div>
  );
}
