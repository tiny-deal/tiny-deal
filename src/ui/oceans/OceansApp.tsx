// SPDX-License-Identifier: AGPL-3.0-or-later
import { useMemo } from 'react';
import { bothOwe, mayConcede, type Seat } from '../../engine/oceans';
import { rotateOceans } from '../../engine/rotate';
import { oceansEvents } from '../events/oceans';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { oceansSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl } from '../storage';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';
import { STAGE, stageParam, useStageStep } from '../stage';
import { StagedPeople } from '../StagedPeople';
import { OceansLog } from './OceansLog';
import { OceansTable } from './OceansTable';
import { oceansPrimary, oceansStrip } from './narration';
import { oceansReplay, oceansScene, type OceansScene } from './stage';
import { COMPASS, SEAT_NAME, useOceans, type OceansController } from './useOceans';

/** The table being played; or, at a `?stage=` address on a pre-release or local build, a constructed scene (stage.ts). */
export function OceansApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <OceansReplay net={net} />;
  return <OceansSceneApp net={net} />;
}

/** The reference match at the step after the address's `#` (docs/plans/21-reference-matches.md). */
function OceansReplay({ net }: { net: RoomSeatContext }) {
  const step = useStageStep();
  const scene = useMemo(() => oceansReplay(step, stageParam('names') === 'long'), [step]);
  return <OceansStaged key={step} net={net} scene={scene} />;
}

function OceansSceneApp({ net }: { net: RoomSeatContext }) {
  const scene = useMemo(() => (STAGE ? oceansScene(STAGE) : null), []);
  return scene ? <OceansStaged net={net} scene={scene} /> : <OceansLive net={net} />;
}

function OceansLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Ocean’s Eleven');
  const c = useOceans(shell.timing, net);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);
  const status = oceansPrimary(c.game, c.thinking, c.dealing, c.undealt);
  const strip = oceansStrip(c.game);
  const story = useStory(oceansSpec, rotateOceans, net.me, oceansEvents, c.game);
  const names = useShortNames([0, 1].map((s) => SEAT_NAME[s as Seat]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="oceans-eleven"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={2} />, status: status.text, tone: status.tone }}
      log={<OceansLog game={c.game} story={story} names={names} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
    >
      <OceansTable c={c} />
    </ShellFrame>
  );
}

const nothing = () => {};

/** A scene on the real table, strip, log and sheets: nothing moves, no AI plays, no tap does anything, nothing is recorded. */
function OceansStaged({ net, scene }: { net: RoomSeatContext; scene: OceansScene }) {
  const shell = useShell('Ocean’s Eleven');
  nameSeats(SEAT_NAME, COMPASS, net);
  for (const [seat, name] of Object.entries(scene.names ?? {})) SEAT_NAME[Number(seat) as Seat] = name;
  const { game, yourTurn, toDeal } = scene;
  const c = useMemo<OceansController>(
    () => ({
      game,
      held: null,
      thinking: false,
      dealing: false,
      settled: true,
      yourTurn,
      canConcede: yourTurn && mayConcede(game),
      canFlip: bothOwe(game.phase) && !game.ready[0],
      readyShown: game.ready,
      event: null,
      toDeal,
      undealt: false,
      dealCard: nothing,
      concede: nothing,
      flip: nothing,
    }),
    [game, toDeal, yourTurn],
  );
  const status = oceansPrimary(game, false, false, false);
  const strip = oceansStrip(game);
  const story = useStory(oceansSpec, rotateOceans, 0, oceansEvents, game);
  const names = useShortNames([0, 1].map((s) => SEAT_NAME[s as Seat]));
  const line2 = useLineTwo(story, 0, false);
  return (
    <ShellFrame
      game="oceans-eleven"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={2} />, status: status.text, tone: status.tone }}
      log={<OceansLog game={game} story={story} names={names} />}
      deal={{ what: 'game', seed: game.seed, link: dealUrl(game.seed) }}
    >
      <StagedPeople people={scene.people}>
        <OceansTable c={c} />
      </StagedPeople>
    </ShellFrame>
  );
}
