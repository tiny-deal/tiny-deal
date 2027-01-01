// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's Premium Bids, chosen at the table (docs/rules-ninety-nine.md, *Table rules*; ADR 0010). It runs its own
 * rooms API (`src/rooms/dev.ts`, in memory), as room.mjs does, and asserts:
 *
 * - at seating the rule is there, on *On*, and a tap goes round its three choices;
 * - *Off*: nobody is asked to declare or reveal, and the first card follows the bids;
 * - *Call Trump*: Declare asks for a suit, Back takes it back, and the bid that stands sets the trump on the table;
 * - two browsers, one room, by *Call Trump*: both name a suit, neither hears of the other's before both have, and both
 *   screens then show the same trump, the one the standing bid named.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, tapCard, until, wait, openTable } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, apart from the preview's and the other room probes'.
const PORT = Number(process.env.SMOKE_ROOMS_PREMIUMS_PORT ?? 8797);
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
  const ctx = await browser.newContext(VIEWS[view]);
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

const button = (page, name) => page.locator('.nnaction').getByRole('button', { name, exact: true });
const shows = (page, name) => button(page, name).isVisible().catch(() => false);
const phase = (page) => page.evaluate(() => document.querySelector('[data-phase-label]')?.innerText ?? '');
const trump = (page) => page.evaluate(() => document.querySelector('[data-trump]')?.getAttribute('data-trump') ?? null);

/** Deal if it is yours to, and set three aside once asked. */
async function bid(page) {
  const ready = await until(page, async () => {
    if (await shows(page, 'Deal')) await button(page, 'Deal').click({ timeout: 1000 }).catch(() => {});
    return (await page.locator('.nnhand .card--playable').count()) === 12;
  }, { tries: 120 });
  if (!ready) return false;
  for (const i of [0, 4, 8]) await tapCard(page.locator('.nnhand .card--playable').nth(i));
  await page.locator('.nnaction .btn--play').click();
  return true;
}

export default {
  name: 'premiums',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());

      // --- At seating, then a table without premium bids.
      const s = await browserAt(browser, 'phone', '/ninety-nine');
      await s.waitForSelector('.seating__row--rules');
      await s.locator('.seating__row--rules').click();
      const choices = s.locator('.rules__rule[data-rule="premium"] .rules__choice');
      check('the menu offers Premium Bids: Off, On, Call Trump, and starts at On', (await choices.allInnerTexts()).join() === 'Off,On,Call Trump' && (await s.locator('.rules__rule[data-rule="premium"] [aria-checked="true"]').innerText()) === 'On', await choices.allInnerTexts());
      await choices.first().click();
      await wait(s, 300);
      await shot(s, 'premiums-seating-phone');
      await s.keyboard.press('Escape');
      await s.waitForSelector('.rules', { state: 'detached' });
      await s.locator('.seating__ready').click();
      // Every phase the table is ever in, watched from before the bids.
      await s.evaluate(() => {
        window.__phases = new Set();
        const tick = () => {
          window.__phases.add(document.querySelector('[data-phase-label]')?.innerText.split('\n')[0] ?? '');
          requestAnimationFrame(tick);
        };
        tick();
      });
      check('off: you bid', await bid(s));
      const led = await until(s, async () => (await s.locator('.nntrick .card:not(.card--ghost)').count()) > 0 || (await s.locator('.nnhand .card--playable').count()) === 9, { tries: 80 });
      const phases = await s.evaluate(() => [...window.__phases]);
      check('off: play follows the bids, and nobody is asked for a premium', led && phases.includes('Sealing Bids') && !phases.includes('Premium Bidding'), phases);
      check('off: every seat’s three lie down', (await s.locator('.kit-pins__card').count()) === 9, await s.locator('.kit-pins__card').count());
      check('off: no console errors', s.errors.length === 0, s.errors.slice(0, 3));
      await s.context().close();

      // --- Alone, the bid that stands calls trump.
      const c = await browserAt(browser, 'phone', '/ninety-nine?go=play&rules=premium:calls');
      check('calls: you bid', await bid(c));
      check('calls: you are asked', await until(c, () => shows(c, 'Declare'), { tries: 80 }));
      check('calls: the table says what is at stake', /Declare 30 · Reveal 60 · Call trump/.test(await phase(c)), await phase(c));
      await button(c, 'Declare').click();
      const suits = await c.locator('.nnaction .btn--suit').allInnerTexts();
      check('calls: Declare asks for a suit', suits.join('') === '♦♠♥♣' && /^Call Trump/.test(await phase(c)), { suits, phase: await phase(c) });
      const fits = await c.evaluate(() => [...document.querySelectorAll('.nnaction .btn')].every((b) => b.getBoundingClientRect().left >= 0 && b.getBoundingClientRect().right <= innerWidth));
      check('calls: the suits and Back fit a phone', fits);
      await shot(c, 'premiums-call-phone');
      await button(c, 'Back').click();
      check('calls: Back takes it back', await shows(c, 'Reveal'));
      await button(c, 'Reveal').click();
      await button(c, 'Call hearts trump').click();
      // The first deal has no trump of its own, and no reveal of another's comes before one: whoever stands named it.
      check('calls: the bid that stands sets the trump', await until(c, async () => ['S', 'H', 'D', 'C'].includes(await trump(c)), { tries: 80 }), await trump(c));
      await shot(c, 'premiums-called-phone');
      check('calls: no console errors', c.errors.length === 0, c.errors.slice(0, 3));
      await c.context().close();

      // --- Two browsers, one room.
      const a = await browserAt(browser, 'laptop', '/ninety-nine?rules=premium:calls');
      await a.waitForSelector('.seating__ready');
      await openTable(a);
      const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
      const b = await browserAt(browser, 'phone', `/ninety-nine?room=${code}`);
      await b.waitForSelector('.seating__table');
      check('room: both are there, by Call Trump', await until(a, async () => { const { room } = await poll(code); return room.people.length === 2 && room.rules.premium === 'calls'; }, { tries: 60 }));
      await a.locator('.seating__ready').click();
      await b.locator('.seating__ready').click();
      await a.waitForSelector('.table', { timeout: 20000 });
      await b.waitForSelector('.table', { timeout: 20000 });
      // Whichever of them deals first, both are asked together.
      check('room: both bid', (await Promise.all([bid(a), bid(b)])).every(Boolean));
      check('room: both are asked at once', (await Promise.all([a, b].map((p) => until(p, () => shows(p, 'Declare'), { tries: 120 })))).every(Boolean));
      await button(a, 'Declare').click();
      await button(a, 'Call spades trump').click();
      await wait(b, 1500);
      check('room: one answer in, the other hears nothing of it', (await trump(b)) === 'none' && (await shows(b, 'Declare')), await trump(b));
      await button(b, 'Declare').click();
      await button(b, 'Call clubs trump').click();
      const both = async () => [await trump(a), await trump(b)];
      const settled = await until(a, async () => (await both()).every((t) => t !== 'none' && t !== null), { tries: 100 });
      // By the log: a reveal over a declare, then the seat nearest the dealer's left.
      const { room, actions } = await poll(code);
      const offers = actions.filter((e) => e.action.type === 'offer').map((e, i) => ({ i, ...e.action }));
      const stands = offers.sort((x, y) => (y.declaration === 'reveal') - (x.declaration === 'reveal') || x.i - y.i)[0];
      check('room: both screens show the trump the standing bid named', settled && offers.length >= 2 && (await both()).every((t) => t === stands.trump), { both: await both(), offers, dealer: room.games[0].dealer });
      check('room: the log opens with the rule', actions[0].action.type === 'rules' && actions[0].action.set.premium === 'calls', actions[0]);
      await shot(b, 'premiums-room-phone');
      check('room: no console errors', a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3));
      await a.context().close();
      await b.context().close();
    } finally {
      try {
        process.kill(-server.pid);
      } catch {
        /* already gone */
      }
    }
  },
};
