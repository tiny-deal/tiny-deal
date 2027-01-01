// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Shared plumbing for the smoke suite: where Chromium is, where screenshots
 * go, how a page is opened, and how a probe asserts.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices } from 'playwright';
import { GAME_PATHS } from './games.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Screenshots land here; gitignored, safe to delete. */
export const OUT = process.env.SMOKE_OUT ?? join(here, 'out');
mkdirSync(OUT, { recursive: true });

/**
 * The preview server's port. Set SMOKE_PORT to run two suites at once (two
 * agents in two worktrees): each needs its own server, or one tests the
 * other's build without knowing it.
 */
export const PORT = Number(process.env.SMOKE_PORT ?? 4173);
export const BASE = process.env.SMOKE_URL ?? `http://localhost:${PORT}`;

/**
 * Playwright's own download is skipped in some environments (a preinstalled
 * browser is provided instead), so prefer an explicit path when one exists.
 */
export function launchOptions() {
  for (const p of [process.env.SMOKE_CHROMIUM, '/opt/pw-browsers/chromium']) {
    if (p && existsSync(p)) return { executablePath: p };
  }
  return {};
}

export const VIEWS = {
  phone: { ...devices['Pixel 7'] },
  laptop: { viewport: { width: 1366, height: 768 } },
  short: { viewport: { width: 1366, height: 600 } },
  desktop: { viewport: { width: 1920, height: 1080 } },
};

/** Every game, by the path it lives at (games.mjs holds the list). */
export const GAMES = GAME_PATHS;

/**
 * Open a page with preferences already in storage (so no deal is dealt before
 * the speed is set) and wait for the table.
 */
export async function open(browser, { view = 'laptop', game = 'whist', path, prefs = {} } = {}) {
  const ctx = await browser.newContext(typeof view === 'string' ? VIEWS[view] : view);
  const page = await ctx.newPage();
  const p = { confirmPlays: 'never', speed: 'fast', ...prefs };
  await page.addInitScript((v) => {
    try {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify(v));
    } catch {
      /* private mode: the game still runs */
    }
  }, p);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto(BASE + (path ?? GAMES[game]));
  // A local table is a room now (docs/plans/02-unify.md): a deal link or a
  // resumed mid-hand save is seeded straight into play, but a truly fresh
  // landing opens at seating (tap Ready), and if this browser is the first
  // game's Dealer — which, alone, it always is — the deal itself waits for
  // its own tap too, exactly as any room's Dealer deals (docs/flows.md).
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  const deal = page.getByRole('button', { name: 'Deal', exact: true });
  if (await deal.count()) await deal.click();
  return page;
}

/**
 * From a game's own screen to a table others can reach: Invite friends, then *Show QR code* or *Copy link*, either of which
 * opens the table and goes there, where the panel comes up again. It is closed here.
 */
export async function openTable(page, how = 'show') {
  await page.locator('.seating__row--invite').click();
  await page.locator(`.invite__${how}`).click();
  await page.waitForURL(/[?&]table/, { timeout: 15_000 });
  await page.waitForSelector('.sheet .invite');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.invite', { state: 'detached' });
  await page.waitForSelector('.seating__table');
}

/** Turn one house rule, in whichever menu this screen has, and shut it. */
export async function setRule(page, key, label) {
  await page.locator('.seating__row--rules').click();
  await page.locator(`.rules__rule[data-rule="${key}"]`).getByRole('radio', { name: label, exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.rules', { state: 'detached' });
}

export function shot(page, name, clip) {
  return page.screenshot({ path: join(OUT, `${name}.png`), ...(clip ? { clip } : {}) });
}

/** Collects assertions for one probe. */
export class Checks {
  constructor(probe) {
    this.probe = probe;
    this.failures = [];
    this.count = 0;
  }
  /** `ok` truthy passes; `detail` is printed on failure (an object is JSON'd). */
  check(label, ok, detail) {
    this.count++;
    if (ok) return true;
    const d = detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
    this.failures.push(`${label}${d}`);
    return false;
  }
  equal(label, actual, expected) {
    return this.check(label, actual === expected, { actual, expected });
  }
}

/**
 * Where a finger can touch an element: the point furthest inside the part of it that nothing covers, as an offset
 * into its box, how far from the nearest cover or edge it is (px), and what lies over the rest. A fanned card is
 * turned, so its box's corner is not on it: the corner of the steepest card in a fan is its neighbour's.
 * Null when no point of it can be touched. Runs in the page.
 */
export function touchable(el) {
  const r = el.getBoundingClientRect();
  const step = Math.max(2, Math.min(r.width, r.height) / 16);
  const nx = Math.floor(r.width / step);
  const ny = Math.floor(r.height / step);
  const over = {};
  const mine = [];
  for (let j = 0; j <= ny; j++) {
    mine.push([]);
    for (let i = 0; i <= nx; i++) {
      const hit = document.elementFromPoint(r.left + (i + 0.5) * (r.width / (nx + 1)), r.top + (j + 0.5) * (r.height / (ny + 1)));
      const on = !!hit && el.contains(hit);
      mine[j].push(on);
      if (!on && hit) {
        const name = hit.closest('[data-card]')?.dataset.card ?? (typeof hit.className === 'string' && hit.className ? hit.className : hit.tagName);
        over[name] = (over[name] ?? 0) + 1;
      }
    }
  }
  // The most room round it: how many cells of its own reach out on every side.
  let best = null;
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      if (!mine[j][i]) continue;
      let d = 1;
      const all = (d) => {
        for (let y = j - d; y <= j + d; y++) for (let x = i - d; x <= i + d; x++) if (!mine[y]?.[x]) return false;
        return true;
      };
      while (all(d)) d++;
      if (!best || d > best.d) best = { d, i, j };
    }
  const covers = Object.entries(over).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (!best) return { at: null, covers };
  const cell = r.width / (nx + 1);
  return { at: { x: (best.i + 0.5) * cell, y: (best.j + 0.5) * (r.height / (ny + 1)) }, room: (best.d - 0.5) * cell, covers };
}

/**
 * Tap a card where a thumb would: on the part of it that shows, wherever its fan has turned it. A card with no part a
 * finger can reach is a card a player cannot play, so that throws, saying what covers it. The table may be moving under
 * it, so the point is found again until the tap lands.
 */
export async function tapCard(locator, { tries = 5 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    const spot = await locator.evaluate(touchable, undefined, { timeout: 30_000 });
    if (spot.at) {
      try {
        await locator.click({ position: spot.at, timeout: 1500 });
        return;
      } catch (e) {
        last = String(e).split('\n').find((l) => /intercepts|not stable|detached|not enabled/.test(l)) ?? String(e).split('\n')[0];
      }
    } else {
      last = `nothing of it shows; over it: ${spot.covers.slice(0, 4).join(', ') || 'the edge of the screen'}`;
      await locator.page().waitForTimeout(400);
    }
  }
  const card = await locator.getAttribute('data-card', { timeout: 1000 }).catch(() => null);
  throw new Error(`cannot tap the ${card ?? 'card'}: ${last}`);
}

export const wait = (page, ms) => page.waitForTimeout(ms);

/**
 * Everything a driver needs about the Euchre table, in one round trip. Polling
 * this beats five separate locator calls per step by an order of magnitude.
 */
export const euchreState = (page) =>
  page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.innerText ?? '';
    const byText = (sel, re) => [...document.querySelectorAll(sel)].some((e) => re.test(e.innerText));
    return {
      bidding: !!document.querySelector('.bid'),
      // Careful: Deal and Play share the .btn--play class, so match the
      // label, not just the class, or the driver clicks past a hand ending.
      playButton: [...document.querySelectorAll('.estatus .btn--play')].map((b) => b.innerText).find((t) => /^(Play|Premove|Discard)\b/.test(t)) ?? null,
      /* The next hand is yours to deal. (An AI dealer deals by itself.) */
      nextHand: byText('.estatus .btn', /^Deal$/),
      /* Who the table is waiting on to deal, when it is not you. */
      dealer: document.querySelector('.estatus [data-waits-on]')?.dataset.waitsOn ?? null,
      mine: !!document.querySelector('.eseat--bottom.eseat--active'),
      discarding: /Discard/i.test(text('.estatus')),
      cards: document.querySelectorAll('.ehand .card--playable').length,
      status: text('.strip__status'),
    };
  });

/** Is it the human's turn? Premovable cards look playable, so ask the table. */
export async function whistMyTurn(page) {
  const t = (await page.locator('.status').innerText().catch(() => '')).trim();
  return /^Your (lead|play)$/.test(t);
}
export const euchreMyTurn = (page) => euchreState(page).then((s) => s.mine);

/**
 * One step of a Euchre hand with confirm off: bid, discard, play, or deal the
 * next hand when it is yours to deal. Returns what it did, or null if there
 * was nothing to do. It always takes the bid (Pass is gold, but a driver that
 * passes never reaches the play), and confirms a discard, which always asks.
 */
export async function euchreStep(page, state) {
  const s = state ?? (await euchreState(page));
  if (s.bidding) {
    const order = page.locator('.bid button', { hasText: /^(Order|Pick) it up/ });
    if (await order.count()) await order.click();
    else await page.locator('.bid button.btn--suit').first().click();
    return 'bid';
  }
  if (s.nextHand) {
    await page.locator('.estatus .btn', { hasText: /^Deal$/ }).click();
    return 'nextHand';
  }
  if (s.playButton && /^Discard/.test(s.playButton)) {
    await page.locator('.estatus .btn--play', { hasText: /^Discard/ }).click();
    return 'discard';
  }
  if (s.mine && s.cards > 0) {
    await tapCard(page.locator('.ehand .card--playable').first());
    return s.discarding ? 'discard' : 'play';
  }
  return null;
}

/** Is this element the top thing at its own centre? Catches a button under an outline. */
export const uncovered = (locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el.contains(hit) ? true : (hit?.className || hit?.tagName || 'nothing');
  });

/** What a table shows that isn't wholly on its felt: a chip half off the edge, a name past the side. At rest only. */
export const offFelt = (page) =>
  page.evaluate(() => {
    const felt = document.querySelector('.felt').getBoundingClientRect();
    const shown = document.querySelectorAll('.table :is(.card:not(.card--ghost), .chip, .trumpchip, .kit-name__text, .kit-puck, .kit-tallies > *, .kit__actions :is(button, .status__text), .kit-phase > *)');
    return [...shown].flatMap((e) => {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return [];
      return r.left < felt.left - 1 || r.right > felt.right + 1 || r.top < felt.top - 1 || r.bottom > felt.bottom + 1 ? [`${e.className} "${e.innerText.trim()}"`] : [];
    });
  });

/** Poll until `fn()` is true. Returns false on timeout rather than throwing. */
export async function until(page, fn, { tries = 60, every = 150 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (await fn()) return true;
    await wait(page, every);
  }
  return false;
}

/**
 * A local table shows an action's effect the moment it applies; the room's
 * own log write, which is what a reload actually resumes from, follows a
 * beat behind (docs/plans/02-unify.md). Wait until a save key stops
 * changing — two reads in a row come back identical — before reloading, or
 * an in-flight write can be missed and a resume falls back to a fresh deal.
 */
export async function waitForSteady(page, key, { tries = 40, every = 150 } = {}) {
  let prev;
  for (let i = 0; i < tries; i++) {
    const cur = await page.evaluate((k) => localStorage.getItem(k), key);
    if (cur !== null && cur === prev) return true;
    prev = cur;
    await wait(page, every);
  }
  return false;
}

/**
 * Where every seat's won tricks lie, checked every frame from `watchPiles`
 * on: `pilesReport` returns the seats whose piles were seen and every
 * sighting out of place.
 *
 * - Two seats (German Whist, Schnapsen): on the seat's own left, as it faces
 *   the middle.
 * - Three and four seats (plan 18): on the line from the seat's hand to the
 *   middle of the trick, between the two, within a card's width of the line;
 *   in Ninety-Nine just to the seat's left of it, the bid being on its right.
 */
export const watchPiles = (page) =>
  page.evaluate(() => {
    window.__piles = { seats: new Set(), wrong: [] };
    const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
    const tick = () => {
      const table = document.querySelector('.table');
      const two = !!document.querySelector('.kit--2');
      const three = !!document.querySelector('.kit--3');
      const slots = [...document.querySelectorAll('[data-anchor^="slot-"]')].map((e) => mid(e.getBoundingClientRect()));
      const cw = document.querySelector('[data-anchor^="slot-"]')?.getBoundingClientRect().width ?? 50;
      for (const pile of document.querySelectorAll('.kit-pile')) {
        if (!pile.querySelector('.kit-pile__card:not(.card--ghost)')) continue;
        const at = pile.closest('[data-anchor^="place-"], [data-anchor^="pile-"]')?.dataset.anchor;
        const seat = Number(at?.split('-')[1]);
        const seatEl = document.querySelector(seat === 0 ? '[data-anchor="hand"]' : `[data-anchor="seat-${seat}"]`);
        if (!table || !seatEl || Number.isNaN(seat) || slots.length === 0) continue;
        // The middle: the table's for two seats, the trick's for more.
        const [cx, cy] = two ? mid(table.getBoundingClientRect()) : [slots.reduce((a, s) => a + s[0], 0) / slots.length, slots.reduce((a, s) => a + s[1], 0) / slots.length];
        // A side hand's box is its reserved room; its cards are what a player sees.
        const cards = [...seatEl.querySelectorAll('.card')].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0);
        const box = cards.length ? { left: Math.min(...cards.map((b) => b.left)), top: Math.min(...cards.map((b) => b.top)), right: Math.max(...cards.map((b) => b.right)), bottom: Math.max(...cards.map((b) => b.bottom)) } : seatEl.getBoundingClientRect();
        const [sx, sy] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
        const [px, py] = mid(pile.getBoundingClientRect());
        window.__piles.seats.add(seat);
        if (two) {
          // Facing the middle, along the dominant axis; left is that turned a quarter anticlockwise.
          const [dx, dy] = Math.abs(cx - sx) > Math.abs(cy - sy) ? [Math.sign(cx - sx), 0] : [0, Math.sign(cy - sy)];
          const side = (px - sx) * dy + (py - sy) * -dx;
          if (side <= 0) window.__piles.wrong.push({ seat, side: Math.round(side) });
          continue;
        }
        const len = Math.hypot(cx - sx, cy - sy);
        const [ux, uy] = [(cx - sx) / len, (cy - sy) / len];
        const along = ((px - sx) * ux + (py - sy) * uy) / len;
        const left = (px - sx) * uy + (py - sy) * -ux;
        const ok = along > 0.05 && along < 0.98 && Math.abs(left) < cw * 0.9 && (!three || left > 0);
        if (!ok) window.__piles.wrong.push({ seat, along: +along.toFixed(2), left: Math.round(left), cw: Math.round(cw) });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
export const pilesReport = (page) => page.evaluate(() => ({ seats: [...window.__piles.seats].sort(), wrong: window.__piles.wrong.slice(0, 3), wrongCount: window.__piles.wrong.length }));

/** Player Settings is three tabs (Play, Look, More): after opening the gear, go to the one a check needs. */
export async function settingsTab(page, name) {
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.count()) > 0) {
    await tab.click();
    await page.waitForTimeout(150);
  }
}

/** A room server that knows nothing but this suite: `src/rooms/dev.ts`, in memory, on a port of its own. `env`: dev.ts's own switches. */
export async function roomsServer(port, env = {}) {
  const api = `http://localhost:${port}`;
  const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: join(here, '..', '..'), env: { ...process.env, ROOMS_PORT: String(port), ...env }, stdio: 'ignore', detached: true });
  let up = false;
  for (let i = 0; i < 80 && !up; i++) {
    up = await fetch(`${api}/rooms/ZZZZZZ`).then(() => true, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 250));
  }
  return {
    api,
    up,
    stop() {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    },
  };
}

/**
 * A browser for a probe that must get through whole hands in every game: the app's own waits (an AI's beat, a trick's
 * linger) run `times` faster and cards don't fly (reduced motion). What happens, and in what order, is unchanged; how
 * it looks and moves is for the probes that watch at the real speed (`origins`, `landing`).
 */
export async function quickContext(browser, view, { api, times = 5, prefs = {} } = {}) {
  const ctx = await browser.newContext({ ...(typeof view === 'string' ? VIEWS[view] : view), reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([api, times, prefs]) => {
      if (api) window.__whimsyRoomsUrl = api;
      const real = window.setTimeout;
      window.setTimeout = (fn, ms, ...rest) => real(fn, (ms ?? 0) / times, ...rest);
      try {
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', ...prefs }));
        localStorage.setItem('whimsy-whist:disclosed:v4', '1');
      } catch {
        /* no storage: the probe fails loudly at its first check */
      }
    },
    [api ?? null, times, prefs],
  );
  return ctx;
}

/**
 * One move at any game's table, for whoever sits there: the button on the felt if there is one, else a card. It knows
 * no game: a table where this finds nothing to do, and never does, is a table a player is stuck at. Returns what it
 * did, or null.
 */
export async function anyMove(page) {
  const move = await page.evaluate(() => {
    const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const table = document.querySelector('.stage .table');
    if (!table || table.closest('[inert]') || document.querySelector('.gameover')) return null;
    document.querySelectorAll('[data-probe-move]').forEach((e) => e.removeAttribute('data-probe-move'));
    // A seat's name is a button too (it moves an AI's level on), and a card is one: neither is an action; nor is a way out of the game (`data-leaves`).
    const buttons = [...table.querySelectorAll('button:not(:disabled)')].filter((b) => seen(b) && !b.closest('.kit-name, [data-leaves]') && !b.matches('.card, [data-card]'));
    // The one that commits what is chosen first; offered but off, it is waiting for cards to be chosen. Then whatever
    // is offered first that is not declining.
    const commit = buttons.find((b) => b.matches('.btn--play'));
    const choosing = !commit && [...table.querySelectorAll('.btn--play:disabled')].some(seen);
    const pick = choosing ? null : (commit ?? buttons.find((b) => !/^(Pass|Fold)\b/.test(b.innerText)) ?? buttons[0]);
    if (pick) {
      pick.dataset.probeMove = '';
      return { kind: 'button', what: pick.innerText.trim().replace(/\s+/g, ' ') };
    }
    const card = [...table.querySelectorAll('[data-anchor="hand"] .card--playable:not(.card--selected, .card--premove, .card--ghost)')].find(seen);
    if (!card || table.querySelector('[data-anchor="hand"] .card--premove')) return null;
    card.dataset.probeMove = '';
    return { kind: 'card', what: card.dataset.card };
  });
  if (!move) return null;
  const at = page.locator('[data-probe-move]').first();
  try {
    if (move.kind === 'card') await tapCard(at, { tries: 2 });
    else await at.click({ timeout: 2000 });
  } catch (e) {
    // Gone, or no longer offered, because the table moved on: not a move. Still offered and out of reach: a player stuck.
    const offered = await page.evaluate(() => !!document.querySelector('[data-probe-move]:not(:disabled):is(:not(.card), .card--playable)'));
    if (!offered) return null;
    return { ...move, blocked: String(e).split('\n')[0] };
  }
  return move;
}

/** Which hand the table is on (the strip's `data-hand`; 1 for a game dealt once), and whether its game is over. */
export const progress = (page) => page.evaluate(() => ({ hand: Number(document.querySelector('.strip[data-hand]')?.dataset.hand ?? 1), over: !!document.querySelector('.gameover') }));
