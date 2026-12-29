// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The live page (docs/lab-dashboard.md, Live), at the desk display's size and a phone's: finished games played back on
 * the table in turn, a click that picks one, and coming back by itself after the connection goes.
 */
import { BASE, shot, until } from '../lib.mjs';

const minute = (m) => new Date(Math.floor(Date.now() / 60_000 - m) * 60_000).toISOString();
const game = (key, m, over = {}) => ({ key, date: minute(m).slice(0, 10), game: 'german-whist', site: 'live', seats: [3, 'hard'], score: [0, 0], winner: null, hands: 1, done: false, assisted: false, rules: [], first: minute(m + 9), last: minute(m), now: false, moves: 2, ready: true, ...over });
const words = (page) => page.locator('.live').innerText();
const section = (page, name) => page.locator(`section[aria-label="${name}"]`);

async function open(browser, viewport, address, answer) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  if (answer) await page.route('**/lab/live/*.json', answer);
  await page.route('**/lab/usage.json', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.clock.install();
  await page.goto(`${BASE}/live${address}`);
  return page;
}

async function looks({ browser, check }, label, viewport, scene) {
  const page = await open(browser, viewport, `?stage=${scene}`);
  if (scene === 'empty') check(`${label}, empty: it says so`, await until(page, async () => /Nobody has played yet/.test(await words(page))));
  else {
    check(`${label}, ${scene}: a game is dealt and played`, await until(page, async () => (await page.locator('.live__table .card').count()) > 8), await page.locator('.live__table .card').count());
    check(`${label}, ${scene}: ${scene === 'busy' ? 'who is playing is listed' : 'nobody is playing'}`, (await section(page, 'Playing now').locator('li').count()) === (scene === 'busy' ? 2 : 0));
    check(`${label}, ${scene}: the table is the most of the screen`, await page.evaluate(() => {
      const r = document.querySelector('.live__table .felt').getBoundingClientRect();
      return (r.width * r.height) / (innerWidth * innerHeight) > 0.6;
    }));
  }
  check(`${label}, ${scene}: nothing scrolls sideways, no errors`, !page.errors.length && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), page.errors);
  await shot(page, `live-${label}-${scene}`);
  await page.context().close();
}

/** A German Whist deal left after two cards. */
const LEFT = { game: 'german-whist', seed: 7, dealer: 1, actions: [{ type: 'play', card: '9D' }, { type: 'play', card: 'AD' }] };

/** Its own feed: two short games, then the line dropping, then a new one. */
async function runs({ browser, check }) {
  let up = true;
  let feed = { at: minute(0), tables: [], games: [game('second', 20), game('first', 40)] };
  const asked = [];
  const page = await open(browser, { width: 1920, height: 1000 }, '', (r) => {
    if (!up) return r.abort();
    const what = /live\/(\w+)\.json/.exec(r.request().url())[1];
    if (what === 'now') return r.fulfill({ json: feed });
    asked.push(what);
    return r.fulfill({ json: LEFT });
  });
  check('the oldest is played first', await until(page, async () => asked[0] === 'first' && /Player 3/.test(await page.locator('.live__table').innerText())), asked);
  check('left early, it gives way to the next', await until(page, () => asked[1] === 'second', { tries: 200 }), asked);
  check('then they go round again', await until(page, () => asked.length > 2, { tries: 200 }), asked);
  await until(page, async () => (await section(page, 'Recent').locator('[aria-current]').count()) === 1);
  feed = { ...feed, games: [game('third', 0), ...feed.games] };
  await page.clock.fastForward(21_000);
  check('a new one takes a rerun’s place, by itself', await until(page, () => asked.includes('third'), { tries: 200 }), asked);
  await until(page, async () => (await section(page, 'Recent').locator('[aria-current]').count()) === 1);
  await section(page, 'Recent').locator('button').last().click();
  check('a click plays that one', await until(page, () => asked.at(-1) === 'first'), asked);
  up = false;
  await page.clock.fastForward(100_000);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  check('cut off, it says so', await until(page, async () => /Reconnecting/.test(await words(page)), { tries: 200 }));
  up = true;
  const before = asked.length;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  check('and carries on by itself', await until(page, async () => asked.length > before && !/Reconnecting/.test(await words(page)), { tries: 200 }), asked);
  check('no errors', page.errors.length === 0, page.errors);
  await page.context().close();
}
export default {
  name: 'live',
  async run(t) {
    await Promise.all([
      runs(t),
      (async () => {
        for (const [label, viewport] of [['desk', { width: 1920, height: 1000 }], ['phone', { width: 360, height: 780 }]]) for (const scene of ['busy', 'quiet', 'empty']) await looks(t, label, viewport, scene);
        const none = await open(t.browser, { width: 1280, height: 800 }, '', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
        t.check('with no feed published, it says so', await until(none, async () => /No live feed here yet/.test(await words(none))));
        await none.context().close();
      })(),
    ]);
  },
};
