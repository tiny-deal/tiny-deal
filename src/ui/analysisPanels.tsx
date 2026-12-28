// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist post-game analysis panels. Shown in the log sheet only when
 * FEATURES.analysis is on.
 */
import { MARK_GLYPH, MARK_LABEL, type GameAnalysis, type Mark, type MoveAnalysis } from '../analysis/analyze';
import type { Line } from '../analysis/lines';
import { cardName } from '../engine/cards';
import { TRICKS_TO_WIN, type GameState } from '../engine/germanWhist';
import { CardText } from './CardView';
import type { AnalysisController, LineKind } from './useAnalysis';
import { AI, HUMAN } from './useGame';

// ---------------------------------------------------------------------------

const GRADED: Mark[] = ['inaccuracy', 'mistake', 'blunder'];

export function AnalysisPanel({ game, aiLabel, analysis }: { game: GameState; aiLabel: string; analysis: AnalysisController }) {
  const { analysis: a, analyzing, review, goTo, step } = analysis;
  const firstScoring = a?.moves[0]?.moveIndex ?? null;
  return (
    <div className="panel panel--analysis">
      <div className="panel__title">Analysis · scoring phase</div>
      {analyzing && <p className="hint">Analysing…</p>}
      {a && (
        <>
          <table className="marks">
            <thead>
              <tr>
                <th />
                {GRADED.map((m) => (
                  <th key={m} className={`marks__h marks__h--${m}`} title={MARK_LABEL[m]}>
                    {MARK_GLYPH[m]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>You</td>
                {GRADED.map((m) => (
                  <td key={m}>{a.summary[HUMAN][m]}</td>
                ))}
              </tr>
              <tr className="marks__ai">
                <td>{aiLabel}</td>
                {GRADED.map((m) => (
                  <td key={m}>{a.summary[AI][m]}</td>
                ))}
              </tr>
            </tbody>
          </table>
          <EvalGraph analysis={a} review={review} onPick={goTo} />
          <div className="review-nav">
            <button type="button" className="btn btn--small" onClick={() => goTo(firstScoring ?? 0)} disabled={review !== null && review.moveIndex === firstScoring}>
              ⇤
            </button>
            <button type="button" className="btn btn--small" onClick={() => step(-1)} disabled={review?.moveIndex === 0}>
              ←
            </button>
            <button type="button" className="btn btn--small" onClick={() => step(1)} disabled={review === null}>
              →
            </button>
            <button type="button" className="btn btn--small" onClick={() => goTo(null)} disabled={review === null}>
              Live
            </button>
            <span className="hint review-nav__hint">
              {review ? `card ${review.moveIndex + 1} of ${game.moves.length}` : 'click a trick, or use ← →'}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/** Player 0's final score with best play from after each graded move, with the 7-trick line. */
function EvalGraph({
  analysis,
  review,
  onPick,
}: {
  analysis: GameAnalysis;
  review: AnalysisController['review'];
  onPick(i: number): void;
}) {
  const pts = analysis.moves;
  if (pts.length === 0) return null;
  const W = 280;
  const H = 64;
  const padX = 4;
  const x = (k: number) => padX + (k / Math.max(1, pts.length - 1)) * (W - 2 * padX);
  const y = (v: number) => H - 6 - (v / 13) * (H - 22);
  const path = pts.map((m, k) => `${k === 0 ? 'M' : 'L'}${x(k).toFixed(1)},${y(m.playedFinal[0]).toFixed(1)}`).join(' ');
  const area = `${path} L${x(pts.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const cur = review ? pts.findIndex((m) => m.moveIndex === review.moveIndex) : -1;
  return (
    <svg className="evalgraph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your final score with best play after each card">
      <line x1={0} x2={W} y1={y(TRICKS_TO_WIN)} y2={y(TRICKS_TO_WIN)} className="evalgraph__seven" />
      <path d={area} className="evalgraph__area" />
      <path d={path} className="evalgraph__line" />
      {pts.map((m, k) => (
        <g key={m.moveIndex} onClick={() => onPick(m.moveIndex)} className="evalgraph__pt">
          <rect x={x(k) - (W / pts.length) / 2} y={0} width={W / pts.length} height={H} fill="transparent" />
          {m.mark !== 'best' && <circle cx={x(k)} cy={y(m.playedFinal[0])} r={3} className={`evalgraph__dot evalgraph__dot--${m.mark} ${m.player === AI ? 'evalgraph__dot--ai' : ''}`} />}
        </g>
      ))}
      {cur >= 0 && <line x1={x(cur)} x2={x(cur)} y1={0} y2={H} className="evalgraph__cursor" />}
      <text x={3} y={9} className="evalgraph__label">
        your final score with best play from here · dashed = 7
      </text>
    </svg>
  );
}

export function ExplanationPanel({ move, analysis, aiLabel }: { move: MoveAnalysis; analysis: AnalysisController; aiLabel: string }) {
  const ex = move.explanation!;
  const who = move.player === HUMAN ? 'You' : aiLabel;
  return (
    <div className={`panel panel--explain panel--explain-${move.mark}`}>
      <div className="panel__title">
        {who} played {cardName(move.played)} <span className={`mark mark--${move.mark}`}>{MARK_GLYPH[move.mark]}</span> · {MARK_LABEL[move.mark]}
      </div>
      <p className="explain__headline">{ex.headline}</p>
      <ul className="explain__details">
        {ex.details.map((d, i) => (
          <li key={i}>{d}</li>
        ))}
      </ul>
      <LineView label={`After ${cardName(move.played)}`} which="played" line={ex.playedLine} move={move} analysis={analysis} />
      <LineView label={`After ${cardName(ex.bestLine.cards[0]!)}`} which="best" line={ex.bestLine} move={move} analysis={analysis} />
      <p className="hint">Columns are you / AI as in the trick list. Click a trick to see it on the table; ← → then step one card at a time. Both sides play perfectly along each line.</p>
    </div>
  );
}

function LineView({
  label,
  which,
  line,
  move,
  analysis,
}: {
  label: string;
  which: LineKind;
  line: Line;
  move: MoveAnalysis;
  analysis: AnalysisController;
}) {
  const cur = analysis.review?.line;
  const startTrick = move.trickIndex;
  const activeTrick = cur && cur.which === which ? cur.trickIndex : null;
  const diverge = move.explanation?.divergeTrick ?? null;
  return (
    <div className={`line line--${which}`}>
      <div className="line__head">
        <span className="line__label">{label}</span>
        <span className="line__score">
          you {line.finalScore[0]} – AI {line.finalScore[1]}
        </span>
      </div>
      <ol className="line__tricks">
        {line.tricks.map((t, k) => {
          const you = t.leader === HUMAN ? t.cards[0] : t.cards[1];
          const ai = t.leader === HUMAN ? t.cards[1] : t.cards[0];
          const active = activeTrick === k;
          return (
            <li
              key={k}
              className={`line__trick ${active ? 'line__trick--active' : ''} ${diverge === k ? 'line__trick--diverge' : ''}`}
              onClick={() => analysis.goToLine(which, k)}
              title={`Trick ${startTrick + k + 1}`}
            >
              <span className="line__n">{startTrick + k + 1}</span>
              <span className={`tricks__card ${t.winner === HUMAN ? 'tricks__card--won' : ''}`}>
                {t.leader === HUMAN && <span className="lead-mark">▸</span>}
                <CardText card={you} />
              </span>
              <span className={`tricks__card ${t.winner === AI ? 'tricks__card--won' : ''}`}>
                {t.leader === AI && <span className="lead-mark">▸</span>}
                <CardText card={ai} />
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function LineNav({ analysis }: { analysis: AnalysisController }) {
  return (
    <div className="panel panel--linenav">
      <button type="button" className="btn btn--small" onClick={analysis.leaveLine}>
        ↩ Back to the decision
      </button>
      <span className="hint review-nav__hint">← → one card at a time</span>
    </div>
  );
}

export function MarkBadge({ a }: { a: MoveAnalysis | undefined }) {
  if (!a || a.mark === 'best') return null;
  return (
    <span className={`mark mark--${a.mark} ${a.player === AI ? 'mark--ai' : ''}`} title={`${MARK_LABEL[a.mark]}: best was ${a.best.join(' / ')}`}>
      {MARK_GLYPH[a.mark]}
    </span>
  );
}
