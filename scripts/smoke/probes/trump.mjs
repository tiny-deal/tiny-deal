// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The trump chip only repeats what the table already shows (the owner,
 * 2026-10-04): German Whist's never before the stock's top card has turned
 * face up, Schnapsen's never before the talon (and the trump card under it)
 * is on the table. Watched on every frame of a deal, since the leak it
 * guards against lasted only as long as the deal's flights.
 */
import { open, wait } from '../lib.mjs';

/** Every animation frame: was the chip ever up while the card that sets trump was not? */
const watch = (page, chip, shown) =>
  page.evaluate(
    ([chipSel, shownSel]) => {
      window.__trump = { early: 0, frames: 0, seen: false };
      const tick = () => {
        const up = !!document.querySelector(chipSel);
        const card = !!document.querySelector(shownSel);
        window.__trump.frames++;
        if (up) window.__trump.seen = true;
        if (up && !card) window.__trump.early++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    [chip, shown],
  );

export default {
  name: 'trump',
  async run({ browser, check }) {
    const cases = [
      // The face-up card on the stock, turned (not the back it starts as).
      ['whist', '.kit-trumpspot .trumpchip', '.gwstock__offer .card:not(.card--back)'],
      // The trump card under the talon.
      ['schnapsen', '.kit-trumpspot .trumpchip', '.sntalon__trump'],
    ];
    for (const [game, chip, shown] of cases) {
      const page = await open(browser, { view: 'phone', game, prefs: { speed: 'normal' } });
      await watch(page, chip, shown);
      await wait(page, 4500);
      const r = await page.evaluate(() => window.__trump);
      check(`${game}: the trump chip is up once the deal is done`, r.seen, r);
      check(`${game}: never before the card that sets trump is on the table`, r.early === 0, r);
      await page.context().close();
    }
  },
};
