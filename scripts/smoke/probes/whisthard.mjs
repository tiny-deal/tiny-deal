// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's Hard is the engine on the beat (src/ai/onBeat.ts; phase A): it plays a whole deal and fetches no
 * network. Hard v7, the network Hard it was until then, is a lab engine: with the lab's opponents on, seed 42 draws
 * it (src/ai/labDraw.ts), and it plays a whole deal with the network fetched once.
 */
import { BASE, VIEWS, wait, whistMyTurn, tapCard } from '../lib.mjs';

// A stored cast is the table's whole cast (rooms/table.ts, cleanCast: exactly three); German Whist seats the first.
const CAST = [
  { name: 'Julie', level: 'hard' },
  { name: 'Jim', level: 'hard' },
  { name: 'Lori', level: 'hard' },
];
const NET = /gnet2XL[^/]*\.bin/;

async function table(browser, { lab }) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript(({ cast, lab }) => {
    try {
      if (!sessionStorage.getItem('whisthard')) {
        localStorage.clear();
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', labOpponents: lab }));
        localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify(cast));
        sessionStorage.setItem('whisthard', '1');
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
  await page.goto(`${BASE}/german-whist?seed=42`);
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  const deal = page.getByRole('button', { name: 'Deal', exact: true });
  if (await deal.count()) await deal.click();
  let over = false;
  const deadline = Date.now() + 240_000;
  while (!over && Date.now() < deadline) {
    // The end of a game: `GameOver` overlays the still-live table.
    over = (await page.locator('.gameover').count()) > 0;
    if (over) break;
    const turn = page.getByRole('button', { name: 'Turn them over' });
    if (await turn.count()) await turn.click();
    else if (await whistMyTurn(page)) await tapCard(page.locator('.hand .card--playable').first());
    await wait(page, 140);
  }
  return { ctx, fetched, errors, over };
}

export default {
  name: 'whisthard',
  async run({ browser, check }) {
    const hard = await table(browser, { lab: false });
    check('a Hard AI plays a whole deal', hard.over);
    check('Hard fetches no network', hard.fetched.length === 0, hard.fetched);
    check('no console errors', hard.errors.length === 0, hard.errors.slice(0, 3));
    await hard.ctx.close();

    const lab = await table(browser, { lab: true });
    check('with the lab on, Hard v7 plays a whole deal on the network', lab.over);
    check('and the network is fetched once', lab.fetched.length === 1, lab.fetched);
    check('and no console errors', lab.errors.length === 0, lab.errors.slice(0, 3));
    await lab.ctx.close();
  },
};
