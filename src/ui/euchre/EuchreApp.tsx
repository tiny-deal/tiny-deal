// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState } from 'react';
import { euchreView, legalCards } from '../../engine/euchre';
import { cueOf } from '../teach/cue';
import { EUCHRE_CUES } from '../teach/euchre';
import { rotateEuchre } from '../../engine/rotate';
import { euchreEvents } from '../events/euchre';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { euchreSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl, needsConfirm } from '../storage';
import { EuchreLog } from './EuchreLog';
import { EuchreTable } from './EuchreTable';
import { euchrePrimary, euchreStrip } from './narration';
import { COMPASS, SEAT_NAME, useEuchre } from './useEuchre';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';
import { STAGE, stageParam, stagedTeach, useStageStep } from '../stage';
import { StagedPeople } from '../StagedPeople';
import { euchreReplay, type EuchreScene } from './stage';
import type { EuchreController } from './useEuchre';

/** The table being played; or, at `?stage=replay` on a pre-release or local build, the reference match (stage.ts). */
export function EuchreApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <EuchreReplay net={net} />;
  return <EuchreLive net={net} />;
}

function EuchreLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Euchre');
  const c = useEuchre(shell.timing, net, shell.prefs.labOpponents);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);
  const status = euchrePrimary(c.game, c.shownTrick, c.thinking, c.dealing, c.undealt);
  // The upcard is not news until it turns, after the deal.
  const strip = euchreStrip(c.game);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(euchreSpec, rotateEuchre, net.me, euchreEvents, c.game);
  const names = useShortNames([0, 1, 2, 3].map((s) => SEAT_NAME[s as 0 | 1 | 2 | 3]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="euchre"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={4} />, status: status.text, tone: status.tone }}
      log={<EuchreLog game={c.game} story={story} names={names} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
      cue={cueOf(EUCHRE_CUES, { view: euchreView(c.game, 0), yourTurn: c.yourTurn && !c.shownTrick }, shell.prefs.teach)}
    >
      <EuchreTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
    </ShellFrame>
  );
}

/** The reference match at the step after the address's `#` (docs/plans/21-reference-matches.md). */
function EuchreReplay({ net }: { net: RoomSeatContext }) {
  const step = useStageStep();
  const scene = useMemo(() => euchreReplay(step, stageParam('names') === 'long'), [step]);
  return <EuchreStaged key={step} net={net} scene={scene} />;
}

const nothing = () => {};

/** A frozen point of a game on the real table, strip, log and sheets: no AI plays, no tap plays, nothing is recorded. */
function EuchreStaged({ net, scene }: { net: RoomSeatContext; scene: EuchreScene }) {
  const shell = useShell('Euchre');
  nameSeats(SEAT_NAME, COMPASS, net);
  for (const [seat, name] of Object.entries(scene.names ?? {})) SEAT_NAME[Number(seat) as keyof typeof SEAT_NAME] = name;
  const { game, shownTrick, yourTurn } = scene;
  // A hand that has just ended gathers first; only then does the table wait on the next Dealer.
  const [toDeal, setToDeal] = useState(scene.gather ? null : scene.toDeal);
  useEffect(() => {
    if (!scene.gather) return;
    const t = window.setTimeout(() => setToDeal(scene.toDeal), 400);
    return () => window.clearTimeout(t);
  }, [scene]);
  const c = useMemo<EuchreController>(
    () => ({
      game,
      shownTrick,
      thinking: false,
      dealing: false,
      legal: yourTurn ? legalCards(game, 0) : [],
      yourTurn,
      event: null,
      toDeal,
      undealt: false,
      act: nothing,
      play: nothing,
      deal: nothing,
    }),
    [game, shownTrick, toDeal, yourTurn],
  );
  const status = euchrePrimary(game, shownTrick, false, false, false);
  const strip = euchreStrip(game);
  const story = useStory(euchreSpec, rotateEuchre, 0, euchreEvents, game);
  const names = useShortNames([0, 1, 2, 3].map((s) => SEAT_NAME[s as 0 | 1 | 2 | 3]));
  const line2 = useLineTwo(story, 0, false);
  return (
    <ShellFrame
      game="euchre"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={4} />, status: status.text, tone: status.tone }}
      log={<EuchreLog game={game} story={story} names={names} />}
      deal={{ what: 'game', seed: game.seed, link: dealUrl(game.seed) }}
      cue={cueOf(EUCHRE_CUES, { view: euchreView(game, 0), yourTurn }, stagedTeach(shell.prefs.teach))}
    >
      <StagedPeople people={scene.people}>
        <EuchreTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
      </StagedPeople>
    </ShellFrame>
  );
}
