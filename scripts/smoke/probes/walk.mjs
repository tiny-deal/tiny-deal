// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The walk (`?demo=tour`; src/ui/demo/tour.ts): the ways in and out of a game, a part at a time through the real screens,
 * with Sam coming when invited, leaving, and being covered. Every part must get to its end by itself, without finding
 * anything other than it should be, and leave your own games and rules alone. On German Whist, the shortest game, and with
 * Hearts for the parts about house rules; `WALK=euchre,spades` walks others, all of it. Then its Back, Pause and Next.
 */
import { BASE, shot, until, wait } from '../lib.mjs';

const MINE = { rules: '{"hearts":{"jack":false}}', save: 'yours' };
const PARTS = 6;
const saveKey = (game) => `whimsy-whist:${game === 'german-whist' ? 'whist:v2' : `${game}:v1`}`;
const state = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('whimsy-whist:demo') ?? '{}')).catch(() => null);

async function start(browser, game, part) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(
    ([mine, key]) => {
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
      localStorage.setItem('whimsy-whist:my-rules:v1', mine.rules);
      localStorage.setItem(key, mine.save);
    },
    [MINE, saveKey(game)],
  );
  page.wrong = [];
  page.on('pageerror', (e) => page.wrong.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' || /the demo/.test(m.text())) && page.wrong.push(m.text()));
  await page.goto(`${BASE}/${game}?demo=tour&part=${part}`);
  return page;
}

async function walk(browser, check, game, part) {
  const page = await start(browser, game, part);
  const what = `${game}, part ${part}`;
  let at = '';
  let hand = '';
  let done = false;
  let last = Date.now();
  // Its own patience is two minutes; a little more, to hear it say so.
  while (!done && Date.now() - last < 150_000) {
    const now = await state(page);
    const tab = await page.locator('.demo__tab').first().innerText({ timeout: 300 }).catch(() => at);
    // A match played out is one long step: it is getting on as long as the cards are.
    const cards = await page.evaluate(() => [...document.querySelectorAll('.hand [data-card]')].map((e) => e.dataset.card).join()).catch(() => hand);
    if (tab !== at && process.env.WALK_SAYS) console.log(what, tab);
    if (tab !== at || cards !== hand) [at, hand, last] = [tab, cards, Date.now()];
    done = !!now && (now.done > 0 || (now.tour?.part ?? 0) >= part);
    await wait(page, 200);
  }
  check(`${what}: it gets to its end`, done && (await state(page))?.tour.part === part % PARTS, at);
  check(`${what}: and every way led where it should`, page.wrong.length === 0, page.wrong.slice(0, 4));
  if (!done) await shot(page, `walk-${game}-${part}`);
  const mine = await page.evaluate((key) => [localStorage.getItem('whimsy-whist:my-rules:v1'), localStorage.getItem(key)], saveKey(game));
  check(`${what}: your own rules and game are as you left them`, mine[0] === MINE.rules && mine[1] === MINE.save, mine);
  await page.context().close();
}

async function deck(browser, check) {
  const page = await start(browser, 'german-whist', 1);
  const back = page.getByRole('button', { name: 'Back: this part again' });
  const at = (part, step) => until(page, async () => ((s) => s?.tour?.part === part && step(s.tour.step))(await state(page)), { tries: 200 });
  await page.getByRole('button', { name: 'Next part' }).click();
  check('Next goes on to the next part', await at(1, (s) => s >= 2));
  await until(page, async () => (await page.locator('.table').count()) > 0, { tries: 100 });
  await back.click();
  check('Back starts the part again', await at(1, (s) => s < 2), await state(page));
  await page.waitForSelector('.demo__deck');
  await back.click();
  check('and at once again, goes to the one before', await at(0, (s) => s < 2), await state(page));
  await page.waitForSelector('.demo__deck');
  await page.getByRole('button', { name: 'Pause' }).click();
  const held = (await state(page)).tour.step;
  await wait(page, 4000);
  check('Pause holds it where it is', (await state(page)).tour.step === held);
  await page.getByRole('button', { name: 'Carry on' }).click();
  check('and Carry on goes on', await at(0, (s) => s > held));
  await page.locator('.demo__tab').first().click();
  await shot(page, 'walk-panel');
  check('the panel lists every part', (await page.locator('.demo__panel').getByRole('button', { name: /^\d\. / }).count()) === PARTS);
  await page.context().close();
}

export default {
  name: 'walk',
  async run({ browser, check }) {
    const games = process.env.WALK?.split(',');
    const all = Array.from({ length: PARTS }, (_, i) => i + 1);
    const jobs = games ? games.flatMap((g) => all.map((p) => [g, p])) : [...all.map((p) => ['german-whist', p]), ['hearts', 3], ['hearts', 6]];
    const lane = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await walk(browser, check, ...job);
    };
    await Promise.all([deck(browser, check), lane(), lane(), lane()]);
  },
};
