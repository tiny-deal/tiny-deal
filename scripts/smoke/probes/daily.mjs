// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The daily moonshot (docs/daily.md): Home's row leads to it, the goal is said first, a lost try says so and
 * can be tried again, one can be given up partway, the AIs answer the same cards the same way each time, a reload comes back to the same try, and
 * the hand's known winning line shoots the moon, and a day won stays won however it is played again. On a phone, and the sheets whole on a small one.
 */
import { readFileSync } from 'node:fs';
import { BASE, shot, until, VIEWS, wait } from '../lib.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'));
const LINES = read('scripts/daily/moonshot-lines.json');
const POOL = read('src/daily/moonshots.json');
const HAND = POOL[0];
const LINE = LINES[HAND.seed].split(' ');

async function visit(browser, view, path) {
  const ctx = await browser.newContext({ ...view, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    if (!localStorage.getItem('whimsy-whist:prefs:v1')) localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
  });
  page.errors = [];
  page.sent = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  page.on('request', (r) => r.method() === 'POST' && page.sent.push(r.url()));
  await page.goto(BASE + path);
  return page;
}

const paper = (page) => page.evaluate(() => document.querySelector('.daily .gameover__paper')?.innerText ?? null);
const playable = (page) => page.evaluate(() => [...document.querySelectorAll('.hhand .card--playable')].map((e) => e.dataset.card));
const log = (page, key = 'daily') => page.evaluate((k) => Object.values(JSON.parse(localStorage.getItem(`whimsy-whist:${k}:v1`) ?? '{}'))[0] ?? null, key);
const button = (page, name) => page.locator('.daily').getByRole('button', { name });

/** Play cards as they come up, by `pick`, until a sheet appears or `most` are played. */
async function play(page, pick, most = 13) {
  for (let n = 0; n < most; ) {
    if (!(await until(page, async () => (await paper(page)) !== null || (await playable(page)).length > 0, { tries: 300 }))) return n;
    if ((await paper(page)) !== null) return n;
    const card = pick(await playable(page), n);
    if (!card) return n;
    await page.evaluate((c) => document.querySelector(`.hhand [data-card="${c}"]`).click(), card);
    n++;
    await until(page, async () => !(await playable(page)).includes(card), { tries: 60 });
  }
  return most;
}

/** The sheet is all on the screen, and nothing in it is cut off. */
const whole = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('.daily .gameover__paper');
    const r = el.getBoundingClientRect();
    return { fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, over: el.scrollHeight - el.clientHeight, page: document.documentElement.scrollWidth - innerWidth };
  });

export default {
  name: 'daily',
  async run({ browser, check }) {
    const page = await visit(browser, VIEWS.phone, '/');
    await page.waitForSelector('.splash__daily');
    await shot(page, 'daily-home');
    await page.locator('.splash__daily').click();
    await page.waitForURL(/\/daily$/);
    await page.goto(`${BASE}/daily?day=1`);
    await page.waitForSelector('.daily .gameover__paper');
    const notice = page.locator('.disclosure button').first();
    if (await notice.count()) await notice.click();
    await wait(page, 500);
    check('the goal is said first', /^Daily Moonshot 2026-12-29\n[^]*every heart and the Q♠/.test((await paper(page)) ?? ''), await paper(page));
    await shot(page, 'daily-goal');
    await wait(page, 1500);
    check('nobody plays before you begin', (await log(page)) === null, await log(page));
    await button(page, 'Play').click();

    const seats = () =>
      page.evaluate(() =>
        [1, 2, 3].map((seat) => {
          const hand = [...document.querySelectorAll(`[data-anchor="seat-${seat}"] [data-card]`)].filter((e) => getComputedStyle(e).visibility !== 'hidden');
          const name = document.querySelector(`[data-pin="name-${seat}"]`).getBoundingClientRect();
          const covers = [...document.querySelectorAll('.openhand [data-card]')].some((e) => {
            const r = e.getBoundingClientRect();
            return r.left < name.right - 4 && r.right > name.left + 4 && r.top < name.bottom - 4 && r.bottom > name.top + 4;
          });
          // Each card's index is on the screen, and nothing lies over it.
          const read = hand.every((e) => {
            const r = e.querySelector('.card__rank').getBoundingClientRect();
            return r.height > 8 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          });
          return { cards: hand.length, read, covers };
        }),
      );
    await until(page, async () => (await playable(page)).length > 0, { tries: 300 });
    await wait(page, 800);
    const open = await seats();
    check('every hand is face up, each index to be read and no name covered', open.every((h) => h.cards >= 12 && h.read && !h.covers), open);
    await shot(page, 'daily-open');

    // A try lost, by the lowest card each time.
    const lowest = (cards) => [...cards].sort((a, b) => '23456789TJQKA'.indexOf(a[0]) - '23456789TJQKA'.indexOf(b[0]))[0];
    await play(page, lowest, 1);
    await until(page, async () => (await playable(page)).length > 0 || (await paper(page)) !== null, { tries: 300 });
    const kept = await log(page);
    await page.reload();
    await page.waitForSelector('.hhand [data-card]');
    check('a reload comes back to the same try', (await paper(page)) === null && JSON.stringify(((await log(page)).log ?? []).slice(0, kept.log.length)) === JSON.stringify(kept.log), await log(page));
    await play(page, lowest);
    check('a lost try says so', await until(page, async () => /get all the points/.test((await paper(page)) ?? ''), { tries: 100 }), await paper(page));
    await wait(page, 600);
    await shot(page, 'daily-lost');
    const first = await log(page);
    check('no premove is left waiting', !/Premove/.test(await page.locator('.kit__actions').innerText()), await page.locator('.kit__actions').innerText());
    check('and is counted', first.fails.length === 1 && !first.shot, first);
    const lost = await whole(page);
    check('its sheet is whole', lost.fits && lost.over <= 0 && lost.page <= 0, lost);

    // The same cards again: the same answers, so the same end.
    check('it says which attempt it was', /That was attempt #1\n/.test(await paper(page)), await paper(page));
    await button(page, 'Try again').click();
    await play(page, lowest);
    await until(page, async () => /get all the points/.test((await paper(page)) ?? ''), { tries: 100 });
    const second = await log(page);
    check('the same cards meet the same answers', second.fails.length === 2 && second.fails[0] === second.fails[1], second);

    // Given up partway, a card still in the air: the same hand again, whole, and one more attempt.
    await button(page, 'Try again').click();
    const over = page.getByRole('button', { name: 'Start over' });
    await until(page, async () => (await playable(page)).length > 0, { tries: 300 });
    check('nothing to give up before your first card', (await over.count()) === 0);
    await play(page, lowest, 3);
    await until(page, async () => (await playable(page)).length > 0, { tries: 300 });
    await wait(page, 600);
    const clear = await over.evaluate((e) => {
      const r = e.getBoundingClientRect();
      const top = [[2, 2], [r.width - 2, 2], [2, r.height - 2], [r.width - 2, r.height - 2]].every(([x, y]) => e.contains(document.elementFromPoint(r.x + x, r.y + y)));
      return { top, inside: r.left >= 0 && r.right <= innerWidth };
    });
    check('Start over is whole, with no card on it', clear.top && clear.inside, clear);
    await shot(page, 'daily-start-over');
    await play(page, lowest, 1);
    await over.click();
    const back = await until(page, async () => (await page.locator('.hhand [data-card]').count()) === 13 && (await playable(page)).length > 0, { tries: 300 });
    check('Start over puts the whole hand back, with no sheet', back && (await paper(page)) === null, await playable(page));
    const third = await log(page);
    check('and counts as an attempt', third.fails.length === 3 && !third.shot && /Attempt #4/.test(await page.locator('.strip').innerText()), third);

    // The line the hand is known to be won by.
    const played = await play(page, (cards, n) => (cards.includes(LINE[n]) ? LINE[n] : null));
    const won = await until(page, async () => /You shot the moon!/.test((await paper(page)) ?? ''), { tries: 100 });
    check('its winning line shoots the moon in the browser too', won, { played, of: LINE.length, paper: await paper(page), playable: await playable(page) });
    await wait(page, 1200);
    await shot(page, 'daily-shot');
    if (won) {
      check('a win says which attempt it was', /That was attempt #4\n/.test(await paper(page)), await paper(page));
      await page.reload();
      await page.waitForSelector('.daily .gameover__paper');
      check('and stays won after a reload', /You already won today on attempt #4/.test(await paper(page)), await paper(page));
      await button(page, 'Play it again').click();
      await play(page, lowest);
      await until(page, async () => /get all the points/.test((await paper(page)) ?? ''), { tries: 100 });
      check('a try lost after that leaves it won', /You already won today on attempt #4/.test((await paper(page)) ?? '') && (await log(page)).fails.length === 3, await paper(page));
      await shot(page, 'daily-lost-after');
    }
    check('nothing of it is recorded', !page.sent.some((u) => /solo|record/.test(u)), page.sent);
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();

    const shut = await visit(browser, VIEWS.phone, '/daily?day=1&hidden');
    await shut.waitForSelector('.hhand [data-card]');
    check('and hidden when asked', (await shut.locator('.openhand').count()) === 0 && (await shut.locator('.kit-side__card').count()) > 0);
    await shut.context().close();

    // The puzzles by number: a list, a puzzle, and on to the next.
    const shared = await visit(browser, VIEWS.phone, '/moonshots');
    await shared.waitForSelector('.moonshots');
    const closed = shared.locator('.disclosure button').first();
    if (await until(shared, async () => (await closed.count()) > 0, { tries: 20 })) await closed.click();
    check('the list has every puzzle', (await shared.locator('.moonshots__one').count()) === POOL.length);
    await shared.locator('.moonshots__one').first().click();
    await shared.waitForURL(/\/moonshots\/1$/);
    await shared.waitForSelector('.daily .gameover__paper');
    check('a puzzle goes by its number, not a date', /^Moonshot Puzzle 1\n/.test(await paper(shared)), await paper(shared));
    await wait(shared, 500);
    await shot(shared, 'moonshots-goal');
    await button(shared, 'Play').click();
    await play(shared, (cards, n) => (cards.includes(LINE[n]) ? LINE[n] : null));
    await until(shared, async () => (await paper(shared)) !== null, { tries: 100 });
    check('a puzzle won says nothing of days', /^You shot the moon!\s+That was attempt #1\s+Next puzzle/.test((await paper(shared)) ?? ''), await paper(shared));
    await wait(shared, 1200);
    const wide = await whole(shared);
    check('and its sheet is whole', wide.fits && wide.over <= 0 && wide.page <= 0, wide);
    await shot(shared, 'moonshots-won');
    check('the daily has no part in it', (await log(shared)) === null && (await log(shared, 'moonshots')).shot === true);
    await shared.locator('.daily').getByRole('link', { name: 'Next puzzle' }).click();
    await shared.waitForURL(/\/moonshots\/2$/);
    await shared.goto(`${BASE}/moonshots/999`);
    await shared.waitForSelector('.moonshots');
    check('a won puzzle is marked, and a number with no puzzle shows the list', (await shared.locator('.moonshots__one--shot').count()) === 1);
    await shot(shared, 'moonshots-list');
    check('no console errors there', shared.errors.length === 0, shared.errors.slice(0, 3));
    await shared.context().close();

    for (const [name, view] of [['small', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }], ['laptop', VIEWS.laptop]]) {
      const p = await visit(browser, view, '/daily?day=2');
      await p.waitForSelector('.daily .gameover__paper');
      const seen = p.locator('.disclosure button').first();
      if (await seen.count()) await seen.click();
      await wait(p, 400);
      const w = await whole(p);
      check(`${name}: the goal's sheet is whole`, w.fits && w.over <= 0 && w.page <= 0, w);
      await shot(p, `daily-goal-${name}`);
      await p.context().close();
    }
  },
};
