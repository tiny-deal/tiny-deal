// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Nobody is ever stuck (games.mjs: every game, a new one the day it joins that list). A game's first hand can look
 * right and its second never come: watching Ocean's Eleven waited for ever for a word nobody was going to say. So every
 * game is taken past its first hand (or to its end, a game dealt once), at five times the speed, two ways:
 *
 * - **watched**, the AIs in every seat, nobody touching it;
 * - **in a room**, two browsers in two seats and the AIs in the rest, each making whatever move its table offers
 *   (`anyMove`, which knows no game). Both screens must get there, agree on the hand, and every button and card
 *   offered must be one a finger can reach.
 *
 * Then the room's game is ended, and on both screens the game-over sheet must be whole and its two ways on, Next game
 * and Home, in reach; Next game, from both, brings back seating. PASTHAND=hearts,euchre runs only those games.
 */
import { GAMES } from '../games.mjs';
import { anyMove, BASE, progress, quickContext, roomsServer, shot, uncovered, until, wait } from '../lib.mjs';

const PORT = Number(process.env.SMOKE_ROOMS_ALL_PORT ?? 8794);
/** Stuck is a table where nothing has changed for this long, not one that is slow: a busy machine is only slow. */
const STUCK_MS = 40_000;

const past = (p) => p.hand >= 2 || p.over;

/** Step until every page is past its first hand; false once nothing on any of them has changed for STUCK_MS. */
async function untilPast(pages, step) {
  let last = '';
  let since = Date.now();
  while (Date.now() - since < STUCK_MS) {
    if ((await Promise.all(pages.map(progress))).every(past)) return true;
    await step();
    const now = (await Promise.all(pages.map((p) => p.evaluate(() => [...document.querySelectorAll('.stage .table .card')].map((c) => c.dataset.card ?? 'b').join() + (document.querySelector('.strip__status')?.textContent ?? ''))))).join('|');
    if (now !== last) {
      last = now;
      since = Date.now();
    }
  }
  return false;
}

/** What a stuck table shows, for the report. */
const scene = (page) =>
  page.evaluate(() => ({
    hand: document.querySelector('.strip[data-hand]')?.dataset.hand,
    status: document.querySelector('.strip__status')?.textContent,
    buttons: [...document.querySelectorAll('.table button:not(.card)')].map((b) => `${b.innerText.trim().replace(/\s+/g, ' ')}${b.disabled ? ' (off)' : ''}`),
    cards: document.querySelectorAll('[data-anchor="hand"] .card').length,
  }));

async function watched(browser, check, game) {
  const ctx = await quickContext(browser, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${BASE}/${game}`);
  await page.getByRole('button', { name: 'Watch instead', exact: true }).click();
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.waitForSelector('.stage__watched .table', { timeout: 20_000 }).catch(() => {});
  const got = await untilPast([page], () => wait(page, 250));
  check(`${game}, watched: the AIs play past the first hand by themselves`, got, got || (await scene(page)));
  check(`${game}, watched: no page errors`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}

async function inRoom(browser, check, api, game) {
  const open = async (view, path) => {
    const ctx = await quickContext(browser, view, { api });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    await page.goto(BASE + path);
    return page;
  };
  const a = await open('laptop', `/${game}`);
  await a.locator('.invitecard__card').click();
  await a.waitForURL(/\?table/, { timeout: 15_000 });
  await a.waitForSelector('.seating__table');
  const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
  const b = await open('phone', `/${game}?room=${code}`);
  const pages = [a, b];
  for (const [page, name] of [[a, 'Ann'], [b, 'Bea']]) {
    await page.waitForSelector('.seat-s--you');
    await page.locator('#seat-name').fill(name);
    await page.locator('#seat-name').blur();
  }
  await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Bea'));
  for (const page of pages) await page.locator('.seating__ready').click();
  for (const page of pages) await page.waitForSelector('.table', { timeout: 20_000 });

  const blocked = [];
  const moves = [0, 0];
  const got = await untilPast(pages, async () => {
    const did = await Promise.all(pages.map(anyMove));
    did.forEach((m, i) => {
      if (m?.blocked) blocked.push(`${i ? 'phone' : 'laptop'}: ${m.what}: ${m.blocked}`);
      else if (m) moves[i]++;
    });
    if (!did.some(Boolean)) await wait(a, 60);
  });
  check(`${game}, in a room: both players get past the first hand`, got, got || { moves, laptop: await scene(a), phone: await scene(b) });
  check(`${game}, in a room: both had moves to make`, moves.every((n) => n > 0), moves);
  check(`${game}, in a room: every button and card offered can be tapped`, blocked.length === 0, blocked.slice(0, 3));

  // The game's end, as a browser reports it: a whole game is too long to wait for, and what is checked is the sheet.
  if (!(await progress(a)).over && !(await progress(b)).over) {
    const token = await a.evaluate((c) => JSON.parse(localStorage.getItem(`whimsy-whist.room.${c}`)).token, code);
    await fetch(`${api}/rooms/${code}/table`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, type: 'over', game: 0, winners: [0], lastDealer: 0 }) });
  }
  for (const [page, label] of [[a, 'laptop'], [b, 'phone']]) {
    const shown = await until(page, async () => (await page.locator('.gameover__onward').count()) === 1);
    if (!check(`${game}, game over, ${label}: the sheet comes up`, shown)) continue;
    await wait(page, 300);
    const cut = await page.evaluate(() => {
      const paper = document.querySelector('.gameover__paper').getBoundingClientRect();
      return ['.gameover__headline', '.gameover__name', '.gameover__score', '.gameover__onward', '.gameover__home', '.gameover__clock'].flatMap((sel) =>
        [...document.querySelectorAll(sel)].flatMap((e) => {
          const r = e.getBoundingClientRect();
          // The sheet lies a degree askew, so its own box is a little larger than it.
          const off = r.left < Math.max(0, paper.left - 1) || r.right > Math.min(innerWidth, paper.right + 1) || r.top < Math.max(0, paper.top - 1) || r.bottom > Math.min(innerHeight, paper.bottom + 1);
          return off || e.scrollWidth > e.clientWidth + 1 ? [`${sel} "${e.innerText}"`] : [];
        }),
      );
    });
    check(`${game}, game over, ${label}: every line of the sheet is whole and on it`, cut.length === 0, cut);
    for (const sel of ['.gameover__onward', '.gameover__home']) {
      const hit = await uncovered(page.locator(sel));
      check(`${game}, game over, ${label}: nothing covers ${sel}`, hit === true, hit);
    }
    if (label === 'phone') await shot(page, `gameover-${game}`);
  }
  for (const page of pages) await page.locator('.gameover__onward').click({ timeout: 3000 }).catch(() => {});
  check(`${game}, game over: Next game brings both back to seating`, await until(b, async () => (await Promise.all(pages.map((p) => p.locator('.seating__table').count()))).every((n) => n === 1)));
  check(`${game}, in a room: no page errors`, a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3));
  await a.context().close();
  await b.context().close();
}

export default {
  name: 'pastFirstHand',
  async run({ browser, check }) {
    const only = process.env.PASTHAND?.split(',');
    const server = await roomsServer(PORT);
    try {
      check('the local rooms API starts', server.up);
      // Three at a time: a table is mostly waiting.
      const jobs = GAMES.filter((g) => !only || only.includes(g.key)).flatMap(({ key }) => [
        [`${key}, in a room`, () => inRoom(browser, check, server.api, key)],
        [`${key}, watched`, () => watched(browser, check, key)],
      ]);
      const lane = async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          const [name, run] = job;
          await run().catch((e) => check(`${name}: threw`, false, String(e).split('\n').slice(0, 2).join(' ')));
        }
      };
      await Promise.all([lane(), lane(), lane()]);
    } finally {
      server.stop();
    }
  },
};
