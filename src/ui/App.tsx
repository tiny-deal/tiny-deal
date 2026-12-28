// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo } from 'react';
import { STAGE, stageParam, stagedTeach, useStageStep } from './stage';
import { whistReplay } from './whistStage';
import { StagedPeople } from './StagedPeople';
import { DIFFICULTY_LABEL } from '../ai/types';
import { legalPlays, viewFor } from '../engine/germanWhist';
import { cueOf } from './teach/cue';
import { WHIST_CUES } from './teach/whist';
import { rotateWhist } from '../engine/rotate';
import { SideLog } from './events/EventLog';
import { LineTwo } from './events/LineTwo';
import { useLineTwo, useShortNames, useStory } from './events/useStory';
import { whistEvents } from './events/whist';
import { FEATURES } from './features';
import { whistSpec } from './games';
import { whistPrimary, whistReviewPrimary, whistStrip } from './narration';
import { ShellFrame, useShell } from './GameShell';
import { dealUrl, needsConfirm } from './storage';
import { Table } from './Table';
import { useAnalysis } from './useAnalysis';
import { useGame } from './useGame';
import { WhistLog } from './WhistLog';
import { roomSeatNames } from './roomNames';
import type { RoomSeatContext } from './useRoomLink';

/** The table being played; or, at `?stage=replay` on a pre-release or local build, the reference deal (whistStage.ts). */
export function GermanWhistApp({ net }: { net: RoomSeatContext }) {
  if (STAGE === 'replay') return <WhistReplay net={net} />;
  return <GermanWhistLive net={net} />;
}

function GermanWhistLive({ net }: { net: RoomSeatContext }) {
  const shell = useShell();
  const g = useGame(shell.timing, net, shell.prefs.labOpponents);
  // The other chair: whoever sits there, or the AI.
  const view = net.room.room;
  const aiName = `AI · ${DIFFICULTY_LABEL.medium}`;
  const labels = view ? roomSeatNames(view, net.game, net.me, ['You', aiName], net.watching) : ['You', aiName];
  const youLabel = labels[0]!;
  const aiLabel = labels[1]!;

  const analysis = useAnalysis(g.game);
  const review = analysis.review;

  // Arrow keys step through a finished game.
  useEffect(() => {
    if (!FEATURES.analysis || g.game.phase !== 'over') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft') analysis.step(-1);
      else if (e.key === 'ArrowRight') analysis.step(1);
      else if (e.key === 'Escape') {
        if (analysis.review?.line) analysis.leaveLine();
        else analysis.goTo(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [g.game.phase, analysis]);

  // In review, the table shows the historical position and the mover's legal cards.
  const shown = review ? review.state : g.game;
  const status = review
    ? { text: whistReviewPrimary(review.state, review.shownTrick, review.annotation, review.line, aiLabel), tone: undefined }
    : g.awaitingTurnOver
      ? { text: 'The stock is gone. Study the tricks, then turn them over to score.', tone: 'you' as const }
      : whistPrimary({ game: g.game, shownTrick: g.shownTrick, thinking: g.thinking, dealing: g.dealing, aiLabel, undealt: g.undealt });
  // Trump is not news until the stock's top card turns, after the deal.
  const strip = whistStrip(g.game, aiLabel);
  // What happened, from your chair: the log's, and line 2's since your last move.
  const story = useStory(whistSpec, rotateWhist, net.me, whistEvents, g.game);
  const names = useShortNames([youLabel, aiLabel]);
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, g.dealing || g.undealt);
  const shownLegal = useMemo(() => (review ? legalPlays(review.state, review.state.turn) : g.legal), [review, g.legal]);

  return (
    <ShellFrame
      game="german-whist"
      shell={shell}
      net={net}
      strip={{
        ...strip,
        hand: 1,
        meta: <LineTwo chips={line2} names={names} />,
        side: <SideLog story={story} names={names} seats={2} />,
        status: status.text,
        tone: status.tone,
      }}
      log={<WhistLog game={g.game} aiLabel={aiLabel} analysis={analysis} story={story} names={names} />}
      deal={{ what: 'deal', seed: g.game.seed, link: dealUrl(g.game.seed) }}
      record={g.record}
      cue={review ? null : cueOf(WHIST_CUES, { view: viewFor(g.game, 0), yourTurn: g.canPlay, holdPile: g.awaitingTurnOver }, shell.prefs.teach)}
    >
      <Table
        game={shown}
        shownTrick={review ? review.shownTrick : g.shownTrick}
        legal={shownLegal}
        canPlay={!review && g.canPlay}
        thinking={g.thinking}
        onPlay={g.play}
        aiLabel={aiLabel}
        youLabel={youLabel}
        confirm={needsConfirm(shell.prefs.confirmPlays)}
        review={review ? { moveIndex: review.moveIndex, annotation: review.annotation, line: review.line, lingering: review.shownTrick !== null } : null}
        event={review ? null : g.event}
        dealing={!review && g.dealing}
        holdPile={!review && g.pileHeld}
        onTurnPile={!review && g.awaitingTurnOver ? g.turnPileOver : undefined}
        toDeal={g.toDeal}
        undealt={g.undealt}
        onDeal={g.deal}
      />
    </ShellFrame>
  );
}

const nothing = () => {};

/** The reference deal at the step after the address's `#`, frozen: no AI plays, no tap plays, nothing is recorded. */
function WhistReplay({ net }: { net: RoomSeatContext }) {
  const shell = useShell();
  const step = useStageStep();
  const { game, shownTrick, holdPile, yourTurn } = useMemo(() => whistReplay(step), [step]);
  // The other chair at its longest (a room's 24 letters), or as an AI.
  const long = stageParam('names') === 'long';
  const aiLabel = long ? 'Christopher Featherstone' : 'Leslie';
  const status = holdPile
    ? { text: 'The stock is gone. Study the tricks, then turn them over to score.', tone: 'you' as const }
    : whistPrimary({ game, shownTrick, thinking: false, dealing: false, aiLabel, undealt: false });
  const strip = whistStrip(game, aiLabel);
  const story = useStory(whistSpec, rotateWhist, 0, whistEvents, game);
  const names = useShortNames(['You', aiLabel]);
  const line2 = useLineTwo(story, 0, false);
  const legal = useMemo(() => (yourTurn ? legalPlays(game, 0) : []), [game, yourTurn]);
  const analysis = useAnalysis(game, false);
  return (
    <ShellFrame
      game="german-whist"
      shell={shell}
      net={net}
      strip={{
        ...strip,
        hand: 1,
        meta: <LineTwo chips={line2} names={names} />,
        side: <SideLog story={story} names={names} seats={2} />,
        status: status.text,
        tone: status.tone,
      }}
      log={<WhistLog game={game} aiLabel={aiLabel} analysis={analysis} story={story} names={names} />}
      deal={{ what: 'deal', seed: game.seed, link: dealUrl(game.seed) }}
      cue={cueOf(WHIST_CUES, { view: viewFor(game, 0), yourTurn, holdPile }, stagedTeach(shell.prefs.teach))}
    >
      <StagedPeople people={long ? [1] : undefined}>
        <Table
          key={step}
          game={game}
          shownTrick={shownTrick}
          legal={legal}
          canPlay={yourTurn}
          thinking={false}
          onPlay={nothing}
          aiLabel={aiLabel}
          confirm={needsConfirm(shell.prefs.confirmPlays)}
          review={null}
          event={null}
          dealing={false}
          holdPile={holdPile}
          onTurnPile={holdPile ? nothing : undefined}
          toDeal={null}
          undealt={false}
          onDeal={nothing}
        />
      </StagedPeople>
    </ShellFrame>
  );
}
