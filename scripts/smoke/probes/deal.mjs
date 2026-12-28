// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A deal deals before it turns. No face-up card may appear in your hand while
 * the backs are still flying, and the card that decides trumps (German Whist's
 * stock top, Euchre's upcard) stays face down until the last back has landed.
 */
import { euchreStep, open, wait } from '../lib.mjs';

/** Watch the hand and the trump card for one second after a fresh deal starts. */
const WATCH = () => {
  window.__vis = [];
  const t0 = performance.now();
  const tick = () => {
    const faceUp = [...document.querySelectorAll('.hand [data-card]')].filter(
      (el) => !el.classList.contains('card--ghost') && !el.classList.contains('card--back') && getComputedStyle(el).visibility !== 'hidden',
    ).length;
    const turned = document.querySelector('.stock__faceup .card:not(.card--back), .eoffer__up .card:not(.card--back)') ? 1 : 0;
    window.__vis.push([Math.round(performance.now() - t0), faceUp, turned, document.querySelectorAll('.flight').length]);
    if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function measure(page, startDeal) {
  await page.evaluate(WATCH);
  await startDeal();
  await wait(page, 2700);
  const vis = await page.evaluate(() => window.__vis);
  // Measure from the first frame with an empty hand: the old hand may linger a frame.
  const cleared = vis.findIndex(([, n]) => n === 0);
  const after = cleared < 0 ? [] : vis.slice(cleared);
  const at = (pred) => after.find(pred)?.[0] ?? null;
  return {
    clearedAt: cleared < 0 ? null : vis[cleared][0],
    firstFaceUp: at(([, n]) => n > 0),
    trumpTurnedAt: at(([, , t]) => t === 1),
    lastFlightGoneAt: (() => {
      const i = after.findIndex(([, , , f]) => f > 0);
      return i < 0 ? null : (after.slice(i).find(([, , , f]) => f === 0)?.[0] ?? null);
    })(),
  };
}

export default {
  name: 'deal',
  async run({ browser, check }) {
    // --- Euchre: the next hand is dealt from the felt, by you: you sit after the first dealer.
    const e = await open(browser, { view: 'laptop', game: 'euchre' });
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      ready = (await e.locator('.estatus .btn', { hasText: /^Deal$/ }).count()) > 0;
      if (!ready) {
        await euchreStep(e);
        await wait(e, 150);
      }
    }
    if (check('euchre: a hand finished so the next can be dealt', ready)) {
      const m = await measure(e, () => e.locator('.estatus .btn', { hasText: /^Deal$/ }).click());
      check('euchre: the hand clears promptly', m.clearedAt !== null && m.clearedAt < 500, m);
      check('euchre: no card shows before the deal lands', m.firstFaceUp === null || m.firstFaceUp >= m.lastFlightGoneAt, m);
      check('euchre: the upcard turns only after the last card lands', m.trumpTurnedAt !== null && m.trumpTurnedAt >= m.lastFlightGoneAt, m);
    }
    await e.context().close();

    // --- German Whist: a new deal after ending one — End the game, tapped twice, back
    // at seating (docs/plans/02-unify.md: ending alone still asks first, in the door's sheet),
    // then Ready (and, if it's yours, Deal) starts the next one.
    const w = await open(browser, { view: 'laptop', game: 'whist' });
    await wait(w, 3000);
    await w.locator('.feltbar__title').click();
    await w.locator('.tablesheet__end').click();
    await w.locator('.tablesheet__end').click();
    await w.waitForSelector('.seating__ready');
    const m = await measure(w, async () => {
      await w.locator('.seating__ready').click();
      const dealBtn = w.getByRole('button', { name: 'Deal', exact: true });
      if (await dealBtn.count()) await dealBtn.click();
    });
    check('whist: the hand clears promptly', m.clearedAt !== null && m.clearedAt < 500, m);
    check('whist: no card shows before the deal lands', m.firstFaceUp === null || m.firstFaceUp >= m.lastFlightGoneAt, m);
    check('whist: the stock card turns only after the last card lands', m.trumpTurnedAt !== null && m.trumpTurnedAt >= m.lastFlightGoneAt, m);
    await w.context().close();
  },
};
