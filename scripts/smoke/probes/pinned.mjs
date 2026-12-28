// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pinned: the table is a fixed canvas (CLAUDE.md, rule 1), so everything on the felt holds one of a few places and
 * nowhere near them. Every game's reference match is stepped through (`?stage=replay`, the step in the hash, so the
 * page never reloads) on a small phone, a Pixel and a laptop, and at each step every pinned element is measured:
 * every `data-pin` (a seat's name and its chip line, the phase label; Kit.tsx), every `data-anchor` (piles, slots,
 * decks, rows, the hand, the kitty) and every button on the felt but a card, by its words. Cards themselves move:
 * that is what they are for.
 *
 * What is measured is the layout box, before any transform: a card's slot holds its place and only the card in it
 * has a pose (askew on purpose, a new one each deal; kit/trickMotion.tsx), so a pose is not a move. A place that is
 * itself posed (Oh Sh*t's pile, laid by who led) is a card's, and left out.
 *
 * An element may hold several places (a Dealer's puck beside a name, a button that comes and goes with others), and
 * may grow from a fixed edge or its centre as its words change, but two of its places closer than JITTER are one
 * place drawn twice: a jitter. That is how the across seat's name slid
 * 3px when Euchre's "Pass" chip arrived (2026-12-21). A new element is covered once it is tagged.
 *
 * The action row has no pose, so it is measured as drawn, transforms and all, and holds one place whatever is in it: a
 * translate once raised it 8px for a lone button, which the layout box cannot see.
 */
import { GAMES, referenceSteps } from '../games.mjs';
import { BASE, VIEWS } from '../lib.mjs';

/** Two places of one element nearer than this (px, any edge) and not the same are a jitter. */
const JITTER = 8;

const small = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const VIEWPORTS = [
  ['small phone', small],
  ['Pixel 7', { ...VIEWS.phone, deviceScaleFactor: 1 }],
  ['laptop', VIEWS.laptop],
];

/** Every pinned element's place now, as `key → [left, top, width, height]`: its layout box, transforms left out. */
function measure() {
  const out = {};
  const add = (key, el) => {
    if (!(el instanceof HTMLElement) || el.offsetWidth < 1 || el.offsetHeight < 1) return;
    if (getComputedStyle(el).visibility === 'hidden') return;
    // A place with a pose of its own (Oh Sh*t's pile, each card laid where and how the leader's pile lays it) is a
    // card's, and cards move.
    if (el.style.rotate) return;
    let x = 0;
    let y = 0;
    for (let e = el; e; e = e.offsetParent) {
      x += e.offsetLeft;
      y += e.offsetTop;
    }
    let k = key;
    for (let i = 2; k in out; i++) k = `${key}#${i}`;
    out[k] = [x, y, el.offsetWidth, el.offsetHeight];
  };
  const table = document.querySelector('.table') ?? document.body;
  for (const el of table.querySelectorAll('[data-pin]')) add(`pin ${el.dataset.pin}`, el);
  for (const el of table.querySelectorAll('[data-anchor]')) add(`anchor ${el.dataset.anchor}`, el);
  for (const el of table.querySelectorAll('button:not([data-pin], .card, :has(.card))')) {
    // A row of choices sized to the hand (Oh Sh*t's bids, 0 to the hand's size) is a new row for each size.
    const group = el.closest('[role="group"]');
    const of = group ? ` of ${group.querySelectorAll('button').length}` : '';
    add(`button "${(el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')}"${of}`, el);
  }
  return out;
}

/**
 * Two places of one element are one place if, across and down, an edge or the centre stays put: a chip whose words
 * change grows from its fixed edge, a centred label from its centre, and neither is a move. Otherwise, nearer than
 * JITTER, it is a jitter.
 */
function slid([ax, ay, aw, ah], [bx, by, bw, bh]) {
  const held = (a, aw, b, bw) => a === b || a + aw === b + bw || 2 * a + aw === 2 * b + bw;
  const d = Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(ax + aw - bx - bw), Math.abs(ay + ah - by - bh));
  return held(ax, aw, bx, bw) && held(ay, ah, by, bh) ? 0 : d;
}

/** Each element's nearest jitter, with the steps each of its two places was seen at. */
export function jitters(seen) {
  const out = [];
  for (const [key, places] of Object.entries(seen)) {
    const list = Object.entries(places).map(([p, steps]) => [p.split(',').map(Number), steps]);
    let worst = null;
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [a, sa] = list[i];
        const [b, sb] = list[j];
        const d = slid(a, b);
        if (d > 0 && d < JITTER && (!worst || d < worst.d)) worst = { key, d, a: a.join(','), b: b.join(','), at: [sa.slice(0, 4), sb.slice(0, 4)] };
      }
    if (worst) out.push(worst);
  }
  return out;
}

/**
 * The action row as drawn: `left,top,width,height`, to a tenth of a pixel, and how far your seat lies below it, at the
 * card size the step was fitted to (a replayed step is a table of its own, fitted afresh; a game played is fitted once).
 */
function actionRow() {
  const el = document.querySelector('.kit__actions');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const round = (v) => Math.round(v * 10) / 10;
  const root = document.documentElement.style;
  return {
    size: `${root.getPropertyValue('--card-w')} x${root.getPropertyValue('--hs')}`,
    place: [r.left, r.top, r.width, r.height].map(round).join(','),
    clear: round(el.nextElementSibling.getBoundingClientRect().top - r.bottom),
  };
}

/** The action row's band: 8px under the row (kit.css, --actions-row) and the table's 6px gap. */
const CLEAR = 14;

export default {
  name: 'pinned',
  async run({ browser, check }) {
    for (const game of GAMES) {
      const steps = referenceSteps(game);
      if (steps === null) continue;
      const path = game.key;
      // The three sizes side by side: a step is mostly the page's own render, so they share the machine well.
      await Promise.all(
        VIEWPORTS.map(async ([label, view]) => {
          const ctx = await browser.newContext(view);
          const page = await ctx.newPage();
          await page.goto(`${BASE}/${path}?stage=replay#0`);
          await page.waitForSelector('.table');
          // Measured at rest, nothing mid-transition.
          await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
          await page.waitForTimeout(600);
          // One loop in the page, a step every two frames: a round trip per step took five times as long.
          await page.addScriptTag({ content: `window.__measure = ${measure.toString()}; window.__actionRow = ${actionRow.toString()};` });
          /** key → place → the steps it was seen at; and the action row at each step. */
          const { seen, rows } = await page.evaluate(async (last) => {
            const seen = {};
            const rows = [];
            for (let step = 0; step <= last; step++) {
              location.hash = String(step);
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
              for (const [key, place] of Object.entries(window.__measure())) ((seen[key] ??= {})[place.join(',')] ??= []).push(step);
              rows.push({ step, ...window.__actionRow() });
            }
            return { seen, rows };
          }, steps);
          const found = jitters(seen);
          check(`${path}, ${label}: nothing on the felt jitters (${Object.keys(seen).length} pinned, ${steps + 1} steps)`, found.length === 0, found);
          // Ocean's Eleven has a row of its own, not the kit's.
          if (game.short !== 'oceans') {
            const first = {};
            const moved = rows.filter((r) => r.place !== (first[r.size] ??= r.place));
            check(`${path}, ${label}: the action row holds one place, button or not`, rows.every((r) => r.place) && moved.length === 0, { first, moved: moved.slice(0, 4) });
            const off = rows.filter((r) => r.clear !== CLEAR);
            check(`${path}, ${label}: the action row stands ${CLEAR}px clear of your seat`, off.length === 0, off.slice(0, 4));
          }
          await ctx.close();
        }),
      );
    }
  },
};
