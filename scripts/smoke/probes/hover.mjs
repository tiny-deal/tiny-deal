// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * With a mouse, each card in the hand owns exactly the sliver of it you can
 * see, whether it is lifted or not. A hovered card used to rise above its
 * right-hand neighbour, so after picking a card for the Hearts pass the hover
 * stuck to it and the very next card was hard to reach; and a lifted card
 * left a gap at its foot where the card beneath showed through.
 */
import { open, shot, until, wait } from '../lib.mjs';

/**
 * Who owns each stretch of the row at height `y`, with the mouse parked off
 * the hand: runs of the same card, left to right, with their middles.
 */
const regions = (page, y) =>
  page.evaluate((y) => {
    const cards = [...document.querySelectorAll('.hhand [data-card]')].map((e) => e.getBoundingClientRect());
    const left = Math.min(...cards.map((r) => r.left));
    const right = Math.max(...cards.map((r) => r.right));
    const runs = [];
    for (let x = Math.ceil(left); x < right; x += 2) {
      const card = document.elementFromPoint(x, y)?.closest('.hhand [data-card]')?.dataset.card ?? null;
      const last = runs[runs.length - 1];
      if (last && last.card === card) last.to = x;
      else runs.push({ card, from: x, to: x });
    }
    return runs.filter((r) => r.card && r.to - r.from >= 4).map((r) => ({ card: r.card, x: (r.from + r.to) / 2 }));
  }, y);

const hovered = (page) => page.evaluate(() => document.querySelector('.hhand [data-card]:hover')?.dataset.card ?? null);
const picked = (page) => page.evaluate(() => [...document.querySelectorAll('.hhand .card--selected')].map((e) => e.dataset.card));

/** Point at the middle of every card's sliver in turn; the hover must land on that card and stay there. */
async function everySliver(page, y, check, label) {
  await page.mouse.move(2, 2);
  await wait(page, 250);
  const runs = await regions(page, y);
  const missed = [];
  for (const r of runs) {
    await page.mouse.move(r.x, y);
    await wait(page, 220);
    const got = await hovered(page);
    if (got !== r.card) missed.push({ want: r.card, got, x: r.x });
  }
  check(`${label}: every visible sliver hovers its own card`, runs.length >= 13 && missed.length === 0, { slivers: runs.length, missed });
  return runs;
}

export default {
  name: 'hover',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'laptop', path: '/hearts?seed=7' });
    const mine = () => page.evaluate(() => !!document.querySelector('.hseat--bottom.hseat--active') && document.querySelectorAll('.hhand .card--playable').length === 13);
    if (!check('reached the pass', await until(page, mine, { tries: 80 }))) {
      await page.context().close();
      return;
    }
    await wait(page, 400);
    // Two heights: across the fan's middle, and low, near the cards' feet,
    // where a lifted card used to leave a gap.
    const ys = await page.evaluate(() => {
      const r = [...document.querySelectorAll('.hhand [data-card]')].map((e) => e.getBoundingClientRect());
      const top = Math.max(...r.map((x) => x.top));
      const bottom = Math.min(...r.map((x) => x.bottom));
      return { mid: Math.round((top + bottom) / 2), low: Math.round(bottom - 6) };
    });
    const runs = await everySliver(page, ys.mid, check, 'mid');
    await everySliver(page, ys.low, check, 'low');

    // The case that was awkward: pick a card, then go straight to the next one along.
    const [a, b] = [runs[4], runs[5]];
    await page.mouse.move(a.x, ys.mid);
    await wait(page, 220);
    await page.mouse.click(a.x, ys.mid);
    await wait(page, 220);
    await page.mouse.move(b.x, ys.mid);
    await wait(page, 220);
    check('after a pick, the next card along takes the hover', (await hovered(page)) === b.card, { want: b.card, got: await hovered(page) });
    await page.mouse.click(b.x, ys.mid);
    await wait(page, 220);
    const both = await picked(page);
    check('and a click there picks it too', both.length === 2 && both.includes(a.card) && both.includes(b.card), both);
    await shot(page, 'hover-laptop-picked');

    // Lifted cards keep their slivers, foot included.
    await everySliver(page, ys.mid, check, 'mid, two picked');
    await everySliver(page, ys.low, check, 'low, two picked');
    check('no errors', page.errors.length === 0, page.errors);
    await page.context().close();
  },
};
