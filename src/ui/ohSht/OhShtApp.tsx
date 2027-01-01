// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState } from 'react';
import { forbiddenBid, legalBids, legalCards, ohShtView } from '../../engine/ohSht';
import { cueOf } from '../teach/cue';
import { OH_SHT_CUES } from '../teach/ohSht';
import { specAt } from '../../engine/spec';
import { rotateOhSht } from '../../engine/rotate';
import { ohShtEvents } from '../events/ohSht';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { ohShtSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl, needsConfirm } from '../storage';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';
import { seatsFor } from '../../rooms/protocol';
import { STAGE, stagedRules, stageParam, stagedTeach, useStageStep } from '../stage';
import { StagedPeople } from '../StagedPeople';
import { ohShtPrimary, ohShtStrip } from './narration';
import { OhShtLog } from './OhShtLog';
import { OhShtTable } from './OhShtTable';
import { ohShtReplay, ohShtScene, type OhShtScene } from './stage';
import { COMPASS, SEAT_NAME, seatsOf, useOhSht, YOU, type OhShtController } from './useOhSht';

/** The table being played; or, at a `?stage=` address on a pre-release or local build, a constructed scene (stage.ts). */
export function OhShtApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <OhShtReplay net={net} />;
  return <OhShtSceneApp net={net} />;
}

/** The reference match at the step after the address's `#` (docs/plans/21-reference-matches.md). */
function OhShtReplay({ net }: { net: RoomSeatContext }) {
  const step = useStageStep();
  const scene = useMemo(() => ohShtReplay(step, stageParam('names') === 'long', stageParam('scoring') === 'glassman' ? 'glassman' : undefined), [step]);
  return <OhShtStaged key={step} net={net} scene={scene} />;
}

function OhShtSceneApp({ net }: { net: RoomSeatContext }) {
  const scene = useMemo(() => (STAGE ? ohShtScene(STAGE, seatsFor('oh-sht', stagedRules())) : null), []);
  return scene ? <OhShtStaged net={net} scene={scene} /> : <OhShtLive net={net} />;
}

function OhShtLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Oh Sh*t');
  const c = useOhSht(shell.timing, net);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);

  const status = ohShtPrimary(c.game, c.shownTrick, c.thinking, c.dealing, c.undealt);
  const strip = ohShtStrip(c.game);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(specAt(ohShtSpec, c.game.rules.seats), rotateOhSht, net.me, ohShtEvents, c.game);
  const names = useShortNames(seatsOf(c.game).map((s) => SEAT_NAME[s]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="oh-sht"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={c.game.rules.seats} />, status: status.text, tone: status.tone }}
      log={<OhShtLog game={c.game} story={story} names={names} settled={c.settled} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
      cue={cueOf(OH_SHT_CUES, { view: ohShtView(c.game, 0), yourTurn: c.yourTurn && !c.shownTrick }, shell.prefs.teach)}
    >
      <OhShtTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
    </ShellFrame>
  );
}

const nothing = () => {};

/**
 * A constructed scene on the real table, strip, log and sheets: nothing moves, no AI plays, no tap does anything,
 * and nothing is recorded. Its seats are local (0 is you), so the story is told from seat 0 whatever the room.
 */
function OhShtStaged({ net, scene }: { net: RoomSeatContext; scene: OhShtScene }) {
  const shell = useShell('Oh Sh*t');
  nameSeats(SEAT_NAME, COMPASS, net);
  for (const [seat, name] of Object.entries(scene.names ?? {})) SEAT_NAME[Number(seat) as keyof typeof SEAT_NAME] = name;

  const { game, shownTrick, yourTurn } = scene;
  // A hand that has just ended gathers first; only then does the table wait on the next Dealer (useHandEnd).
  const [toDeal, setToDeal] = useState(scene.gather ? null : scene.toDeal);
  useEffect(() => {
    if (!scene.gather) return;
    const t = window.setTimeout(() => setToDeal(scene.toDeal), 400);
    return () => window.clearTimeout(t);
  }, [scene]);
  const c = useMemo<OhShtController>(
    () => ({
      game,
      shownTrick,
      thinking: false,
      dealing: false,
      settled: true,
      legal: yourTurn && game.phase === 'play' ? legalCards(game, YOU) : [],
      bids: yourTurn && game.phase === 'bid' ? legalBids(game, YOU) : [],
      forbidden: yourTurn && game.phase === 'bid' ? forbiddenBid(game) : null,
      yourTurn,
      event: null,
      toDeal,
      undealt: false,
      bid: nothing,
      play: nothing,
      deal: nothing,
    }),
    [game, shownTrick, toDeal, yourTurn],
  );
  const status = ohShtPrimary(c.game, c.shownTrick, false, false, false);
  const strip = ohShtStrip(c.game);
  const story = useStory(specAt(ohShtSpec, c.game.rules.seats), rotateOhSht, 0, ohShtEvents, c.game);
  const names = useShortNames(seatsOf(c.game).map((s) => SEAT_NAME[s]));
  const line2 = useLineTwo(story, 0, false);
  return (
    <ShellFrame
      game="oh-sht"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={c.game.rules.seats} />, status: status.text, tone: status.tone }}
      log={<OhShtLog game={c.game} story={story} names={names} settled />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      cue={cueOf(OH_SHT_CUES, { view: ohShtView(c.game, 0), yourTurn }, stagedTeach(shell.prefs.teach))}
    >
      <StagedPeople people={scene.people}>
        <OhShtTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} />
      </StagedPeople>
    </ShellFrame>
  );
}
