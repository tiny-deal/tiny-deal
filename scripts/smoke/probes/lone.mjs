// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A Table you are alone at goes back to being your own (the owner, 2026-10-26, D1 A): at Ready, once a game has been
 * played there and no link has gone out since it ended, the page deals at your own table, in place, with the same AIs.
 * While a link is out, it stays a Table: someone may be on their way.
 *
 * It asserts:
 * - turning the invite card over opens a Table, its code shown;
 * - Ready alone at that Table, the link having gone out before this game, still deals at the Table;
 * - a game played and ended there, Ready takes the table home: no room code kept, no `?table` in the address, dealt;
 * - the AIs come home with you (the Table's cast, kept as yours);
 * - a Table whose link went out since its last game stays a Table at Ready.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, shot, until } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PORT = Number(process.env.SMOKE_LONE_ROOMS_PORT ?? 8794);
const API = `http://localhost:${PORT}`;

async function api(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
  return res.json();
}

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

async function opened(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript((url) => {
    window.__whimsyRoomsUrl = url;
    try {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:disclosed:v3', '1');
    } catch {
      /* the checks below fail loudly */
    }
  }, API);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return page;
}

/** Ready, deal if it is yours to, then end the game alone through the door. */
async function playAndEnd(page) {
  await page.locator('.seating__ready').click();
  await page.waitForSelector('.table', { timeout: 15000 });
  const deal = page.getByRole('button', { name: 'Deal', exact: true });
  if (await until(page, async () => (await deal.count()) > 0, { tries: 10 })) await deal.click();
  await page.locator('.feltbar__title').click();
  await page.locator('.tablesheet__end').click();
  await page.locator('.tablesheet__end').click();
  return until(page, async () => (await page.locator('.seating__table').count()) === 1, { tries: 80 });
}

export default {
  name: 'lone',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());
      const page = await opened(browser);
      await page.goto(BASE + '/hearts');
      await page.waitForSelector('.seating__ready');
      await page.locator('.invitecard__card').click();
      await page.waitForURL(/\?table/, { timeout: 15000 });
      await page.waitForSelector('.seating__table');
      check('the invite opens a Table, its code shown', await until(page, async () => (await page.locator('.invitecard__qr').count()) === 1));
      const code = await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));

      check('a first game alone at the Table is played there, and ends', await playAndEnd(page));
      check('still at the Table', (await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'))) === code && page.url().includes('?table'));
      // One AI moved on to Hard at the Table (each game draws its AIs' names afresh, so their levels are what to see).
      await page.locator('.seat-s--pick').first().click();
      check('an AI set to Hard at the Table', await until(page, async () => (await api(`/rooms/${code}`)).room.cast.some((c) => c.level === 'hard')));
      await page.waitForTimeout(1200);

      // Nobody came, and no link went out since: Ready takes it home.
      await page.locator('.seating__ready').click();
      check('Ready deals at once', await until(page, async () => (await page.locator('.table').count()) === 1, { tries: 60 }));
      check('at your own table: no room code kept', (await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'))) === null);
      check('and none in the address', !page.url().includes('table') && !page.url().includes('room'), page.url());
      const kept = await page.evaluate(() => localStorage.getItem('whimsy-whist:cast:v1') ?? '');
      check('the same AIs came home with you: the Hard one still Hard', kept.includes('"hard"'), kept);
      await shot(page, 'lone-home');

      // A Table whose link went out after its last game stays a Table.
      const page2 = await opened(browser);
      await page2.goto(BASE + '/hearts');
      await page2.waitForSelector('.seating__ready');
      await page2.locator('.invitecard__card').click();
      await page2.waitForURL(/\?table/, { timeout: 15000 });
      await page2.waitForSelector('.seating__table');
      check('a second Table: its game ends', await playAndEnd(page2));
      await page2.locator('.invite__copy').click();
      const done = page2.locator('.copylink__done');
      if (await until(page2, async () => (await done.count()) > 0, { tries: 5 })) await done.click();
      await page2.locator('.seating__ready').click();
      check('a link out since: Ready deals at the Table', await until(page2, async () => (await page2.locator('.table').count()) === 1, { tries: 60 }));
      check('which it still is', (await page2.evaluate(() => sessionStorage.getItem('whimsy-whist:room'))) !== null && page2.url().includes('?table'), [page2.url(), await page2.evaluate(() => sessionStorage.getItem('whimsy-whist:room'))]);

      check('no page errors', page.errors.length === 0 && page2.errors.length === 0, [...page.errors, ...page2.errors]);
      await page.context().close();
      await page2.context().close();
    } finally {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  },
};
