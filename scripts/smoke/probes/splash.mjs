// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Home (`/`): the wordmark and a directory of the games, still felt behind it and nothing saved; choosing one goes to its
 * own screen (ADR 0023), where Play now deals at once, Resume brings an unfinished game back, a refresh mid-hand comes
 * straight back to the hand, and Invite friends opens a real room. On a small phone, a Pixel and a laptop, nothing is
 * wider than the screen. It runs its own rooms API, as the room probe does.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../games.mjs';
import { BASE, VIEWS, openTable } from '../lib.mjs';

/** The games on Home, A to Z. The suite's build is not the released one, so a game behind the flag is there once it has a match to play (Splash.tsx, `OFFERED`). */
const ON_HOME = GAMES.filter((g) => !g.preview || g.reference).map((g) => g.key).sort();
const HOME = ON_HOME.length;

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PORT = Number(process.env.SMOKE_SPLASH_ROOMS_PORT ?? 8793);
const API = `http://localhost:${PORT}`;
const small = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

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

/** A fresh browser that knows where the rooms API is; `seen`, it has already said Okay to the privacy notice. */
async function fresh(browser, view, seen = false) {
  const ctx = await browser.newContext(view);
  const page = await ctx.newPage();
  await page.addInitScript(
    ([api, seen]) => {
      window.__whimsyRoomsUrl = api;
      try {
        // The privacy notice is the privacy probe's; at a table it would only cover the table.
        if (seen) localStorage.setItem('whimsy-whist:disclosed:v4', '1');
      } catch {
        /* no storage */
      }
    },
    [API, seen],
  );
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return { ctx, page };
}

export default {
  name: 'splash',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());
      for (const [label, view] of [
        ['small phone', small],
        ['Pixel 7', VIEWS.phone],
        ['laptop', VIEWS.laptop],
      ]) {
        const { ctx, page } = await fresh(browser, view);
        await page.goto(`${BASE}/`);
        await page.waitForSelector('.splash__games');
        // The design refresh's Home is a directory (the owner, 2026-12-19): every game A to Z, over still felt; house picks
        // lead it only once there are about ten games (the owner, 2026-12-20).
        const all = HOME;
          const lists = await page.locator('.splash__games').evaluateAll((uls) => uls.map((ul) => [...ul.querySelectorAll('.splash__game')].map((e) => e.dataset.game).join(',')));
          check(
          `${label}: the wordmark, then every game A to Z (no house picks yet), each saying who it is for, and none behind the pre-release flag without a match to play`,
          (await page.locator('.splash__wordmark').count()) === 1 &&
            lists.length === 1 &&
            lists[0] === ON_HOME.join() &&
            (await page.locator('.splash__seats').allInnerTexts()).every((t) => /^\d+(–\d+)? players$/.test(t)),
          lists,
          );
          check(`${label}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          check(`${label}: no match plays behind the directory`, (await page.locator('.splash__behind .table').count()) === 0);
          await page.locator('.splash__find input').fill('nine');
          check(`${label}: the search finds by name`, (await page.locator('.splash__game').evaluateAll((els) => els.map((e) => e.dataset.game).join(','))) === 'ninety-nine');
          await page.locator('.splash__find input').fill('');
          check(`${label}: and clearing it shows everything again`, (await page.locator('.splash__game').count()) === all);

        // The gear, as on every table: your own settings.
        await page.locator('.splash__bar .feltbar__gear').click();
        await page.waitForSelector('.sheet[role="dialog"]');
        check(`${label}: the gear opens Player Settings`, (await page.locator('.sheet[aria-label="Player Settings"]').count()) === 1);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);

        // Choosing a game goes to its own screen (ADR 0023): the seating probe has the rest of it.
        await page.locator('.splash__game[data-game="euchre"]').first().click();
        await page.waitForSelector('.seating__ready');
        const rows = await page.locator('.seating__row, .seating__ready').allInnerTexts();
        check(
          `${label}: a chosen game's screen says its name, and offers Play now first, then the rest as rows`,
          new URL(page.url()).pathname === '/euchre' && (await page.locator('.seating__title').innerText()) === 'Euchre' && rows[0] === 'Play now' && rows.some((t) => t.startsWith('Invite friends')),
          rows,
        );
        check(`${label}: which is no wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const clash = await page.evaluate(() => {
          const r = (q) => document.querySelector(q).getBoundingClientRect();
          const last = [...document.querySelectorAll('.seating__middle button')].at(-1).getBoundingClientRect();
          return { middle: Math.round(last.bottom), you: Math.round(r('.seating__you').top), strip: Math.round(r('.strip').left >= r('.felt').right - 1 ? innerHeight : r('.strip').top) };
        });
        check(`${label}: everything in the middle is above your seat, and your seat above the strip`, clash.middle <= clash.you + 1 && clash.you < clash.strip, clash);
        // The first screen with a table on it is where the notice is.
        await page.locator('.disclosure__card .btn--primary').click();
        await page.locator('.feltbar__home').click();
        await page.waitForSelector('.splash__games');
        check(`${label}: the wordmark is the way back to them all`, (await page.locator('.splash__game').count()) === all);
        check(`${label}: no error on the page`, page.errors.length === 0, page.errors);
        await ctx.close();
      }

      // Play now: straight to the table, dealt, with nothing left in the address; Home by the door; Resume picks the
      // game up; Play now again starts afresh (D3 A).
      {
        const { ctx, page } = await fresh(browser, VIEWS.phone, true);
        // Which deal this is: the saved game's seed (the hand on screen can be mid-move).
        const hand = () => page.evaluate(() => {
          try {
            return String(JSON.parse(localStorage.getItem('whimsy-whist:hearts:v1') ?? 'null')?.seed ?? '');
          } catch {
            return '';
          }
        });
        // Dealt, all thirteen in hand (the pass waits on you, so it stays thirteen).
        const toTable = async () => {
          await page.waitForSelector('.table:not(.splash__behind .table)', { timeout: 15000 });
          // Drawn as the first Dealer, you deal, as at any table.
          await page.waitForTimeout(800);
          const deal = page.getByRole('button', { name: 'Deal', exact: true });
          if (await deal.count()) await deal.click();
          await page.waitForFunction(() => document.querySelectorAll('[data-anchor="hand"] [data-card]').length === 13, null, { timeout: 15000 });
          await page.waitForTimeout(400);
        };
        // An address Home once gave its games still leads to the game.
        await page.goto(`${BASE}/#hearts`);
        await page.waitForSelector('.seating__ready');
        await page.locator('.seating__ready').click();
        await toTable();
        check('Play now sits you down at Hearts without a Ready', (await page.locator('.seating__ready').count()) === 0 && new URL(page.url()).pathname === '/hearts');
        check('and the address keeps no ?go', !page.url().includes('go='), page.url());
        const first = await hand();
        await page.locator('.feltbar__title').click();
        await page.getByRole('button', { name: 'Home', exact: true }).click();
        await page.waitForSelector('.splash__games', { timeout: 15000 });
        check('the door’s Home leads home from your own table, unasked', new URL(page.url()).pathname === '/');
        await page.locator('.splash__game[data-game="hearts"]').first().click();
        await page.waitForSelector('.seating__row--play');
        const order = await page.locator('.seating__ready, .seating__row').evaluateAll((els) => els.map((el) => el.innerText.split('\n')[0]));
        check('with a game unfinished, Resume leads, filled, then Play now as a row', order[0] === 'Resume' && order[1] === 'Play now', order);
        check('your cards wait in front of you as you left them', (await page.locator('.seating__hand .card').count()) === 13);
        await page.locator('.seating__ready').click();
        await toTable();
        check('Resume brings back the same game', first.length > 0 && (await hand()) === first, { first, now: await hand() });
        // Ending a resumed game comes back to a fresh seating, not another deal (the owner, 2026-10-27).
        await page.locator('.feltbar__title').click();
        await page.locator('.tablesheet__end').click();
        await page.locator('.tablesheet__end').click();
        await page.waitForSelector('.seating__ready', { timeout: 15000 });
        await page.waitForTimeout(1500);
        check('ending a resumed game comes back to the seating, undealt', (await page.locator('.seating__ready').count()) === 1 && (await page.locator('.table').count()) === 0);
        await page.locator('.seating__ready').click();
        await toTable();
        const second = await hand();
        await page.reload();
        await page.waitForSelector('.table');
        check('a refresh mid-hand comes straight back to the hand', (await page.locator('.seating__ready').count()) === 0 && (await hand()) === second);
        await page.goto(`${BASE}/`);
        await page.locator('.splash__game[data-game="hearts"]').first().click();
        await page.locator('.seating__row--play').click();
        await toTable();
        check('Play now over it starts afresh, unasked: a new deal', (await hand()) !== second, { second, now: await hand() });
        // With that game unfinished, Invite friends opens a fresh Table at its seating, not into the deal (the owner,
        // 2026-10-27), and the game waits under Resume.
        const unfinished = await hand();
        await page.goto(`${BASE}/`);
        await page.locator('.splash__game[data-game="hearts"]').first().click();
        await page.waitForSelector('.seating__row--play');
        await openTable(page);
        await page.waitForTimeout(800);
        check('with a game unfinished, Invite friends opens a Table between matches, undealt', (await page.locator('.seating__ready').count()) === 1 && (await page.locator('.table').count()) === 0);
        check('and the unfinished game is still there to resume', (await hand()) === unfinished && unfinished.length > 0, { unfinished, now: await hand() });
        await ctx.close();
      }

      // An older link that opens a table: a real room, its code kept out of the address.
      {
        const { ctx, page } = await fresh(browser, VIEWS.phone, true);
        await page.goto(`${BASE}/ninety-nine?go=table`);
        await page.waitForURL(/\?table/, { timeout: 15000 });
        await page.waitForSelector('.seating__row--invite');
        const code = await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
        check('?go=table opens a real room at the game’s seating', /^[0-9A-Z]{6}$/.test(code ?? '') && new URL(page.url()).pathname === '/ninety-nine', {
          code,
          url: page.url(),
        });
        check('its code stays out of the address', !page.url().includes(code ?? '-'), page.url());
        await ctx.close();
      }

      // Every other address still opens its own game, as links always have.
      {
        const { ctx, page } = await fresh(browser, VIEWS.phone);
        await page.goto(`${BASE}/oh-sht`);
        await page.waitForSelector('.seating__ready, .table');
        check('a game’s own address skips the splash', (await page.locator('.splash').count()) === 0);
        await ctx.close();
      }
    } finally {
      try {
        process.kill(-server.pid);
      } catch {
        /* already gone */
      }
    }
  },
};
