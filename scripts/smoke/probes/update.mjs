// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The gear and what it says about the build (src/ui/About.tsx, useUpdate.ts): the gear is drawn, not a glyph; its
 * sheet ends with About, the version and Credits; and once version.json names a newer build, the gear shows a dot
 * and the sheet offers a refresh. The smoke build is stamped (package.json's smoke script), since a 'dev' build
 * never asks.
 */
import { BASE, VIEWS, shot, settingsTab } from '../lib.mjs';

async function page(browser, view, version) {
  const ctx = await browser.newContext(VIEWS[view]);
  const p = await ctx.newPage();
  if (version) await p.route('**/version.json*', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version, channel: 'pre' }) }));
  await p.addInitScript(() => localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' })));
  await p.goto(BASE + '/hearts?seed=7');
  await p.waitForSelector('.feltbar__gear');
  return p;
}

export default {
  name: 'update',
  async run({ browser, check }) {
    // The build as shipped: no dot.
    const same = await page(browser, 'phone');
    await same.waitForTimeout(800);
    const gear = await same.locator('.feltbar__gear svg').boundingBox();
    check('the gear is drawn, at a tappable size', gear && gear.width >= 16 && gear.height >= 16, gear);
    check('no dot while this build is the newest', (await same.locator('.feltbar__dot').count()) === 0);
    await same.locator('.feltbar__gear').click();
    await settingsTab(same, 'More');
    const about = same.locator('.about');
    check('the gear sheet ends with About', (await about.count()) === 1);
    const name = await same.locator('.about__wordmark').getAttribute('aria-label');
    const version = (await same.locator('.about__version').first().textContent()) ?? '';
    check('About names the app, as its wordmark', name === 'tiny-deal', name);
    check('and the build', /^Version \S+\./.test(version.trim()) && !version.includes('dev'), version);
    check('and links to the project', (await same.locator('.about__version a').getAttribute('href')) === 'https://github.com/tiny-deal');
    check('no refresh on offer', (await same.getByRole('button', { name: 'Refresh' }).count()) === 0);
    await same.getByRole('button', { name: 'Credits' }).click();
    check('Credits opens in place', (await same.locator('.about__list li').count()) >= 4);
    await same.locator('.sheet__body').evaluate((b) => (b.scrollTop = b.scrollHeight));
    await shot(same, 'update-about-phone');
    await same.context().close();

    // A newer build is out.
    const newer = await page(browser, 'phone', 'newer00');
    await newer.waitForSelector('.feltbar__dot', { timeout: 5000 }).catch(() => null);
    check('a newer build puts a dot on the gear', (await newer.locator('.feltbar__dot').count()) === 1);
    await shot(newer, 'update-dot-phone', { x: 0, y: 0, width: VIEWS.phone.viewport.width, height: 90 });
    await newer.locator('.feltbar__gear').click();
    await settingsTab(newer, 'More');
    const refresh = newer.getByRole('button', { name: 'Refresh' });
    check('the gear sheet offers Refresh', (await refresh.count()) === 1);
    await newer.locator('.sheet__body').evaluate((b) => (b.scrollTop = b.scrollHeight));
    await shot(newer, 'update-refresh-phone');
    await Promise.all([newer.waitForEvent('load'), refresh.click()]);
    check('Refresh reloads the page', true);
    await newer.context().close();
  },
};
