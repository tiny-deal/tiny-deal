// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts plays on its own engine (docs/decisions/0016): a WebAssembly program and a network, fetched by the worker on
 * its first decision. Seats three Hard AIs and plays a whole hand: the network is fetched
 * once and the AIs keep playing. Then the same with the network refused: Hard falls back to the heuristic player and
 * the table never stalls.
 */
import { BASE, VIEWS, wait, tapCard } from '../lib.mjs';

const CAST = [
  { name: 'Julie', level: 'hard' },
  { name: 'Jim', level: 'hard' },
  { name: 'Lori', level: 'hard' },
];
const NET = /hnet-4[^/]*\.bin/;

const state = (page) =>
  page.evaluate(() => {
    const btn = (re) => [...document.querySelectorAll('.haction .btn')].find((b) => re.test(b.innerText))?.innerText ?? null;
    return {
      mine: !!document.querySelector('.hseat--bottom.hseat--active'),
      passButton: btn(/^Pass /),
      nextDeal: btn(/^Deal$/),
      pickable: document.querySelectorAll('.hhand .card--playable').length,
      picked: document.querySelectorAll('.hhand .card--selected').length,
    };
  });

async function table(browser, { refuse }) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript((cast) => {
    try {
      if (!sessionStorage.getItem('heartshard')) {
        localStorage.clear();
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
        localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify(cast));
        sessionStorage.setItem('heartshard', '1');
      }
    } catch {
      /* private mode */
    }
  }, CAST);
  const fetched = [];
  ctx.on('request', (r) => NET.test(r.url()) && fetched.push(r.url()));
  if (refuse) await ctx.route(NET, (r) => r.abort());
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}/hearts?seed=7`);
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  const deal = page.getByRole('button', { name: 'Deal', exact: true });
  if (await deal.count()) await deal.click();
  let done = false;
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    const s = await state(page);
    if (s.nextDeal) {
      done = true;
      break;
    }
    if (s.passButton && s.picked === 3) await page.locator('.haction .btn', { hasText: /^Pass / }).click();
    else if (s.passButton || (s.mine && s.pickable > 0)) await tapCard(page.locator('.hhand .card--playable:not(.card--selected)').first());
    else await wait(page, 150);
  }
  return { ctx, fetched, errors, done };
}

export default {
  name: 'heartshard',
  async run({ browser, check }) {
    const ok = await table(browser, { refuse: false });
    check('three Hard AIs play a whole hand on the network', ok.done);
    check('the network is fetched once', ok.fetched.length === 1, ok.fetched);
    check('no console errors', ok.errors.length === 0, ok.errors.slice(0, 3));
    await ok.ctx.close();

    const off = await table(browser, { refuse: true });
    check('with the network refused, Hard still plays a whole hand (the heuristic player)', off.done);
    const unexpected = off.errors.filter((e) => !/engine did not load|Failed to fetch|ERR_FAILED/.test(e));
    check('and the only errors are the refused fetch', unexpected.length === 0, unexpected.slice(0, 3));
    await off.ctx.close();
  },
};
