// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Centred: what is written on a label or laid on a pile sits in its middle (the owner, 2026-12-31). A person's name is
 * centred up and down on its paper and in its waiting ring, on every kind of table and in every game: on the wood
 * tables a line height once left it hanging off the top. And a count chip is centred on its pile's top card, which
 * the cards under it push a little to the right. Drawn on each reference match, with people in the seats (`names=long`).
 */
import { GAMES, referenceSteps } from '../games.mjs';
import { BASE, VIEWS } from '../lib.mjs';

/** CSS pixels: less than anyone can see. */
const NEAR = 1;
const small = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };

function measure(NEAR) {
  const middle = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
  const names = [];
  // The paper and the ring are both drawn round the middle of the name's box.
  for (const el of document.querySelectorAll('.table .kit-name__text:not(.kit-name__text--ai)')) {
    const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
    if (!text || !el.offsetWidth) continue;
    const range = document.createRange();
    range.selectNodeContents(text);
    const off = middle(range.getBoundingClientRect())[1] - middle(el.getBoundingClientRect())[1];
    names.push({ who: el.dataset.pin, off });
  }
  const piles = [];
  for (const pile of document.querySelectorAll('.table .kit-pile')) {
    const top = [...pile.querySelectorAll('.kit-pile__card:not(.card--ghost)')].at(-1);
    const chip = pile.parentElement.querySelector('.kit-tallies, .osbid');
    if (!top || !chip) continue;
    const [cx, cy] = middle(chip.getBoundingClientRect());
    const [tx, ty] = middle(top.getBoundingClientRect());
    piles.push({ who: pile.parentElement.dataset.anchor, off: Math.max(Math.abs(cx - tx), Math.abs(cy - ty)), x: cx - tx, y: cy - ty });
  }
  const bad = (l) => l.filter((o) => Math.abs(o.off) > NEAR);
  return { names: names.length, piles: piles.length, offNames: bad(names), offPiles: bad(piles) };
}

export default {
  name: 'centred',
  async run({ browser, check }) {
    const views = [['small phone', small], ['Pixel 7', { ...VIEWS.phone, deviceScaleFactor: 1 }], ['laptop', VIEWS.laptop]];
    // The three kinds of table (felt, sticky notes, index cards), each its own page, side by side.
    const walk = async (label, view, surface) => {
      const ctx = await browser.newContext(view);
      await ctx.addInitScript((s) => localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ look: { surface: s } })), surface);
      const page = await ctx.newPage();
      for (const game of GAMES) {
        const steps = referenceSteps(game);
        if (steps === null) continue;
        await page.goto(`${BASE}/${game.key}?stage=replay&names=long#0`);
        await page.waitForSelector('.table');
        await page.evaluate(() => document.fonts.ready);
        const seen = { names: 0, piles: 0, offNames: [], offPiles: [] };
        for (let i = 1; i <= 6; i++) {
          const step = Math.round((steps * i) / 7);
          await page.evaluate((n) => (location.hash = String(n)), step);
          await page.waitForTimeout(120);
          const m = await page.evaluate(measure, NEAR);
          seen.names += m.names;
          seen.piles += m.piles;
          seen.offNames.push(...m.offNames.map((o) => ({ step, ...o })));
          seen.offPiles.push(...m.offPiles.map((o) => ({ step, ...o })));
        }
        const where = `${game.key}, ${surface}, ${label}`;
        check(`${where}: names were seen`, seen.names > 0);
        check(`${where}: every person's name is centred on its label`, seen.offNames.length === 0, seen.offNames.slice(0, 3));
        check(`${where}: every count is centred on its pile (${seen.piles} seen)`, seen.offPiles.length === 0, seen.offPiles.slice(0, 3));
      }
      await ctx.close();
    };
    for (const [label, view] of views) await Promise.all(['baize', 'charcoal', 'walnut'].map((surface) => walk(label, view, surface)));
  },
};
