// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Hearts log sheet: the score sheet, then the whole game, hand by hand
 * (events/EventLog.tsx), and how Hearts scores here.
 */
import type { HeartsState } from '../../engine/hearts';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { SEAT_NAME, SEATS } from './useHearts';

export function HeartsLog({ game, story, names }: { game: HeartsState; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet
        caption={`Score · to ${game.rules.to} · lowest wins`}
        names={SEATS.map((s) => SEAT_NAME[s])}
        hands={game.results.map((r) => SEATS.map((s) => r.seats[s]!.points))}
        live={game.phase !== 'over'}
      />
      <EventLog
        story={story}
        names={names}
        seats={4}
        after={
          <p className="hint">
            Every heart costs 1 and the Q♠ costs 13{game.rules.jack ? ', but the J♦ pays 10 back' : ''}. Lowest score wins. Take all thirteen hearts and the
            queen and you have shot the moon: 26 to everyone else{game.rules.jack ? ', with the jack still scored on its own' : ''}.
          </p>
        }
      />
    </>
  );
}
