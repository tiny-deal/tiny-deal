// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Ocean’s Eleven log sheet: the score sheet, a hand a line, then the whole game, every card turned up
 * (events/EventLog.tsx).
 */
import { HANDS_TO_WIN, type OceansState } from '../../engine/oceans';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { SEAT_NAME, YOU } from './useOceans';

export function OceansLog({ game, story, names }: { game: OceansState; story: Story; names: readonly string[] }) {
  const them = (1 - YOU) as 0 | 1;
  return (
    <>
      <ScoreSheet
        caption={`Hands · to ${HANDS_TO_WIN}`}
        names={[SEAT_NAME[YOU], SEAT_NAME[them]]}
        hands={game.results.map((r) => [r.winner === YOU ? 1 : 0, r.winner === them ? 1 : 0])}
        live={game.phase !== 'over'}
      />
      <EventLog story={story} names={names} seats={2} />
    </>
  );
}
