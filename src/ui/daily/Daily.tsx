// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The daily moonshot (docs/daily.md): one Hearts hand a day, played on the real Hearts table until the moon is shot or
 * lost, and tried again as often as you like. The table is Hearts' own, with its own controller; what is here is a
 * room of one hand for it to play in, the goal said once, and what a try came to.
 *
 * The other three are the solver (moonWorker.ts): they see every card, and answer the same cards the same way every
 * time (`puzzle`, useRoomLink.ts), so a try teaches the next one.
 * Nothing is recorded and nothing leaves the browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Card } from '../../engine/cards';
import { suitOf } from '../../engine/cards';
import { SEATS, type Seat } from '../../engine/hearts';
import { DAILY_DEALER, moonOf, moonshotOn, openingLog, playMoonshot, POINT_CARDS, pointCards, puzzleAt, PUZZLES, YOU, type Moonshot } from '../../daily/moonshot';
import { dateOf, dayNumber } from '../../daily/day';
import { drawCast } from '../../rooms/table';
import type { Algorithm, GameView, LoggedAction, RoomView } from '../../rooms/protocol';
import { APP_CHANNEL } from '../../version';
import { SuitedText } from '../CardView';
import { SideLog } from '../events/EventLog';
import { heartsEvents } from '../events/hearts';
import { LineTwo } from '../events/LineTwo';
import { useLineTwo, useShortNames, useStory } from '../events/useStory';
import { gameHref, homeHref } from '../gameList';
import { Confetti } from '../GameOver';
import { heartsSpec } from '../games';
import { ShellFrame, useShell } from '../GameShell';
import { HeartsLog } from '../hearts/HeartsLog';
import { HeartsTable } from '../hearts/HeartsTable';
import { heartsPrimary } from '../hearts/narration';
import { COMPASS, SEAT_NAME, useHearts, type HeartsController } from '../hearts/useHearts';
import { nameSeats } from '../roomNames';
import { rotateHearts } from '../../engine/rotate';
import { needsConfirm } from '../storage';
import type { RoomController } from '../useRoom';
import type { RoomSeatContext } from '../useRoomLink';
import { loadProgress, saveProgress, type Progress } from './progress';

const ME = 0;
const moonWorker = () => new Worker(new URL('./moonWorker.ts', import.meta.url), { type: 'module' });

/** Today's number; on any build but the released one, `?day=5` looks at another day's. */
function dayAsked(): number {
  const asked = APP_CHANNEL === 'prod' ? NaN : Number(new URLSearchParams(location.search).get('day') ?? NaN);
  return Number.isInteger(asked) && asked > 0 ? asked : dayNumber(new Date());
}

/** Every hand lies face up (a trial, the owner, 2026-12-29); `?hidden` shows only yours, on any build but the released one. */
const OPEN = APP_CHANNEL === 'prod' || !new URLSearchParams(location.search).has('hidden');

/** The hand's opening as a room's log. */
const opening = (m: Moonshot): LoggedAction[] => openingLog(m).map((action, index) => ({ index, seat: Math.max(0, index - 1), action }));

/** A kept try, if it is this hand's and still plays; otherwise a fresh one. */
function resumed(m: Moonshot, log: LoggedAction[] | null): LoggedAction[] {
  const fresh = opening(m);
  try {
    if (!log || JSON.stringify(log.slice(0, fresh.length).map((a) => a.action)) !== JSON.stringify(fresh.map((a) => a.action))) return fresh;
    return moonOf(playMoonshot(m, log.map((a) => a.action))) === 'on' ? log : fresh;
  } catch {
    return fresh;
  }
}

/** The day's hand, or, given its number, one of the puzzles to share (Moonshots.tsx). */
export function Daily({ puzzle = null }: { puzzle?: number | null }) {
  const kind = puzzle === null ? 'day' : 'puzzle';
  const [day] = useState(() => puzzle ?? dayAsked());
  const m = useMemo(() => (puzzle === null ? null : puzzleAt(puzzle)) ?? moonshotOn(day), [puzzle, day]);
  const [progress, setProgress] = useState<Progress>(() => loadProgress(kind, day, m.seed));
  const [log, setLog] = useState<LoggedAction[]>(() => resumed(m, progress.log));
  /** Which try this page is on: a new one is a new table. */
  const [attempt, setAttempt] = useState(0);
  // The goal is said first, unless you are partway through the day already.
  const [goal, setGoal] = useState(() => !progress.shot && progress.fails.length === 0 && progress.log === null);
  // Already shot today: its card, until you ask to play it again.
  const [done, setDone] = useState(() => progress.shot && progress.log === null);

  const state = useMemo(() => playMoonshot(m, log.map((a) => a.action)), [m, log]);
  const moon = moonOf(state);

  const keep = useCallback(
    (p: Progress) => {
      setProgress(p);
      saveProgress(kind, day, p);
    },
    [kind, day],
  );
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const logRef = useRef(log);
  logRef.current = log;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;

  // Kept as it goes, and counted the moment it is decided: a reload can't take a lost try back. A day already shot
  // stays as it was, however often its hand is played again.
  useEffect(() => {
    const p = progressRef.current;
    if (moon === 'on') {
      if (state.tricks.length > 0 || state.trick.length > 0) keep({ ...p, log });
    } else if (p.log !== null) {
      keep(p.shot ? { ...p, log: null } : moon === 'shot' ? { ...p, shot: true, log: null } : { ...p, fails: [...p.fails, pointCards(state)], log: null });
    }
  }, [moon, state, log, keep]);

  const append = useCallback(async (seat: number, action: unknown, index: number, game: number, by?: Algorithm) => {
    // An answer to a try since given up is no part of this one.
    if (game !== attemptRef.current || index !== logRef.current.length) return false;
    logRef.current = [...logRef.current, { index, seat, action, ...(by ? { by } : {}) }];
    setLog(logRef.current);
    return true;
  }, []);

  const again = useCallback(() => {
    logRef.current = opening(m);
    setLog(logRef.current);
    attemptRef.current += 1;
    setAttempt(attemptRef.current);
    setDone(false);
  }, [m]);

  /** Given up partway: an attempt like any other lost, and straight on to the next. */
  const startOver = useCallback(() => {
    const p = progressRef.current;
    keep(p.shot ? { ...p, log: null } : { ...p, fails: [...p.fails, pointCards(state)], log: null });
    again();
  }, [keep, again, state]);

  const held = goal || done || moon !== 'on';
  const net = useMemo<RoomSeatContext>(() => {
    const game = gameOf(m, attempt);
    const room: RoomController = {
      room: roomOf(game, log.length),
      log,
      logGame: game.number,
      logReady: true,
      moved: null,
      me: { room: 'DAILY', you: ME, token: '', name: 'You' },
      error: null,
      gone: false,
      move: async () => {},
      append,
    };
    return { room, game, me: 0, leave: () => location.assign(homeHref()), local: true, assisted: true, puzzle: { worker: moonWorker, held } };
  }, [m, attempt, log, append, held]);

  return (
    <Try
      key={attempt}
      net={net}
      day={day}
      puzzle={puzzle}
      progress={progress}
      done={done}
      goal={goal}
      onGoal={setGoal}
      onAgain={again}
      onStartOver={startOver}
    />
  );
}

function gameOf(m: Moonshot, number: number): GameView {
  return {
    number,
    game: 'hearts',
    seed: m.seed,
    seats: [ME, null, null, null],
    dealer: DAILY_DEALER,
    dealt: true,
    draw: { options: [], winner: 'hearts', disputed: false },
    levels: [null, 'hard', 'hard', 'hard'],
    names: [null, ...drawCast(m.seed).slice(0, 3).map((c) => c.name)],
    rules: {},
    over: false,
    winners: null,
    winnerSeats: null,
  };
}

function roomOf(game: GameView, next: number): RoomView {
  return {
    room: 'DAILY',
    phase: 'playing',
    people: [{ id: ME, name: 'You', role: 'seated', ready: false, vote: null, stop: false, onward: false, levels: {} }],
    statusQuo: 'hearts',
    rules: {},
    ballot: [],
    seating: [],
    cast: [],
    levels: [],
    names: [],
    levelNews: null,
    ruleNews: null,
    resolveIn: null,
    overIn: null,
    recorded: false,
    games: [game],
    index: next,
    you: ME,
  };
}

const nothing = () => {};

/** One try, on Hearts' own table. */
function Try({
  net,
  day,
  puzzle,
  progress,
  done,
  goal,
  onGoal,
  onAgain,
  onStartOver,
}: {
  net: RoomSeatContext;
  day: number;
  /** Its number, when it is a puzzle and not a day's. */
  puzzle: number | null;
  progress: Progress;
  /** The day was shot before this page opened. */
  done: boolean;
  goal: boolean;
  onGoal(open: boolean): void;
  onAgain(): void;
  /** Give this try up and begin the next. */
  onStartOver(): void;
}) {
  const shell = useShell(puzzle === null ? 'Daily Moonshot' : `Moonshot Puzzle ${puzzle}`);
  const live = useHearts(shell.timing, net);
  nameSeats(SEAT_NAME, COMPASS, net);
  const held = net.puzzle!.held;
  const moon = moonOf(live.game);
  // What a try came to is said once its last trick has been seen and gathered.
  /** The day was won before this try began. */
  const [already] = useState(progress.shot);
  const { linger, gather, settle } = shell.timing;
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (moon === 'on') return;
    const t = window.setTimeout(() => setSaid(true), linger + gather + settle);
    return () => window.clearTimeout(t);
  }, [moon, linger, gather, settle]);

  // The hand ends with the moon, so nobody deals another; and which three came in the pass is not part of the puzzle.
  const c = useMemo<HeartsController>(
    () => ({
      ...live,
      game: { ...live.game, received: [[], [], [], []] },
      toDeal: null,
      decided: moon !== 'on',
      open: OPEN,
      // Not begun, or decided: nothing to play, and nothing to line up (`passing` is what stops a premove).
      ...(held ? { yourTurn: false, legal: [], play: nothing, passing: true } : {}),
    }),
    [live, held, moon],
  );
  const { game } = live;
  const story = useStory(heartsSpec, rotateHearts, 0, heartsEvents, game);
  const names = useShortNames(SEATS.map((s) => SEAT_NAME[s]));
  const line2 = useLineTwo(story, shell.timing.play + shell.timing.settle, live.dealing);
  const status = heartsPrimary(game, live.shownTrick, live.thinking, live.dealing, 0);
  // A trick still lying in the middle is nobody's yet (CLAUDE.md rule 3).
  const lying = live.shownTrick;
  const taken = (seat: Seat) => pointCards(game, seat) - (lying?.winner === seat ? pointsLying(lying.plays.map((p) => p.card)) : 0);
  // The try being played, or, once it is decided, the one it was.
  const number = progress.fails.length + (progress.shot || moon !== 'gone' ? 1 : 0);

  // From your first card until the try is decided: one tap, nothing asked, as the hand can always be tried again.
  const startOver = !held && game.hands[YOU].length < 13 && (
    <button type="button" className="btn daily__over" onClick={onStartOver}>
      Start over
    </button>
  );
  const home = (
    <a className="btn btn--quiet" href={puzzle === null ? homeHref() : gameHref('moonshots')}>
      {puzzle === null ? 'Home' : 'All puzzles'}
    </a>
  );
  const onward = puzzle !== null && puzzle < PUZZLES ? puzzle + 1 : null;
  // The words are the owner's (2026-12-29), a puzzle's without its days.
  const won = progress.fails.length + 1;
  const attempt = already ? `You already won${puzzle === null ? ' today' : ''} on attempt #${won}` : `That was attempt #${moon === 'gone' ? progress.fails.length : won}`;
  const sheet = done || (said && moon === 'shot') ? (
    <>
      <Paper title="You shot the moon!">
        <p className="daily__line">{attempt}</p>
        {puzzle === null && <p className="daily__line">A new deal is coming tomorrow</p>}
        <div className="daily__go">
          {onward !== null && (
            <a className="btn btn--primary btn--play" href={gameHref(`moonshots/${onward}`)}>
              Next puzzle
            </a>
          )}
          <button type="button" className={onward === null ? 'btn btn--primary btn--play' : 'btn btn--quiet'} onClick={onAgain}>
            Play it again
          </button>
          {home}
        </div>
      </Paper>
      <Onto where=".felt">
        <Confetti />
      </Onto>
    </>
  ) : said && moon === 'gone' ? (
    <Paper title="You didn’t get all the points">
      <p className="daily__line">{attempt}</p>
      <p className="daily__line">You can try again</p>
      <div className="daily__go">
        <button type="button" className="btn btn--primary btn--play" onClick={onAgain}>
          Try again
        </button>
        {home}
      </div>
    </Paper>
  ) : goal ? (
    <Paper title={puzzle === null ? 'Daily Moonshot' : `Moonshot Puzzle ${puzzle}`} date={puzzle === null ? dateOf(day) : undefined}>
      <p className="daily__line daily__line--goal">Shoot the Moon from this deal</p>
      <ul className="daily__rules">
        {['Win by taking every heart and the Q♠', 'Hearts can’t be led until broken', 'There is no J♦ bonus'].map((line) => (
          <li key={line}>
            <SuitedText text={line} />
          </li>
        ))}
      </ul>
      <div className="daily__go">
        <button type="button" className="btn btn--primary btn--play" onClick={() => onGoal(false)}>
          {game.tricks.length + game.trick.length > 0 ? 'Back to it' : 'Play'}
        </button>
        {home}
      </div>
    </Paper>
  ) : null;

  return (
    <>
      <ShellFrame
        game="hearts"
        shell={shell}
        net={net}
        door={{ label: 'Moonshot', onOpen: () => !done && moon === 'on' && onGoal(true) }}
        strip={{
          columns: SEATS.map((s) => ({ name: SEAT_NAME[s], total: taken(s), me: s === YOU })),
          target: [`of ${POINT_CARDS}`],
          note: progress.shot ? `Won on attempt #${progress.fails.length + 1}` : `Attempt #${number}`,
          meta: <LineTwo chips={line2} names={names} />,
          side: <SideLog story={story} names={names} seats={4} />,
          status: status.text,
          tone: status.tone,
        }}
        log={<HeartsLog game={game} story={story} names={names} />}
        deal={{ what: 'game', seed: game.seed, link: '' }}
      >
        <HeartsTable c={c} confirm={needsConfirm(shell.prefs.confirmPlays)} picked={[]} onPick={nothing} corner={startOver} />
      </ShellFrame>
      {sheet}
    </>
  );
}

const pointsLying = (cards: readonly Card[]) => cards.filter((c) => suitOf(c) === 'H' || c === 'QS').length;

/** The game-over sheet's paper, on the stage over the table. */
function Paper({ title, date, children }: { title: string; date?: string; children: ReactNode }) {
  return (
    <Onto where=".felt .stage">
      <div className="gameover daily" role="dialog" aria-label={title}>
        <div className="gameover__room">
          <div className="gameover__paper">
            <p className="gameover__headline">
              {title}
              {date && <> <span className="daily__date">{date}</span></>}
            </p>
            {children}
          </div>
        </div>
      </div>
    </Onto>
  );
}

/** Drawn into a part of the shell, once it is there. */
function Onto({ where, children }: { where: string; children: ReactNode }) {
  const [at, setAt] = useState<Element | null>(null);
  useEffect(() => setAt(document.querySelector(where)), [where]);
  return at ? createPortal(children, at) : null;
}
