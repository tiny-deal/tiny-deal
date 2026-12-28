// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useState } from 'react';
import { legalCards, ninetyNineView } from '../../engine/ninetyNine';
import { cueOf } from '../teach/cue';
import { NINETY_NINE_CUES } from '../teach/ninetyNine';
import type { Card } from '../../engine/cards';
import { rotateNinetyNine } from '../../engine/rotate';
import { ninetyNineEvents } from '../events/ninetyNine';
import { SideLog } from '../events/EventLog';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { ninetyNineSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { dealUrl, needsConfirm } from '../storage';
import { stillOwing } from '../round';
import { ninetyNinePrimary, ninetyNineStrip, premiumAsk } from './narration';
import { NinetyNineLog } from './NinetyNineLog';
import { NinetyNineTable } from './NinetyNineTable';
import { COMPASS, SEAT_NAME, useNinetyNine, YOU } from './useNinetyNine';
import { nameSeats } from '../roomNames';
import type { RoomSeatContext } from '../useRoomLink';
import { STAGE, stageParam, stagedTeach, useStageStep } from '../stage';
import { StagedPeople } from '../StagedPeople';
import { ninetyNineReplay, type NinetyNineScene } from './stage';
import type { NinetyNineController } from './useNinetyNine';

/** The table being played; or, at `?stage=replay` on a pre-release or local build, the reference match (stage.ts). */
export function NinetyNineApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <NinetyNineReplay net={net} />;
  return <NinetyNineLive net={net} />;
}

function NinetyNineLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell('Ninety-Nine');
  const c = useNinetyNine(shell.timing, net, shell.prefs.labOpponents);
  // Before anything below reads a seat's name. See roomNames.ts.
  nameSeats(SEAT_NAME, COMPASS, net);

  // The three cards being set aside live here, so the strip can count them.
  // They clear on a new deal and the moment the bid is actually made.
  const [picked, setPicked] = useState<readonly Card[]>([]);
  const myBid = c.game.bids[YOU];
  const dealKey = `${c.game.seed}:${c.game.handIndex}`;
  useEffect(() => setPicked([]), [dealKey, myBid]);

  const status = c.bidQueued
    ? { text: 'Your bid is set aside. It goes in once the others have bid.', tone: 'quiet' as const }
    : c.deciding
      ? premiumAsk(c.game)
      : ninetyNinePrimary(c.game, c.shownTrick, c.thinking, c.dealing, picked.length, c.undealt);
  const strip = ninetyNineStrip(c.game);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(ninetyNineSpec, rotateNinetyNine, net.me, ninetyNineEvents, c.game);
  const names = useShortNames([0, 1, 2].map((s) => SEAT_NAME[s as 0 | 1 | 2]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, c.dealing || c.undealt);
  return (
    <ShellFrame
      game="ninety-nine"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: c.game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={3} />, status: status.text, tone: status.tone }}
      log={<NinetyNineLog game={c.game} story={story} names={names} />}
      deal={{ what: 'game', seed: c.game.seed, link: dealUrl(c.game.seed) }}
      record={c.record}
      cue={cueOf(NINETY_NINE_CUES, { view: ninetyNineView(c.game, 0), yourTurn: c.choosing || c.deciding || (c.yourTurn && c.game.phase === 'play' && !c.shownTrick) }, shell.prefs.teach)}
    >
      <NinetyNineTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} picked={picked} onPick={setPicked} />
    </ShellFrame>
  );
}

/** The reference match at the step after the address's `#` (docs/plans/21-reference-matches.md). */
function NinetyNineReplay({ net }: { net: RoomSeatContext }) {
  const step = useStageStep();
  const scene = useMemo(() => ninetyNineReplay(step, stageParam('names') === 'long', stageParam('premium') === 'calls' ? 'calls' : undefined), [step]);
  return <NinetyNineStaged key={step} net={net} scene={scene} />;
}

const nothing = () => {};

/** A frozen point of a game on the real table, strip, log and sheets: no AI plays, no tap plays, nothing is recorded. */
function NinetyNineStaged({ net, scene }: { net: RoomSeatContext; scene: NinetyNineScene }) {
  const shell = useShell('Ninety-Nine');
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
  const c = useMemo<NinetyNineController>(
    () => ({
      game,
      shownTrick,
      thinking: false,
      dealing: false,
      legal: yourTurn && game.phase === 'play' ? legalCards(game, YOU) : [],
      yourTurn,
      choosing: yourTurn && game.phase === 'bid',
      bidQueued: false,
      deciding: yourTurn && game.phase === 'declare',
      owing: stillOwing('ninety-nine', game),
      event: null,
      toDeal,
      undealt: false,
      act: nothing,
      bid: nothing,
      play: nothing,
      deal: nothing,
    }),
    [game, shownTrick, toDeal, yourTurn],
  );
  const status = ninetyNinePrimary(game, shownTrick, false, false, picked.length, false);
  const strip = ninetyNineStrip(game);
  const story = useStory(ninetyNineSpec, rotateNinetyNine, 0, ninetyNineEvents, game);
  const names = useShortNames([0, 1, 2].map((s) => SEAT_NAME[s as 0 | 1 | 2]));
  const line2 = useLineTwo(story, 0, false);
  return (
    <ShellFrame
      game="ninety-nine"
      shell={shell}
      net={net}
      strip={{ ...strip, hand: game.handIndex + 1, meta: <LineTwo chips={line2} names={names} />, side: <SideLog story={story} names={names} seats={3} />, status: status.text, tone: status.tone }}
      log={<NinetyNineLog game={game} story={story} names={names} />}
      deal={{ what: 'game', seed: game.seed, link: dealUrl(game.seed) }}
      cue={cueOf(NINETY_NINE_CUES, { view: ninetyNineView(game, 0), yourTurn }, stagedTeach(shell.prefs.teach))}
    >
      <StagedPeople people={scene.people}>
        <NinetyNineTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} picked={picked} onPick={setPicked} />
      </StagedPeople>
    </ShellFrame>
  );
}
