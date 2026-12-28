// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Teach me (plan 22): with it on, the felt holds a band of its own for the cue, and the cue shows at your move and not
 * at another's; the band's height is held, so nothing on the table moves when a cue comes or goes; off, there is no
 * band at all. Drawn on German Whist's reference deal (whistStage.ts), Teach me switched on by the address alone.
 */
import { BASE, VIEWS } from '../lib.mjs';

const small = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

export default {
  name: 'teach',
  async run({ browser, check }) {
    for (const [label, view] of [['Pixel 7', VIEWS.phone], ['small phone', small]]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      const at = async (step, extra = '&teach=teach') => {
        await page.goto(`${BASE}/german-whist?stage=replay${extra}#${step}`);
        await page.waitForSelector('.table');
        await page.waitForTimeout(900);
        return page.evaluate(() => {
          const band = document.querySelector('.feltcue');
          const line = document.querySelector('.feltcue__line');
          const hand = document.querySelector('[data-anchor="hand"]')?.getBoundingClientRect();
          return {
            band: band ? Math.round(band.getBoundingClientRect().height) : null,
            line: line?.innerText ?? null,
            clipped: line ? line.scrollHeight > line.clientHeight + 1 : false,
            handTop: hand ? Math.round(hand.top) : null,
            wide: document.documentElement.scrollWidth <= innerWidth,
          };
        });
      };
      const mine = await at(19); // your move: you cannot follow
      const theirs = await at(20); // Leslie's
      check(`${label}: a cue at your move`, !!mine.line && /No .* left/.test(mine.line), mine);
      check(`${label}: none at another's move, its place held`, theirs.line === null && theirs.band === mine.band, theirs);
      check(`${label}: your hand stays put whether a cue shows or not`, mine.handTop === theirs.handTop, { mine, theirs });
      const longest = await at(26); // the stock runs out: the longest line
      check(`${label}: the longest line fits its two lines`, !!longest.line && !longest.clipped && longest.wide, longest);
      // A refused tap: a card you may not play nudges the line that says why (step 7: you must follow suit).
      await at(7);
      await page.locator('[data-anchor="hand"] .card:not(.card--playable)').first().click({ force: true, position: { x: 6, y: 20 } });
      await page.waitForTimeout(150);
      check(`${label}: a refused tap nudges the rule's line`, (await page.locator('.feltcue__line--nudge').count()) === 1);
      const off = await at(19, '');
      check(`${label}: with Teach me off, no band at all`, off.band === null, off);
      // Every other game: its first decision, a line that fits, and a page no wider than the phone.
      for (const game of ['hearts', 'euchre', 'ninety-nine', 'oh-sht']) {
        const m = await (await fetch(`${BASE}/design/review/${game}/match.json`)).json();
        await page.goto(`${BASE}/${game}?stage=replay&teach=teach#${m.kinds[0].step}`);
        await page.waitForSelector('.table');
        await page.waitForTimeout(900);
        const r = await page.evaluate(() => {
          const line = document.querySelector('.feltcue__line');
          // Clear of the printed frame's bottom line, 12px up from the felt's foot.
          const felt = document.querySelector('.felt').getBoundingClientRect();
          const clear = line ? felt.bottom - line.getBoundingClientRect().bottom >= 13 : false;
          return { line: line?.innerText ?? null, clipped: line ? line.scrollHeight > line.clientHeight + 1 : true, wide: document.documentElement.scrollWidth <= innerWidth, clear };
        });
        check(`${label}: ${game}'s first decision has its cue, whole, clear of the frame`, !!r.line && !r.clipped && r.wide && r.clear, r);
        await page.screenshot({ path: `scripts/smoke/out/teach-${game}-${label.replace(/\W+/g, '')}.png` });
      }
      await ctx.close();
    }
  },
};
