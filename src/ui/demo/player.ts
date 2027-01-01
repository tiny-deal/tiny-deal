// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The demo's player: a person at a phone, as far as the app can tell. It reads whose move it is from the table's log, as
 * the turn's clock does (owed.ts), decides as an Easy AI would (friend/brain.ts), and then taps what is on the screen, so
 * every screen between one game and the next is the real one: Home, a game's choices, seating, the deal, game over.
 *
 * It looks a few times a second and does at most one thing. A table it can't move on for two minutes is left for the next
 * game, so a demo left open all night is still playing in the morning.
 */
import { mulberry32 } from '../../engine/rng';
import { specAt } from '../../engine/spec';
import { SPECS } from '../../engine/specs';
import type { GameView, LoggedAction } from '../../rooms/protocol';
import { brainFor, type Brain } from '../friend/brain';
import { gameHref, homeHref } from '../gameList';
import { AT_HOME } from '../home';
import { waitingFor, type AnyState } from '../owed';
import { xray } from '../xray/mode';
import { demo, nextGame, setDemo } from './mode';
import { demoTable } from './table';
import { PARTS, STARTED, Tour } from './tour';
import { anyTap, button, tapFor, type AnyAction } from './taps';

const LOOK_MS = 150;
/** How long it thinks over a move, from when the table is ready for it. */
const THINK: readonly [number, number] = [700, 1900];
/** The finger's way to what it taps (demo.css has the same), and how long it presses. */
const REACH_MS = 420;
const PRESS_MS = 130;
/** A screen is looked at before it is used. */
const READ_MS = 2200;
/** The podium's moment, inside GAME_OVER_MS. */
const PODIUM_MS = 6000;
/** How long the log is held open, once a game. */
const LOG_MS = 4000;
/** A move made that the log hasn't taken by now is made again; one with nothing found to tap is made with anything offered. */
const AGAIN_MS = 8000;
const ANYTHING_MS = 10_000;
const STUCK_MS = 120_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const find = (selector: string) => document.querySelector<HTMLElement>(selector);

/** The part of an element nearest its middle that nothing covers (a fanned card's sliver), else its middle. */
function spot(el: HTMLElement): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  const mid = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  let best: { x: number; y: number; d: number } | null = null;
  for (let i = 1; i < 10; i++)
    for (let j = 1; j < 10; j++) {
      const x = r.left + (i / 10) * r.width;
      const y = r.top + (j / 10) * r.height;
      const d = Math.hypot(x - mid.x, y - mid.y);
      if ((!best || d < best.d) && el.contains(document.elementFromPoint(x, y))) best = { x, y, d };
    }
  return best ?? mid;
}

interface Turn {
  key: string;
  action: AnyAction | null;
  /** When it was first the player's, when they have thought it over, and when they made it. */
  from: number;
  ready: number | null;
  made: number | null;
}

class Player {
  /** The fingertip, drawn by the panel. */
  finger: HTMLElement | null = null;
  private brain: { game: GameView['game']; act: Brain } | null = null;
  private played: { number: number; state: AnyState; log: LoggedAction[] } | null = null;
  private turn: Turn | null = null;
  private readLog = false;
  private counted = false;
  private leaving = false;
  /** Thinking less, to get to the end. */
  hurry = false;
  private readonly tour = new Tour(this);
  /** When each screen that is read first was first seen. */
  private readonly since = new Map<string, number>();
  private idle = { mark: '', ms: 0, at: Date.now() };

  start(): void {
    void (async () => {
      for (;;) {
        try {
          await this.look();
        } catch (err) {
          console.warn('tiny-deal: the demo stumbled, and looks again', err);
          await sleep(1000);
        }
        await sleep(LOOK_MS);
      }
    })();
  }

  /** On to the next game now. */
  skip(): void {
    this.count();
    this.home();
  }

  /** A walk's part from its start, Home; and from there again, the one before it, as a music player's button does. */
  back(): void {
    const { done, tour } = demo();
    if (!tour) return;
    const again = tour.step >= STARTED;
    if (again || tour.part > 0) setDemo({ paused: false, tour: { part: again ? tour.part : tour.part - 1, step: 0, n: null } });
    // Before the first part of a game is the last of the game before, if there was one.
    else if (done > 0) setDemo({ paused: false, done: done - 1, tour: { part: PARTS.length - 1, step: 0, n: null } });
    else setDemo({ paused: false, tour: { part: 0, step: 0, n: null } });
    this.home();
  }

  /** On to a walk's next part, or to `part`. */
  part(part = demo().tour!.part + 1): void {
    if (part >= PARTS.length) return this.skip();
    setDemo({ paused: false, tour: { part, step: 0, n: null } });
    this.home();
  }

  home(): void {
    this.leaving = true;
    location.assign(homeHref());
  }

  count(): void {
    if (this.counted) return;
    this.counted = true;
    const { done, tour } = demo();
    setDemo({ done: done + 1, ...(tour ? { tour: { part: 0, step: 0, n: null } } : {}) });
  }

  /** Whether `what` has been in front of the player for `ms`. */
  read(what: string, ms: number): boolean {
    const from = this.since.get(what) ?? Date.now();
    this.since.set(what, from);
    return Date.now() - from >= ms;
  }

  /** Go to `el` and press it. False when it went away on the way there. */
  async tap(el: HTMLElement): Promise<boolean> {
    const reach = this.hurry ? REACH_MS / 2 : REACH_MS;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      await sleep(600);
    }
    this.point(spot(el));
    await sleep(reach);
    if (!el.isConnected || demo().paused) return false;
    // It may have moved while the finger was on its way.
    this.point(spot(el));
    this.finger?.classList.add('demo__finger--down');
    await sleep(PRESS_MS);
    this.finger?.classList.remove('demo__finger--down');
    const there = el.isConnected;
    if (there) el.click();
    window.setTimeout(() => this.finger?.classList.remove('demo__finger--on'), 500);
    // Let the page answer before looking again.
    await sleep(250);
    return there;
  }

  private point({ x, y }: { x: number; y: number }): void {
    if (!this.finger) return;
    this.finger.classList.add('demo__finger--on');
    this.finger.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** One move, if it is the player's to make and thought over. */
  async playOn(): Promise<void> {
    const at = demoTable();
    const back = find('.takeseat__btn:not(:disabled)');
    if (back) await this.tap(back);
    else if (at?.game && at.room.room?.phase === 'playing') await this.play(at.game, at.room.logGame === at.game.number ? at.room.log : [], at.room.me?.you ?? null);
  }

  private async look(): Promise<void> {
    if (demo().tour && !this.leaving && !demo().paused) {
      if (this.stuck()) return this.skip();
      return this.tour.look();
    }
    // Paused, or somebody is reading a sheet they opened.
    if (this.leaving || demo().paused || find('.sheet')) {
      this.idle.at = Date.now();
      return;
    }
    if (this.stuck()) return this.skip();
    const notice = find('.disclosure__card .btn--primary');
    if (notice) {
      if (this.read('notice', READ_MS)) await this.tap(notice);
      return;
    }
    if (AT_HOME) return this.choose();
    const at = demoTable();
    const view = at?.room.room;
    if (!view) return;
    if (view.phase === 'over') {
      this.count();
      // Alone, the way back is to the game's screen, and Home from there.
      const home = find('.gameover__home, .gameover__back');
      if (home && this.read('over', PODIUM_MS)) await this.tap(home);
      return;
    }
    if (view.phase === 'seating') {
      if (this.counted) return this.home();
      // A game left unfinished by the demo before: it starts its own, as Play now does.
      const ready = find('.seating__row--play') ?? find('.seating__ready:not([aria-pressed="true"])');
      if (ready && this.read('seating', READ_MS)) await this.tap(ready);
      return;
    }
    // Gone too long (a tab asleep, a pause at Sam's table): the seat is offered back.
    const back = find('.takeseat__btn:not(:disabled)');
    if (back) {
      await this.tap(back);
      return;
    }
    if (at.game) await this.play(at.game, at.room.logGame === at.game.number ? at.room.log : [], at.room.me?.you ?? null);
  }

  /** Home: the next game in the list, whose screen offers Play now. A game the list doesn't offer yet is gone to by its address. */
  private async choose(): Promise<void> {
    const game = nextGame(demo());
    if (!find('.splash__games') || !this.read('home', READ_MS)) return;
    const row = find(`.splash__games [data-game="${game}"]`);
    if (row) {
      await this.tap(row);
      return;
    }
    this.leaving = true;
    location.assign(`${gameHref(game)}?go=play`);
  }

  private async play(game: GameView, log: readonly LoggedAction[], you: number | null): Promise<void> {
    const mine = game.seats.indexOf(you);
    if (mine < 0) return;
    const spec = specAt(SPECS[game.game], game.seats.length);
    if (this.brain?.game !== game.game) this.brain = { game: game.game, act: await brainFor(game.game) };
    // From the start again for another game, or for a log that was overruled.
    if (this.played?.number !== game.number || this.played.log.some((a, i) => log[i]?.action !== a.action && JSON.stringify(log[i]?.action) !== JSON.stringify(a.action))) this.played = { number: game.number, state: spec.newGame(game.seed, game.dealer), log: [] };
    const p = this.played;
    for (const entry of log.slice(p.log.length)) {
      p.state = spec.apply(p.state, entry.action);
      p.log.push(entry);
    }
    // German Whist's turn between its phases, which the log knows nothing of.
    const turnOver = button(/^Turn them over/);
    if (turnOver) {
      if (this.read(`over:${game.number}`, 1200)) await this.tap(turnOver);
      return;
    }

    const waiting = waitingFor(game.game, p.state, p.log, game.dealt);
    if (!waiting || (waiting.round ? waiting.round.taken[mine] : waiting.seat !== mine)) {
      this.turn = null;
      return;
    }
    const key = `${game.number}:${waiting.round?.from ?? p.log.length}:${waiting.firstDeal}`;
    const now = Date.now();
    if (this.turn?.key !== key) this.turn = { key, action: null, from: now, ready: null, made: null };
    const turn = this.turn;
    if (turn.made !== null && now - turn.made < AGAIN_MS) return;

    let next: { el: HTMLElement; last: boolean } | null;
    if (waiting.firstDeal || waiting.nextDeal) {
      const deal = button(/^Deal$/);
      next = deal && { el: deal, last: true };
    } else {
      turn.action ??= this.brain.act({ ...p.state, turn: mine }, mulberry32((game.seed ^ (p.log.length * 2654435761)) >>> 0)) as AnyAction;
      next = tapFor(turn.action);
      if (!next && now - turn.from > ANYTHING_MS * this.slow()) {
        const el = anyTap();
        if (el) console.warn(`tiny-deal: the demo couldn't see how to ${JSON.stringify(turn.action)} in ${game.game}, so it took what was offered`);
        next = el && { el, last: false };
      }
    }
    if (!next) return;
    // Thinking starts once there is something to tap, and the last trick or the deal has been seen.
    turn.ready ??= Math.max(now, turn.from + waiting.settle * this.slow()) + (THINK[0] + Math.random() * (THINK[1] - THINK[0])) * (this.hurry ? 0.2 : 1);
    if (now < turn.ready) return;
    if (!demo().tour && !this.readLog && waiting.owed === 'play' && ((p.state as { handIndex?: number }).handIndex || p.log.length > 24)) {
      this.readLog = true;
      return this.openLog();
    }
    if ((await this.tap(next.el)) && next.last) turn.made = Date.now();
  }

  /** Once a game, the log is looked at, as a player does between tricks. */
  private async openLog(): Promise<void> {
    const strip = find('button.strip');
    if (!strip) return;
    await this.tap(strip);
    await sleep(LOG_MS);
    const close = find('.sheet__head .btn');
    if (close) await this.tap(close);
  }

  private slow(): number {
    const { on, slow } = xray();
    return on ? slow : 1;
  }

  /** Whether nothing has happened for STUCK_MS that this tab was in sight for. */
  private stuck(): boolean {
    const at = demoTable();
    const mark = `${location.hash}|${demo().tour?.part}.${demo().tour?.step}|${at?.room.room?.phase}|${at?.game?.number}|${at?.room.log.length}`;
    const now = Date.now();
    // A tab asleep counts as no time at all.
    if (!document.hidden) this.idle.ms += Math.min(now - this.idle.at, 1000);
    this.idle.at = now;
    if (mark !== this.idle.mark) Object.assign(this.idle, { mark, ms: 0 });
    if (this.idle.ms < STUCK_MS * this.slow()) return false;
    console.warn(`tiny-deal: the demo was stuck, so on to the next game (${mark})`);
    return true;
  }
}

let player: Player | null = null;
/** The page's player, started once however often it is asked for. */
export function demoPlayer(): Player {
  if (!player) {
    player = new Player();
    player.start();
  }
  return player;
}
