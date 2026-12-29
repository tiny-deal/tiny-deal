// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Send feedback and the privacy page, in the gear sheet's About (src/ui/Feedback.tsx, PrivacyPage.tsx; docs/records.md,
 * *Feedback is not a record*). The server is faked: every note is caught here. What the sheet says goes with a note is
 * what goes, and at a solo table the game so far can go too.
 */
import { BASE, VIEWS, shot, settingsTab, tapCard } from '../lib.mjs';

const URL_ = 'http://rooms.invalid';

export default {
  name: 'feedback',
  async run({ browser, check }) {
    const ctx = await browser.newContext(VIEWS.phone);
    const page = await ctx.newPage();
    const notes = [];
    await page.route(`${URL_}/**`, async (route) => {
      const req = route.request();
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/feedback') notes.push(JSON.parse(req.postData() ?? '{}'));
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}', headers: { 'access-control-allow-origin': '*' } });
    });
    await page.addInitScript((url) => {
      window.__whimsyRoomsUrl = url;
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    }, URL_);
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${BASE}/hearts?seed=7`);
    await page.waitForSelector('.table');
    // A few moves in, so there is a game to attach: pass three cards, and let the AIs play.
    for (let i = 0; i < 3; i++) await tapCard(page.locator('.hhand .card--playable:not(.card--selected)').first());
    await page.getByRole('button', { name: /^Pass / }).click();
    await page.waitForTimeout(2500);
    await page.locator('.feltbar__gear').click();
    await settingsTab(page, 'More');
    await page.getByRole('button', { name: 'Send feedback' }).click();
    const details = (await page.locator('.feedback__details').textContent()) ?? '';
    check('the sheet says what goes with a note', /Hearts/.test(details) && /version/.test(details) && /screen/.test(details), details);
    const attachLabel = (await page.locator('.feedback__attach').textContent()) ?? '';
    check('a solo game so far can go with it', /Include this game so far \(\d+ moves\)/.test(attachLabel), attachLabel);
    check('Send waits for some words', await page.getByRole('button', { name: 'Send', exact: true }).isDisabled());
    await page.locator('.feedback__text').fill('The Hard AI is too good.');
    await page.locator('.sheet__body').evaluate((b) => (b.scrollTop = b.scrollHeight));
    await shot(page, 'feedback-phone');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.waitForSelector('text=Sent. Thank you.');
    const n = notes[0] ?? {};
    check('one note is sent', notes.length === 1, notes.length);
    check('with the words, the game and the version', n.text === 'The Hard AI is too good.' && n.game === 'hearts' && typeof n.version === 'string', n);
    check('with the device details shown, and nothing that names anyone', Object.keys(n).sort().join() === 'attached,channel,device,game,text,version' && Object.keys(n.device ?? {}).sort().join() === 'browser,language,layout,screen', Object.keys(n));
    check('with how the page was laid out, as the sheet showed', /^page \d+×\d+, showing .*text 100%.*hand of 1[03] from /.test(n.device?.layout) && details.includes(n.device.layout), n.device?.layout);
    check('and the game so far', Array.isArray(n.attached?.actions) && n.attached.actions.length > 0, n.attached && Object.keys(n.attached));

    await page.getByRole('button', { name: 'Privacy' }).click();
    const prose = (await page.locator('.about__prose').textContent()) ?? '';
    check('the privacy page opens in place', /What is recorded/.test(prose) && /Never recorded/.test(prose), prose.slice(0, 80));
    check('the sheet is no wider than the phone', (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
    await shot(page, 'privacy-page-phone');
    check('no page errors', errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  },
};
