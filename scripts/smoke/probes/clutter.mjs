// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t at its most crowded (the Max Clutter board's scenes, src/ui/ohSht/stage.ts), on a Pixel 7 and a small
 * phone. What the board found, kept from coming back:
 *
 * - four 24-letter names (the most a room allows) stay in their own columns, clear of each other and the screen's edge;
 * - the Dealer's puck lies clear of every name and every hand, and on a Pixel 7 every AI's name and level shows in
 *   full;
 * - no hand overlaps another (the owner, 2026-10-24);
 * - the pack, set aside with the turned card and the trump chip, lies clear of every column and every card in the
 *   trick;
 * - at a late hand's end, every total and what the hand gave it are clear of one another in the strip;
 * - the strip is the same height in play and at a hand's end.
 */
import { open } from '../lib.mjs';

const small = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const boxes = (page, sel) =>
  page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => { const r = e.getBoundingClientRect(); return { text: e.innerText.replace(/\n/g, ' / '), l: r.left, r: r.right, t: r.top, b: r.bottom, cut: e.scrollWidth > e.clientWidth + 1 }; }), sel);
const meets = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

export default {
  name: 'clutter',
  async run({ browser, check }) {
    for (const [label, view] of [['Pixel 7', 'phone'], ['small phone', small]]) {
      // --- A room's longest names.
      let page = await open(browser, { view, path: '/oh-sht?stage=clutter-room' });
      await page.waitForTimeout(800);
      const names = await boxes(page, '.kit5__col .kit-name__text');
      const felt = await page.evaluate(() => { const r = document.querySelector('.stage').getBoundingClientRect(); return { l: r.left, r: r.right }; });
      check(`${label}: four 24-letter names, each in its column`, names.length === 4 && names.every((n) => n.l >= felt.l && n.r <= felt.r), { names, felt });
      check(`${label}: and clear of one another`, names.every((a, i) => names.every((b, j) => i === j || !meets(a, b))), names);
      check(`${label}: and clear of every other hand`, await page.evaluate(() => {
        const cols = [...document.querySelectorAll('.kit5__col')];
        return cols.every((col) => {
          const n = col.querySelector('.kit-name__text').getBoundingClientRect();
          return cols.every((other) => other === col || [...other.querySelectorAll('.kit5__backs .card')].every((c) => { const r = c.getBoundingClientRect(); return !(n.left < r.right && r.left < n.right && n.top < r.bottom && r.top < n.bottom); }));
        });
      }));
      check(`${label}: the page is no wider than the screen`, await fits(page));
      check(`${label}: no page errors`, page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();

      // --- The fullest table: the puck clear of the names; on a Pixel 7, every AI's name and level in full.
      page = await open(browser, { view, path: '/oh-sht?stage=clutter' });
      await page.waitForTimeout(800);
      const puck = (await boxes(page, '.kit5__puck'))[0];
      const labels = await boxes(page, '.kit5__col .kit-name__text');
      check(`${label}: the Dealer’s puck lies clear of every name`, !!puck && labels.every((n) => !meets(n, puck)), { puck, labels });
      const backs = await page.evaluate(() =>
        [...document.querySelectorAll('.kit5__col')].map((col) => [...col.querySelectorAll('.kit5__backs .card')].map((c) => { const r = c.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; })),
      );
      const own = await page.evaluate(() => {
        const col = document.querySelector('.kit5__puck')?.closest('.kit5__col');
        return col ? Math.max(...[...col.querySelectorAll('.kit5__backs .card')].map((c) => c.getBoundingClientRect().bottom)) : null;
      });
      const mine = await page.evaluate(() => [...document.querySelectorAll('.kit5__col')].findIndex((c) => c.querySelector('.kit5__puck')));
      check(`${label}: tucked just under the Dealer’s fan`, !!puck && own !== null && puck.t >= own - 8 && puck.t <= own + 10, { puck, own });
      check(`${label}: and clear of every other hand`, !!puck && backs.every((hand, i) => i === mine || hand.every((c) => !meets(c, puck))), puck);
      const bids = await page.evaluate(() =>
        [...document.querySelectorAll('.kit5__pile')].map((p) => {
          const r = p.getBoundingClientRect();
          const c = p.querySelector('.osbid')?.getBoundingClientRect();
          // Centred on the stack, not the empty place: each trick under it lifts it with the pile (round 8, --pile-lift).
          const lift = Number(getComputedStyle(p).getPropertyValue('--pile-lift')) || 0;
          const [dx, dy] = c ? [(c.left + c.right) / 2 - (r.left + r.right) / 2 - lift * 0.6, (c.top + c.bottom) / 2 - (r.top + r.bottom) / 2 + lift * 0.8] : [99, 99];
          return Math.abs(dx) < 2 && Math.abs(dy) < 2;
        }),
      );
      check(`${label}: every bid chip centred on its seat’s tricks`, bids.length === 5 && bids.every(Boolean), bids);
      check(`${label}: no hand overlaps another`, backs.every((a, i) => backs.every((b, j) => i === j || a.every((x) => b.every((y) => !meets(x, y))))));
      const aside = (await boxes(page, '.kit5__aside .kit5__deck, .kit5__aside .kit5__trump')).filter((x) => x.r > x.l);
      const others = await boxes(page, '.kit5__col .kit-name__text, .kit5__col .kit5__backs .card, .kit5__col .osbid, .kit5__col .kit-pile__card, [data-anchor^="slot-"] .card');
      check(`${label}: the pack aside, with trump, lies clear of every column and the trick`, aside.length === 2 && aside.every((a) => others.every((o) => !meets(a, o))), { aside, hit: others.filter((o) => aside.some((a) => meets(a, o))).slice(0, 3) });
      // On a small phone too (the owner, 2026-10-24): its columns take the width the cards leave.
      check(`${label}: every AI’s name and level shows in full`, (await boxes(page, '.kit5__col .kit-name__label:not(.kit-name__label--off) > span')).every((s) => !s.cut));
      const playH = await page.evaluate(() => document.querySelector('.strip').getBoundingClientRect().height);
      await page.context().close();

      // --- A late hand's end: the totals, and what the hand gave each, beside them.
      page = await open(browser, { view, path: '/oh-sht?stage=hand-end' });
      await page.waitForTimeout(800);
      const cols = await page.evaluate(() =>
        [...document.querySelectorAll('.strip__col')].map((c) => {
          const box = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
          const number = document.createRange();
          number.selectNode(c.querySelector('.strip__total').firstChild);
          const note = c.querySelector('.strip__under');
          return { total: box(number.getBoundingClientRect()), under: note?.innerText, note: note && box(note.getBoundingClientRect()) };
        }),
      );
      const written = cols.flatMap((c) => [c.total, c.note]);
      const wide = await page.evaluate(() => window.innerWidth);
      check(`${label}: five totals and what the hand gave each, clear of one another and on the screen`, cols.length === 5 && written.every((x, i) => x && x.l >= 0 && x.r <= wide && written.every((y, j) => i === j || !meets(x, y))), cols);
      check(`${label}: what the hand gave each, beside its total`, cols.every((c) => /^[+−]\d+$/.test(c.under ?? '')), cols.map((c) => c.under));
      const endH = await page.evaluate(() => document.querySelector('.strip').getBoundingClientRect().height);
      check(`${label}: the strip keeps its height at the hand’s end`, Math.abs(endH - playH) < 0.5, { playH, endH });
      await page.context().close();
    }
  },
};
