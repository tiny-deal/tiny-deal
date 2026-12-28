// SPDX-License-Identifier: AGPL-3.0-or-later
import { rotateSchnapsen } from '../../engine/rotate';
import { schnapsenEvents } from '../events/schnapsen';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { schnapsenSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl, needsConfirm } from '../storage';
import { SchnapsenLog } from './SchnapsenLog';
import { SchnapsenTable } from './SchnapsenTable';
import { schnapsenPrimary, schnapsenStrip } from './narration';
import { COMPASS, SEAT_NAME, useSchnapsen } from './useSchnapsen';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';

export function SchnapsenApp({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Schnapsen');
  const c = useSchnapsen(shell.timing, net);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);
  const status = schnapsenPrimary(c.game, c.shownTrick, c.thinking, c.dealing, c.undealt);
  const strip = schnapsenStrip(c.game);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(schnapsenSpec, rotateSchnapsen, net.me, schnapsenEvents, c.game);
  const names = useShortNames([0, 1].map((s) => SEAT_NAME[s as 0 | 1]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="schnapsen"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={2} />, status: status.text, tone: status.tone }}
      log={<SchnapsenLog game={c.game} story={story} names={names} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
    >
      <SchnapsenTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
    </ShellFrame>
  );
}
