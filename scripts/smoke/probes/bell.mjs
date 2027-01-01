// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The bell (docs/decisions/0025): how long a move takes to reach the other player's browser, with it and without it.
 *
 * Two browsers play German Whist through a rooms API of their own, each thinking for a second or three before a move,
 * as people do, since it is after a think that a phone on its own clock has slowed down. Timed from one browser sending
 * a move to the other holding it, on one machine, so it is the waiting that is measured and no real network. It asserts:
 *
 * - with the bell, a move is there in a fraction of a second, and phones ask less often than they did without;
 * - with no bell (a copy of the game that never set one up), the same table plays just the same, on its own clock.
 *
 * It prints both, so a change to either shows.
 */
import { anyMove, BASE, openTable, quickContext, roomsServer, until, wait } from '../lib.mjs';

const PORT = Number(process.env.SMOKE_ROOMS_BELL_PORT ?? 8798);
const THINKS = [1200, 2600, 900, 3100, 1900, 2300];
const MOVES = 9;

async function play(browser, check, port, belled) {
  const label = belled ? 'with the bell' : 'with no bell';
  const server = await roomsServer(port, belled ? {} : { ROOMS_BELL: 'off' });
  const contexts = [];
  try {
    const sent = new Map();
    const waits = [];
    const errors = [];
    let polls = 0;
    const open = async (view, path) => {
      const ctx = await quickContext(browser, view, { api: server.api, times: 1 });
      contexts.push(ctx);
      const page = await ctx.newPage();
      const mine = new Set();
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('request', (r) => {
        if (!r.url().startsWith(server.api)) return;
        if (r.method() === 'GET') polls++;
        else if (r.method() === 'POST' && r.url().endsWith('/actions')) {
          const { index } = r.postDataJSON();
          mine.add(index);
          sent.set(index, Date.now());
        }
      });
      page.on('response', async (r) => {
        if (r.request().method() !== 'GET' || !r.url().startsWith(server.api)) return;
        const now = Date.now();
        const body = await r.json().catch(() => null);
        for (const { index } of body?.actions ?? []) {
          if (mine.has(index) || !sent.has(index)) continue;
          mine.add(index);
          waits.push(now - sent.get(index));
        }
      });
      await page.goto(BASE + path);
      return page;
    };
    const a = await open('laptop', '/whist');
    await openTable(a);
    const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
    const b = await open('phone', `/whist?room=${code}`);
    for (const [page, name] of [[a, 'Ann'], [b, 'Bea']]) {
      await page.waitForSelector('.seat-s--you');
      await page.locator('#seat-name').fill(name);
      await page.locator('#seat-name').blur();
    }
    await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Bea'));
    for (const page of [a, b]) await page.locator('.seating__ready').click();
    for (const page of [a, b]) await page.waitForSelector('.table', { timeout: 20_000 });

    const from = Date.now();
    polls = 0;
    const deadline = from + 75_000;
    for (let n = 0; sent.size < MOVES && Date.now() < deadline; ) {
      const did = (await anyMove(a)) ?? (await anyMove(b));
      if (did) await wait(a, THINKS[n++ % THINKS.length]);
      else await wait(a, 60);
    }
    await wait(a, 2500);
    const perMinute = Math.round((polls / 2 / (Date.now() - from)) * 60_000);
    waits.sort((x, y) => x - y);
    const typical = waits[Math.floor(waits.length / 2)];
    const worst = waits[waits.length - 1];
    console.log(`      bell: ${label}, ${waits.length} moves reached the other screen in ${typical} ms typically, ${worst} ms at worst; each browser asked ${perMinute} times a minute`);
    check(`${label}: every move gets across`, sent.size >= MOVES && waits.length === sent.size, { sent: sent.size, waits });
    check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3));
    return { typical, perMinute };
  } finally {
    for (const ctx of contexts) await ctx.close();
    server.stop();
  }
}

export default {
  name: 'bell',
  async run({ browser, check }) {
    const [rung, unrung] = await Promise.all([play(browser, check, PORT, true), play(browser, check, PORT + 100, false)]);
    check('with the bell, a move is there in a fraction of a second', rung.typical < 250, rung);
    check('and browsers ask less often', rung.perMinute < unrung.perMinute, { rung, unrung });
  },
};
