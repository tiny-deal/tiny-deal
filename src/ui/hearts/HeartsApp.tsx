// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState } from 'react';
import type { Card } from '../../engine/cards';
import { heartsView, legalCards, passTarget } from '../../engine/hearts';
import { cueOf } from '../teach/cue';
import { HEARTS_CUES } from '../teach/hearts';
import { rotateHearts } from '../../engine/rotate';
import { heartsEvents } from '../events/hearts';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { heartsSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl, needsConfirm } from '../storage';
import { HeartsLog } from './HeartsLog';
import { HeartsTable } from './HeartsTable';
import { heartsPrimary, heartsStrip, PASS_CHOSEN } from './narration';
import { COMPASS, SEAT_NAME, SEATS, useHearts, YOU } from './useHearts';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';
import { STAGE, stageParam, stagedTeach, useStageStep } from '../stage';
import { stillOwing } from '../round';
import { StagedPeople } from '../StagedPeople';
import { heartsReplay, type HeartsScene } from './stage';
import type { HeartsController } from './useHearts';

/** The table being played; or, at `?stage=replay` on a pre-release or local build, the reference match (stage.ts). */
export function HeartsApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <HeartsReplay net={net} />;
  return <HeartsLive net={net} />;
}

function HeartsLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Hearts');
  const c = useHearts(shell.timing, net);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);

  // The three cards being passed live here, so the strip can count them. They
  // clear on a new deal and the moment the pass is actually made.
  const [picked, setPicked] = useState<readonly Card[]>([]);
  const chosen = c.game.passing[YOU] !== null;
  const dealKey = `${c.game.seed}:${c.game.handIndex}`;
  // Keep them showing while they wait to go in; clear them once the pass has landed.
  useEffect(() => setPicked([]), [dealKey, chosen]);

  const status = c.passQueued
    ? { text: PASS_CHOSEN, tone: 'quiet' as const }
    : heartsPrimary(c.game, c.shownTrick, c.thinking, c.dealing, picked.length, c.undealt);
  const strip = heartsStrip(c.game);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(heartsSpec, rotateHearts, net.me, heartsEvents, c.game);
  const names = useShortNames(SEATS.map((s) => SEAT_NAME[s]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="hearts"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={4} />, status: status.text, tone: status.tone }}
      log={<HeartsLog game={c.game} story={story} names={names} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
      cue={cueOf(HEARTS_CUES, { view: heartsView(c.game, 0), yourTurn: c.choosing || (c.yourTurn && c.game.phase === 'play' && !c.shownTrick) }, shell.prefs.teach)}
    >
      <HeartsTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} picked={picked} onPick={setPicked} />
    </ShellFrame>
  );
}

/** The reference match at the step after the address's `#` (docs/plans/21-reference-matches.md). */
function HeartsReplay({ net }: { net: RoomSeatContext }) {
  const step = useStageStep();
  const scene = useMemo(() => heartsReplay(step, stageParam('names') === 'long'), [step]);
  return <HeartsStaged key={step} net={net} scene={scene} />;
}

const nothing = () => {};

/** A frozen point of a game on the real table, strip, log and sheets: no AI plays, no tap plays, nothing is recorded. */
function HeartsStaged({ net, scene }: { net: RoomSeatContext; scene: HeartsScene }) {
  const shell = useShell('Hearts');
  nameSeats(SEAT_NAME, COMPASS, net);
  for (const [seat, name] of Object.entries(scene.names ?? {})) SEAT_NAME[Number(seat) as keyof typeof SEAT_NAME] = name;
  const { game, shownTrick, yourTurn } = scene;
  const [picked, setPicked] = useState<readonly Card[]>([]);
  // A hand that has just ended gathers first; only then does the table wait on the next Dealer.
  const [toDeal, setToDeal] = useState(scene.gather ? null : scene.toDeal);
  useEffect(() => {
    if (!scene.gather) return;
    const t = window.setTimeout(() => setToDeal(scene.toDeal), 400);
    return () => window.clearTimeout(t);
  }, [scene]);
  const c = useMemo<HeartsController>(
    () => ({
      game,
      shownTrick,
      thinking: false,
      dealing: false,
      passing: false,
      choosing: yourTurn && game.phase === 'pass',
      passQueued: false,
      owing: stillOwing('hearts', game),
      legal: yourTurn && game.phase === 'play' ? legalCards(game, YOU) : [],
      yourTurn,
      direction: game.direction,
      passTo: passTarget(YOU, game.direction),
      event: null,
      toDeal,
      undealt: false,
      pass: nothing,
      play: nothing,
      deal: nothing,
    }),
    [game, shownTrick, toDeal, yourTurn],
  );
  const status = heartsPrimary(game, shownTrick, false, false, picked.length, false);
  const strip = heartsStrip(game);
  const story = useStory(heartsSpec, rotateHearts, 0, heartsEvents, game);
  const names = useShortNames(SEATS.map((s) => SEAT_NAME[s]));
  const line2 = useLineTwo(story, 0, false);
  return (
    <ShellFrame
      game="hearts"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={4} />, status: status.text, tone: status.tone }}
      log={<HeartsLog game={game} story={story} names={names} />}
      deal={{ what: 'game', seed: game.seed, link: dealUrl(game.seed) }}
      cue={cueOf(HEARTS_CUES, { view: heartsView(game, 0), yourTurn }, stagedTeach(shell.prefs.teach))}
    >
      <StagedPeople people={scene.people}>
        <HeartsTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} picked={picked} onPick={setPicked} />
      </StagedPeople>
    </ShellFrame>
  );
}
