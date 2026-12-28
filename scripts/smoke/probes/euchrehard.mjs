// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's Hard is the engine on the beat (src/ai/onBeat.ts; phase A): three Hard AIs play a whole hand and no
 * weights are fetched. With the lab's opponents on, euchre-lab's network (the app's Hard until phase A; notebook 136)
 * plays every AI seat, its weights fetched once.
 */
import { BASE, euchreState, euchreStep, VIEWS, wait } from '../lib.mjs';

const CAST = [
  { name: 'Julie', level: 'hard' },
  { name: 'Jim', level: 'hard' },
  { name: 'Lori', level: 'hard' },
];

async function table(browser, { lab }) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript(({ cast, lab }) => {
    try {
      if (!sessionStorage.getItem('euchrehard')) {
        localStorage.clear();
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', labOpponents: lab }));
        localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify(cast));
        sessionStorage.setItem('euchrehard', '1');
      }
    } catch {
      /* private mode */
    }
  }, { cast: CAST, lab });
  const fetched = [];
  ctx.on('request', (r) => /euchre-lab-v1[^/]*\.bin/.test(r.url()) && fetched.push(r.url()));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}/euchre?seed=3`);
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  const deal = page.getByRole('button', { name: 'Deal', exact: true });
  if (await deal.count()) await deal.click();
  // Play until a hand is over (every seat has decided many times), or give up.
  let hands = 0;
  for (let i = 0; i < 200 && hands < 1; i++) {
    const s = await euchreState(page);
    if (s.nextHand) hands++;
    else await euchreStep(page, s);
    await wait(page, 150);
  }
  return { ctx, fetched, errors, hands };
}

export default {
  name: 'euchrehard',
  async run({ browser, check }) {
    const hard = await table(browser, { lab: false });
    check('three Hard AIs play a whole hand', hard.hands >= 1, hard.hands);
    check('Hard fetches no weights', hard.fetched.length === 0, hard.fetched);
    check('no console errors', hard.errors.length === 0, hard.errors.slice(0, 3));
    await hard.ctx.close();

    const lab = await table(browser, { lab: true });
    check('with the lab on, the network plays a whole hand', lab.hands >= 1, lab.hands);
    check('and the weights are fetched once', lab.fetched.length === 1, lab.fetched);
    check('and no console errors', lab.errors.length === 0, lab.errors.slice(0, 3));
    await lab.ctx.close();
  },
};
