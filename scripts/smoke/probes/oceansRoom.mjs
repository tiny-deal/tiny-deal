// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Two browsers, one room of Ocean's Eleven: no Deal tap, only Flip.
 *
 * It runs its own rooms API (`src/rooms/dev.ts`, in memory), as room.mjs does.
 * The host opens a room from Ocean's Eleven; a guest follows the link on a
 * phone; both ready up and the table opens. Every other game's first hand
 * waits on the Dealer's Deal, but here both players tap Flip before anything
 * turns up, so a Deal tap would be a second wait for nothing. It asserts:
 *
 * - neither screen offers Deal or says who deals, and the room is dealt by
 *   the Dealer's own screen, unasked;
 * - both screens offer Flip, and nothing is turned up before both tap it;
 * - once both have, each sees a card in its own row and one in the other's,
 *   and the two agree on which is which.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, until, wait } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, apart from the preview's and the other room probes'.
const PORT = Number(process.env.SMOKE_ROOMS_OE_PORT ?? 8793);
const API = `http://localhost:${PORT}`;

const room = async (code) => (await (await fetch(`${API}/rooms/${code}?since=0`)).json()).room;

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
      localStorage.setItem('whimsy-whist:disclosed:v3', '1');
    } catch {
      /* the probe would fail loudly below */
    }
  }, API);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(BASE + path);
  return page;
}

const state = (page) =>
  page.evaluate(() => ({
    buttons: [...document.querySelectorAll('.oeactions button')].map((b) => b.innerText.trim()),
    status: [...document.querySelectorAll('.oeactions .status__text')].map((e) => e.innerText.trim()).join(' '),
    mine: [...document.querySelectorAll('[data-anchor="row-0"] .card[data-card]:not(.card--ghost)')].map((e) => e.dataset.card),
    theirs: [...document.querySelectorAll('[data-anchor="row-1"] .card[data-card]:not(.card--ghost)')].map((e) => e.dataset.card),
  }));

export default {
  name: 'oceansRoom',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());
      const a = await browserAt(browser, 'laptop', '/oceans-eleven');
      await a.waitForSelector('.seating__ready');
      await a.locator('.invitecard__card').click();
      await a.waitForURL(/\?table/, { timeout: 15000 });
      await a.waitForSelector('.seating__table');
      const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
      await a.locator('#seat-name').fill('Host');
      await a.locator('#seat-name').blur();
      const b = await browserAt(browser, 'phone', `/oceans-eleven?room=${code}`);
      await b.waitForSelector('.seating__table');
      await b.locator('#seat-name').fill('Guest');
      await b.locator('#seat-name').blur();
      check('the host sees the guest arrive', await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Guest'), { tries: 60 }));
      await a.locator('.seating__ready').click();
      await b.locator('.seating__ready').click();
      await a.waitForSelector('.table', { timeout: 20000 });
      await b.waitForSelector('.table', { timeout: 20000 });

      check('the room is dealt without anyone tapping Deal', await until(a, async () => (await room(code)).games[0].dealt === true, { tries: 60 }));
      check('both screens offer Flip', await until(a, async () => (await state(a)).buttons.includes('Flip') && (await state(b)).buttons.includes('Flip'), { tries: 60 }));
      const sa = await state(a);
      const sb = await state(b);
      check('neither screen offers Deal or says who deals', ![...sa.buttons, ...sb.buttons].includes('Deal') && ![sa.status, sb.status].some((s) => / to deal$/.test(s)), { sa, sb });
      check('nothing is turned up before both tap Flip', sa.mine.length + sa.theirs.length + sb.mine.length + sb.theirs.length === 0, { sa, sb });
      await shot(b, 'oceansroom-flip-phone');

      await a.locator('.oeactions button', { hasText: 'Flip' }).click();
      await wait(a, 800);
      check('one tap turns nothing up', (await state(a)).mine.length === 0, await state(a));
      await b.locator('.oeactions button', { hasText: 'Flip' }).click();
      check('once both have, each sees a card in each row', await until(a, async () => {
        const [x, y] = [await state(a), await state(b)];
        return x.mine.length === 1 && x.theirs.length === 1 && y.mine.length === 1 && y.theirs.length === 1;
      }, { tries: 60 }), { a: await state(a), b: await state(b) });
      const [fa, fb] = [await state(a), await state(b)];
      check('and the two screens agree', fa.mine[0] === fb.theirs[0] && fa.theirs[0] === fb.mine[0], { fa, fb });
      check('no console errors', a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3));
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
