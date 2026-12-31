// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The TV page: `/tv` on the pre-release site (docs/lab-dashboard.md, TV; ADR 0020), left up on a screen across a
 * desk. While somebody plays, their hands are played out on the real table as they come in; with nobody playing it is
 * empty. Beside it, who is playing now, what waits its turn, and recent games to pick from. It asks for news while it can be seen, comes back by itself after a sleep or a lost connection, and loads a newer build between games.
 */
import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aiName } from '../../rooms/personas';
import { MAX_SEATED, type GameKey, type GameView, type Level, type PersonView, type RoomView } from '../../rooms/protocol';
import { GATHER_MS, Layer, MatchTable, Quietly } from '../MatchTable';
import { Felt } from '../Felt';
import { BackdropContext, STAGE } from '../stage';
import { refreshToUpdate, useUpdate } from '../useUpdate';
import { fetchLive, fetchReplay, when, type LiveFeed, type LiveGame, type LiveReplay, type LiveTable } from './liveFeed';
import { beginning, loadMemory, pickUp, saveMemory, waiting, type Memory } from './tvQueue';
import { extras, made, stagedRegulars, stagedReplay, stagedTv } from './tvStage';
import { colouring, fetchUsage, gameLabel, owner, people, seatName, type Names, type Usage } from './usage';

const EVERY_MS = 20_000;
/** While somebody is playing, their next hand is looked for more often. */
const PLAYING_MS = 5000;
/** No news for this long, and it begins again: what it missed is no longer news. */
const ASLEEP_MS = 15 * 60_000;
/** Unheard from this long, what it says about now is no longer so. */
const STALE_MS = 90_000;
/** The players' colours change only when somebody new becomes a regular. */
const COLOURS_MS = 3 * 60 * 60_000;
/** The end of a hand stays a moment before anything else. */
const HOLD_MS = 4000;
/** A game that has stopped moving for good is given up on: far longer than any takes. */
const stuckMs = (moves: number) => 60_000 + moves * 5000;

const NONE: readonly LiveGame[] = [];

/** The feed, kept fresh. `null`: there is none here. */
function useLive() {
  const [feed, setFeed] = useState<LiveFeed | null | undefined>(STAGE ? () => stagedTv(STAGE!) : undefined);
  const [heard, setHeard] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    let asking = false;
    let over = false;
    let playing = false;
    const ask = async () => {
      window.clearTimeout(timer);
      if (asking || over) return;
      asking = true;
      if (!STAGE && document.visibilityState === 'visible') {
        try {
          const got = await fetchLive();
          if (!over) {
            playing = !!got && (got.tables.length > 0 || got.games.some((g) => g.now));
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
      timer = window.setTimeout(() => void ask(), playing ? PLAYING_MS : EVERY_MS);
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

/** A game on its table. */
interface Showing {
  key: string;
  n: number;
  g: LiveGame;
  replay: LiveReplay;
  /** The moves already on the table when it came. */
  from: number;
  /** The one before it is still clearing away its cards. */
  pending: boolean;
  leaving: boolean;
  /** Every move there is has been seen, and looked at a moment. */
  ended: boolean;
}

/** What is on the table: the queue, worked through (tvQueue.ts). */
function useShowing(feed: LiveFeed | null | undefined, lost: boolean) {
  const games = feed?.games ?? NONE;
  const [tables, setTables] = useState<Showing[]>([]);
  const [memory, setMemory] = useState<Memory>(STAGE ? { shown: {}, at: 0 } : loadMemory);
  const newer = useUpdate();
  const count = useRef(0);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // Watching begins with the first news, and again after a long sleep: what was over by then is only listed.
  const at = feed ? Date.parse(feed.at) : 0;
  const shown = useMemo(() => (at - memory.at > ASLEEP_MS ? beginning(games, memory.shown) : memory.shown), [at, memory, games]);
  useEffect(() => {
    if (!at || at === memory.at) return;
    setMemory({ shown, at });
    if (!STAGE) saveMemory({ shown, at }, games);
  }, [at, memory, shown, games]);
  const seen = useCallback((key: string, moves: number) => setMemory((was) => ({ ...was, shown: { ...was.shown, [key]: Math.max(moves, was.shown[key] ?? 0) } })), []);

  const latest = useRef({ games, shown });
  latest.current = { games, shown };
  const on = tables.find((t) => !t.leaving) ?? null;
  const onRef = useRef(on);
  onRef.current = on;

  /** Clear the table: its cards are gathered, and what is given comes on under them. */
  const change = useCallback((to: Showing | null) => {
    setTables((was) => [...(to ? [{ ...to, pending: was.length > 0 }] : []), ...was.filter((t) => !t.leaving).map((t) => ({ ...t, leaving: true, pending: false }))]);
    timers.current.push(window.setTimeout(() => setTables((was) => was.filter((t) => !t.leaving).map((t) => ({ ...t, pending: false }))), GATHER_MS));
  }, []);

  /** Play a game: from where it was left, or from its start when it is `asked` for. */
  const put = useCallback(
    async (key: string, asked: boolean) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const replay = made(key) ? stagedReplay(key) : await fetchReplay(key);
        const g = latest.current.games.find((x) => x.key === key);
        const moves = replay?.actions.length ?? 0;
        // Gone, or not as long as it was said to be: not waited for any more.
        if (!g || !replay || moves === 0) return seen(key, g?.moves ?? 0);
        const from = asked ? 0 : pickUp(g, replay, latest.current.shown);
        const t = onRef.current;
        if (from >= moves) seen(key, g.moves);
        // The game on the table goes on where it is, unless it has got a hand or more ahead.
        else if (!asked && t?.key === key && from <= t.replay.actions.length) setTables((was) => was.map((x) => (x.n === t.n ? { ...x, g, replay, ended: false } : x)));
        else change({ key, n: ++count.current, g, replay, from, pending: false, leaving: false, ended: false });
      } catch {
        // Out of reach: it is asked for again with the next news.
      } finally {
        busy.current = false;
      }
    },
    [seen, change],
  );

  // Nothing on, or all of it seen: whatever has waited longest, which may be the same game's next hand. With nothing
  // waiting, a game still going on stays, and any other is cleared away. Tried again with each news.
  const first = waiting(games, shown)[0]?.key;
  const free = on === null || on.ended;
  const goingOn = on !== null && games.some((g) => g.key === on.key && g.now);
  useEffect(() => {
    if (!free || !at) return;
    if (first !== undefined) void put(first, false);
    // An empty table is when a newer build can come in unseen.
    else if (on === null) {
      if (newer && !lost && !STAGE && tables.length === 0) refreshToUpdate();
    } else if (!goingOn) change(null);
  }, [games, at, free, first, goingOn, on, newer, lost, tables.length, put, change]);

  /** Every move of the table's game has been seen, or can't be. */
  const over = useCallback(
    (t: Showing) => {
      const moves = t.replay.actions.length;
      seen(t.key, moves);
      timers.current.push(window.setTimeout(() => setTables((was) => was.map((x) => (x.n === t.n && x.replay.actions.length === moves ? { ...x, ended: true } : x))), HOLD_MS));
    },
    [seen],
  );
  const play = useCallback((g: LiveGame) => void put(g.key, true), [put]);
  return { tables, on, shown, over, play };
}

/** What the owner calls some players. The same object until a name changes, so a table being played is not made again at every look. */
const NamesContext = createContext<Names>({});
function useNames(feed: LiveFeed | null | undefined): Names {
  const said = JSON.stringify(feed?.names ?? {});
  return useMemo(() => JSON.parse(said) as Names, [said]);
}

/** A room for one recorded game: its people by what the page calls them, its AIs by the names its deal gives them. */
function roomOf(g: LiveGame, replay: LiveReplay, called: Names): { view: RoomView; played: GameView; me: number } {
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
    people: persons.map(({ s }, id): PersonView => ({ id, name: seatName(s, called), role: 'seated', ready: false, vote: null, stop: false, onward: false, lostIn: null, levels: {} })),
  };
  // From the chair of whoever the page names the game by.
  const whose = owner(g);
  return { view, played, me: Math.max(0, g.seats.indexOf(whose)) };
}

function Replay({ t, onOver }: { t: Showing; onOver(t: Showing): void }) {
  const names = useContext(NamesContext);
  const { view, played, me } = useMemo(() => roomOf(t.g, t.replay, names), [t.g, t.replay, names]);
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
const who = (g: LiveGame, names: Names) => (made(g.key) && !STAGE ? 'Made up' : people(g).map((s) => seatName(s, names)).join(' & ') + (g.site === 'pre' ? ', pre-release' : ''));

function Row({ g, now, slotOf, on, onPlay }: { g: LiveGame; now: number; slotOf: SlotOf; on?: boolean; onPlay?(g: LiveGame): void }) {
  const names = useContext(NamesContext);
  const words = (
    <>
      <Dot slot={slotOf(g)} />
      <span className="lrow__game">{gameLabel(g.game)}</span>
      <span className="lrow__when">{when(g, now)}</span>
      <span className="lrow__who">{who(g, names)}</span>
    </>
  );
  return (
    <li>
      {onPlay ? (
        <button type="button" className="lrow lrow--play" aria-current={on || undefined} onClick={() => onPlay(g)}>
          {words}
        </button>
      ) : (
        <span className="lrow" aria-current={on || undefined}>
          {words}
        </span>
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

/** `/tv?extra=2`: once somebody's game is on, that many made-up ones come in behind it, to see the queue work. In this page alone. */
const EXTRA = STAGE ? 0 : Math.min(3, Number(new URLSearchParams(location.search).get('extra')) || 0);
function useExtras(feed: LiveFeed | null | undefined): LiveFeed | null | undefined {
  const [came, setCame] = useState<LiveGame[] | null>(null);
  const due = EXTRA > 0 && came === null && !!feed?.games.some((g) => g.now && g.ready);
  useEffect(() => {
    if (due) setCame(extras(EXTRA));
  }, [due]);
  return useMemo(() => (feed && came ? { ...feed, games: [...came, ...feed.games] } : feed), [feed, came]);
}

export function TvPage() {
  const { feed: real, now, lost } = useLive();
  const feed = useExtras(real);
  const slotOf = useColours();
  const names = useNames(feed);
  const games = feed?.games ?? NONE;
  const { tables, on, shown, over, play } = useShowing(feed, lost);
  useEffect(() => {
    document.title = 'TV';
  }, []);

  const open = lost ? [] : (feed?.tables ?? []);
  const next = waiting(games, shown).filter((g) => g.key !== on?.key);
  const playing = lost ? [] : games.filter((g) => g.now && !next.includes(g));
  const recent = games.filter((g) => g.ready && !g.now && !next.includes(g));
  const say = lost ? 'Reconnecting…' : feed === null ? 'Nothing to show here yet' : '';
  return (
    <NamesContext.Provider value={names}>
    <main className="usage tv">
      <h1 className="tv__title">TV</h1>
      <div className="tv__table" inert data-game={on?.g.game}>
        <BackdropContext.Provider value={true}>
          <div className="tv__empty">
            <Felt bar={null} strip={<div className="strippanel" />}>
              {null}
            </Felt>
          </div>
          {tables.map((t) => (
            <Layer key={t.n} leaving={t.leaving}>
              <Replay t={t} onOver={over} />
            </Layer>
          ))}
        </BackdropContext.Provider>
        {!on && say && <p className="tv__say">{say}</p>}
      </div>
      <aside className="tv__side">
        {on && lost && (
          <p className="tv__lost" role="status">
            Reconnecting…
          </p>
        )}
        {STAGE && <p className="tv__lost">Made-up games</p>}
        {playing.length + open.length > 0 && (
          <section aria-label="Playing now">
            <h2 className="tv__head tv__head--now">Playing now</h2>
            <ul>
              {playing.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} on={g.key === on?.key} />
              ))}
              {open.map((t, i) => (
                <TableRow key={i} t={t} />
              ))}
            </ul>
          </section>
        )}
        {next.length > 0 && (
          <section aria-label="Next">
            <h2 className="tv__head">Next</h2>
            <ol>
              {next.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} onPlay={play} />
              ))}
            </ol>
          </section>
        )}
        {recent.length > 0 && (
          <section aria-label="Recent">
            <h2 className="tv__head">Recent</h2>
            <ol>
              {recent.map((g) => (
                <Row key={g.key} g={g} now={now} slotOf={slotOf} on={g.key === on?.key} onPlay={play} />
              ))}
            </ol>
          </section>
        )}
      </aside>
    </main>
    </NamesContext.Provider>
  );
}
