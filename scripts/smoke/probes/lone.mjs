// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A table is somewhere else (ADR 0023): you reach it by inviting, it is a copy of yours, and nothing comes back from it.
 *
 * It asserts:
 * - a match you invite somebody to goes to the table and goes on there, and your own screen has no Resume for it;
 * - anyone at the table can copy its link in the middle of a match, and what is copied is the link, with no code shown;
 * - a table you are alone at, its game over, stays a table: Ready deals there;
 * - an AI's level and a rule changed at the table stay the table's;
 * - its link brings you back to your seat;
 * - the link of a table that is gone says so, and its button goes to the game.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, shot, tapCard, until, wait } from '../lib.mjs';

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
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    } catch {
      /* the checks below fail loudly */
    }
  }, API);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  return page;
}

const roomOf = (page) => page.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));

/** End the game alone, through the door. */
async function end(page) {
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
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

      // --- A match begun alone, then invited from: it goes to the table.
      await page.goto(BASE + '/german-whist');
      await page.locator('.seating__ready').click();
      await until(page, async () => {
        // Drawn as the first Dealer, you deal.
        const deal = page.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.count()) await deal.click().catch(() => {});
        return (await page.locator('.hand .card--playable').count()) > 0;
      }, { tries: 80 });
      await tapCard(page.locator('.hand .card--playable').first());
      await wait(page, 3000);
      const hand = () => page.evaluate(() => [...document.querySelectorAll('.hand [data-card]')].map((e) => e.dataset.card).sort().join());
      const mine = await hand();
      await page.locator('.feltbar__title').click();
      await page.locator('.sheet .invite__copy').click();
      check('copied, it says so and shows no code', (await until(page, async () => /copied/i.test(await page.locator('.sheet .invite__copy').innerText()))) && (await page.locator('.invite__qr').count()) === 0);
      await page.waitForURL(/\?table/, { timeout: 15000 });
      await page.waitForSelector('.table');
      const code = await roomOf(page);
      check('there is a table now', /^[0-9A-Z]{6}$/.test(code ?? ''), code);
      check('with the same match on it', await until(page, async () => (await hand()) === mine, { tries: 60 }), [mine, await hand()]);

      // --- Again, mid-match, by anyone there.
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await page.locator('.feltbar__title').click();
      await page.locator('.sheet .invite__copy').click();
      const copied = async () => page.evaluate(() => navigator.clipboard.readText());
      check('the link can be copied in the middle of a match', await until(page, async () => (await copied()).includes(`room=${code}`)), await copied());
      await page.keyboard.press('Escape');

      // --- Your own screen knows nothing of it.
      await page.goto(BASE + '/german-whist');
      await page.waitForSelector('.seating__ready');
      check('a match that went to a table is not yours to resume', /^Play now$/i.test((await page.locator('.seating__ready').innerText()).trim()), await page.locator('.seating__ready').innerText());
      await shot(page, 'lone-home');

      // --- Its link does.
      await page.goto(`${BASE}/german-whist?room=${code}`);
      await page.waitForSelector('.table', { timeout: 15000 });
      check('the link brings you back to your seat', await until(page, async () => (await hand()) === mine, { tries: 40 }), [mine, await hand()]);

      // --- Over, and nobody came: it is still a table.
      check('ended, it is at the table again', await end(page));
      await page.locator('.seat-s--pick').first().click();
      check('an AI set to Hard at the table', await until(page, async () => (await api(`/rooms/${code}`)).room.cast.some((c) => c.level === 'hard')));
      await page.locator('.seating__row--rules').click();
      const other = page.locator('.rules__rule:not([data-rule="pace"]) .rules__choice[aria-checked="false"]').first();
      const ruled = (await other.count()) > 0;
      if (ruled) await other.click();
      await wait(page, 600);
      await page.keyboard.press('Escape');
      await wait(page, 1200);
      await page.locator('.seating__ready').click();
      check('Ready deals', await until(page, async () => (await page.locator('.table').count()) === 1, { tries: 60 }));
      check('at the table', (await roomOf(page)) === code && (await api(`/rooms/${code}`)).room.games.length === 2);
      const kept = await page.evaluate(() => [localStorage.getItem('whimsy-whist:cast:v1') ?? '', localStorage.getItem('whimsy-whist:my-rules:v1') ?? '']);
      check('an AI’s level set there stays there', !kept[0].includes('"hard"'), kept[0]);
      check('and so does a rule', !/german-whist":\{"/.test(kept[1]), kept[1]);

      // --- A table that is gone.
      await page.goto(`${BASE}/hearts?room=ZZZZZZ`);
      check('an old link says the table has packed up', await until(page, async () => /packed up/.test(await page.locator('.seating--note').innerText({ timeout: 300 }).catch(() => '')), { tries: 60 }));
      await shot(page, 'lone-packed-up');
      await page.locator('.seating--note .btn--play').click();
      await page.waitForSelector('.seating__ready');
      check('and goes to the game', /\/hearts$/.test(page.url()), page.url());

      check('no page errors', page.errors.length === 0, page.errors);
      await page.context().close();
    } finally {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  },
};
