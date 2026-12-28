// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A hand of Euchre plays through without a console error and without the page
 * ever growing wider than the window, on a phone and a laptop.
 */
import { euchreStep, open, wait } from '../lib.mjs';

export default {
  name: 'play',
  async run({ browser, check }) {
    for (const view of ['phone', 'laptop']) {
      const page = await open(browser, { view, game: 'euchre' });
      const did = new Set();
      let widest = 0;
      for (let i = 0; i < 200 && !did.has('nextHand'); i++) {
        const step = await euchreStep(page);
        if (step) did.add(step);
        const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        widest = Math.max(widest, w);
        await wait(page, 140);
      }
      check(`${view}: a hand was bid, played and finished`, ['bid', 'play', 'nextHand'].every((s) => did.has(s)), [...did]);
      check(`${view}: the page never grows wider than the window`, widest <= 0, `${widest}px of overflow`);
      check(`${view}: no console errors`, page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
    }
  },
};
