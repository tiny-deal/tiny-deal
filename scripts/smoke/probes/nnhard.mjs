// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's Hard is the engine on the beat (src/ai/onBeat.ts; phase A). Plays a whole deal against two Hard AIs
 * on a phone-sized table: each AI bids, answers the declaration round and plays every card, no network is fetched,
 * nothing stalls, and nothing logs an error. Then with the lab's opponents on: Hard v3 (the value network, the app's
 * Hard until phase A) in both seats, the network fetched once.
 */
import { BASE, VIEWS, wait, tapCard } from '../lib.mjs';

// A stored cast is the table's whole cast (rooms/table.ts, cleanCast: exactly three); Ninety-Nine seats the first two.
const CAST = [
  { name: 'Julie', level: 'hard' },
  { name: 'Jim', level: 'hard' },
  { name: 'Lori', level: 'hard' },
];

const state = (page) =>
  page.evaluate(() => {
    const btn = (re) => [...document.querySelectorAll('.nnaction .btn')].find((b) => re.test(b.innerText)) ?? null;
    return {
      mine: !!document.querySelector('.nnseat--bottom.eseat--active'),
      bid: !!btn(/^(Bid \d|Choose \d)/),
      pass: !!btn(/^Pass$/),
      nextDeal: !!btn(/^Deal$/),
      pickable: document.querySelectorAll('.nnhand .card--playable').length,
      picked: document.querySelectorAll('.nnhand .card--selected').length,
      handCards: document.querySelectorAll('.nnhand [data-card]').length,
      status: document.querySelector('.strip__status')?.innerText ?? '',
      results: document.querySelectorAll('.line2 .ev--result').length,
    };
  });

const NET = /nnet-value-2[^/]*\.bin/;

/** One deal against two Hard AIs, or with the lab on, two Hard v3s. */
async function table(browser, { lab }) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript(({ cast, lab }) => {
    try {
      if (!sessionStorage.getItem('nnhard')) {
        localStorage.clear();
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', labOpponents: lab }));
        localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify(cast));
        sessionStorage.setItem('nnhard', '1');
      }
    } catch {
      /* private mode */
    }
  }, { cast: CAST, lab });
  const fetched = [];
  ctx.on('request', (r) => NET.test(r.url()) && fetched.push(r.url()));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}/ninety-nine?seed=5`);
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  // Play the deal through: set aside three, pass the declaration, play the first legal card each time.
  let done = false;
  let longest = 0;
  let since = Date.now();
  let last = '';
  const deadline = Date.now() + 240_000;
  while (!done && Date.now() < deadline) {
    const s = await state(page);
    const key = `${s.status}|${s.handCards}|${s.picked}|${s.mine}`;
    if (key !== last) {
      longest = Math.max(longest, Date.now() - since);
      since = Date.now();
      last = key;
    }
    if (s.nextDeal) done = true;
    else if (s.mine && s.bid && s.picked === 3) await page.locator('.nnaction .btn--play').click();
    else if (s.mine && s.handCards === 12 && s.pickable > 0 && s.picked < 3) await tapCard(page.locator('.nnhand .card--playable:not(.card--selected)').first());
    else if (s.mine && s.pass) await page.locator('.nnaction .btn', { hasText: 'Pass' }).first().click();
    else if (s.mine && s.pickable > 0 && s.handCards <= 9) await tapCard(page.locator('.nnhand .card--playable').first());
    await wait(page, 120);
  }
  const results = (await state(page)).results;
  return { ctx, done, longest, results, fetched, errors };
}

export default {
  name: 'nnhard',
  async run({ browser, check }) {
    const ok = await table(browser, { lab: false });
    check('a whole deal is played against two Hard AIs', ok.done);
    check('the table never waits on an AI for more than 10 s', ok.longest < 10_000, `${ok.longest} ms`);
    check('every seat’s result is said', ok.results === 3, ok.results);
    check('Hard fetches no network', ok.fetched.length === 0, ok.fetched);
    check('no console errors', ok.errors.length === 0, ok.errors.slice(0, 3));
    await ok.ctx.close();

    const lab = await table(browser, { lab: true });
    check('with the lab on, Hard v3 plays a whole deal', lab.done);
    check('and never waits more than 10 s', lab.longest < 10_000, `${lab.longest} ms`);
    check('and the value network is fetched once', lab.fetched.length === 1, lab.fetched);
    check('and no console errors', lab.errors.length === 0, lab.errors.slice(0, 3));
    await lab.ctx.close();
  },
};
