// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Vault (docs/lab-dashboard.md): every game the compute has played and
 * kept, by run. Pick a run, then search its games by engine, winner,
 * evaluation and length; a game opens in Analysis. Each game's id is
 * run/shard/game, so it links back to the run in the Factory's archive.
 */
import { useEffect, useMemo, useState } from 'react';
import { openGame, setParams, useParam } from './address';
import { DEFAULT_GAME, gameLabel, gameOfArgs, nameOf, type Digest } from './digest';
import { fetchVaultIndex, fetchVaultRuns, minutes, type VaultIndex, type VaultRunSummary } from './live';
import { NamesContext, useName } from './names';

const PAGE = 200;
type Row = { id: string; a: string; b: string; winner: string | null; margin: number; moves: number; evals: number; ms: number | null; shard: string; game: string };
type SortKey = 'id' | 'a' | 'b' | 'winner' | 'margin' | 'moves' | 'ms';

function rowsOf(ix: VaultIndex): Row[] {
  const at = (k: string) => ix.columns.indexOf(k);
  return ix.rows.map((r) => {
    const id = String(r[at('id')]);
    const [, shard = '', game = ''] = id.split('/');
    return { id, a: String(r[at('a')]), b: String(r[at('b')]), winner: (r[at('winner')] as string | null) ?? null, margin: Number(r[at('margin')]), moves: Number(r[at('moves')]), evals: Number(r[at('evals')]), ms: r[at('ms')] === null ? null : Number(r[at('ms')]), shard, game };
  });
}

export function Vault({ digest }: { digest: Digest }) {
  const base = digest.statusUrl;
  const [runs, setRuns] = useState<VaultRunSummary[] | null>(null);
  const run = useParam('run');
  useEffect(() => {
    if (!base) return;
    let live = true;
    void fetchVaultRuns(base).then((r) => live && setRuns(r?.runs ?? []));
    return () => {
      live = false;
    };
  }, [base]);
  if (!base) return <p className="hint">The Vault is read through the compute stack’s status function, and the digest names none yet.</p>;
  const chosen = run ?? runs?.[0]?.run ?? null;
  const purpose = (id: string) => digest.runs.find((r) => r.id === id)?.purpose ?? null;
  /** A run's game, from the Vault's word for its arguments (German Whist when it has none). */
  const gameOf = (r: VaultRunSummary) => gameOfArgs(r.args ?? '');
  const chosenGame = gameOfArgs(runs?.find((r) => r.run === chosen)?.args ?? digest.runs.find((r) => r.id === chosen)?.args ?? '');
  return (
    <section className="lab-vault" aria-label="The Vault">
      <aside className="lab-vault__runs" aria-label="Runs in the Vault">
        <h2 className="dpanel__title">Runs</h2>
        {runs === null ? (
          <p className="hint" role="status">
            Opening the Vault…
          </p>
        ) : runs.length === 0 ? (
          <p className="hint">The Vault is empty: games are kept from the first run that plays after it was set up.</p>
        ) : (
          <ul className="lab-vault__list">
            {runs.map((r) => (
              <li key={r.run}>
                <button type="button" className={`lab-vault__run ${r.run === chosen ? 'lab-vault__run--on' : ''}`} onClick={() => setParams({ run: r.run })}>
                  <strong>
                    {gameOf(r) !== DEFAULT_GAME && <span className="chip-s chip-s--game">{gameLabel(gameOf(r))}</span>} {purpose(r.run) ?? `${r.script ?? ''} ${r.args?.split(' ')[0] ?? ''}`}
                  </strong>
                  <span className="hint">
                    {r.games.toLocaleString('en')} games · {r.evals.toLocaleString('en')} evaluated · {r.agents.length} engines · {r.bytes < 1024 * 1024 ? `${Math.round(r.bytes / 1024)} kB` : `${(r.bytes / 1024 / 1024).toFixed(1)} MB`}
                  </span>
                  <span className="mono hint">{r.run}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      {chosen && (
        // Names are a game's own: `hard@1` is a different player in Euchre.
        <NamesContext.Provider value={(id) => nameOf(digest, id, chosenGame)}>
          <Games base={base} run={chosen} game={chosenGame} />
        </NamesContext.Provider>
      )}
    </section>
  );
}

function Games({ base, run, game }: { base: string; run: string; game: string }) {
  const name = useName();
  const [ix, setIx] = useState<VaultIndex | null | undefined>(undefined);
  const [q, setQ] = useState('');
  const [onlyEvals, setOnlyEvals] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'id', dir: 1 });
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    let live = true;
    setIx(undefined);
    void fetchVaultIndex(base, run).then((x) => live && setIx(x));
    return () => {
      live = false;
    };
  }, [base, run]);
  const all = useMemo(() => (ix ? rowsOf(ix) : []), [ix]);
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const kept = all.filter((r) => (!onlyEvals || r.evals) && words.every((w) => `${name(r.a)} ${name(r.b)} ${r.a} ${r.b} ${r.winner ? name(r.winner) : 'draw'} ${r.shard} ${r.game}`.toLowerCase().includes(w)));
    return kept.sort((x, y) => {
      const a = x[sort.key], b = y[sort.key];
      return (a === null ? 1 : b === null ? -1 : typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true })) * sort.dir;
    });
  }, [all, q, onlyEvals, sort, name]);
  // The engine searched for sits South when the game opens (the owner's convention, 2026-10-12); else the first leader.
  const southFor = (r: Row) => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return 0;
    const is = (id: string) => words.every((w) => `${name(id)} ${id}`.toLowerCase().includes(w));
    return is(r.b) && !is(r.a) ? 1 : 0;
  };
  const head = (key: SortKey, label: string, num = false) => (
    <th className={num ? 'num' : ''} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="sigma__sort" onClick={() => setSort({ key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 })}>
        {label}
        {sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
  return (
    <div className="dpanel lab-vault__games" aria-label="Games">
      <header className="dpanel__head">
        <h2 className="dpanel__title">Games</h2>
        <span className="dpanel__aside">
          {game !== DEFAULT_GAME && <span className="chip-s chip-s--game">{gameLabel(game)}</span>} <span className="mono">{run}</span>
          {game !== DEFAULT_GAME && ` · Analysis replays German Whist only, so far; ${game === 'euchre' ? 'seats 0 and 2 are one team, 1 and 3 the other' : 'four seats, each for itself; seats 0 and 2 are one side’s agent, 1 and 3 the other’s'}`}
          {ix?.partial && ' · still filling: the shards finished so far'}
        </span>
      </header>
      <div className="sigma__bar">
        <input className="sigma__search" type="search" placeholder="Engines, winner, shard…" aria-label="Search games" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="sigma__check">
          <input type="checkbox" checked={onlyEvals} onChange={(e) => setOnlyEvals(e.target.checked)} />
          Evaluated games only
        </label>
        <span className="sigma__count" role="status">
          {rows.length.toLocaleString('en')} of {all.length.toLocaleString('en')} games
        </span>
      </div>
      {ix === undefined ? (
        <p className="hint" role="status">
          Fetching the run’s games…
        </p>
      ) : ix === null ? (
        <p className="hint">This run has no games in the Vault yet.</p>
      ) : (
        <div className="sigma__scroll">
          <table className="dtable lab-vault__table">
            <thead>
              <tr>
                {head('id', 'Game')}
                {head('a', 'Seat 0')}
                {head('b', 'Seat 1')}
                {head('winner', 'Winner')}
                {head('margin', 'By', true)}
                {head('moves', 'Moves', true)}
                {head('ms', 'Took', true)}
                <th>Evals</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((r) => (
                <tr key={r.id} className="sigma__row" onClick={() => openGame(r.id, southFor(r))} title="Open in Analysis">
                  <td className="mono">
                    {r.shard}/{r.game}
                  </td>
                  <td className="mono">{name(r.a)}</td>
                  <td className="mono">{name(r.b)}</td>
                  <td className="mono">{r.winner ? name(r.winner) : 'draw'}</td>
                  <td className="num">{r.margin}</td>
                  <td className="num">{r.moves}</td>
                  <td className="num">{r.ms === null ? '—' : r.ms < 1000 ? `${r.ms} ms` : minutes(r.ms / 1000)}</td>
                  <td>{r.evals ? <span className="chip-s chip-s--panel">evals</span> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && (
            <button type="button" className="btn btn--quiet btn--small" onClick={() => setShown(shown + PAGE)}>
              {Math.min(PAGE, rows.length - shown)} more
            </button>
          )}
        </div>
      )}
    </div>
  );
}
