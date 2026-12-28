// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The fixed canvas: nothing on the felt moves. Every table anchor must report
 * exactly one position and size across a whole Euchre hand, and on German
 * Whist no region may overlap the one below it at any window height.
 */
import { euchreStep, open, uncovered, wait, tapCard } from '../lib.mjs';

const ANCHORS = ['slot-0', 'slot-1', 'slot-2', 'slot-3', 'kitty', 'hand'];

export default {
  name: 'canvas',
  async run({ browser, check }) {
    // --- Euchre: sample every anchor every frame through a hand.
    const page = await open(browser, { view: 'phone', game: 'euchre' });
    await page.evaluate((names) => {
      window.__seen = Object.fromEntries(names.map((n) => [n, new Set()]));
      const tick = () => {
        // Once the hand is over its cards gather to the next Dealer's place,
        // and the pack is drawn there: a new hand's layout, not this one
        // moving. The strip says the hand's result as the gather starts.
        const over =
          /took \d of 5/.test(document.querySelector('.strip__status')?.innerText ?? '') ||
          !!document.querySelector('.estatus [data-waits-on]') ||
          [...document.querySelectorAll('.estatus .btn')].some((e) => e.innerText.trim() === 'Deal');
        if (over) window.__over = true;
        if (window.__over) return;
        for (const n of names) {
          const el = document.querySelector(`[data-anchor="${n}"]`);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          window.__seen[n].add(`${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, ANCHORS);
    for (let i = 0; i < 60; i++) {
      if ((await euchreStep(page)) === 'nextHand') break;
      await wait(page, 200);
    }
    await wait(page, 600);
    const seen = await page.evaluate(() => Object.fromEntries(Object.entries(window.__seen).map(([k, v]) => [k, [...v]])));
    for (const [anchor, positions] of Object.entries(seen)) {
      check(`euchre: ${anchor} holds one position`, positions.length === 1, positions);
    }
    await page.context().close();

    // --- German Whist: regions stay stacked, and the Play button stays tappable.
    for (const view of ['laptop', 'short']) {
      const p = await open(browser, { view, game: 'whist', prefs: { confirmPlays: 'always' } });
      await wait(p, 2500);
      const rects = await p.evaluate(() =>
        Object.fromEntries(
          ['.table__row--opp', '.table__middle', '.trick', '.status', '.table__row--me'].map((s) => {
            const r = document.querySelector(s)?.getBoundingClientRect();
            return [s, r ? [Math.round(r.top), Math.round(r.bottom)] : null];
          }),
        ),
      );
      check(`whist/${view}: the hand row sits below the status row`, rects['.table__row--me'][0] >= rects['.status'][1] - 1, rects);
      for (let i = 0; i < 5; i++) {
        const cards = p.locator('.hand .card--playable');
        if (await cards.count()) await tapCard(cards.first());
        const btn = p.locator('.status .btn--play');
        if (await btn.count()) {
          check(`whist/${view}: nothing covers the Play button`, (await uncovered(btn)) === true, await uncovered(btn));
          await btn.click();
        }
        await wait(p, 900);
      }
      await p.context().close();
    }
  },
};
