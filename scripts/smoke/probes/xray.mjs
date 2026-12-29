// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * X-ray (src/ui/xray): the outlines draw, the game under them plays as it always does, a card that lands off its place is
 * called out and one that lands on it is not, and the speed and the switch do what they say.
 */
import { BASE, VIEWS, anyMove, shot, until, wait } from '../lib.mjs';

const tally = async (page) => {
  const [, met, off] = /(\d+) met, (\d+) off/.exec(await page.locator('.xray__line').first().innerText()) ?? [];
  return { met: Number(met), off: Number(off) };
};
/** How many of the canvas's pixels are drawn on. */
const inked = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.xray__canvas');
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
    return n;
  });

export default {
  name: 'xray',
  async run({ browser, check }) {
    const ctx = await browser.newContext(VIEWS.phone);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.addInitScript(() => {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    });
    await page.goto(`${BASE}/hearts?seed=4&xray`);
    await page.waitForSelector('.table');
    await page.locator('.xray__tab').click();
    check('it draws', await until(page, async () => (await inked(page)) > 2000, { tries: 20 }), await inked(page));

    const play = async (enough, ms) => {
      const end = Date.now() + ms;
      while (Date.now() < end && !(await enough())) {
        await anyMove(page);
        await wait(page, 150);
      }
    };
    await play(async () => (await tally(page)).met >= 30, 30_000);
    const usual = await tally(page);
    const said = await page.locator('.xray__line').allInnerTexts();
    check('the game plays under it, and its flights are followed', usual.met >= 30, usual);
    check('a card played from your hand to the trick meets at both ends', !said.some((l) => /^play /.test(l)), said);
    await page.locator('.xray__tab').click();
    await shot(page, 'xray-hearts-phone');
    await page.locator('.xray__tab').click();

    await page.addStyleTag({ content: '.stage [data-anchor^="slot-"] .card { translate: 5px 0; }' });
    const wrong = () => page.locator('.xray__line', { hasText: /^play .* landed .*5\.0px/ }).count();
    await play(async () => (await wrong()) > 0, 20_000);
    check('a card that lies 5px from where it landed is called out', (await wrong()) > 0, await page.locator('.xray__line').allInnerTexts());

    const longest = () => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('.flight[data-kind="play"]')].map((f) => Number(f.getAnimations()[0]?.effect.getTiming().duration ?? 0))));
    await page.getByRole('button', { name: '4× slower' }).click();
    let slowest = 0;
    await play(async () => (slowest = Math.max(slowest, await longest())) >= 700, 25_000);
    check('four times slower is, at once', slowest === 704, slowest);

    await page.reload();
    check('the tab remembers it', await until(page, async () => (await page.locator('.xray__tab').count()) === 1, { tries: 20 }));
    await page.locator('.xray__tab').click();
    await page.getByRole('button', { name: 'Turn off' }).click();
    check('and turned off it is gone', (await page.locator('.xray').count()) === 0);
    await page.goto(`${BASE}/hearts?stage=replay#12`);
    await page.waitForSelector('.table');
    check('nothing is drawn on a page that did not ask', (await page.locator('.xray').count()) === 0);
    check('no errors', errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  },
};
