/** __Label__'s log sheet: the score sheet, then the whole game, hand by hand, and how it scores. */
import { SEAT_COUNT, SEATS, type __Name__State } from '../../engine/__name__';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { SEAT_NAME } from './use__Name__';

export function __Name__Log({ game, story, names }: { game: __Name__State; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet
        caption={`Score · to ${game.rules.to}`}
        names={SEATS.map((s) => SEAT_NAME[s])}
        hands={game.results.map((r) => SEATS.map((s) => r.seats[s].points))}
        live={game.phase !== 'over'}
      />
      <EventLog story={story} names={names} seats={SEAT_COUNT} after={<p className="hint">A point for every trick. The first to {game.rules.to}, counted at a hand’s end, wins.</p>} />
    </>
  );
}
