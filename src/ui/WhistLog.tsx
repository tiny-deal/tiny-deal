// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The German Whist log sheet: the deal, told as events (events/EventLog.tsx),
 * and (behind FEATURES.analysis, parked) the post-game analysis, whose own
 * trick list steps through the finished deal.
 */
import type { GameState } from '../engine/germanWhist';
import { AnalysisPanel, ExplanationPanel, LineNav, MarkBadge } from './analysisPanels';
import { CardText } from './CardView';
import { EventLog } from './events/EventLog';
import type { Story } from './events/model';
import { FEATURES } from './features';
import type { AnalysisController } from './useAnalysis';
import { AI, HUMAN } from './useGame';

export function WhistLog({ game, aiLabel, analysis, story, names }: { game: GameState; aiLabel: string; analysis: AnalysisController; story: Story; names: readonly string[] }) {
  const reviewable = FEATURES.analysis && game.phase === 'over';
  return (
    <>
      {reviewable && <AnalysisPanel game={game} aiLabel={aiLabel} analysis={analysis} />}
      {analysis.review?.annotation?.explanation && <ExplanationPanel move={analysis.review.annotation} analysis={analysis} aiLabel={aiLabel} />}
      {analysis.review?.line && <LineNav analysis={analysis} />}
      {reviewable ? (
        <section>
          <h3 className="sheet__section-title">This deal</h3>
          <TrickList game={game} analysis={analysis} />
          <p className="hint legend">
            <span className="lead-mark">▸</span> led the trick · <span className="legend__won">underlined</span> won it · first 13 tricks build hands, the rest score
          </p>
        </section>
      ) : (
        <EventLog story={story} names={names} seats={2} after={<p className="hint">The first thirteen tricks build the hands; the last thirteen score, first to 7.</p>} />
      )}
    </>
  );
}

function TrickList({ game, analysis }: { game: GameState; analysis: AnalysisController }) {
  const { byMove, review, goTo } = analysis;
  const reviewable = FEATURES.analysis && game.phase === 'over';
  if (game.tricks.length === 0) return <p className="hint">No tricks yet.</p>;
  return (
    <ol className="tricks">
      <li className="tricks__row tricks__row--head" aria-hidden="true">
        <span className="tricks__n">#</span>
        <span className="tricks__card">
          <span />
          <span>you</span>
        </span>
        <span className="tricks__card">
          <span />
          <span>AI</span>
        </span>
        <span />
      </li>
      {game.tricks.map((t, i) => {
        const leaderCard = t.cards[0];
        const followerCard = t.cards[1];
        const you = t.leader === HUMAN ? leaderCard : followerCard;
        const ai = t.leader === HUMAN ? followerCard : leaderCard;
        const scoring = t.faceUp === undefined;
        const leadIdx = 2 * i;
        const youIdx = t.leader === HUMAN ? leadIdx : leadIdx + 1;
        const aiIdx = t.leader === AI ? leadIdx : leadIdx + 1;
        const current = review !== null && review.line === null && (review.moveIndex === leadIdx || review.moveIndex === leadIdx + 1);
        return (
          <li
            key={i}
            className={`tricks__row ${scoring ? 'tricks__row--scoring' : ''} ${reviewable ? 'tricks__row--link' : ''} ${current ? 'tricks__row--current' : ''}`}
            onClick={reviewable ? () => goTo(leadIdx) : undefined}
          >
            <span className="tricks__n">{i + 1}</span>
            <span className={`tricks__card ${t.winner === HUMAN ? 'tricks__card--won' : ''}`}>
              <span className="lead-mark" title={t.leader === HUMAN ? 'you led' : undefined}>{t.leader === HUMAN ? '▸' : ''}</span>
              <CardText card={you} />
              <MarkBadge a={byMove.get(youIdx)} />
            </span>
            <span className={`tricks__card ${t.winner === AI ? 'tricks__card--won' : ''}`}>
              <span className="lead-mark" title={t.leader === AI ? 'AI led' : undefined}>{t.leader === AI ? '▸' : ''}</span>
              <CardText card={ai} />
              <MarkBadge a={byMove.get(aiIdx)} />
            </span>
            <span className="tricks__take">
              {t.faceUp !== undefined ? (
                <>
                  {t.winner === HUMAN ? 'you took ' : 'AI took '}
                  <CardText card={t.faceUp} />
                </>
              ) : (
                <span className="tricks__point">{t.winner === HUMAN ? 'you +1' : 'AI +1'}</span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
