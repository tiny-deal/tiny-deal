// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The splash (phase F, turn 1; docs/plans/23-between-games.md): `/` opens on the wordmark and the five games over a
 * real table replaying a match; the table behind moves, takes no taps, and saves nothing; choosing a game offers Solo
 * and Start a Table; Solo sits you down and deals; Start a Table opens a real room. On a small phone, a Pixel and a
 * laptop, nothing is wider than the screen. It runs its own rooms API, as the room probe does.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../games.mjs';
import { BASE, VIEWS } from '../lib.mjs';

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
        const dir = (await page.locator('.splash--directory').count()) > 0;
        const all = HOME;
        if (dir) {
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
        } else {
        await page.waitForSelector('.splash__behind .table', { state: 'attached' });
        const games = await page.locator('.splash__game').evaluateAll((els) => els.map((e) => e.dataset.game));
        check(
          `${label}: the wordmark and the games by name alone, none behind the pre-release flag without a match to play`,
          (await page.locator('.splash__wordmark').count()) === 1 && [...games].sort().join() === ON_HOME.join(),
          games,
        );
        check(`${label}: nothing is wider than the screen`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const fits = await page.evaluate(() =>
          [...document.querySelectorAll('.splash__game')].every((b) => b.getBoundingClientRect().bottom <= innerHeight + 1),
        );
        check(`${label}: every game fits on the screen without scrolling`, fits);
        // The table behind plays, the cards flying as they do in a game (the owner, 2026-10-25: not a slideshow).
        let flew = false;
        for (let i = 0; i < 40 && !flew; i++) {
          await page.waitForTimeout(150);
          flew = (await page.locator('.flight').count()) > 0;
        }
        check(`${label}: the match behind is playing, cards in flight`, flew);
        check(`${label}: no empty title note on Home's band (a wood table drew one)`, await page.evaluate(() => [...document.querySelectorAll('.splash .feltbar__title')].every((t) => getComputedStyle(t).visibility === 'hidden')));
        check(`${label}: no frame or corner studs behind Home (they read as a stray mark)`, await page.evaluate(() => [...document.querySelectorAll('.splash .felt__frame')].every((f) => getComputedStyle(f).display === 'none')));
        // Only the cards: no name, chip, button or line of the table's interface shows behind the menu.
        const shown = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '.splash__behind :is(.feltbar, .kit-name, .trumpchip, .chip, .kit-tallies, .kit-phase, .kit__actions, .status, .osbid, .kit-puck, .gwstock__count, button:not(.card))',
            ),
          ]
            .filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0)
            .map((e) => e.className),
        );
        check(`${label}: nothing behind but cards`, shown.length === 0, shown.slice(0, 6));
        check(
          `${label}: the table behind takes no taps`,
          await page.evaluate(() => {
            const t = document.querySelector('.splash__behind .table').getBoundingClientRect();
            const el = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
            return !el?.closest('.splash__behind');
          }),
        );
        // Scenery: nothing saved, nothing recorded, no title of its own.
        const kept = await page.evaluate(() => Object.keys(localStorage));
        check(`${label}: the splash saves nothing in this browser`, kept.length === 0, kept);
        check(`${label}: no privacy notice over the splash: nothing is played here`, (await page.locator('.disclosure__backdrop').count()) === 0);
        check(`${label}: the page is called tiny-deal`, (await page.title()) === 'tiny-deal', await page.title());
        if (label === 'laptop') {
          const centred = await page.evaluate(() => {
            const m = document.querySelector('.splash__games').getBoundingClientRect();
            const f = document.querySelector('.splash__behind .felt').getBoundingClientRect();
            return Math.abs((m.left + m.right) / 2 - (f.left + f.right) / 2);
          });
          check('laptop: the menu sits over the middle of the table', centred < 24, centred);
        }
        }

        // The gear, as on every table: your own settings.
        await page.locator('.splash__bar .feltbar__gear').click();
        await page.waitForSelector('.sheet[role="dialog"]');
        check(`${label}: the gear opens Player Settings`, (await page.locator('.sheet[aria-label="Player Settings"]').count()) === 1);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);

        // Choosing a game: its match only behind, and the ways in, stacked (the owner, 2026-10-26).
        await page.locator('.splash__game[data-game="euchre"]').first().click();
        await page.waitForSelector('.splash__play');
        // Round 11 (the owner, 2026-12-20: one app with Home): the directory's row opened. The game's name and who it is
        // for, one filled way in, the rest ruled rows; the way back sits in the band, opposite the gear.
        const ways = await page.locator('.splash__go > *').evaluateAll((els) => els.map((e) => e.className));
        check(
          `${label}: a chosen game says its name and who it is for, and offers Play now (filled) then Start a Table, nothing unfinished here`,
          (await page.locator('.splash__name').innerText()) === 'Euchre' &&
            /^\d+(–\d+)? players$/.test(await page.locator('.splash__chosen .splash__seats').innerText()) &&
            ways.length === 2 && /splash__play/.test(ways[0]) && /btn--primary/.test(ways[0]) && /splash__table/.test(ways[1]),
          ways,
        );
        check(`${label}: the way back is in the band, called Back to Home`, (await page.locator('.splash__bar .splash__back[aria-label="Back to Home"]').count()) === 1);
        const stacked = await page.evaluate(() => [...document.querySelectorAll('.splash__go > *')].map((e) => Math.round(e.getBoundingClientRect().left)));
        check(`${label}: stacked, one above the next`, new Set(stacked).size === 1, stacked);
        // The match plays in its own opening, never through the words: the hand above the wordmark on a phone, beside
        // the choices on a laptop, its felt anchored to the opening's bottom middle (Astra, round 11).
        await page.waitForSelector('.splash__behind[data-placed] .felt', { state: 'attached' });
        await page.waitForTimeout(600);
        // Of the match, only your hand is drawn (the owner, 2026-12-20): nothing else of its table shows.
        const drawn = await page.evaluate(() =>
          [...document.querySelectorAll('.splash__behind .card')]
            .filter((c) => getComputedStyle(c).visibility === 'visible' && !c.closest('[data-anchor="hand"], .flight'))
            .map((c) => c.className),
        );
        check(`${label}: of the match behind, only your hand is drawn`, drawn.length === 0, drawn.slice(0, 4));
        // Its cards are seen on their way, in from above the opening's top and out up past it (the owner, 2026-12-20):
        // once, the flights were drawn from the window's corner while the match lay far up the page, so none was seen
        // and every card seemed to appear in the hand.
        const seen = await page
          .waitForFunction(
            () => {
              const a = document.querySelector('.splash__aperture').getBoundingClientRect();
              return [...document.querySelectorAll('.splash__behind .flight')].some((f) => {
                const r = f.getBoundingClientRect();
                return r.bottom > a.top + 30 && r.top < a.bottom && r.top > a.top - r.height;
              });
            },
            null,
            { timeout: 15000, polling: 50 },
          )
          .then(() => true, () => false);
        check(`${label}: a card of yours is seen in flight, through the opening`, seen);
        const m = await page.evaluate(() => {
          const r = (q) => document.querySelector(q)?.getBoundingClientRect();
          const a = r('.splash__aperture'), w = r('.splash__wordmark'), n = r('.splash__name'), p = r('.splash__play'), c = r('.splash__chosen');
          const f = r('.splash__behind .splash__layer:not(.splash__layer--leaving) .felt');
          const s = getComputedStyle(document.querySelector('.splash__aperture'));
          return {
            apart: a.bottom <= w.top + 1 && w.bottom <= n.top + 1 && n.bottom <= p.top + 1 && c.top >= w.bottom - 1,
            clipped: /paint/.test(s.contain) && s.overflow !== 'visible',
            anchored: Math.abs((f.left + f.right) / 2 - (a.left + a.right) / 2) < 2 && Math.abs(f.bottom - a.bottom) < 2,
            wide: document.documentElement.scrollWidth <= innerWidth,
          };
        });
        check(`${label}: the match is in its own clipped opening, apart from the words, anchored at its felt's bottom middle`, m.apart && m.clipped && m.anchored && m.wide, m);
        check(`${label}: and its own match plays behind`, await page.evaluate(() => document.querySelector('.splash')?.dataset.behind === 'euchre'));
        check(`${label}: the address names it, so back returns to them all`, page.url().endsWith('#euchre'), page.url());
        await page.goBack();
        await page.waitForSelector('.splash__games');
        check(`${label}: back shows them all again`, (await page.locator('.splash__game').count()) === all);
        await page.locator('.splash__game[data-game="euchre"]').first().click();
        await page.locator('.splash__bar .splash__back').click();
        check(`${label}: Home does too`, (await page.locator('.splash__game').count()) === all);
        check(`${label}: no error on the page`, page.errors.length === 0, page.errors);
        await ctx.close();
      }

      // The table behind Home is laid out as in play: its cards are the size this screen plays at (the owner,
      // 2026-10-26: the table is a stable surface under everything).
      for (const [label, view] of [['Pixel 7', VIEWS.phone], ['laptop', VIEWS.laptop]]) {
        const { ctx, page } = await fresh(browser, view, true);
        await page.goto(`${BASE}/#euchre`);
        await page.waitForSelector('.splash__behind .table', { state: 'attached' });
        await page.waitForTimeout(1500);
        const behind = await page.evaluate(() => getComputedStyle(document.querySelector('.splash__behind .table')).getPropertyValue('--card-w'));
        await page.goto(`${BASE}/euchre?seed=3`);
        await page.waitForSelector('.table');
        await page.waitForTimeout(1500);
        const played = await page.evaluate(() => getComputedStyle(document.querySelector('.table')).getPropertyValue('--card-w'));
        check(`${label}: the cards behind Home are the size of the cards in play`, behind === played && behind !== '', { behind, played });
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
        await page.goto(`${BASE}/#hearts`);
        await page.locator('.splash__play').click();
        await toTable();
        check('Play now sits you down at Hearts without a Ready', (await page.locator('.seating__ready').count()) === 0 && new URL(page.url()).pathname === '/hearts');
        check('and the address keeps no ?go', !page.url().includes('go='), page.url());
        const first = await hand();
        await page.locator('.feltbar__title').click();
        await page.getByRole('button', { name: 'Home', exact: true }).click();
        await page.waitForSelector('.splash__games', { timeout: 15000 });
        check('the door’s Home leads home from your own table, unasked', new URL(page.url()).pathname === '/');
        await page.locator('.splash__game[data-game="hearts"]').first().click();
        const order = await page.locator('.splash__go > *').evaluateAll((els) => els.map((e) => e.className));
        check(
          'with a game unfinished, Resume previous game leads, filled, then Play now and Start a Table as rows',
          order.length === 3 && /splash__resume/.test(order[0]) && /btn--primary/.test(order[0]) && /splash__play/.test(order[1]) && !/btn--primary/.test(order[1]) && /splash__table/.test(order[2]),
          order,
        );
        await page.locator('.splash__resume').click();
        await toTable();
        check('Resume brings back the same game', first.length > 0 && (await hand()) === first, { first, now: await hand() });
        // Ending a resumed game comes back to a fresh seating, not another deal (the owner, 2026-10-27).
        await page.locator('.feltbar__title').click();
        await page.locator('.tablesheet__end').click();
        await page.locator('.tablesheet__end').click();
        await page.waitForSelector('.seating__ready', { timeout: 15000 });
        await page.waitForTimeout(1500);
        check('ending a resumed game comes back to the seating, undealt', (await page.locator('.seating__ready').count()) === 1 && (await page.locator('.table').count()) === 0);
        await page.goto(`${BASE}/#hearts`);
        await page.locator('.splash__play').click();
        await toTable();
        check('Play now starts afresh: a new deal', (await hand()) !== first, { first, now: await hand() });
        // With that game unfinished, Start a Table opens a fresh Table at its seating, not into the deal (the owner,
        // 2026-10-27), and the game waits under Resume.
        const unfinished = await hand();
        await page.goto(`${BASE}/#hearts`);
        await page.locator('.splash__table').click();
        await page.waitForURL(/\?table/, { timeout: 15000 });
        await page.waitForSelector('.seating__table', { timeout: 15000 });
        await page.waitForTimeout(800);
        check('with a game unfinished, Start a Table opens a Table at its seating, undealt', (await page.locator('.seating__ready').count()) === 1 && (await page.locator('.table').count()) === 0);
        check('and the unfinished game is still there to resume', (await hand()) === unfinished && unfinished.length > 0, { unfinished, now: await hand() });
        await ctx.close();
      }

      // Start a Table: a real room, its code kept out of the address.
      {
        const { ctx, page } = await fresh(browser, VIEWS.phone, true);
        await page.goto(`${BASE}/#ninety-nine`);
        await page.waitForSelector('.splash__table');
        await page.locator('.splash__table').click();
        await page.waitForURL(/\?table/, { timeout: 15000 });
        await page.waitForSelector('.invite__copy');
        const code = await page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
        check('Start a Table opens a real room at the game’s seating', /^[0-9A-Z]{6}$/.test(code ?? '') && new URL(page.url()).pathname === '/ninety-nine', {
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
