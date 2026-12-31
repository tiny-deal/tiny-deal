// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The TV page (docs/lab-dashboard.md, TV), at the desk display's size and a phone's: an empty table until
 * somebody plays, their moves as they come in, the queue, a click that picks a game, and coming back by itself after the connection goes.
 */
import { BASE, shot, until } from '../lib.mjs';

const minute = (m) => new Date(Math.floor(Date.now() / 60_000 - m) * 60_000).toISOString();
const game = (key, m, over = {}) => ({ key, date: minute(m).slice(0, 10), game: 'german-whist', site: 'live', seats: [3, 'hard'], score: [0, 0], winner: null, hands: 1, done: false, assisted: false, rules: [], first: minute(m + 9), last: minute(m), now: false, moves: 2, ready: true, ...over });
const words = (page) => page.locator('.tv').innerText();
const section = (page, name) => page.locator(`section[aria-label="${name}"]`);

async function open(browser, viewport, address, answer) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  if (answer) await page.route('**/lab/live/*.json', answer);
  await page.route('**/lab/live/usage.json', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.clock.install();
  await page.goto(`${BASE}/tv${address}`);
  return page;
}

async function looks({ browser, check }, label, viewport, scene) {
  const page = await open(browser, viewport, `?stage=${scene}`);
  const cards = () => page.locator('.tv__table .card').count();
  // Player 3 has a name in these scenes.
  if (scene !== 'empty') check(`${label}, ${scene}: a player with a name has it, and nobody else's changes`, await until(page, async () => /#1 User/.test(await words(page)) && /Player 7\b/.test(await words(page)) && !/Player 3\b/.test(await words(page))));
  if (scene === 'busy') {
    check(`${label}, busy: a game is dealt and played`, await until(page, async () => (await cards()) > 8), await cards());
    check(`${label}, busy: the others wait their turn`, (await section(page, 'Next').locator('li').count()) === 2 && (await section(page, 'Playing now').locator('li').count()) === 2);
  } else {
    await page.waitForTimeout(1500);
    check(`${label}, ${scene}: the table stays empty`, (await cards()) === 0, await cards());
    check(`${label}, ${scene}: the recent games are listed`, (await section(page, 'Recent').locator('button').count()) === (scene === 'quiet' ? 7 : 0));
  }
  check(`${label}, ${scene}: the table is the most of the screen`, await page.evaluate(() => {
    const r = document.querySelector('.tv__table .felt').getBoundingClientRect();
    return (r.width * r.height) / (innerWidth * innerHeight) > 0.6;
  }));
  check(`${label}, ${scene}: nothing scrolls sideways, no errors`, !page.errors.length && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), page.errors);
  await shot(page, `tv-${label}-${scene}`);
  await page.context().close();
}

/** A German Whist deal, as far as its third trick. */
const play = (...cards) => cards.map((card) => ({ type: 'play', card }));
const PLAYED = play('9D', 'AD', '3H', '5H', '2C', '5C');

/** Its own feed: nobody playing, somebody playing, two at once, the line dropping, and all of it over. */
async function runs({ browser, check }) {
  let up = true;
  const old = [game('second', 20), game('first', 40)];
  let games = old;
  const asked = [];
  const page = await open(browser, { width: 1920, height: 1000 }, '?extra=1', (r) => {
    if (!up) return r.abort();
    const what = /live\/(\w+)\.json/.exec(r.request().url())[1];
    if (what === 'now') return r.fulfill({ json: { at: new Date().toISOString(), tables: [], games } });
    asked.push(what);
    return r.fulfill({ json: { game: 'german-whist', seed: 7, dealer: 1, actions: PLAYED.slice(0, games.find((g) => g.key === what).moves) } });
  });
  const cards = () => page.locator('.tv__table .card').count();
  const news = async (next) => {
    games = next;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
  };
  const slow = { tries: 300 };
  await until(page, async () => (await section(page, 'Recent').locator('button').count()) === 2);
  await page.waitForTimeout(1500);
  check('with nobody playing, the table stays empty and nothing is asked for', asked.length === 0 && (await cards()) === 0, asked);

  await section(page, 'Recent').locator('button').last().click();
  check('a click plays a recent game', await until(page, async () => asked[0] === 'first' && (await cards()) > 8), asked);
  check('and then the table is empty again', await until(page, async () => (await cards()) === 0, slow));

  const live = (moves, over = {}) => game('live', 0, { now: true, moves, seats: ['me', 'hard'], ...over });
  await news([live(2), ...old]);
  check('somebody playing comes on by itself', await until(page, async () => asked.at(-1) === 'live' && (await cards()) > 8), asked);
  check('its cards fly over its own table, not under it', await until(page, async () => (await page.locator('.tv__table .splash__layer .flight').count()) > 0, { every: 40, tries: 200 }) && (await page.locator('.tv__empty .flight').count()) === 0);
  check('a made-up game comes in behind it', await until(page, async () => (await section(page, 'Next').locator('li').count()) === 1));
  check('and says what it is', /Made up/.test(await section(page, 'Next').innerText()));
  check('and has its turn', await until(page, async () => (await page.locator('.tv__table').getAttribute('data-game')) === 'euchre', slow));

  await news([live(4), ...old]);
  check('more of the real game waits, then goes on where it was', await until(page, async () => (await page.locator('.tv__table').getAttribute('data-game')) === 'german-whist', { tries: 900 }), asked);
  // The empty table, and it: the one before is gone.
  await until(page, async () => (await page.locator('.tv__table .app').count()) === 2);
  await page.locator('.tv__table .app').last().evaluate((el) => (el.dataset.same = 'yes'));
  const asks = asked.length;
  await page.waitForTimeout(6000);
  await news([live(6), ...old]);
  check('its next moves are played on the same table', await until(page, () => asked.length > asks) && (await page.locator('.tv__table .app[data-same]').count()) === 1, asked);

  up = false;
  await page.clock.fastForward(100_000);
  await news(games);
  check('cut off, it says so', await until(page, async () => /Reconnecting/.test(await words(page)), slow));
  up = true;
  await news([live(6, { now: false }), ...old]);
  check('and carries on by itself, clearing the table once the game is over', await until(page, async () => !/Reconnecting/.test(await words(page)) && (await cards()) === 0, slow));
  check('the game is then a recent one', (await section(page, 'Recent').locator('button').count()) === 4, await words(page));
  check('no errors', page.errors.length === 0, page.errors);
  await page.context().close();
}
export default {
  name: 'tv',
  async run(t) {
    await Promise.all([
      runs(t),
      (async () => {
        for (const [label, viewport] of [['desk', { width: 1920, height: 1000 }], ['phone', { width: 360, height: 780 }]]) for (const scene of ['busy', 'quiet', 'empty']) await looks(t, label, viewport, scene);
        const none = await open(t.browser, { width: 1280, height: 800 }, '', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
        await none.goto(`${BASE}/live?stage=quiet`);
        t.check('its first address leads there, and says its games are made up', await until(none, async () => new URL(none.url()).pathname === '/tv' && /Made-up games/.test(await words(none))), none.url());
        await none.goto(`${BASE}/tv`);
        t.check('with no feed published, it says so', await until(none, async () => /Nothing to show here yet/.test(await words(none))));
        await none.context().close();
      })(),
    ]);
  },
};
