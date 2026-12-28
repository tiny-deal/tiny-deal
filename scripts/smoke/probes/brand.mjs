// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The brand as the browser meets it (docs/design.md, Brand): the tab icon and the home-screen icon, the manifest,
 * the link preview's tagline, the wordmark in About, and the owner's four-colour easter egg: in four-colour the
 * tab's diamond turns blue, and so does the wordmark's, the moment the setting changes.
 */
import { BASE, VIEWS, shot, settingsTab } from '../lib.mjs';

const PREFS = 'whimsy-whist:prefs:v1';

async function open(browser, colours) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript(
    ({ key, colours }) => localStorage.setItem(key, JSON.stringify({ confirmPlays: 'never', speed: 'fast', look: { colours } })),
    { key: PREFS, colours },
  );
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(BASE + '/hearts?seed=7');
  await page.waitForSelector('.feltbar__gear');
  return page;
}

const icons = (page) =>
  page.evaluate(() => ({
    svg: document.getElementById('icon-svg')?.getAttribute('href'),
    png: document.getElementById('icon-png')?.getAttribute('href'),
  }));

export default {
  name: 'brand',
  async run({ browser, check }) {
    const page = await open(browser, 'two');
    const head = await page.evaluate(() => ({
      title: document.title,
      touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
      og: document.querySelector('meta[property="og:description"]')?.getAttribute('content'),
      description: document.querySelector('meta[name="description"]')?.getAttribute('content'),
    }));
    check('the tab names the game and the app', head.title === 'Hearts · tiny-deal', head.title);
    const two = await icons(page);
    check('the tab icon is the card with a red diamond', two.svg === '/icon.svg' && two.png === '/icon-32.png', two);
    check('a link preview says the tagline', head.og === 'Pull up a chair.', head.og);
    check('a search result says what it is', (head.description ?? '').startsWith('Card games against friendly AIs'), head.description);

    // Every file the page and the manifest name is there.
    const manifest = await (await page.request.get(BASE + head.manifest)).json();
    check('the manifest names the app', manifest.name === 'tiny-deal' && manifest.short_name === 'tiny-deal', manifest.name);
    const files = [two.svg, two.png, head.touch, '/icon-four.svg', '/icon-four-32.png', ...manifest.icons.map((i) => i.src)];
    const missing = [];
    for (const f of files) if (!(await page.request.get(BASE + f)).ok()) missing.push(f);
    check('every icon file is served', missing.length === 0, missing);

    // The wordmark, in About: a red diamond in two-colour.
    await page.locator('.feltbar__gear').click();
    await settingsTab(page, 'More');
    const mark = page.locator('.about__wordmark');
    check('About shows the wordmark', (await mark.getAttribute('aria-label')) === 'tiny-deal');
    const red = await mark.locator('.cardtext').evaluate((e) => getComputedStyle(e).color);
    check('its diamond is red in two-colour', red === 'rgb(224, 108, 92)', red);

    // The easter egg, live: switch the suits to four-colour in the same sheet.
    await settingsTab(page, 'Look');
    await page.locator('.seg[aria-label="Suit colours"]').getByText('Four-colour', { exact: true }).click();
    await page.waitForTimeout(150);
    await settingsTab(page, 'More');
    const four = await icons(page);
    check('four-colour turns the tab icon blue at once', four.svg === '/icon-four.svg' && four.png === '/icon-four-32.png', four);
    const blue = await mark.locator('.cardtext').evaluate((e) => getComputedStyle(e).color);
    check('and the wordmark diamond', blue === 'rgb(114, 166, 234)', blue);
    await mark.scrollIntoViewIfNeeded();
    await shot(page, 'brand-about-four');
    check('no page errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();

    // A page loaded in four-colour starts with the blue icon.
    const later = await open(browser, 'four');
    const start = await icons(later);
    check('a page that opens in four-colour has the blue icon from the start', start.svg === '/icon-four.svg', start);
    await later.context().close();
  },
};
