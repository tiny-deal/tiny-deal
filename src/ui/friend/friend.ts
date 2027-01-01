// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A pretend friend: another person at the table, as the table sees one. They hold a token and speak only through the
 * rooms API, as any browser does, so your side runs exactly what it would run against somebody real: the polling, the
 * log, the lost seat. No React and no timers here: `tick()` looks at the table once and does whatever is due.
 *
 * They do all a browser does for its player, which is more than play: when they deal, theirs is the browser that moves
 * the AIs (sync.ts, shouldPlay), so when they go quiet the AIs stop too, until the seat is lost.
 */
import { mulberry32 } from '../../engine/rng';
import { specAt } from '../../engine/spec';
import { SPECS } from '../../engine/specs';
import { RoomsHttpError, type RoomsClient } from '../../rooms/client';
import { APP_LEVEL_KEYS, appLevel, type GameView, type LoggedAction, type PersonView, type RoomView, type TableMove } from '../../rooms/protocol';
import { currentGame, latestGame, shouldPlay } from '../../rooms/sync';
import { rulesAsked, rulesOf, rulesToDeal, tableRules } from '../dealRules';
import { waitingFor, type AnyState, type Round } from '../owed';
import { brainFor, type Brain } from './brain';
import { parseScript, type Step } from './script';
import type { Line } from './server';

/** How long after the last card a finished game is reported, if nobody else has. */
const AFTER_GAME_MS = 2500;
/** An AI's beat, for the AIs their browser runs. */
const AI_MS = 700;
/** The same over an answer to a round everyone answers at once, at the normal speed. */
const AI_ROUND_MS = 950;
/** A deal is seen a little sooner than the clock allows for (owed.ts, `settle`), and a browser's AIs start as it is. */
const DEAL_SHOWN = 0.75;
/** How long after you a friend who is following along says Ready, or Next game. */
const FOLLOW_MS = 1500;
const THINK: readonly [number, number] = [1500, 4000];

type Playing = { number: number; brain: Brain; state: AnyState; log: LoggedAction[] };

export interface FriendSeat {
  room: string;
  id: number;
  token: string;
  name: string;
}

export class Friend {
  /** Following along: Ready when you are, Next game when you are. */
  private follows = true;
  private holding = false;
  /** Told to come back: takes the seat back if it was lost. Until then a seat lost for being slow stays the AI's. */
  private returning = false;
  private think = THINK;
  private script: Step[] = [];
  private at = 0;
  /** When the script's current step began. */
  private since: number | null = null;
  /** The move being thought about: for which index, whose, and when it is made. */
  private due: { key: string; own: boolean; at: number } | null = null;
  /** Their own answer in a round everyone answers at once (owed.ts), thought about while the engine takes others'. */
  private answer: { key: string; from: number; at: number; made: boolean } | null = null;
  /** When such a round opened: the AIs their browser runs answer a beat apart from it (trickController.ts). */
  private opened: { key: string; at: number } | null = null;
  private playing: Playing | null = null;
  private view: RoomView | null = null;
  private readonly waits = new Map<string, number>();
  private ruleTurn = 0;
  private busy = false;

  constructor(
    private readonly client: RoomsClient,
    readonly seat: FriendSeat,
    /** Their line, and yours. */
    private readonly line: Line,
    private readonly yours: Line,
    private readonly now: () => number = Date.now,
    private readonly rng: () => number = Math.random,
    /** What the server is told as they go (index.ts). */
    private readonly left?: () => void,
  ) {}

  /** Gone, by their own choice or for want of a signal. */
  get away(): boolean {
    return this.line.down;
  }

  /** Start a script afresh, whatever they were doing. Throws on a step nobody knows. */
  run(text: string): void {
    const steps = parseScript(text);
    this.follows = true;
    this.holding = false;
    this.think = THINK;
    this.line.down = false;
    this.yours.down = false;
    this.yours.lag = 0;
    this.script = steps;
    this.at = 0;
    this.since = null;
    this.due = null;
    if (!this.answer?.made) this.answer = null;
  }

  /** Have them do something now, whatever script is running. */
  async tell(text: string): Promise<void> {
    for (const step of parseScript(text)) await this.perform(step);
  }

  /** They are still here: said before each request of yours, so a phone's sleep loses you and not them. */
  async here(): Promise<void> {
    if (this.line.down) return;
    await this.quietly(() => this.client.poll(this.seat.room, { since: Number.MAX_SAFE_INTEGER, token: this.seat.token }));
  }

  /** What they are up to, for the panel. */
  status(): string {
    const { name } = this.seat;
    if (this.line.down) return `${name} has no signal`;
    const role = this.me()?.role;
    if (role === 'lapsed') return `${name} is away`;
    if (role === 'ghost' || role === 'watching') return `${name} is watching`;
    const next = this.thinkingOf();
    if (next) {
      if (this.holding) return `${name} is on hold`;
      return `${name} moves in ${Math.max(0, Math.ceil((next.at - this.now()) / 1000))}s`;
    }
    if (this.view?.phase === 'seating') return this.me()?.ready ? `${name} is ready` : `${name} isn’t ready`;
    return `${name} is here`;
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.line.down) await this.look();
      await this.advance();
      if (this.line.down || !this.view) return;
      if (this.me()?.role === 'lapsed') {
        if (this.returning) await this.move({ type: 'rejoin' });
      } else await this.act(this.view);
    } finally {
      this.busy = false;
    }
  }

  // ---------------------------------------------------------------------------

  /** The move of their own they have yet to make up their mind about. */
  private thinkingOf(): { at: number } | null {
    if (this.answer) return this.answer.made ? null : this.answer;
    return this.due?.own ? this.due : null;
  }

  private me(): PersonView | null {
    return this.view?.people.find((p) => p.id === this.seat.id) ?? null;
  }

  private others(): PersonView[] {
    return this.view?.people.filter((p) => p.id !== this.seat.id && p.role === 'seated') ?? [];
  }

  /** Whether `is` has been so for `ms`. */
  private held(name: string, is: boolean, ms: number): boolean {
    if (!is) {
      this.waits.delete(name);
      return false;
    }
    const from = this.waits.get(name) ?? this.now();
    this.waits.set(name, from);
    return this.now() - from >= ms;
  }

  /** A refusal means the table moved on under them, and no signal means nothing: look again next time. */
  private async quietly<T>(ask: () => Promise<T>): Promise<T | null> {
    try {
      return await ask();
    } catch (err) {
      if (err instanceof RoomsHttpError ? err.status < 500 : err instanceof TypeError) return null;
      throw err;
    }
  }

  private async move(m: TableMove): Promise<void> {
    if (this.line.down) return;
    const view = await this.quietly(() => this.client.move(this.seat.room, this.seat.token, m));
    if (view) this.view = view;
  }

  /** The table as it stands, and the game's log played out. */
  private async look(): Promise<void> {
    const known = this.playing;
    const res = await this.quietly(() => this.client.poll(this.seat.room, { game: known?.number, since: known?.log.length ?? 0, token: this.seat.token }));
    if (!res) return;
    this.view = res.room;
    if (this.me()?.role !== 'lapsed') this.returning = false;
    const game = latestGame(res.room);
    if (!game) return;
    if (known?.number !== game.number) {
      this.due = null;
      this.answer = null;
      this.playing = { number: game.number, brain: await brainFor(game.game), state: specAt(SPECS[game.game], game.seats.length).newGame(game.seed, game.dealer), log: [] };
      return this.look();
    }
    for (const entry of res.actions) {
      if (entry.index !== known.log.length) continue;
      known.state = SPECS[game.game].apply(known.state, entry.action);
      known.log.push(entry);
    }
  }

  private async advance(): Promise<void> {
    const step = this.script[this.at];
    if (!step) return;
    this.since ??= this.now();
    if (step.do === 'wait' && this.now() - this.since < step.ms) return;
    if (step.do === 'until' && !this.is(step.what)) return;
    this.since = null;
    this.at = step.do === 'repeat' ? 0 : this.at + 1;
    await this.perform(step);
  }

  private is(what: Extract<Step, { do: 'until' }>['what']): boolean {
    const others = this.others();
    switch (what) {
      case 'turn':
        return this.thinkingOf() !== null;
      case 'away':
        return this.me()?.role === 'lapsed';
      case 'youready':
        return this.view?.phase === 'seating' && others.length > 0 && others.every((p) => p.ready);
      case 'youunready':
        return this.view?.phase === 'seating' && others.some((p) => !p.ready);
      default:
        return this.view?.phase === what;
    }
  }

  private async perform(step: Step): Promise<void> {
    switch (step.do) {
      case 'ready':
      case 'unready':
        this.follows = step.do === 'ready';
        return this.move({ type: 'ready', ready: this.follows });
      case 'rule':
        return this.changeRule(step.asked);
      case 'level': {
        const view = this.view;
        if (!view) return;
        const game = view.phase === 'seating' ? null : latestGame(view);
        const seat = (game?.seats ?? view.seating).indexOf(null);
        if (seat < 0) return;
        const level = appLevel((game?.levels ?? view.levels)[seat]) ?? 'medium';
        return this.move({ type: 'level', seat, level: APP_LEVEL_KEYS[(APP_LEVEL_KEYS.indexOf(level) + 1) % APP_LEVEL_KEYS.length]! });
      }
      case 'shuffle':
        return this.move({ type: 'shuffle' });
      case 'ghost':
      case 'sit':
        return this.move({ type: 'ghost', ghost: step.do === 'ghost' });
      case 'take': {
        const game = this.view && currentGame(this.view);
        const seat = game?.seats.indexOf(null) ?? -1;
        if (seat < 0 || game!.seats.includes(this.seat.id)) return;
        return this.move({ type: 'take', seat });
      }
      case 'leave':
        this.line.down = true;
        this.returning = false;
        this.left?.();
        return;
      case 'think':
        this.think = [step.min, step.max];
        if (this.due?.own) this.due = null;
        if (!this.answer?.made) this.answer = null;
        return;
      case 'hold':
        this.holding = true;
        return;
      case 'go':
        this.holding = false;
        this.returning = true;
        if (this.due) this.due.at = this.now();
        if (this.answer) this.answer.at = this.now();
        return;
      case 'quiet':
      case 'back':
        this.line.down = step.do === 'quiet';
        this.returning = step.do === 'back';
        return;
      case 'youquiet':
      case 'youback':
        this.yours.down = step.do === 'youquiet';
        return;
      case 'lag':
        this.yours.lag = step.ms;
        return;
      case 'stop':
      case 'unstop':
        return this.move({ type: 'stop', stop: step.do === 'stop' });
      case 'onward':
        return this.move({ type: 'onward', onward: true });
      case 'wait':
      case 'until':
      case 'repeat':
        return;
    }
  }

  private async changeRule(asked: string | undefined): Promise<void> {
    const view = this.view;
    if (!view) return;
    const rules = tableRules(view.statusQuo);
    if (asked !== undefined) {
      for (const [key, value] of Object.entries(rulesAsked(rules, asked))) await this.move({ type: 'rule', key, value });
      return;
    }
    const rule = rules[this.ruleTurn++ % rules.length]!;
    const at = rule.choices.findIndex((c) => c.value === rulesOf(view.statusQuo, view.rules)[rule.key]);
    await this.move({ type: 'rule', key: rule.key, value: rule.choices[(at + 1) % rule.choices.length]!.value });
  }

  private async act(view: RoomView): Promise<void> {
    const me = this.me();
    const others = this.others();
    const seating = view.phase === 'seating' && me?.role === 'seated';
    if (this.held('ready', seating && this.follows && !me.ready && others.length > 0 && others.every((p) => p.ready), FOLLOW_MS)) await this.move({ type: 'ready', ready: true });
    if (this.held('onward', view.phase === 'over' && this.follows && !me?.onward && others.some((p) => p.onward), FOLLOW_MS)) await this.move({ type: 'onward', onward: true });
    const game = currentGame(view);
    if (game && this.playing?.number === game.number) await this.play(view, game, this.playing);
    else {
      this.due = null;
      this.answer = null;
    }
  }

  /** Whether their answer to a round is made up, telling the table so when it is before the engine gets to them. */
  private async answered(game: GameView, round: Round, settle: number, theirTurn: boolean): Promise<boolean> {
    const key = `${game.number}:${round.from}`;
    if (this.answer?.key !== key) {
      const [min, max] = this.think;
      this.answer = { key, from: round.from, at: this.now() + settle + min + this.rng() * (max - min), made: false };
    }
    if (this.answer.made) return true;
    if (this.now() < this.answer.at || this.holding) return false;
    this.answer.made = true;
    if (!theirTurn) await this.move({ type: 'chosen', game: game.number, from: round.from, chosen: true });
    return true;
  }

  private async play(view: RoomView, game: GameView, p: Playing): Promise<void> {
    const spec = specAt(SPECS[game.game], game.seats.length);
    const mine = game.seats.indexOf(this.seat.id);
    const waiting = waitingFor(game.game, p.state, p.log, game.dealt);
    // Your browser says so as well, and first unless it can't: whoever is here tells the table the game is done.
    if (this.held('over', waiting === null, AFTER_GAME_MS)) {
      await this.move({ type: 'over', game: game.number, winners: spec.winners(p.state), lastDealer: spec.dealer(p.state) });
      return;
    }
    const dealer = spec.dealer(p.state);
    const seat = waiting?.seat ?? 0;
    const round = waiting?.round ?? null;
    if (!round || round.taken[mine]) this.answer = null;
    const opening = round && `${game.number}:${round.from}`;
    if (opening && this.opened?.key !== opening) this.opened = { key: opening, at: this.now() + waiting!.settle * DEAL_SHOWN };
    const answered = round && mine >= 0 && !round.taken[mine] ? await this.answered(game, round, waiting!.settle, seat === mine) : false;
    if (!waiting || !shouldPlay(view, game, this.seat.id, seat, dealer)) {
      this.due = null;
      return;
    }

    const { firstDeal: awaitingDeal, nextDeal, settle } = waiting;
    const own = seat === mine;
    // In a round the engine only collects: their answer goes in once it is made up, and not before.
    if (own && round) {
      this.due = null;
      if (answered) await this.collect(view, game, p, seat, false);
      return;
    }
    if (round && !own) {
      const rank = game.seats.slice(0, seat).filter((_, s) => shouldPlay(view, game, this.seat.id, s, dealer) && s !== mine).length;
      this.due = null;
      if (this.now() >= this.opened!.at + AI_ROUND_MS * (rank + 1)) await this.collect(view, game, p, seat, true);
      return;
    }
    const key = `${game.number}:${p.log.length}:${awaitingDeal}:${seat}`;
    if (this.due?.key !== key) {
      const [min, max] = own ? this.think : [AI_MS, AI_MS];
      // Ocean's Eleven has no Deal to tap: its Dealer's browser starts the hand by itself.
      const thinking = awaitingDeal && game.game === 'oceans-eleven' ? 0 : min + this.rng() * (max - min);
      this.due = { key, own, at: this.now() + settle + thinking };
    }
    // Its Dealer never holds it up, then, so nor does one holding their moves.
    const byItself = awaitingDeal && game.game === 'oceans-eleven';
    if (this.now() < this.due.at || (own && this.holding && !byItself)) return;

    if (awaitingDeal) {
      // As useRoomLink deals: the table's rules go into the log first, and only then is the table told.
      const entry = p.log.length === 0 ? rulesToDeal(game.game, game.rules) : null;
      if (entry && !(await this.append(game, 0, dealer, entry, false))) return;
      return this.move({ type: 'deal', game: game.number });
    }
    const action = nextDeal ? { type: 'next' } : p.brain(p.state, mulberry32((game.seed ^ (p.log.length * 2654435761)) >>> 0));
    await this.append(game, p.log.length, seat, action, !own && !nextDeal);
  }

  /** Put in an answer the engine has reached, and whatever it reaches next. */
  private async collect(view: RoomView, game: GameView, p: Playing, seat: number, ai: boolean): Promise<void> {
    const at = p.log.length;
    if (!(await this.append(game, at, seat, p.brain(p.state, mulberry32((game.seed ^ (at * 2654435761)) >>> 0)), ai))) return;
    await this.look();
    if (p.log.length > at) await this.play(this.view ?? view, game, p);
  }

  private async append(game: GameView, index: number, seat: number, action: unknown, ai: boolean): Promise<boolean> {
    if (this.line.down) return false;
    return (await this.quietly(() => this.client.append(this.seat.room, this.seat.token, game.number, index, seat, action, ai ? 'easy' : undefined))) !== null;
  }
}
