// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's build phase hands each player a card the moment a trick ends,
 * but the table only shows it when the draw flies. A card that appears in the
 * hand, vanishes, then flies in has teleported ahead of its own animation.
 */
import { open, wait, whistMyTurn, tapCard } from '../lib.mjs';

export default {
  name: 'draw',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'laptop', game: 'whist', prefs: { speed: 'normal' } });
    await wait(page, 4500); // let the opening deal finish
    await page.evaluate(() => {
      window.__seen = new Map();
      const tick = () => {
        const t = Math.round(performance.now());
        for (const el of document.querySelectorAll('.hand [data-card]')) {
          const card = el.dataset.card;
          const visible = !el.classList.contains('card--ghost') && getComputedStyle(el).visibility !== 'hidden';
          const a = window.__seen.get(card) ?? [];
          if (!a.length || a[a.length - 1][1] !== visible) a.push([t, visible]);
          window.__seen.set(card, a);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    for (let i = 0; i < 4; i++) {
      if (await whistMyTurn(page)) await tapCard(page.locator('.hand .card--playable').first());
      await wait(page, 3500);
    }
    const seen = await page.evaluate(() => Object.fromEntries(window.__seen));
    const teleported = Object.entries(seen)
      .filter(([, a]) => a.length >= 3 && a[0][1] === true && a[1][1] === false && a[2][1] === true)
      .map(([card, a]) => `${card} showed for ${a[1][0] - a[0][0]}ms before its flight`);
    const arrived = Object.entries(seen).filter(([, a]) => a[0][1] === false && a.some(([, v]) => v));
    const stuck = Object.entries(seen)
      .filter(([, a]) => a[a.length - 1][1] === false)
      .map(([c]) => c);
    check('no card appears before its flight', teleported.length === 0, teleported);
    check('cards did arrive by flying in', arrived.length > 0, `${arrived.length} arrivals seen`);
    check('no card is left hidden', stuck.length === 0, stuck);
    await page.context().close();
  },
};
