// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The demo (src/ui/demo): `?demo` plays the app through its real screens, for ever. Every game is played by it, past its
 * first hand, solo and with Sam, by taps the demo meant (it says so when it had to take whatever was offered); a finished
 * game goes Home and on to the next, or to the same one again; and it touches neither your saves nor the records.
 */
import { GAMES } from '../games.mjs';
import { BASE, VIEWS, progress, quickContext, shot, until, wait } from '../lib.mjs';

const state = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('whimsy-whist:demo')));

/** Where a game of yours is kept (games.ts, storeKey). */
const SAVE = (key) => (key === 'german-whist' ? 'whimsy-whist:whist:v2' : `whimsy-whist:${key}:v1`);

async function open(browser, path, view = 'phone', prefs = {}) {
  const ctx = await quickContext(browser, view, { prefs: { confirmPlays: 'auto', ...prefs } });
  // Stands for a game of yours, unfinished: whatever is there must be there after.
  await ctx.addInitScript((keys) => keys.forEach((k) => localStorage.getItem(k) ?? localStorage.setItem(k, 'yours')), GAMES.map((g) => SAVE(g.key)));
  const page = await ctx.newPage();
  page.errors = [];
  page.stumbles = [];
  page.asked = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' ? page.errors : m.type() === 'warning' && /the demo/.test(m.text()) ? page.stumbles : []).push(m.text()));
  page.on('request', (r) => /\/(rooms|records)\b/.test(new URL(r.url()).pathname) && page.asked.push(r.url()));
  await page.goto(BASE + path);
  return page;
}

export default {
  name: 'demo',
  async run({ browser, check }) {
    const only = process.env.DEMO?.split(',');
    const games = GAMES.filter((g) => !only || only.includes(g.key));

    const plays = async (key, friend, view, prefs) => {
      const what = `${key}${friend === 'off' ? '' : ', with Sam'}`;
      const page = await open(browser, `/${key}?demo&friend=${friend}`, view, prefs);
      const got = await until(page, async () => {
        const p = await progress(page).catch(() => null);
        return p && (p.hand >= 2 || p.over || (await state(page)).done > 0);
      }, { tries: 600, every: 300 });
      check(`${what}: plays past its first hand by itself`, got, got || (await page.locator('.table').innerText().catch(() => 'no table')));
      check(`${what}: by the taps it meant`, page.stumbles.length === 0, page.stumbles.slice(0, 3));
      check(`${what}: saves nothing over your own games`, (await page.evaluate((k) => localStorage.getItem(k), SAVE(key))) === 'yours');
      check(`${what}: no errors, and nothing sent`, page.errors.length + page.asked.length === 0, [...page.errors, ...page.asked].slice(0, 3));
      await shot(page, `demo-${key}-${friend}`);
      await page.context().close();
    };

    const round = async () => {
      const page = await open(browser, '/?demo');
      const on = (key) => until(page, async () => page.url().includes(`/${key}`) && (await page.locator('.table').count()) > 0, { tries: 150 }).catch(() => false);
      check('from Home it opens the first game', await on(GAMES[0].key), page.url());
      check('with the finger seen', await page.waitForSelector('.demo__finger--on', { timeout: 20_000 }).then(() => true, () => false));
      for (const [i, { key }] of GAMES.slice(1).entries()) {
        await page.locator('.demo__tab').click();
        await page.getByRole('button', { name: 'Skip this game' }).click();
        if (!check(`and on to ${key}`, await on(key), page.url())) break;
        check(`${key}: the round is counted`, (await state(page)).done === i + 1, await state(page));
      }
      const xray = async () => {
        await page.locator('.demo__tab').click();
        await page.locator('.demo__panel').getByRole('button', { name: 'X-ray', exact: true }).click();
      };
      const outlined = (n) => until(page, async () => (await page.locator('.xray__canvas').count()) === n, { tries: 40 });
      await xray();
      check('X-ray turns on from the panel, over the game going on', (await outlined(1)) && (await page.locator('.table').count()) === 1);
      await page.locator('.demo__tab').click();
      await shot(page, 'demo-panel-phone');
      await page.locator('.demo__panel').getByRole('button', { name: 'Hearts', exact: true }).click();
      check('kept on one game, it goes to it', await on('hearts'), page.url());
      check('and X-ray stays on', await outlined(1));
      await xray();
      check('until it is turned off there', await outlined(0));
      await page.locator('.demo__tab').click();
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      const cards = () => page.locator('[data-anchor="hand"] .card').count();
      await wait(page, 4000);
      const held = await cards();
      await wait(page, 4000);
      check('paused, it plays no card', (await cards()) === held, { held, now: await cards() });
      await page.locator('.demo__tab').click();
      await page.getByRole('button', { name: 'Stop the demo' }).click();
      check('stopped, the app is yours', await until(page, async () => (await page.locator('.splash').count()) === 1 && (await page.locator('.demo').count()) === 0));
      check('no errors on the way round', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
    };

    // A whole game, its end, and the same game again.
    const again = async () => {
      const page = await open(browser, '/german-whist?demo');
      check('a whole game is played to its podium', await until(page, async () => (await page.locator('.gameover').count()) === 1, { tries: 800, every: 300 }));
      check('and then the same game again', await until(page, async () => (await state(page).catch(() => null))?.done === 1 && page.url().includes('/german-whist') && (await page.locator('.table').count()) === 1 && (await page.locator('.gameover').count()) === 0, { tries: 200 }), page.url());
      check('that one without Sam', (await page.locator('.table').innerText()).includes('Sam') === false);
      await page.context().close();
    };

    // By the rules its address asks for, by each in turn, and by one picked from its panel.
    const byRules = async () => {
      const dealtBy = async (page) => (await page.evaluate(() => JSON.parse(sessionStorage.getItem('whimsy-whist:knockout-whist:v1') ?? 'null')))?.actions[0]?.set ?? {};
      const said = (set) => [set.seats ?? 4, set.dog ?? 'off'].join();
      const tab = (page) => page.locator('.demo__tab').innerText();
      const dealt = (page) => until(page, async () => (await page.locator('[data-anchor="hand"] [data-card]').count()) === 7, { tries: 200 });
      const page = await open(browser, '/knockout-whist?demo&friend=off&rules=each');
      // An even number of them, so the second time round begins one on (mode.ts, rulesTurn).
      for (const [by, says] of [['4,off', '1 game'], ['5,off', '5 seats'], ['6,off', '6 seats'], ['4,card', 'One card'], ['4,safe', 'Safe first hand'], ['5,card', '5 seats, One card'], ['5,off', '5 seats']]) {
        await dealt(page);
        check(`each in turn: ${by}, and its tab says so`, said(await dealtBy(page)) === by && (await tab(page)).includes(says), { dealt: await dealtBy(page), tab: await tab(page) });
        await page.locator('.demo__tab').click();
        await page.getByRole('button', { name: 'Skip this game' }).click();
        await page.waitForSelector('.splash', { timeout: 20_000 });
        await page.waitForSelector('.table', { timeout: 60_000 });
      }
      await dealt(page);
      await page.locator('.demo__tab').click();
      await shot(page, 'demo-rules-phone');
      await page.locator('.demo__panel').getByRole('button', { name: 'Dog’s Life: Safe first hand' }).click();
      await page.waitForSelector('.table', { timeout: 60_000 }).catch(() => {});
      check('picked from the panel, a game by it is dealt', (await until(page, async () => (await tab(page)).includes('Safe first hand'), { tries: 100 })) && (await dealt(page)) && said(await dealtBy(page)) === '4,safe', await dealtBy(page));
      check('no errors, by the rules', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
      // Past the hand a dog's life is played in, by the taps it meant.
      const dog = await open(browser, '/knockout-whist?demo&friend=quick&rules=dog:card', 'phone', { speed: 'fast' });
      check('a game with the Dog’s Life is played to its podium', await until(dog, async () => (await dog.locator('.gameover').count()) === 1, { tries: 1000, every: 300 }));
      check('by the taps it meant, with the Dog’s Life', dog.stumbles.length === 0, dog.stumbles.slice(0, 3));
      await dog.context().close();
    };

    const jobs = [round, again, ...(only && !only.includes('knockout-whist') ? [] : [byRules]), ...games.flatMap(({ key }) => [() => plays(key, 'off', 'phone'), () => plays(key, 'quick', VIEWS.laptop, { confirmPlays: 'never' })])];
    const lane = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await job().catch((e) => check('threw', false, String(e).split('\n').slice(0, 2).join(' ')));
    };
    await Promise.all(Array.from({ length: 6 }, lane));
  },
};
