// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The usage dashboard (docs/lab-dashboard.md, Usage) on made-up numbers, at desktop and phone widths: a dot a game,
 * its details under the pointer and the arrow keys, the filters and the legend, and the page never scrolling sideways.
 */
import { BASE, shot, until } from '../lib.mjs';

const at = (n) => new Date(Date.UTC(2026, 11, 29 - n)).toISOString().slice(0, 10);
const hearts = (n, who, over = {}) => ({ date: at(n), zone: 'UTC', game: 'hearts', site: 'live', seats: [who, 'easy', 'medium', 'hard'], score: [12, 40, 9, 17], winner: null, hands: 3, done: false, assisted: false, rules: [], ...over });
const games = [
  ...Array.from({ length: 9 }, (_, p) => [hearts(60 - p, p + 1), hearts(20 - p, p + 1)]).flat(),
  ...Array.from({ length: 24 }, () => hearts(3, 0)),
  hearts(2, 'me', { game: 'spades', seats: ['me', 'easy', 4, 'hard'], score: [310, 204], winner: 0, done: true, hands: 8, rules: ['Play to: 300'] }),
  hearts(0, 12),
  hearts(5, 'me', { site: 'pre' }),
].sort((a, b) => (a.date < b.date ? -1 : 1));
const numbers = { at: '2026-12-29T14:00:00Z', counted: '2026-12-28', months: [{ month: '2026-11', people: 3, least: true }, { month: '2026-12', people: 12, least: true }], names: { 4: '#1 User' }, games };

async function open(browser, viewport, address = '', published = true) {
  const page = await (await browser.newContext({ viewport, hasTouch: viewport.width < 500 })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.route('**/lab/live/usage.json', (r) => (published ? r.fulfill({ json: numbers }) : r.fulfill({ contentType: 'text/html', body: '<!doctype html>' })));
  await page.goto(`${BASE}/usage${address}`);
  return page;
}
const dots = (page) => page.locator('.uchart .udot').count();
const tip = (page) => page.locator('.utip').innerText({ timeout: 1000 }).catch(() => '');

export default {
  name: 'usage',
  async run({ browser, check }) {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 360, height: 780 }]]) {
      const page = await open(browser, viewport);
      try {
        const live = games.filter((g) => g.site === 'live' && g.date > at(30)).length;
        check(`${label}: a dot for every live game of the last 30 days`, await until(page, async () => (await dots(page)) === live), await dots(page));
        const box = await page.evaluate(() => {
          const w = document.querySelector('.uchart__days').getBoundingClientRect();
          const all = [...document.querySelectorAll('.uchart .udot')].map((d) => d.getBoundingClientRect());
          return { astray: all.filter((d) => d.left < w.left - 1 || d.right > w.right + 1 || d.top < w.top - 1 || d.bottom > w.bottom).length, sideways: document.documentElement.scrollWidth > innerWidth || document.querySelector('.dash').scrollWidth > document.querySelector('.dash').clientWidth };
        });
        check(`${label}: every dot is in the chart, and the page never scrolls sideways`, box.astray === 0 && !box.sideways, box);
        await page.locator('.uchart').scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
        const you = await page.locator('.uchart .udot--4').last().boundingBox();
        if (label === 'phone') await page.touchscreen.tap(you.x + you.width / 2, you.y + you.height / 2);
        else await page.mouse.move(you.x + you.width / 2, you.y + you.height / 2);
        const said = await tip(page);
        check(`${label}: a dot says its game, score, winner and rules`, /Spades/.test(said) && /310/.test(said) && /You & #1 User won/.test(said) && /Play to: 300/.test(said), said);
        check(`${label}: an older game's date says it is UTC, and the page's clock is Eastern`, /Dec UTC/.test(said) && /09:00 ET/.test(await page.locator('.dash__fresh').innerText()), said);
        const inside = await page.locator('.utip').boundingBox();
        check(`${label}: its details stay in the window`, inside && inside.x >= 0 && inside.x + inside.width <= viewport.width && inside.y >= 0, inside);
        const everywhere = await page.locator('.usage').evaluate((e) => e.textContent);
        check(`${label}: a player with a name has it in the legend and the list, and nobody else's changes`, /#1 User/.test(await page.locator('.ulegend').innerText()) && !/Player 4\b/.test(everywhere) && /Player 5\b/.test(everywhere));
        await shot(page, `usage-${label}`);
        await page.getByRole('button', { name: /Not keeping stats/ }).click();
        check(`${label}: a tap on the legend takes its dots away`, await until(page, async () => (await dots(page)) === live - 24), await dots(page));
        await page.getByRole('combobox', { name: 'Dates' }).selectOption('all');
        await page.getByRole('combobox', { name: 'Opponents' }).selectOption('people');
        check(`${label}: filters leave only what they ask for, and the address keeps them`, (await until(page, async () => (await dots(page)) === 1)) && /days=all/.test(page.url()) && /table=people/.test(page.url()), page.url());
        check(`${label}: no errors`, page.errors.length === 0, page.errors);
      } finally {
        await page.context().close();
      }
    }
    const page = await open(browser, { width: 1280, height: 900 }, '?site=all&colour=finished&days=all');
    check('an address opens its view', await until(page, async () => (await dots(page)) === games.length && (await page.locator('.ulegend__kind').count()) === 2));
    await page.locator('.uchart__days svg').focus();
    await page.keyboard.press('ArrowLeft');
    check('the arrow keys step through the dots', /hands/.test(await tip(page)), await tip(page));
    await page.context().close();
    // Left open: newer numbers arrive by themselves, by the clock or on waking, and the view stays as it was.
    const left = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await left.clock.install();
    let now = numbers;
    await left.route('**/lab/live/usage.json', (r) => (now ? r.fulfill({ json: now }) : r.abort()));
    await left.goto(`${BASE}/usage?colour=game&game=spades&days=all`);
    await until(left, async () => (await dots(left)) === 1);
    const spades = games.find((g) => g.game === 'spades');
    now = { ...numbers, at: '2026-12-29T17:00:00Z', games: [...games, spades] };
    await left.clock.fastForward(11 * 60_000);
    check('left open, it picks up newer numbers and keeps its view', (await until(left, async () => (await dots(left)) === 2)) && (await left.getByRole('combobox', { name: 'Colour by' }).inputValue()) === 'game', await dots(left));
    now = null;
    await left.clock.fastForward(11 * 60_000);
    await left.waitForTimeout(200);
    check('a look that fails leaves the numbers up', (await dots(left)) === 2, await dots(left));
    now = { ...numbers, at: '2026-12-29T20:00:00Z', games: [...games, spades, spades] };
    await left.evaluate(() => window.dispatchEvent(new Event('online')));
    check('back online, it catches up at once', await until(left, async () => (await dots(left)) === 3), await dots(left));
    await left.context().close();
    const none = await open(browser, { width: 390, height: 844 }, '', false);
    check('with no numbers published, it says so', await until(none, async () => /No numbers here yet/.test(await none.locator('.dash').innerText())));
    await none.context().close();
  },
};
