// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's passes (ADR 0005): each seat that has passed in this round of bidding wears a "Pass" chip that stays,
 * round one's gone once the upcard turns face down, round two's once trump is settled. Nothing on the felt comes and
 * goes on a timer. The chips sit on their seats' labels, no card, button or phase label lies on them, and no seat's
 * name moves as they come (the across seat's slid sideways: its chip line widened the name's grid), on a small phone,
 * a Pixel and a laptop. Drawn on Euchre's reference match (`?stage=replay`).
 */
import { BASE, VIEWS, shot } from '../lib.mjs';

const small = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** [step, the seats' names expected to wear "Pass", in seat order]. Steps from src/ui/euchre/reference.json. */
const STEPS = [
  [0, 0], // round one, nobody has spoken
  [21, 1], // the same hand, one pass: the names must hold still from here to step 23
  [22, 2],
  [23, 3], // round one, you deal: the other three have passed
  [97, 0], // round two: round one's passes are gone with the upcard
  [229, 3], // round two, stuck as Dealer: the other three have passed
  [76, 0], // in play
];

export default {
  name: 'passes',
  async run({ browser, check }) {
    for (const [label, view] of [
      ['small phone', small],
      ['Pixel 7', VIEWS.phone],
      ['laptop', VIEWS.laptop],
    ]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      const names = {};
      for (const [step, want] of STEPS) {
        await page.goto(`${BASE}/euchre?stage=replay#${step}`);
        await page.waitForSelector('.table');
        await page.waitForTimeout(900);
        const r = await page.evaluate(() => {
          const chips = [...document.querySelectorAll('.table .chip')].filter((c) => c.textContent === 'Pass');
          const hit = (a, b) => a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1;
          const over = [];
          for (const c of chips) {
            const box = c.getBoundingClientRect();
            for (const o of document.querySelectorAll('.table .card, .table .card-back, .table button, [data-phase-label]'))
              if (!o.contains(c) && hit(o.getBoundingClientRect(), box)) over.push(o.className);
          }
          const at = [...document.querySelectorAll('.eseat__name')].map((e) => {
            const b = e.getBoundingClientRect();
            return `${b.x.toFixed(1)},${b.y.toFixed(1)}`;
          });
          return { at, n: chips.length, onSeats: chips.every((c) => c.closest('.eseat__label')), over };
        });
        const name = `${label}: Euchre at step ${step}`;
        check(`${name}: ${want} "Pass" chip(s)`, r.n === want, r);
        if (step >= 21 && step <= 23) names[step] = r.at.join(' ');
        if (step === 23) check(`${label}: no name moves as the passes come (steps 21 to 23)`, names[21] === names[22] && names[22] === names[23], names);
        if (want) check(`${name}: on their seats, and nothing lies on them`, r.onSeats && r.over.length === 0, r);
        if (step === 23) await shot(page, `passes-${label.replace(/ /g, '-')}`);
      }
      await ctx.close();
    }
  },
};
