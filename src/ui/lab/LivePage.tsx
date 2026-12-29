// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The live page: `/live` on the pre-release site (docs/lab-dashboard.md, Live; ADR 0020), left up on a screen across a
 * desk. People's games are played back on the real table, one after another, as they finish or are left; beside it, who
 * is playing now, what is next and what has been, any of which a click plays. It asks for news every twenty seconds
 * while it can be seen, comes back by itself after a sleep or a lost connection, and loads a newer build between games.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aiName } from '../../rooms/personas';
import { MAX_SEATED, type GameKey, type GameView, type Level, type PersonView, type RoomView } from '../../rooms/protocol';
import { GATHER_MS, Layer, MatchTable, Quietly } from '../MatchTable';
import { BackdropContext, STAGE } from '../stage';
import { refreshToUpdate, useUpdate } from '../useUpdate';
import { fetchLive, fetchReplay, when, type LiveFeed, type LiveGame, type LiveReplay, type LiveTable } from './liveFeed';
import { loadShown, nextTurn, saveShown, waiting, type Turn } from './liveQueue';
import { stagedLive, stagedRegulars, stagedReplay } from './liveStage';
import { colouring, fetchUsage, gameLabel, owner, people, seatName, type Usage } from './usage';

const EVERY_MS = 20_000;
/** Unheard from this long, what it says about now is no longer so. */
const STALE_MS = 90_000;
/** The players' colours change only when somebody new becomes a regular. */
const COLOURS_MS = 3 * 60 * 60_000;
/** The end of a game stays a moment before the next. */
const HOLD_MS = 5000;
/** A game that has stopped moving for good is given up on: far longer than any takes. */
const stuckMs = (moves: number) => 60_000 + moves * 5000;

/** The feed, kept fresh. `null`: there is none here. */
function useLive() {
  const [feed, setFeed] = useState<LiveFeed | null | undefined>(STAGE ? () => stagedLive(STAGE!) : undefined);
  const [heard, setHeard] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    let asking = false;
    let over = false;
    const ask = async () => {
      window.clearTimeout(timer);
      if (asking || over) return;
      asking = true;
      if (!STAGE && document.visibilityState === 'visible') {
        try {
          const got = await fetchLive();
          if (!over) {
            setFeed(got);
            setHeard(Date.now());
          }
        } catch {
          // Asleep, offline or refused: it asks again.
        }
      }
      asking = false;
      if (over) return;
      setNow(Date.now());
      timer = window.setTimeout(() => void ask(), EVERY_MS);
    };
    const wake = () => void ask();
    void ask();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    return () => {
      over = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
    };
  }, []);
  return { feed, now, lost: !STAGE && now - heard > STALE_MS };
}

/** The usage dashboard's colours, so that a player is the same colour on both. */
function useColours() {
  const [usage, setUsage] = useState<Pick<Usage, 'games'> | null>(STAGE ? stagedRegulars : null);
  useEffect(() => {
    if (STAGE) return;
    const get = () => void fetchUsage().then((u) => u && setUsage(u));
    get();
    const timer = window.setInterval(get, COLOURS_MS);
    return () => window.clearInterval(timer);
  }, []);
  return useMemo(() => {
    const c = colouring('player', usage?.games ?? []);
    return (g: LiveGame) => c.kinds.find((k) => k.key === c.of(g))!.slot;
  }, [usage]);
}
type SlotOf = ReturnType<typeof useColours>;

/** A game on its table, by the turn it was given. */
interface Showing extends Turn {
  n: number;
  /** Asked for by a click: it is seen out, whatever comes in. */
  asked: boolean;
  g: LiveGame;
  replay: LiveReplay;
  /** The one before it is still clearing away its cards. */
  pending: boolean;
  leaving: boolean;
  /** Seen through, and looked at a moment: the next may come. */
  ended: boolean;
}

/** What is on the table: the queue, worked through (liveQueue.ts). */
function useShowing(games: readonly LiveGame[], lost: boolean) {
  const [tables, setTables] = useState<Showing[]>([]);
  const [shown, setShown] = useState(loadShown);
  const newer = useUpdate();
  const count = useRef(0);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const latest = useRef({ games, shown, newer, lost });
  latest.current = { games, shown, newer, lost };
  const on = tables.find((t) => !t.leaving) ?? null;
  const onRef = useRef(on);
  onRef.current = on;

  /** Seen, or not to be had: either way it isn't waiting any more. */
  const seen = useCallback((key: string, moves: number) => {
    setShown((was) => {
      const now = { ...was, [key]: Math.max(moves, was[key] ?? 0) };
      if (!STAGE) saveShown(now, latest.current.games);
      return now;
    });
  }, []);

  const put = useCallback(
    async (turn: Turn, asked: boolean) => {
      if (busy.current) return;
      busy.current = true;
      const g = latest.current.games.find((x) => x.key === turn.key);
      try {
        const replay = STAGE ? stagedReplay(turn.key) : await fetchReplay(turn.key);
        if (!g || !replay) return seen(turn.key, g?.moves ?? 0);
        const from = turn.from < replay.actions.length ? turn.from : 0;
        setTables((was) => [
          { ...turn, from, n: ++count.current, asked, g, replay, pending: was.length > 0, leaving: false, ended: false },
          ...was.filter((t) => !t.leaving).map((t) => ({ ...t, leaving: true, pending: false })),
        ]);
        timers.current.push(window.setTimeout(() => setTables((was) => was.filter((t) => !t.leaving).map((t) => ({ ...t, pending: false }))), GATHER_MS));
      } catch {
        // Out of reach: it is asked for again with the next news.
      } finally {
        busy.current = false;
      }
    },
    [seen],
  );

  const next = useCallback(
    (after: string | null) => {
      // Between games is when a newer build can come in unseen.
      if (latest.current.newer && !latest.current.lost && !STAGE) return refreshToUpdate();
      const turn = nextTurn(latest.current.games, latest.current.shown, after);
      if (turn) void put(turn, false);
    },
    [put],
  );

  // Nothing on, or it is over: the next. Only a rerun on: something new takes its place. Tried again with each news, so
  // a connection lost between two games is no more than a wait.
  const fresh = waiting(games, shown).length > 0;
  const idle = on === null || on.ended;
  const rerun = on !== null && on.again && !on.asked;
  useEffect(() => {
    if (idle || (rerun && fresh)) next(onRef.current?.key ?? null);
  }, [games, idle, rerun, fresh, next]);

  /** The table's game has been seen through, or can't be: the next follows. */
  const over = useCallback(
    (t: Showing) => {
      seen(t.key, t.replay.actions.length);
      timers.current.push(window.setTimeout(() => setTables((was) => was.map((x) => (x.n === t.n ? { ...x, ended: true } : x))), HOLD_MS));
    },
    [seen],
  );
  const play = useCallback((g: LiveGame) => void put({ key: g.key, from: 0, again: true }, true), [put]);
  return { tables, on, shown, over, play };
}

/** A room for one recorded game: its people by what the page calls them, its AIs by the names its deal gives them. */
function roomOf(g: LiveGame, replay: LiveReplay): { view: RoomView; played: GameView; me: number } {
  const game = replay.game as GameKey;
  const persons = g.seats.flatMap((s, seat) => (s === 'me' || typeof s === 'number' ? [{ s, seat }] : []));
  const seats = g.seats.map((_, seat) => {
    const id = persons.findIndex((p) => p.seat === seat);
    return id < 0 ? null : id;
  });
  const ais = { seed: replay.seed, seats };
  const names = seats.map((id, seat) => (id === null ? aiName(ais, seat) : null));
  const levels = g.seats.map((s) => (typeof s === 'string' && s !== 'me' ? (s as Level) : null));
  const played: GameView = { number: 0, game, ...ais, dealer: replay.dealer, dealt: true, draw: { options: [], winner: game, disputed: false }, levels, names, rules: {}, chosen: null, over: false, winners: null, winnerSeats: null };
  const view: RoomView = {
    room: 'LIVE', phase: 'playing', statusQuo: game, rules: {}, ballot: [], seating: [], cast: [], names, levelNews: null, ruleNews: null, resolveIn: null, overIn: null, recorded: false, games: [played], index: 0, you: null,
    levels: Array.from({ length: MAX_SEATED }, (_, s) => levels[s] ?? 'medium'),
    people: persons.map(({ s }, id): PersonView => ({ id, name: seatName(s), role: 'seated', ready: false, vote: null, stop: false, onward: false, lostIn: null, levels: {} })),
  };
  // From the chair of whoever the page names the game by.
  const whose = owner(g);
  return { view, played, me: Math.max(0, g.seats.indexOf(whose)) };
}

function Replay({ t, onOver }: { t: Showing; onOver(t: Showing): void }) {
  const { view, played, me } = useMemo(() => roomOf(t.g, t.replay), [t.g, t.replay]);
  const match = useMemo(() => ({ seed: t.replay.seed, dealer: t.replay.dealer, actions: t.replay.actions, from: t.from }), [t.replay, t.from]);
  const last = useRef({ t, onOver });
  last.current = { t, onOver };
  const over = useCallback(() => last.current.onOver(last.current.t), []);
  const moves = match.actions.length;
  useEffect(() => {
    const id = window.setTimeout(over, stuckMs(moves));
    return () => window.clearTimeout(id);
  }, [moves, over]);
  return (
    <Quietly onError={over}>
      <MatchTable view={view} played={played} match={match} me={me} start={!t.pending} toEnd onOver={over} />
    </Quietly>
  );
}

const Dot = ({ slot }: { slot: ReturnType<SlotOf> }) => (
  <svg className="lrow__dot" width="12" height="12" aria-hidden="true">
    <circle className={`udot udot--${slot}`} cx="6" cy="6" r="5" />
  </svg>
);
const who = (g: LiveGame) => people(g).map(seatName).join(' & ') + (g.site === 'pre' ? ', pre-release' : '');

function Row({ g, now, slotOf, on, onPlay }: { g: LiveGame; now: number; slotOf: SlotOf; on?: boolean; onPlay?(g: LiveGame): void }) {
  const words = (
    <>
      <Dot slot={slotOf(g)} />
      <span className="lrow__game">{gameLabel(g.game)}</span>
      <span className="lrow__when">{when(g, now)}</span>
      <span className="lrow__who">{who(g)}</span>
    </>
  );
  return (
    <li>
      {onPlay ? (
        <button type="button" className="lrow lrow--play" aria-current={on || undefined} onClick={() => onPlay(g)}>
          {words}
        </button>
      ) : (
        <span className="lrow">{words}</span>
      )}
    </li>
  );
}
const TableRow = ({ t }: { t: LiveTable }) => (
  <li className="lrow">
    <span className="lrow__game">{gameLabel(t.game)}</span>
    <span className="lrow__when">{t.phase === 'seating' ? 'sitting down' : 'first hand'}</span>
    <span className="lrow__who">
      {t.people} {t.people === 1 ? 'person' : 'people'} at a table
    </span>
  </li>
);

const NONE: readonly LiveGame[] = [];

export function LivePage() {
  const { feed, now, lost } = useLive();
  const slotOf = useColours();
  const games = feed?.games ?? NONE;
  const { tables, on, shown, over, play } = useShowing(games, lost);
  useEffect(() => {
    document.title = 'Live';
  }, []);

  const playing = lost ? [] : games.filter((g) => g.now);
  const open = lost ? [] : (feed?.tables ?? []);
  const next = waiting(games, shown).filter((g) => g.key !== on?.key);
  const recent = games.filter((g) => g.ready && !next.includes(g));
  const say = lost ? 'Reconnecting…' : feed === null ? 'No live feed here yet' : feed && !games.length && !open.length ? 'Nobody has played yet' : '';
  return (
    <main className="usage live">
      <h1 className="live__title">Live</h1>
      <div className="live__table" inert data-game={on?.g.game}>
        <BackdropContext.Provider value={true}>
          {tables.map((t) => (
            <Layer key={t.n} leaving={t.leaving}>
              <Replay t={t} onOver={over} />
            </Layer>
          ))}
        </BackdropContext.Provider>
        {!on && say && <p className="live__say">{say}</p>}
      </div>
      <aside className="live__side">
        {on && lost && (
          <p className="live__lost" role="status">
            Reconnecting…
          </p>
        )}
        {playing.length + open.length > 0 && (
          <section aria-label="Playing now">
            <h2 className="live__head live__head--now">Playing now</h2>
            <ul>
              {playing.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} />
              ))}
              {open.map((t, i) => (
                <TableRow key={i} t={t} />
              ))}
            </ul>
          </section>
        )}
        {next.length > 0 && (
          <section aria-label="Next">
            <h2 className="live__head">Next</h2>
            <ol>
              {next.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} onPlay={play} />
              ))}
            </ol>
          </section>
        )}
        {recent.length > 0 && (
          <section aria-label="Recent">
            <h2 className="live__head">Recent</h2>
            <ol>
              {recent.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} on={g.key === on?.key} onPlay={play} />
              ))}
            </ol>
          </section>
        )}
      </aside>
    </main>
  );
}
