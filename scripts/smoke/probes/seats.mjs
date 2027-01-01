// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How many sit at Oh Sh*t, chosen at the table (docs/decisions/0014-the-table-chooses-its-seats.md). It runs its own
 * rooms API (`src/rooms/dev.ts`, in memory), as room.mjs does, and asserts:
 *
 * - at seating a tap goes round 5, 6, 4, and the chairs around the table are that many;
 * - alone at 4 and at 6: the table has that many, nothing on it reaches past a small phone or another seat's column, a
 *   hand plays through, and a reload brings the same table back;
 * - two browsers, one room: one of them sets six, both see it, both play a hand at it on tables that agree;
 * - five people at five: four is not offered to them, and a sixth watches until the table is made six.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, tapCard, until, wait, openTable, setRule } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, apart from the preview's and the other room probes'.
const PORT = Number(process.env.SMOKE_ROOMS_SEATS_PORT ?? 8799);
const API = `http://localhost:${PORT}`;

const poll = async (code) => (await fetch(`${API}/rooms/${code}?since=0`)).json();

async function apiUp() {
  for (let i = 0; i < 80; i++) {
    try {
      await fetch(`${API}/rooms/ZZZZZZ`);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return false;
}

async function browserAt(browser, view, path) {
  const ctx = await browser.newContext(VIEWS[view] ?? view);
  const page = await ctx.newPage();
  await page.addInitScript((api) => {
    window.__whimsyRoomsUrl = api;
    try {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    } catch {
      /* the probe would fail loudly below */
    }
  }, API);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(BASE + path);
  return page;
}

/** How many seats the menu says, looked up and shut again. */
const said = async (page) => {
  await page.locator('.seating__row--rules').click();
  const at = await page.locator('.rules__rule[data-rule="seats"] [aria-checked="true"]').innerText();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.rules', { state: 'detached' });
  return `Seats: ${at}`;
};
/** The chairs at seating, you among them, by where each is drawn: two in one place would count once. */
const chairs = (page) =>
  page.evaluate(() => new Set([...document.querySelectorAll('.seating__table .seat-s')].map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; })).size);

const state = (page) =>
  page.evaluate(() => ({
    hand: document.querySelector('.strip')?.getAttribute('data-hand') ?? null,
    others: document.querySelectorAll('.kit5__col').length,
    columns: document.querySelectorAll('.strip__col').length,
    results: document.querySelectorAll('.osbid--made, .osbid--missed').length,
  }));

/** What reaches past the felt, or into the next seat's column: names, results and tricks taken, by what is drawn (the columns' own boxes overlap a little on purpose). */
const strays = (page) =>
  page.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('page');
    for (const part of ['.kit-name__text', '.osbid', '.kit5__pile .card']) {
      const rs = [...document.querySelectorAll('.kit5__col')].map((c) => c.querySelector(part)?.getBoundingClientRect()).filter((r) => r && r.width > 0);
      rs.forEach((r, i) => {
        if (r.left < 0 || r.right > innerWidth) out.push(`${part} ${i} off the felt`);
        if (i > 0 && r.left < rs[i - 1].right - 1) out.push(`${part} ${i} over ${i - 1}`);
      });
    }
    return out;
  });

/** One step for this browser, if anything is its to do. */
async function step(page) {
  const go = page.locator('.osaction').getByRole('button', { name: 'Deal', exact: true });
  if (await go.isVisible().catch(() => false)) return go.click({ timeout: 1000 }).catch(() => {});
  const n = page.locator('.osbids__n:not([disabled])').first();
  if (await n.isVisible().catch(() => false)) return n.click({ timeout: 1000 }).catch(() => {});
  const card = page.locator('.kit5__you.eseat--active').locator('xpath=ancestor-or-self::*[contains(@class,"table")]').locator('.oshand .card--playable').first();
  if (await card.isVisible().catch(() => false)) await tapCard(card).catch(() => {});
}

/** Play on until the first hand is over on every page, `seats` bids turned to results. */
const handOver = (pages, seats) =>
  until(pages[0], async () => {
    const done = await Promise.all(pages.map(state));
    if (done.every((s) => s.results === seats)) return true;
    for (const p of pages) await step(p);
    return false;
  }, { tries: 160 });

/** The smallest phone the app is drawn for. */
const SMALL = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };

async function alone(browser, check, n) {
  const p = await browserAt(browser, SMALL, `/oh-sht?go=play&rules=seats:${n}`);
  await p.waitForSelector('.kit5__col');
  const s = await state(p);
  check(`alone at ${n}: the table and the scoreboard have ${n}`, s.others === n - 1 && s.columns === n, s);
  check(`alone at ${n}: a hand plays through`, await handOver([p], n), await state(p));
  await wait(p, 400);
  check(`alone at ${n}: every seat keeps to its own column`, (await strays(p)).length === 0, await strays(p));
  await shot(p, `seats-${n}-small`);
  const strip = () => p.locator('.strip__cols').innerText();
  const before = await strip();
  await p.reload();
  await p.waitForSelector('.kit5__col');
  check(`alone at ${n}: a reload brings the same table back`, await until(p, async () => (await state(p)).others === n - 1 && (await strip()) === before, { tries: 40 }), { before, now: await strip() });
  check(`alone at ${n}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
  await p.context().close();
}

async function atSeating(browser, check) {
  const s = await browserAt(browser, SMALL, '/oh-sht');
  await s.waitForSelector('.seating__row--rules');
  const seen = [];
  for (const [i, n] of ['5', '6', '4'].entries()) {
    await setRule(s, 'seats', n);
    await wait(s, 300);
    seen.push(`${await said(s)}, ${await chairs(s)} chairs`);
    await shot(s, `seats-seating-${i}-small`);
  }
  check('the menu sets 5, 6 or 4, and the chairs with it', seen.join('; ') === 'Seats: 5, 5 chairs; Seats: 6, 6 chairs; Seats: 4, 4 chairs', seen);
  await s.context().close();
}

async function open(browser, view = 'laptop') {
  const a = await browserAt(browser, view, '/oh-sht');
  await a.waitForSelector('.seating__ready');
  await openTable(a);
  return { a, code: await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room')) };
}

async function roomOfTwo(browser, check) {
  const { a, code } = await open(browser);
  const b = await browserAt(browser, 'phone', `/oh-sht?room=${code}`);
  await b.waitForSelector('.seating__row--rules');
  await until(a, async () => (await poll(code)).room.people.length === 2, { tries: 60 });
  await setRule(b, 'seats', '6');
  check('room: the friend sets six, and both see six chairs', await until(a, async () => (await said(a)) === 'Seats: 6' && (await chairs(a)) === 6 && (await chairs(b)) === 6, { tries: 60 }), [await said(a), await chairs(a), await chairs(b)]);
  await shot(b, 'seats-room-seating-phone');
  for (const p of [a, b]) await p.locator('.seating__ready').click();
  for (const p of [a, b]) await p.waitForSelector('.kit5__col', { timeout: 20000 });
  check('room: a hand plays through at six on both', await handOver([a, b], 6), await Promise.all([state(a), state(b)]));
  const { room, actions } = await poll(code);
  check('room: the game is six chairs, and its log opens with it', room.games[0].seats.length === 6 && actions[0].action.type === 'rules' && actions[0].action.set.seats === 6, { seats: room.games[0].seats, first: actions[0] });
  // The same six totals, each screen's turned so its own player is first.
  const totals = (p) => p.locator('.strip__total').allInnerTexts();
  const [x, y] = [await totals(a), await totals(b)];
  check('room: both screens agree on the score, each from its own seat', x.length === 6 && x.some((_, i) => [...x.slice(i), ...x.slice(0, i)].join() === y.join()), { x, y });
  await shot(b, 'seats-room-phone');
  check('room: no console errors', a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3));
  await a.context().close();
  await b.context().close();
}

async function crowd(browser, check) {
  const { a, code } = await open(browser, 'phone');
  const join = async (name) => {
    const res = await fetch(`${API}/rooms/${code}/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
    return res.json();
  };
  for (const name of ['Bea', 'Cy', 'Dot', 'Eve']) await join(name);
  const late = await join('Flo');
  const role = async () => (await poll(code)).room.people.find((p) => p.id === late.you)?.role;
  check('a sixth person at a table of five watches', (await role()) === 'watching', late);
  await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Eve'), { tries: 40 });
  await setRule(a, 'seats', '6');
  check('a table made six seats them', await until(a, async () => (await role()) === 'seated' && (await said(a)) === 'Seats: 6', { tries: 40 }), [await role(), await said(a)]);
  await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Flo'), { tries: 40 });
  await shot(a, 'seats-six-people-phone');
  await a.locator('.seating__row--rules').click();
  const offered = await a.locator('.rules__rule[data-rule="seats"] .rules__choice').evaluateAll((els) => els.map((e) => e.disabled));
  check('with six sitting there is no smaller table to choose', offered.join() === 'true,true,false', offered);
  await a.context().close();
}

export default {
  name: 'seats',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());
      await Promise.all([atSeating(browser, check), alone(browser, check, 4), alone(browser, check, 6), roomOfTwo(browser, check), crowd(browser, check)]);
    } finally {
      try {
        process.kill(-server.pid);
      } catch {
        /* already gone */
      }
    }
  },
};
