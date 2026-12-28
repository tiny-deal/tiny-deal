// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Factory (docs/lab-dashboard.md): the compute runs as they run. Each run
 * on the floor (running, or done within a day) is its shards, one token each,
 * drawn to one scale: piled in the Hopper while they wait, on the line while
 * they play (each filling as its games finish, from its heartbeat), piled on
 * the right when done. Under it, games coming off the line: one from each
 * running shard's heartbeat and samples from the Vault, any of which opens in
 * Analysis. Above, a line per run; below, the archive.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFlip } from './flip';
import { useName } from './names';
import { replay, TrickLog, Who } from './TrickLog';
import { openGame, setParams } from './address';
import { DEFAULT_GAME, dollars, gameLabel, gameOfArgs, runGame, type Digest, type Run } from './digest';
import { fetchSample, fetchStatus, lineStep, fetchVaultRuns, floorRuns, minutes, type Floor, type FloorShard, type Heartbeat, type Status, type VaultGame, type VaultRunSummary } from './live';

const POLL = 10_000;

/** One token size for every zone of a run, so the piles compare by area. */
const tokenSize = (n: number) => (n <= 48 ? 18 : n <= 160 ? 13 : n <= 480 ? 9 : 6);

/** What each poll last saw, kept across tab changes: the tab comes back showing it, then fetches. */
const seen = new Map<string, unknown>();

function usePoll<T>(key: string, f: (() => Promise<T | null>) | null, ms: number): T | null {
  const [value, setValue] = useState<T | null>(() => (seen.get(key) as T | undefined) ?? null);
  const fn = useRef(f);
  fn.current = f;
  useEffect(() => {
    if (!f) return;
    let live = true;
    const tick = () =>
      document.visibilityState === 'visible' &&
      fn.current?.().then((v) => {
        if (!live || !v) return;
        seen.set(key, v);
        setValue(v);
      });
    tick();
    const id = setInterval(tick, ms);
    return () => {
      live = false;
      clearInterval(id);
    };
    // Polls while there is something to poll; the function itself is read fresh each tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !!f, ms]);
  return value;
}

function useNow(ms: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const when = (iso: string | number | null) => (iso === null ? '—' : new Date(iso).toLocaleString('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));

export function Factory({ digest }: { digest: Digest }) {
  const base = digest.statusUrl;
  const status = usePoll<Status>('status', base ? () => fetchStatus(base) : null, POLL);
  const vault = usePoll<{ runs: VaultRunSummary[] }>('vault-runs', base ? () => fetchVaultRuns(base) : null, 60_000);
  const now = useNow(1000);
  const floor = useMemo(() => floorRuns(status, now, digest.runs), [status, now, digest.runs]);
  const [pick, setPick] = useState<string | null>(null);
  const shown = floor.find((f) => f.id === pick) ?? floor.find((f) => f.state === 'running' || f.state === 'queued' || f.state === 'merging') ?? floor[0] ?? null;
  const rate = digest.spend.rate;
  const purpose = (id: string) => digest.runs.find((r) => r.id === id);
  if (!base) return <p className="hint">The Factory reads the compute stack’s status function, and the digest names none yet.</p>;
  return (
    <section className="lab-factory" aria-label="The Factory">
      {status === null ? (
        <p className="hint" role="status">
          Asking the compute how it stands…
        </p>
      ) : floor.length === 0 ? (
        <p className="hint" role="status">
          Nothing on the floor: no run is going, and none finished in the last day. The archive is below.
        </p>
      ) : (
        <>
          <div className="floorlist" role="tablist" aria-label="Runs on the floor">
            {floor.map((f) => (
              <FloorSummary key={f.id} floor={f} run={purpose(f.id)} live={status.runs.find((r) => r.id === f.id)!} rate={rate} now={now} on={f.id === shown?.id} onPick={() => setPick(f.id)} />
            ))}
          </div>
          {shown && <Hero floor={shown} base={base} rate={rate} now={now} game={gameOfArgs(status.runs.find((r) => r.id === shown.id)?.meta?.args ?? purpose(shown.id)?.args ?? '')} />}
        </>
      )}
      <Archive digest={digest} status={status} vault={vault?.runs ?? []} floor={floor} />
    </section>
  );
}

function FloorSummary({ floor: f, run, live, rate, now, on, onPick }: { floor: Floor; run: Run | undefined; live: Status['runs'][number]; rate: number; now: number; on: boolean; onPick(): void }) {
  const total = f.shards.length;
  const elapsed = f.startedAt ? ((f.endedAt ?? now) - f.startedAt) / 1000 : null;
  const engines = run?.participants.length ?? live.meta?.args.split(' ').filter((w, i, all) => i > 0 && !w.startsWith('--') && !(all[i - 1] ?? '').startsWith('--')).length ?? 0;
  return (
    <button type="button" role="tab" aria-selected={on} className={`floorcard ${on ? 'floorcard--on' : ''}`} onClick={onPick}>
      <span className="floorcard__head">
        <span className={`chip-s chip-s--${f.state === 'done' ? 'done' : f.state === 'failed' ? 'failed' : f.state === 'queued' ? 'queued' : 'running'}`}>{f.state}</span>
        <GameChip game={gameOfArgs(live.meta?.args ?? run?.args ?? '')} />
        <strong>{run?.purpose ?? `${live.meta?.script} ${live.meta?.args.split(' ')[0] ?? ''}`}</strong>
        {run?.entry != null && <span className="hint">№{run.entry}</span>}
      </span>
      <span className="floorcard__facts">
        {engines} engines · {total} shards · {f.gamesTotal?.toLocaleString('en') ?? '?'} games · {Math.round((100 * f.counts.done) / Math.max(1, total))}% · {minutes(elapsed)} so far
        {f.state !== 'done' && f.eta !== null && <> · ~{minutes(f.eta)} to go</>} · {dollars(f.hoursSoFar * rate)}
        {f.hoursTotal !== null && f.state !== 'done' && <> of ~{dollars(f.hoursTotal * rate)}</>}
      </span>
      <span className="floorcard__id mono">{f.id}</span>
    </button>
  );
}

/**
 * A shard. On the line it fills as its games finish; when its heartbeat moves it on, it brightens for a moment
 * and settles at its new fill, and that is all: no redraw, no jump. Moving between zones is the belt's FLIP.
 */
function Token({ shard: s, size }: { shard: FloorShard; size: number }) {
  const title = `shard ${s.j}${s.seconds !== null ? `, ${minutes(s.seconds)}` : ''}${s.zone === 'line' && s.left !== null ? `, ~${minutes(s.left)} to go` : ''}`;
  const was = useRef(s.fraction);
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (s.zone !== 'line' || Math.abs(s.fraction - was.current) < 1e-6) return;
    was.current = s.fraction;
    setBeat((n) => n + 1);
  }, [s.fraction, s.zone]);
  return (
    <span
      key={beat}
      data-flip={`shard-${s.j}`}
      className={`ftoken ftoken--${s.zone} ${beat ? 'ftoken--beat' : ''}`}
      style={{ width: size, height: size, ...(s.zone === 'line' ? { background: `linear-gradient(to top, var(--tok-run) ${100 * s.fraction}%, var(--tok-wait) ${100 * s.fraction}%)` } : {}) }}
      title={title}
    />
  );
}

/** A small mark for a run of a game other than German Whist (the lab's default); nothing for German Whist. */
function GameChip({ game }: { game: string }) {
  return game === DEFAULT_GAME ? null : <span className="chip-s chip-s--game" title={`A ${gameLabel(game)} run`}>{gameLabel(game)}</span>;
}

function Hero({ floor: f, base, rate, now, game }: { floor: Floor; base: string; rate: number; now: number; game: string }) {
  const size = tokenSize(f.shards.length);
  const hopper = f.shards.filter((s) => s.zone === 'hopper');
  // In shard order, so an update never reorders the line: only a token's fill changes.
  const line = f.shards.filter((s) => s.zone === 'line');
  const done = f.shards.filter((s) => s.zone === 'done' || s.zone === 'failed').sort((a, b) => (a.stoppedAt ?? 0) - (b.stoppedAt ?? 0));
  const s = f.shardSeconds;
  const perShardGames = f.gamesTotal !== null ? f.gamesTotal / f.shards.length : null;
  const doneHours = done.reduce((t, x) => t + (x.seconds ?? 0), 0) / 3600;
  const lineLeft = line.reduce((t, x) => t + (x.left ?? 0), 0) / 3600;
  const lineSoFar = line.reduce((t, x) => t + (x.seconds ?? 0), 0) / 3600;
  const belt = useRef<HTMLDivElement>(null);
  useFlip(belt, '.ftoken');
  return (
    <div className="fhero">
      <div className="fbelt" ref={belt} aria-label="Shards: waiting, playing, done">
        <div className="fzone fzone--hopper">
          <ZoneHead n={hopper.length} label="The Hopper" facts={[perShardGames !== null ? `${Math.round(hopper.length * perShardGames).toLocaleString('en')} games` : null, s !== null ? `~${minutes(hopper.length * s)} of work` : null, s !== null ? `~${dollars((hopper.length * s * rate) / 3600)}` : null]} />
          <div className="fpile">{hopper.map((x) => <Token key={x.j} shard={x} size={size} />)}</div>
        </div>
        <div className="fzone fzone--line">
          <ZoneHead n={line.length} label="On the line" facts={[`${minutes(lineSoFar * 3600)} run so far`, line.length ? `~${minutes(Math.max(...line.map((x) => x.left ?? 0)))} to clear` : null, `${dollars(lineSoFar * rate)} so far, ~${dollars((lineSoFar + lineLeft) * rate)} in all`]} />
          {line.length <= 24 ? (
            <ul className="linelist">
              {line.map((x) => (
                <li key={x.j} className="lineitem">
                  <Token shard={x} size={size} />
                  <span className="lineitem__bar">
                    <span style={{ width: `${100 * x.fraction}%` }} />
                  </span>
                  <span className="lineitem__text mono">
                    s{String(x.j).padStart(3, '0')} · {minutes(x.seconds)}
                    {x.left !== null && <> · ~{minutes(x.left)} left</>}
                    {x.heartbeat && (
                      <>
                        {' '}
                        · {x.heartbeat.gamesDone}/{x.heartbeat.games} games
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="fpile fpile--line">{line.map((x) => <Token key={x.j} shard={x} size={size} />)}</div>
          )}
        </div>
        <div className="fzone fzone--done">
          <ZoneHead n={done.length} label="Done" facts={[perShardGames !== null ? `${Math.round(done.filter((x) => x.zone === 'done').length * perShardGames).toLocaleString('en')} games` : null, `${(doneHours).toFixed(1)} vCPU-h`, dollars(doneHours * rate), done.some((x) => x.zone === 'failed') ? `${done.filter((x) => x.zone === 'failed').length} failed` : null]} />
          <div className="fpile">{done.map((x) => <Token key={x.j} shard={x} size={size} />)}</div>
        </div>
      </div>
      <Progress floor={f} now={now} />
      {game === DEFAULT_GAME ? <AssemblyLine floor={f} base={base} /> : <p className="hint fassembly">Games off the line are shown for German Whist only, so far: Analysis replays German Whist only.</p>}
    </div>
  );
}

function ZoneHead({ n, label, facts }: { n: number; label: string; facts: (string | null)[] }) {
  return (
    <header className="fzone__head">
      <span className="fzone__n">{n}</span>
      <span className="fzone__label">{label}</span>
      <span className="fzone__facts">{facts.filter(Boolean).join(' · ')}</span>
    </header>
  );
}

/** The whole run as one bar, done, playing and waiting to scale; and how fast it is going, as a curve of shards done. */
function Progress({ floor: f, now }: { floor: Floor; now: number }) {
  const total = f.shards.length;
  const lineDone = f.shards.filter((s) => s.zone === 'line').reduce((t, s) => t + s.fraction, 0);
  const pct = (x: number) => `${(100 * x) / Math.max(1, total)}%`;
  const stops = f.shards.filter((s) => s.stoppedAt).map((s) => s.stoppedAt!).sort((a, b) => a - b);
  const t0 = f.startedAt ?? stops[0] ?? now;
  const t1 = Math.max(f.endedAt ?? now, t0 + 60e3);
  const W = 600, H = 60;
  const x = (t: number) => (W * (t - t0)) / (t1 - t0);
  const y = (k: number) => H - (H * k) / Math.max(1, total);
  const path = stops.length ? `M0,${H} ` + stops.map((t, k) => `L${x(t).toFixed(1)},${y(k + 1).toFixed(1)}`).join(' ') + ` L${x(f.endedAt ?? now).toFixed(1)},${y(stops.length).toFixed(1)}` : '';
  return (
    <div className="runbar">
      <div className="runbar__bar" aria-label={`${f.counts.done} of ${total} shards done, ${f.counts.line} playing, ${f.counts.hopper} waiting`}>
        <span className="runbar__done" style={{ width: pct(f.counts.done + lineDone) }} />
        <span className="runbar__line" style={{ width: pct(f.counts.line - lineDone) }} />
      </div>
      <div className="runbar__facts">
        <span>
          <strong>{f.gamesDone.toLocaleString('en')}</strong> of {f.gamesTotal?.toLocaleString('en') ?? '?'} games
        </span>
        <span>
          <strong>{f.rate.toFixed(1)}</strong> shards a minute lately
        </span>
        {f.shardSeconds !== null && <span>a shard takes ~{minutes(f.shardSeconds)}</span>}
      </div>
      <svg className="runbar__curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Shards done over time">
        <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} className="runbar__axis" />
        {path && <path d={path} className="runbar__path" />}
      </svg>
    </div>
  );
}

/** A heartbeat's latest game, as a game the Analysis tab can open before the Vault has it. */
function fromHeartbeat(run: string, j: number, b: Heartbeat): VaultGame | null {
  const g = b.latest;
  if (!g) return null;
  return {
    id: `${run}/s${String(j).padStart(3, '0')} (on the line)`, game: 'german-whist', seed: g.seed, run, shard: j,
    seats: g.agents.map((agent) => ({ kind: 'ai' as const, agent })),
    actions: g.actions.map(([seat, card]) => ({ seat, action: { type: 'play', card }, by: g.agents[seat]! })),
    result: { points: g.points, margin: g.margin }, matchup: g.matchup, pair: g.pair, gameNo: g.gameNo,
  };
}

/**
 * Games coming off the line, slid in at the left, at a pace that follows the line (the owner, 2026-10-11): one
 * every 3 s with 64 shards running, proportionally slower with fewer (at most two minutes apart), none once the
 * line is empty. In turn an evaluated game from the run's index (so about one card in three has evaluations to
 * open), the latest game of a running shard, and any finished game.
 */
const SHOWN = 14;

function AssemblyLine({ floor: f, base }: { floor: Floor; base: string }) {
  const [games, setGames] = useState<VaultGame[]>(() => (seen.get(`line:${f.id}`) as VaultGame[] | undefined) ?? []);
  const floorRef = useRef(f);
  floorRef.current = f;
  const strip = useRef<HTMLDivElement>(null);
  useFlip(strip, '.fgame', 900);
  useEffect(() => {
    let live = true, turn = 0;
    const add = (g: VaultGame | null) => {
      if (!live || !g) return;
      setGames((gs) => {
        if (gs.some((x) => x.id === g.id)) return gs;
        const next = [g, ...gs].slice(0, SHOWN);
        seen.set(`line:${f.id}`, next);
        return next;
      });
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const fl = floorRef.current;
      if (document.visibilityState === 'visible' && fl.counts.line > 0) {
        const kind = turn++ % 3;
        const beating = fl.shards.filter((x) => x.heartbeat?.latest);
        if (kind === 1 && beating.length) {
          const x = beating[Math.floor(Math.random() * beating.length)]!;
          add(fromHeartbeat(fl.id, x.j, x.heartbeat!));
        } else if (fl.counts.done > 0) void fetchSample(base, fl.id, kind === 0).then(add);
        else if (beating.length) add(fromHeartbeat(fl.id, beating[0]!.j, beating[0]!.heartbeat!));
      }
      // With the line empty, look again in a while: a run can come back from the Hopper.
      if (live) timer = setTimeout(tick, lineStep(floorRef.current.counts.line) ?? 30_000);
    };
    tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [base, f.id]);
  return (
    <div className="fassembly" aria-label="Games coming off the line">
      <header className="fassembly__head">
        <strong>Off the line</strong> <span className="hint">{f.counts.line > 0 ? `a game every ${minutes(lineStep(f.counts.line)! / 1000)} or so, about one in three with its evaluations` : 'the line is empty: the last games it made'}; open one to analyse it</span>
        {games.length > 0 && (
          <span className="hint fassembly__count" role="status">
            {games.filter(isEvaluated).length} of {games.length} shown evaluated
          </span>
        )}
      </header>
      {games.length === 0 ? (
        <p className="hint">No games yet: the first appear once a shard’s heartbeat comes in, a minute or so after it starts.</p>
      ) : (
        <div className="fassembly__strip" ref={strip}>
          {games.map((g) => (
            <GameCard key={g.id} game={g} />
          ))}
        </div>
      )}
    </div>
  );
}

const isEvaluated = (g: VaultGame) => !!g.evals || g.actions.some((x) => x.eval);

/** Scoring tricks at the end, each side's: the margin is the difference, and there are thirteen. */
const finalScore = (g: VaultGame): [number, number] => {
  const m = g.result.margin[0] ?? 0;
  return [(13 + m) / 2, (13 - m) / 2];
};

function GameCard({ game: g }: { game: VaultGame }) {
  const name = useName();
  const [a, b] = g.seats.map((s) => name(s.agent));
  const [sa, sb] = finalScore(g);
  const states = useMemo(() => replay(g), [g]);
  const evaluated = isEvaluated(g);
  return (
    <button type="button" className={`fgame ${evaluated ? 'fgame--evals' : ''}`} data-flip={`game-${g.id}`} onClick={() => openGame(g.id.includes(' ') ? g : g.id)} title="Open in Analysis">
      <span className="fgame__who">
        <Who pos="S">{a}</Who>
        <Who pos="N">{b}</Who>
      </span>
      <span className="fgame__result">
        <strong className={sa > sb ? 'fgame__won' : ''}>{sa}</strong>–<strong className={sb > sa ? 'fgame__won' : ''}>{sb}</strong>
        {evaluated && <span className="chip-s chip-s--panel fgame__evals">evals</span>}
      </span>
      <TrickLog game={g} states={states} legend={false} />
      <span className="fgame__id mono">{g.id.split('/').slice(1).join('/') || g.id}</span>
    </button>
  );
}

const ARCHIVE_KEY = 'lab.archive';

/** Every run, the floor's and the archive's, searchable; a run kept in the Vault opens there. */
function Archive({ digest, status, vault, floor }: { digest: Digest; status: Status | null; vault: VaultRunSummary[]; floor: Floor[] }) {
  const [q, setQ] = useState('');
  // Folded while a run is on the floor, to give the line its room, unless the viewer opened it (kept per browser).
  const [kept, setKept] = useState<boolean | null>(() => {
    try {
      const k = localStorage.getItem(ARCHIVE_KEY);
      return k === null ? null : k === 'open';
    } catch {
      return null;
    }
  });
  const open = kept ?? floor.length === 0;
  const remember = (o: boolean) => {
    if (o === open) return;
    setKept(o);
    try {
      localStorage.setItem(ARCHIVE_KEY, o ? 'open' : 'closed');
    } catch {
      /* no storage: for this visit only */
    }
  };
  const onFloor = new Set(floor.map((f) => f.id));
  const inVault = new Map(vault.map((v) => [v.run, v]));
  const rows = useMemo(() => {
    const byId = new Map<string, { id: string; game: string; purpose: string | null; entry: number | null; command: string; args: string; shards: number; games: number | null; hours: number | null; state: string; at: string }>();
    for (const r of digest.runs) byId.set(r.id, { id: r.id, game: runGame(r), purpose: r.purpose, entry: r.entry, command: `${r.script} ${r.command}`, args: r.args, shards: r.shards, games: r.games, hours: r.vcpuHours, state: r.state, at: r.at });
    for (const r of status?.runs ?? []) if (!byId.has(r.id) && r.meta) byId.set(r.id, { id: r.id, game: gameOfArgs(r.meta.args), purpose: null, entry: null, command: `${r.meta.script} ${r.meta.args.split(' ')[0]}`, args: r.meta.args, shards: r.meta.shards, games: null, hours: null, state: '…', at: r.meta.at });
    const needle = q.trim().toLowerCase();
    return [...byId.values()].filter((r) => !onFloor.has(r.id)).filter((r) => !needle || `${r.id} ${r.purpose ?? ''} ${r.args} ${r.entry ?? ''}`.toLowerCase().includes(needle)).sort((a, b) => (a.id < b.id ? 1 : -1));
    // onFloor is rebuilt each render from floor; floor is the dependency that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digest.runs, status, floor, q]);
  return (
    <details className="dpanel dpanel--wide lab-archive" aria-label="The archive" open={open} onToggle={(e) => remember((e.target as HTMLDetailsElement).open)}>
      <summary className="dpanel__head lab-archive__head">
        <h2 className="dpanel__title">The archive</h2>
        <span className="dpanel__aside">
          {rows.length} run{rows.length === 1 ? '' : 's'} off the floor; a run in the Vault opens there
        </span>
      </summary>
      <input className="sigma__search" type="search" placeholder="Search runs" aria-label="Search runs" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="sigma__scroll">
        <table className="dtable lab-archive__table">
          <thead>
            <tr>
              <th>When</th>
              <th>What for</th>
              <th>Command</th>
              <th className="num">Shards</th>
              <th className="num">Games</th>
              <th className="num">vCPU-h</th>
              <th className="num">Cost</th>
              <th>State</th>
              <th>Vault</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} title={r.id}>
                <td>{when(r.at)}</td>
                <td>
                  <GameChip game={r.game} /> {r.purpose ?? '—'}
                  {r.entry !== null && <span className="hint"> · №{r.entry}</span>}
                </td>
                <td className="mono">{r.command}</td>
                <td className="num">{r.shards}</td>
                <td className="num">{r.games?.toLocaleString('en') ?? '—'}</td>
                <td className="num">{r.hours === null ? '—' : r.hours.toFixed(1)}</td>
                <td className="num">{r.hours === null ? '—' : dollars(r.hours * digest.spend.rate)}</td>
                <td>
                  <span className={`chip-s chip-s--${r.state}`}>{r.state}</span>
                </td>
                <td>
                  {inVault.has(r.id) ? (
                    <button type="button" className="btn btn--quiet btn--small" onClick={() => setParams({ tab: 'vault', run: r.id }, true)}>
                      {inVault.get(r.id)!.games.toLocaleString('en')} games
                    </button>
                  ) : (
                    <span className="hint">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
