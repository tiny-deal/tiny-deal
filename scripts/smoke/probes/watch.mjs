// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Watching (the owner, 2026-10-26): at your own table you may watch the AIs play. Watch instead, then Ready, deals
 * them a game; you see it from one AI's chair, its hand shown and out of reach, and one tap takes that seat.
 *
 * It asserts:
 * - Watch instead is offered at your own table, and a watcher alone has a Ready;
 * - that Ready deals a game nobody is playing, and the AIs play it through your browser;
 * - the watched table is the real one (its hand of cards), inert, with a Take seat button above the hand;
 * - the strip says whose hand you are watching;
 * - Take seat seats you in that game at once: the table answers your taps again.
 */
import { BASE, shot, until, wait } from '../lib.mjs';

export default {
  name: 'watch',
  async run({ browser, check }) {
    for (const view of ['phone', 'laptop']) {
      const ctx = await browser.newContext(
        view === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } },
      );
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        try {
          localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
          localStorage.setItem('whimsy-whist:disclosed:v4', '1');
        } catch {
          /* the checks below fail loudly */
        }
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(BASE + '/hearts');
      await page.waitForSelector('.seating__ready');

      const watch = page.getByRole('button', { name: 'Watch instead', exact: true });
      check(`${view}: Watch instead is offered at your own table`, (await watch.count()) === 1);
      await watch.click();
      const ready = page.getByRole('button', { name: 'Watch the AIs play', exact: true });
      check(`${view}: a watcher alone has a Ready`, await until(page, async () => (await ready.count()) === 1));
      check(`${view}: and Sit down beside it`, (await page.getByRole('button', { name: 'Sit down', exact: true }).count()) === 1);
      await ready.click();

      check(`${view}: Ready deals the AIs a game, watched`, await until(page, async () => (await page.locator('.stage__watched .table').count()) === 1, { tries: 80 }));
      const take = page.locator('.takeseat__btn');
      check(`${view}: a Take seat button names the AI`, await until(page, async () => /^Take .+’s seat$/.test((await take.innerText().catch(() => '')) || '')), await take.innerText().catch(() => ''));
      check(`${view}: the strip says whose hand`, /^You’re watching .+’s hand\.$/.test(await page.locator('.strip__status').innerText()), await page.locator('.strip__status').innerText());
      check(`${view}: the watched hand is shown`, await until(page, async () => (await page.locator('.stage__watched [data-anchor="hand"] [data-card]').count()) >= 10, { tries: 60 }));

      // The AIs play, by themselves, through this browser: the trick fills and the hand shrinks.
      const cards = () => page.locator('.stage__watched [data-anchor="hand"] [data-card]').count();
      const before = await cards();
      check(`${view}: the AIs play on, the watched seat too`, await until(page, async () => (await cards()) < before, { tries: 160, every: 200 }), { before, now: await cards() });

      const place = await page.evaluate(() => {
        const b = document.querySelector('.takeseat__btn')?.getBoundingClientRect();
        const h = document.querySelector('[data-anchor="hand"]')?.getBoundingClientRect();
        return b && h ? { above: b.bottom <= h.top + 1, inside: b.left >= 0 && b.right <= window.innerWidth } : null;
      });
      check(`${view}: Take seat sits above the hand, on screen`, place?.above && place?.inside, place);
      check(`${view}: the watched seat's own buttons are not offered: only Take seat`, await page.evaluate(() => [...document.querySelectorAll('.stage__watched .btn')].every((b) => getComputedStyle(b).visibility === 'hidden')));
      check(`${view}: the page does not scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await shot(page, `watch-${view}`);

      await take.click();
      check(`${view}: Take seat seats you in this game`, await until(page, async () => (await page.locator('.stage__watched').count()) === 0 && (await page.locator('.table').count()) === 1, { tries: 60 }));
      check(`${view}: and the Take seat button is gone`, (await page.locator('.takeseat__btn').count()) === 0);
      await wait(page, 300);
      check(`${view}: the strip no longer says watching`, !/watching/.test(await page.locator('.strip__status').innerText()));
      await shot(page, `watch-${view}-taken`);
      check(`${view}: no page errors`, errors.length === 0, errors);
      await ctx.close();
    }
    // Every game, watched past its first hand, is the pastFirstHand probe's.
  },
};
