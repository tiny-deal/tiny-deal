// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The screen's edges (src/ui/insets.ts): the table and the strip keep clear of a bar the page is drawn under, and
 * give no room to one it isn't. Each browser is its user agent and the insets it reports: Firefox and DuckDuckGo on
 * Android report bars they draw between, which left an empty band above the table and an empty strip under the
 * scoreboard (the owner's phones, 2026-12-21).
 */
import { BASE, shot } from '../lib.mjs';

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; K';
const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
/** [name, user agent, the insets it reports, the insets the page should keep]. */
const BROWSERS = [
  ['chrome-buttons', `${ANDROID}) ${CHROME}`, [0, 0], [0, 0]],
  ['chrome-gestures', `${ANDROID}) ${CHROME}`, [0, 24], [0, 24]],
  ['firefox-buttons', 'Mozilla/5.0 (Android 14; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', [0, 48], [0, 0]],
  ['duckduckgo', `${ANDROID}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile DuckDuckGo/5 Safari/537.36`, [59, 24], [0, 0]],
  ['iphone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', [47, 34], [47, 34]],
];

export default {
  name: 'insets',
  async run({ browser, check }) {
    let plain = null;
    for (const [name, userAgent, [top, bottom], keeps] of BROWSERS) {
      const ctx = await browser.newContext({ viewport: { width: 412, height: 775 }, isMobile: true, hasTouch: true, userAgent });
      const page = await ctx.newPage();
      await (await ctx.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
      await page.goto(`${BASE}/hearts?stage=replay#10`);
      await page.waitForSelector('.strip');
      await page.waitForTimeout(1200);
      const m = await page.evaluate(() => {
        const strip = document.querySelector('.strip').getBoundingClientRect();
        return {
          reported: getComputedStyle(document.documentElement).getPropertyValue('--inset-bottom').trim(),
          band: Math.round(document.querySelector('.feltbar').getBoundingClientRect().top),
          under: Math.round(strip.bottom - document.querySelector('.strip__meta').getBoundingClientRect().bottom),
          stripEnds: Math.round(innerHeight - strip.bottom),
          card: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')),
        };
      });
      plain ??= m;
      check(`${name}: the table starts ${keeps[0]}px down`, m.band - plain.band === keeps[0], m);
      check(`${name}: ${keeps[1]}px kept clear under the scoreboard`, m.under - plain.under === keeps[1] && m.stripEnds === 0, m);
      if (!keeps[0] && !keeps[1]) check(`${name}: the cards are as big as with no bars reported`, m.card === plain.card, { card: m.card, plain: plain.card });
      await shot(page, `insets-${name}`);
      await ctx.close();
    }
  },
};
