// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The walk (`?demo=tour`): not games played through but the ways in and out of them, for watching that every one leads where
 * it should, alone and with somebody else at the table. It began as the owner's own list (2026-12-31), whose order the
 * first three parts keep.
 *
 * It is in parts, each a small story that starts from Home with nothing left over, so any one can be watched again from its
 * start (*Back*, in DemoPanel.tsx) or gone to by itself. A part is a list of steps, each done by tapping what is on the
 * screen, as the rest of the demo does. How far along it is, is kept by the tab (mode.ts), since most steps end on another
 * page.
 *
 * A step looks at the screen, does at most one thing, and says whether it is finished. So it can be asked again after a
 * page has changed under it, and it is written as "until this is so" rather than "do this, then that".
 */
import type { GameKey } from '../../rooms/protocol';
import { HOUSE } from '../../engine/specs';
import { defaultOf } from '../../engine/houseRules';
import { AT_HOME, pathIs } from '../home';
import { roomHref } from '../rooms';
import { sharedCode } from '../roomCode';
import { saveMyRules } from '../myRules';
import { dropUnfinished } from '../useLocalRoom';
import { pretendCode } from '../friend/code';
import { setHurry } from '../storage';
import { demo, nextGame, setDemo } from './mode';
import { demoTable } from './table';

/** What the walk needs of the demo's player. */
export interface Walker {
  tap(el: HTMLElement): Promise<boolean>;
  read(what: string, ms: number): boolean;
  playOn(): Promise<void>;
  count(): void;
  hurry: boolean;
}
export interface Step {
  /** In a few words, for the demo's tab. */
  says: string;
  /** Look, and do at most one thing about it. True once the step is done. */
  look(w: Walk): Promise<boolean>;
}

const SEE_MS = 1500;
/** A tap whose page hasn't answered is made again. */
const AGAIN_MS = 4000;

/** The rules that get to the end soonest, for the games that offer any. */
export const SHORTEST: Partial<Record<GameKey, Record<string, unknown>>> = { hearts: { to: 27 }, spades: { to: 150 } };
/** The rule a walk changes to see that it sticks: the one that shortens the game, or the first there is, moved on. Null for a game with none. */
export function toChange(game: GameKey): { key: string; choice: number } | null {
  const rules = HOUSE[game]?.rules ?? [];
  const [key, value] = Object.entries(SHORTEST[game] ?? {})[0] ?? [];
  const short = rules.find((r) => r.key === key);
  if (short) return { key: short.key, choice: short.choices.findIndex((c) => c.value === value) };
  const first = rules[0];
  return first ? { key: first.key, choice: first.choices.findIndex((c) => c.value !== defaultOf(first)) } : null;
}

const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const table = () => demoTable();
const phase = () => table()?.room.room?.phase ?? null;
const atTable = () => new URLSearchParams(location.search).has('table');
const sam = () => table()?.room.room?.people.find((p) => p.name === 'Sam') ?? null;
const samPlays = () => {
  const id = sam()?.id;
  return id !== undefined && sam()?.role === 'seated' && !!table()?.game?.seats.includes(id);
};
/** How many cards you have played in the hand's game so far. */
function played(): number {
  const at = table();
  if (!at?.game || at.room.logGame !== at.game.number) return 0;
  const mine = at.game.seats.indexOf(at.room.me?.you ?? null);
  return at.room.log.filter((a) => a.seat === mine && !a.by && ['play', 'flip'].includes((a.action as { type?: string }).type ?? '')).length;
}
const friend = () => import('../friend');

/** One step's going: what it may do, and what it remembers. */
export class Walk {
  private readonly tapped = new Map<string, number>();
  constructor(
    readonly player: Walker,
    readonly game: GameKey,
    private readonly at: string,
  ) {}

  /** The one thing it remembers across pages. */
  get n(): number | null {
    return demo().tour!.n;
  }
  set n(n: number | null) {
    setDemo({ tour: { ...demo().tour!, n } });
  }
  /** Something has been on the screen for `ms`. */
  seen(what: string, ms = SEE_MS): boolean {
    return this.player.read(`${this.at}:${what}`, ms);
  }
  /** Tap it once it has been seen, and not again until it has had time to answer. */
  async tap(selector: string | HTMLElement | null, ms = 600): Promise<void> {
    const key = typeof selector === 'string' ? selector : (selector?.className ?? '');
    const el = typeof selector === 'string' ? find(selector) : selector;
    if (!el || (el as HTMLButtonElement).disabled || !this.seen(key, ms) || Date.now() - (this.tapped.get(key) ?? 0) < AGAIN_MS) return;
    this.tapped.set(key, Date.now());
    await this.player.tap(el);
  }
  async once(what: string, act: () => unknown): Promise<void> {
    if (this.tapped.has(what)) return;
    this.tapped.set(what, Date.now());
    await act();
  }
  /** What went otherwise than it should: said in the console, and kept for a probe. */
  wrong(what: string): void {
    const { part, step } = demo().tour!;
    const said = `${this.game}, part ${part + 1}, step ${step + 1}: ${what}`;
    console.error(`tiny-deal: the walk found ${said}`);
    const w = window as unknown as { __walkWrong?: string[] };
    (w.__walkWrong ??= []).push(said);
  }
}

// ---------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------

const home: Step = {
  says: 'Home',
  async look(w) {
    if (AT_HOME) return w.seen('home');
    if (find('.settings__confirm')) await w.tap('.settings__confirm .btn--pass');
    else if (find('.tablesheet__home')) await w.tap('.tablesheet__home');
    else if (find('.sheet')) await w.tap('.sheet__head .btn');
    else await w.tap('.feltbar__home');
    return false;
  },
};

const goToGame: Step = {
  says: 'Go to the game',
  async look(w) {
    if (!AT_HOME) return pathIs(w.game) && !!find('.seating__middle') && w.seen('screen');
    const row = find(`.splash__games [data-game="${w.game}"]`);
    if (row) await w.tap(row);
    // Not on Home yet: behind its flag, it has only its address.
    else if (find('.splash__games')) await w.once('address', () => location.assign(`${import.meta.env.BASE_URL}${w.game}`));
    return false;
  },
};

/** The match you invited somebody to went to that table for good, so there is nothing here to resume (ADR 0023). */
const nothingToResume: Step = {
  says: 'Nothing to resume: that match is at the table',
  async look(w) {
    const main = find('.seating__ready');
    if (!main || !w.seen('main', 2500)) return false;
    if (main.innerText.trim() !== 'Play now') w.wrong(`${main.innerText.trim()}, for a match that moved to a table`);
    return true;
  },
};

/** Home, with this browser's own things as a newcomer has them: a demo's are its tab's, never yours. */
const afresh: Step = {
  says: 'Home',
  async look(w) {
    if (!(await home.look(w))) return false;
    setHurry(false);
    saveMyRules(w.game, {});
    dropUnfinished(w.game);
    return true;
  },
};

const playing = () => phase() === 'playing' && !!find('.stage .table');

const playNow: Step = {
  says: 'Play now',
  async look(w) {
    if (playing()) return true;
    await w.tap(find('.seating__row--play') ?? find('.seating__ready'));
    return false;
  },
};

const resume = (from: string): Step => ({
  says: 'Resume',
  async look(w) {
    if (playing()) return w.seen('table', 800);
    const main = find('.seating__ready');
    if (main && w.seen('main', 800) && main.innerText.trim() !== 'Resume') {
      await w.once('none', () => w.wrong(`no Resume ${from}`));
      return playNow.look(w);
    }
    await w.tap('.seating__ready', 900);
    return false;
  },
});

const cards = (n: number): Step => ({
  says: `Play ${n} ${n === 1 ? 'card' : 'cards'}`,
  async look(w) {
    if (phase() === 'over') return true;
    if (!playing()) return false;
    w.n ??= played();
    if (played() >= w.n + n) return w.seen('landed', 1200);
    await w.player.playOn();
    return false;
  },
});

/** From the hand: the table's door, Copy link, and the same hand goes on at a table Sam can reach. */
const inviteToHand: Step = {
  says: 'Invite Sam',
  async look(w) {
    if (atTable()) return playing();
    if (find('.invite__copy')) await w.tap('.invite__copy', 900);
    else await w.tap('.feltbar__title');
    return false;
  },
};

const samSits: Step = { says: 'Sam takes a seat', look: async (w) => samPlays() && w.seen('sat', SEE_MS) };

const samLeaves: Step = {
  says: 'Sam leaves, the AI takes over',
  async look(w) {
    await w.once('left', async () => {
      await (await friend()).friendNow()?.tell('leave');
    });
    return sam()?.role === 'lapsed' && w.seen('covered', 3000);
  },
};

/** Anybody still at the table can get its link again, to send to whoever left. */
const linkAgain: Step = {
  says: 'The link again, for whoever left',
  async look(w) {
    const copy = find('.sheet .invite__copy');
    if (w.n === null) {
      if (!copy) await w.tap('.feltbar__title');
      else if (!/copied/i.test(copy.innerText)) await w.tap(copy, 900);
      else if (w.seen('copied', 1800)) w.n = 1;
      return false;
    }
    if (!find('.sheet')) return true;
    await w.tap('.sheet__head .btn', 0);
    return false;
  },
};

const samReturns: Step = {
  says: 'Sam comes back by it',
  async look(w) {
    await w.once('back', async () => {
      await (await friend()).friendNow()?.tell('back');
    });
    return samPlays() && w.seen('back', 2500);
  },
};

/** From the game's screen: the link, then the QR code too if `qr`, then Sam. */
const inviteToTable = (qr: boolean): Step => ({
  says: qr ? 'Invite Sam: the link, then the QR code' : 'Invite Sam',
  async look(w) {
    if (!atTable()) {
      if (find('.invite__copy')) await w.tap('.invite__copy', 1200);
      else await w.tap('.seating__row--invite');
      return false;
    }
    if (qr && w.n === null) {
      if (!find('.invite__qr')) await w.tap('.invite__show', 1200);
      else if (w.seen('qr', 2500)) w.n = 1;
      return false;
    }
    if (find('.invite')) {
      if (sam()) await w.tap('.sheet__head .btn', 800);
      return false;
    }
    return !!sam() && w.seen('sam', SEE_MS);
  },
});

/** Set a rule in whichever menu this screen has. `n` counts it: 1 once it is as asked and has been seen. */
const setRule = (says: string, change: (game: GameKey) => { key: string; choice: number } | null): Step => ({
  says,
  async look(w) {
    const to = change(w.game);
    if (!to) return true;
    const choice = document.querySelectorAll<HTMLElement>(`.rules__rule[data-rule="${to.key}"] .rules__choice`)[to.choice];
    if (!choice) {
      if (w.n === 1) return w.seen('shut', 500);
      await w.tap('.seating__row--rules');
      return false;
    }
    if (choice.getAttribute('aria-checked') !== 'true') await w.tap(choice, 700);
    else if (w.seen('set', 1300)) {
      w.n = 1;
      await w.tap('.sheet__head .btn', 0);
    }
    return false;
  },
});

/** Look at your own rules, and see that the one you set is as you left it. */
const stillMine: Step = {
  says: 'My house rules, as I left them',
  async look(w) {
    const to = toChange(w.game);
    if (!to) return true;
    const choice = document.querySelectorAll<HTMLElement>(`.rules__rule[data-rule="${to.key}"] .rules__choice`)[to.choice];
    if (!choice) {
      if (w.n === 1) return true;
      await w.tap('.seating__row--rules');
      return false;
    }
    if (choice.getAttribute('aria-checked') !== 'true') await w.once('lost', () => w.wrong(`my rule ${to.key} was not kept`));
    if (w.seen('still', 1800)) {
      w.n = 1;
      await w.tap('.sheet__head .btn', 0);
    }
    return false;
  },
};

const samChangesRule: Step = {
  says: 'Sam changes a rule',
  async look(w) {
    await w.once('rule', async () => {
      const f = (await friend()).friendNow();
      await f?.tell('rule');
    });
    if (!find('.rules')) {
      if (w.n === 1) return true;
      await w.tap('.seating__row--rules');
    } else if (w.seen('news', 3000)) {
      w.n = 1;
      await w.tap('.sheet__head .btn', 0);
    }
    return false;
  },
};

const ready: Step = {
  says: 'Ready',
  async look(w) {
    if (playing()) return true;
    if (phase() === 'seating' && find('.seating__ready[aria-pressed="false"]')) await w.tap('.seating__ready', 900);
    return false;
  },
};

const hurry = (on: boolean): Step => ({ says: on ? 'Quickly now' : 'As usual', look: async () => (setHurry(on), true) });

const finish: Step = {
  says: 'Play it out',
  async look(w) {
    if (phase() === 'over') return w.seen('podium', 3000);
    await w.once('fast', async () => {
      await (await friend()).friendNow()?.tell('think 0.1 0.3');
    });
    w.player.hurry = true;
    await w.player.playOn();
    return false;
  },
};

const backToTable: Step = {
  says: 'Back to the table',
  async look(w) {
    if (phase() === 'seating') return w.seen('seating', 2000);
    await w.tap(find('.gameover__onward[aria-pressed="false"]') ?? find('.gameover__back'));
    return false;
  },
};

const rematch: Step = {
  says: 'Rematch',
  async look(w) {
    if (phase() === 'playing' && !find('.gameover')) return w.seen('again', 500);
    await w.tap('.gameover__rematch');
    return false;
  },
};

const refresh: Step = {
  says: 'Refresh, mid-hand',
  async look(w) {
    if (w.n !== null) {
      if (find('.seating__ready')) {
        w.wrong('the game’s screen after a refresh, not the hand');
        return true;
      }
      return playing() && w.seen('back', SEE_MS);
    }
    w.n = 1;
    location.reload();
    return false;
  },
};

const youLeave: Step = {
  says: 'You leave, Sam stays',
  async look(w) {
    if (!AT_HOME) await w.once('left', async () => (await friend()).YOU_LEFT.set());
    return home.look(w);
  },
};

const byTheLink: Step = {
  says: 'Back by the link',
  async look(w) {
    if (AT_HOME) {
      const code = sharedCode();
      if (code) await w.once('link', () => location.assign(roomHref(w.game, code)));
      return false;
    }
    if (!playing()) return false;
    const you = table()?.room.room?.people.find((p) => p.id === table()?.room.me?.you);
    if (you?.role === 'seated') return w.seen('mine', 1000);
    if (w.seen('covering', 2500)) await w.tap('.takeseat__btn');
    return false;
  },
};

/** As Sam's guest: a link to a table you have never been at. */
const samsLink = (mid: boolean): Step => ({
  says: mid ? 'Sam’s link, mid-hand' : 'Sam’s link, between matches',
  async look(w) {
    if (AT_HOME) {
      await w.once('open', async () => {
        const code = await (await friend()).samsTable(w.game, mid);
        location.assign(roomHref(w.game, code));
      });
      return false;
    }
    if (!mid) return phase() === 'seating' && w.seen('arrived', 2500);
    if (!playing()) return false;
    if (find('.takeseat__btn')) {
      if (w.seen('watching', 3500)) await w.tap('.takeseat__btn');
      return false;
    }
    return w.seen('mine', 1000);
  },
});

/** A link to a table that has expired. */
const packedUp: Step = {
  says: 'An old link: the table has packed up',
  async look(w) {
    if (AT_HOME) {
      await w.once('open', async () => {
        // This page's rooms are real ones until a table's page opens; the next page's are pretend, and have no such table.
        location.assign(roomHref(w.game, pretendCode()));
      });
      return false;
    }
    const play = find('.seating--note .btn--play');
    if (play) {
      if (w.seen('packed', 2500)) await w.tap(play, 0);
      return false;
    }
    return !!find('.seating__middle') && w.seen('screen');
  },
};

export interface Part {
  title: string;
  steps: readonly Step[];
}
const PLAY_ON = [hurry(true), ready, finish] as const;

export const PARTS: readonly Part[] = [
  // The owner's list, in the owner's order: its steps 1 to 8, 9 to 16, and 17 to 19.
  { title: 'Play, go Home, resume', steps: [afresh, goToGame, playNow, cards(2), home, goToGame, resume('after going Home'), cards(2)] },
  {
    title: 'Invite Sam to a hand',
    steps: [
      afresh,
      goToGame,
      playNow,
      cards(2),
      home,
      goToGame,
      resume('after going Home'),
      inviteToHand,
      samSits,
      cards(2),
      samLeaves,
      linkAgain,
      samReturns,
      cards(1),
      { ...samLeaves, says: 'Sam leaves for good' },
      home,
      goToGame,
      nothingToResume,
    ],
  },
  {
    title: 'A table from the start',
    steps: [
      afresh,
      goToGame,
      inviteToTable(true),
      samChangesRule,
      setRule('Table Rules: the shortest game', (game) => (SHORTEST[game] ? toChange(game) : null)),
      ...PLAY_ON,
      backToTable,
      hurry(false),
      { ...ready, says: 'Ready again: a second match' },
      cards(1),
    ],
  },
  { title: 'You leave, Sam stays', steps: [afresh, goToGame, inviteToTable(false), ready, cards(1), youLeave, byTheLink, cards(1)] },
  { title: 'You are the guest', steps: [afresh, samsLink(false), ready, cards(1), home, samsLink(true), cards(1), home, packedUp] },
  {
    title: 'My house rules, refresh, Rematch',
    steps: [
      afresh,
      goToGame,
      setRule('My house rules: change one', toChange),
      playNow,
      cards(1),
      refresh,
      cards(1),
      home,
      goToGame,
      stillMine,
      { ...playNow, says: 'Play now, over a paused game' },
      cards(1),
      home,
      goToGame,
      inviteToTable(false),
      samChangesRule,
      home,
      goToGame,
      { ...stillMine, says: 'My house rules, whatever Sam did at the table' },
      hurry(true),
      { ...playNow, says: 'Play now, by my rules' },
      finish,
      rematch,
      hurry(false),
      cards(1),
    ],
  },
];
/** How many steps into a part *Back* starts it again, rather than going to the one before: past Home and the game's screen. */
export const STARTED = 2;

/** Where the walk is, for the demo's tab: *2/6 Sam takes a seat*. */
export function walkSays(): string {
  const { tour } = demo();
  const step = tour && PARTS[tour.part]?.steps[tour.step];
  return step ? `${tour.part + 1}/${PARTS.length} ${step.says}` : '';
}

export class Tour {
  private walk: { at: string; walk: Walk } | null = null;
  constructor(private readonly player: Walker) {}

  async look(): Promise<void> {
    const d = demo();
    const game = nextGame(d);
    const { part, step } = d.tour!;
    const steps = PARTS[part]?.steps;
    if (!steps) return this.player.count();
    const now = steps[step];
    const at = `${d.done}:${part}:${step}`;
    if (!now) return setDemo({ tour: { part, step: 0, n: null } });
    if (this.walk?.at !== at) this.walk = { at, walk: new Walk(this.player, game, at) };
    // A notice in front of everything, the first time a browser plays.
    const notice = find('.disclosure__card .btn--primary');
    if (notice) return this.walk.walk.tap(notice, SEE_MS);
    if (!(await now.look(this.walk.walk))) return;
    this.player.hurry = false;
    // The next one starts with nothing to remember. Past the last part, on to the next game.
    if (step + 1 < steps.length) setDemo({ tour: { part, step: step + 1, n: null } });
    else if (part + 1 < PARTS.length) setDemo({ tour: { part: part + 1, step: 0, n: null } });
    else this.player.count();
  }
}
