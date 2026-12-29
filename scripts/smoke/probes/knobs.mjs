// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The knob sheet (src/ui/lab/Knobs.tsx, src/ui/tuned.ts): at /lab, a game's Hard knob by knob, started from the Hard
 * preset; a change marked; On keeps the knobs on this device; then a solo table with Hard seats plays them, and the
 * Hard seats' moves are recorded as `tuned`, never as Hard.
 */
import { BASE, VIEWS, shot } from '../lib.mjs';

const CAST = [
  { name: 'Julie', level: 'hard' },
  { name: 'Jim', level: 'hard' },
  { name: 'Lori', level: 'hard' },
];

export default {
  name: 'knobs',
  async run({ browser, check }) {
    const ctx = await browser.newContext(VIEWS.laptop);
    const lab = await ctx.newPage();
    const errors = [];
    lab.on('pageerror', (e) => errors.push(String(e)));
    await lab.goto(`${BASE}/lab?tab=knobs`);
    await lab.waitForSelector('.knobs');
    check('the sheet opens on Hearts, every knob at Hard', (await lab.locator('.knobs__row').count()) === 6 && (await lab.locator('.knobs__row--changed').count()) === 0);
    await lab.locator('#knob-deals').fill('8');
    check('a change is marked', (await lab.locator('.knobs__row--changed').count()) === 1);
    check('nothing is kept until it is On', (await lab.evaluate(() => localStorage.getItem('whimsy-whist:knobs:v1'))) === null);
    await lab.getByRole('radiogroup', { name: 'Play on these knobs' }).getByRole('radio', { name: 'On' }).click();
    const kept = await lab.evaluate(() => JSON.parse(localStorage.getItem('whimsy-whist:knobs:v1') ?? '{}'));
    check('On keeps the knobs on this device', kept.hearts?.deals === 8, kept);
    await shot(lab, 'knobs-laptop');

    // A solo table with three Hard seats plays one hand: its record says the AI moves were tuned, never hard.
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    const records = [];
    await page.route('http://rooms.invalid/**', async (route) => {
      const req = route.request();
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/records') records.push(JSON.parse(req.postData() ?? '{}'));
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } });
    });
    await page.addInitScript((cast) => {
      window.__whimsyRoomsUrl = 'http://rooms.invalid';
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:cast:v1', JSON.stringify(cast));
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    }, CAST);
    await page.goto(`${BASE}/hearts?seed=7`);
    await page.waitForSelector('.table, .seating__ready');
    if (await page.locator('.seating__ready').count()) {
      await page.locator('.seating__ready').click();
      await page.waitForSelector('.table');
    }
    const deal = page.getByRole('button', { name: 'Deal', exact: true });
    if (await deal.count()) await deal.click();
    for (let i = 0; i < 3; i++) await page.locator('.hhand .card--playable:not(.card--selected)').first().click();
    await page.getByRole('button', { name: /^Pass / }).click();
    const until = Date.now() + 120_000;
    while (records.length === 0 && Date.now() < until) {
      const mine = await page.evaluate(() => !!document.querySelector('.hseat--bottom.hseat--active'));
      if (mine) await page.locator('.hhand .card--playable').first().click({ timeout: 1000 }).catch(() => {});
      await page.waitForTimeout(120);
    }
    const by = (records[0]?.actions ?? []).map((a) => a.by).filter(Boolean);
    check('a hand is played and recorded', records.length > 0);
    check('its AI moves are recorded as tuned, never as Hard', by.length > 0 && by.every((b) => b === 'tuned'), [...new Set(by)]);
    check('no page errors', errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  },
};
