// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Analysis (docs/lab-dashboard.md): one game from the Vault, move by move.
 * The game is replayed from its seed and moves on the real engine, so every
 * position is exact; both hands are open (an engine game hides nothing from
 * us), with the trump, the stock's face-up card and the trick. Where the
 * game's decisions were evaluated (one deal in 32, chosen by seed), each
 * decision shows what the searching engine thought of every card it weighed.
 * Markup layers will sit beside these, never over them.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { newGame, type PlayerId } from '../../engine/germanWhist';
import type { Card } from '../../engine/cards';
import { Board } from './Board';
import { CardChip } from './CardChip';
import { handedGame, setParams, useParam } from './address';
import { DEFAULT_GAME, gameLabel, type Digest } from './digest';
import { fetchGame, type VaultGame } from './live';
import { useName } from './names';
import { compass, replay, TrickLog, Who } from './TrickLog';

export function Analysis({ digest }: { digest: Digest }) {
  const id = useParam('game');
  const base = digest.statusUrl;
  const [game, setGame] = useState<VaultGame | null | undefined>(() => (id ? undefined : handedGame()));
  useEffect(() => {
    if (!id) {
      setGame(handedGame());
      return;
    }
    if (!base) return;
    let live = true;
    setGame(undefined);
    void fetchGame(base, id).then((g) => live && setGame(g));
    return () => {
      live = false;
    };
  }, [id, base]);
  if (!id && !game) return <p className="hint">Open a game from the Vault, or pick one off the line in the Factory, and it is analysed here.</p>;
  if (game === undefined) return <p className="hint" role="status">Fetching the game…</p>;
  if (game === null) return <p className="hint">No such game in the Vault: {id}</p>;
  // The replay is German Whist's engine and board alone; another game's log is told so, not replayed.
  if (game.game && game.game !== DEFAULT_GAME) {
    return (
      <section className="lab-analysis" aria-label="Analysis">
        <p className="hint" role="status">
          Analysis replays German Whist only, so far.
        </p>
        <p className="hint">
          This is a {gameLabel(game.game)} game (<span className="mono">{game.id}</span>).{' '}
          {game.run && !game.id.includes(' ') && (
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setParams({ tab: 'vault', run: game.run, game: null, move: null }, true)}>
              The run in the Vault
            </button>
          )}
        </p>
      </section>
    );
  }
  return <Replay key={game.id} game={game} />;
}

function Replay({ game: g }: { game: VaultGame }) {
  const states = useMemo(() => replay(g) ?? [newGame(g.seed, 0)], [g]);
  const last = states.length - 1;
  const moveParam = useParam('move');
  const [at, setAtState] = useState(() => Math.max(0, Math.min(last, Number(moveParam ?? 0) || 0)));
  // Whose side the table is seen from (the owner's convention, 2026-10-12): South, at the bottom and in the log's
  // middle column. In the address, so a link opens on the same side; the first leader unless told.
  const south = (useParam('south') === '1' ? 1 : 0) as PlayerId;
  const turn = () => setParams({ south: new URLSearchParams(location.search).get('south') === '1' ? null : '1' });
  // The move and the side as of now, for a key pressed before the next render (a fast ↑↑ or →→).
  const atRef = useRef(at);
  atRef.current = at;
  const setAt = (n: number) => {
    const k = Math.max(0, Math.min(last, n));
    atRef.current = k;
    setAtState(k);
    setParams({ move: k ? String(k) : null });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const step = e.shiftKey ? 2 : 1;
      if (e.key === 'ArrowRight') setAt(atRef.current + step);
      else if (e.key === 'ArrowLeft') setAt(atRef.current - step);
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') turn();
      else if (e.key === 'Home') setAt(0);
      else if (e.key === 'End') setAt(last);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const s = states[at]!;
  const next = g.actions[at];
  const nextCard = next ? (next.action as { card: Card }).card : null;
  const name = useName();
  const agents = g.seats.map((x) => name(x.agent));
  const [pa = 0, pb = 0] = g.result.points;
  const winner = pa > pb ? 0 : pb > pa ? 1 : null;
  const inVault = !g.id.includes(' ');
  return (
    <section className="lab-analysis" aria-label="Analysis">
      <header className="lab-analysis__head">
        <div>
          <h2 className="dpanel__title">
            {agents[0]} <span className="hint">v</span> {agents[1]}
          </h2>
          <span className="hint">
            {winner === null ? 'a draw' : `${agents[winner]} won`} by {Math.abs(g.result.margin[0] ?? 0)} scoring tricks · seed {g.seed}
            {g.evals && ' · decisions evaluated'}
          </span>
        </div>
        <div className="lab-analysis__links">
          <span className="mono hint">{g.id}</span>
          {inVault ? (
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setParams({ tab: 'vault', run: g.run, game: null, move: null }, true)}>
              The run in the Vault
            </button>
          ) : (
            <span className="hint">straight off the line: in the Vault once its shard is done</span>
          )}
        </div>
      </header>

      <div className="lab-analysis__body">
        <div className="lab-analysis__main">
          <Board state={s} south={south} agents={agents} mover={next ? (next.seat as PlayerId) : null} nextCard={nextCard} over={at === last} label={`Move ${at} of ${last}`}>
            <div className="aboard__steps">
              <button type="button" className="btn btn--small" onClick={() => setAt(0)} disabled={at === 0} aria-label="To the start">
                ⏮
              </button>
              <button type="button" className="btn btn--small" onClick={() => setAt(at - 2)} disabled={at === 0} aria-label="A trick back">
                ◀◀
              </button>
              <button type="button" className="btn btn--small" onClick={() => setAt(at - 1)} disabled={at === 0} aria-label="A move back">
                ◀
              </button>
              <span className="mono aboard__at">
                move {at} of {last}
              </span>
              <button type="button" className="btn btn--small" onClick={() => setAt(at + 1)} disabled={at === last} aria-label="A move on">
                ▶
              </button>
              <button type="button" className="btn btn--small" onClick={() => setAt(at + 2)} disabled={at >= last - 1} aria-label="A trick on">
                ▶▶
              </button>
              <button type="button" className="btn btn--small" onClick={() => setAt(last)} disabled={at === last} aria-label="To the end">
                ⏭
              </button>
              <button type="button" className="btn btn--small aboard__turn" onClick={turn} aria-label="Turn the table" title="Turn the table: the other player at the bottom (↑)">
                ⟳
              </button>
            </div>
          </Board>

          {/* Under the board, so the log beside it starts level with the board and stays still as the moves change. */}
          <Decision game={g} at={at} south={south} trump={s.trump} />
        </div>

        <div className="lab-analysis__side">
          <TrickLog game={g} states={states} at={at} onPick={setAt} south={south} />
        </div>
      </div>
    </section>
  );
}

/** The decision about to be made: who, what, how long it took, and, in an evaluated game, every card the search weighed. */
function Decision({ game: g, at, south, trump }: { game: VaultGame; at: number; south: PlayerId; trump: string }) {
  const name = useName();
  const a = g.actions[at];
  if (!a) return <div className="adecision hint">The game is over.</div>;
  const card = (a.action as { card: Card }).card;
  const values = a.eval?.values ?? null;
  const lo = values ? Math.min(...values.map((v) => v.value)) : 0;
  const hi = values ? Math.max(...values.map((v) => v.value)) : 1;
  const unit = a.eval?.by === 'ismcts' ? 'mean reward' : a.eval?.by === 'pimc' ? 'share of deals won' : 'chance by the count';
  return (
    <div className="adecision" aria-label="This decision">
      <header className="adecision__head">
        <span className="mono"><Who pos={compass(a.seat, south)}>{name(a.by)}</Who></span> plays <CardChip card={card} trump={trump} />
        {a.ms !== undefined && <span className="hint"> in {a.ms < 1000 ? `${a.ms} ms` : `${(a.ms / 1000).toFixed(1)} s`}</span>}
      </header>
      {values ? (
        <>
          <span className="hint">
            {a.eval!.by === 'ismcts' ? 'ISMCTS' : a.eval!.by === 'pimc' ? 'PIMC' : 'the count'}: each card’s {unit}
          </span>
          <ul className="adecision__values">
            {[...values].sort((x, y) => y.value - x.value).map((v) => (
              <li key={v.card} className={v.card === card ? 'decision__value--played' : ''}>
                <CardChip card={v.card} size="sm" trump={trump} />
                <span className="adecision__bar">
                  <span style={{ width: `${hi > lo ? (100 * (v.value - lo)) / (hi - lo) : 100}%` }} />
                </span>
                <span className="mono">
                  {v.value.toFixed(3)}
                  {v.n !== undefined && <span className="hint"> · {v.n}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <span className="hint">{g.evals ? 'No search weighed this move (one legal card, a rule, or the scoring phase’s solver).' : 'This game’s decisions were not evaluated: one deal in 32 is, chosen by its seed.'}</span>
      )}
    </div>
  );
}
