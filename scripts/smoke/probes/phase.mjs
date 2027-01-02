// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The phase label (Kit.tsx, PhaseLabel; the owner, 2026-10-25): the felt's empty middle says what the table is doing
 * while a phase leaves it empty (Hearts' pass, Euchre's bidding, Ninety-Nine's sealed bids and premium bidding, Oh Sh*t's bidding; never German Whist, which has no room), and
 * says nothing once play begins. It is whole (never cut off), and no card, chip or button lies on it, on a small
 * phone, a Pixel and a laptop. Drawn on each game's reference match (`?stage=replay`).
 */
import { BASE, VIEWS } from '../lib.mjs';

const small = {
  viewport: { width: 360, height: 640 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

/** [game, step, the label expected (a pattern), or null for none]. Steps from each game's match.json. */
const STEPS = [
  ['hearts', 0, /^Passing Left\nTo \S/],
  ['hearts', 58, /^Passing Right\nTo \S/],
  ['hearts', 115, /^Passing Across\nTo \S/],
  ['hearts', 8, null],
  ['euchre', 0, /^Choosing Trump\n9♥ into dealer's hand or pass$/],
  ['euchre', 97, /^Choosing Trump\nCall suit or pass$/],
  ['euchre', 76, null],
  ['ninety-nine', 0, /^Sealing Bids\nBid the exact number of tricks you will take$/],
  ['ninety-nine', 3, /^Premium Bidding\nDeclare 30 · Reveal 60$/],
  ['ninety-nine', 10, null],
  ['oh-sht', 0, /^Bidding\nBid how many tricks you will take\n0 of \d+ bid so far$/],
  ['oh-sht', 26, /^Bidding\nBid how many tricks you will take\n\d+ of \d+ bid so far$/],
  ['oh-sht', 6, null],
  ['spades', 1, /^Bidding\nBid how many tricks you will take\n0 of 13 bid so far$/],
  ['spades', 4, /^Bidding\nBid how many tricks you will take\n\d+ of 13 bid so far$/],
  ['spades', 5, null],
  ['german-whist', 0, null],
];

export default {
  name: 'phase',
  async run({ browser, check }) {
    for (const [label, view] of [
      ['small phone', small],
      ['Pixel 7', VIEWS.phone],
      ['laptop', VIEWS.laptop],
    ]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      for (const [game, step, want] of STEPS) {
        await page.goto(`${BASE}/${game}?stage=replay#${step}`);
        await page.waitForSelector('.table');
        await page.waitForTimeout(900);
        const r = await page.evaluate(() => {
          const el = document.querySelector('[data-phase-label]');
          if (!el) return { text: null };
          const box = el.getBoundingClientRect();
          const parts = [...el.children].map((c) => c.scrollWidth <= c.clientWidth + 1);
          const hit = (o) => o.right > box.left + 1 && o.left < box.right - 1 && o.bottom > box.top + 1 && o.top < box.bottom - 1;
          const over = [...document.querySelectorAll('.table .card, .table .card-back, .table .trumpchip, .table .chip, .table button, .table .kit-tallies')]
            .filter((o) => !el.contains(o) && hit(o.getBoundingClientRect()))
            .map((o) => o.className);
          return { text: el.innerText, whole: parts.every(Boolean), over };
        });
        const name = `${label}: ${game} at step ${step}`;
        if (want === null) {
          check(`${name}, in play: no label`, r.text === null, r);
        } else {
          check(`${name}: the label says what is happening`, want.test(r.text ?? ''), r);
          check(`${name}: whole, and nothing lies on it`, r.whole && r.over.length === 0, r);
        }
      }
      await ctx.close();
    }
  },
};
