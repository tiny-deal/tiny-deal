// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The shell fits the screen. On every viewport and in every game: the page
 * never scrolls, the table fits the stage without horizontal overflow, the
 * fitted card width is in range, and the strip's lines are not clipped.
 *
 * The band and page-width checks are not decoration. The felt's band (the
 * game's name and the gear, its two doors) and the strip sit outside the stage, so
 * anything that overflows *them* is an overflow the card fitter cannot solve —
 * which is how a third game's tab once pushed the whole app sideways, back
 * when there was a top bar with tabs in it.
 *
 * The felt runs to the top of the screen: there is no bar above it, and the
 * band's controls must be reachable (on screen, nothing covering them) and
 * must not sit on any of the table's own content.
 */
import { GAMES, open, shot, uncovered, wait } from '../lib.mjs';

export default {
  name: 'shell',
  async run({ browser, check }) {
    for (const view of ['phone', 'laptop', 'short', 'desktop']) {
      for (const game of Object.keys(GAMES)) {
        const page = await open(browser, { view, game });
        await wait(page, 2500);
        const m = await page.evaluate(() => {
          const box = (sel) => {
            const r = document.querySelector(sel)?.getBoundingClientRect();
            return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom) } : null;
          };
          const line = (sel) => {
            const e = document.querySelector(sel);
            if (!e) return null;
            return {
              text: e.innerText.replace(/\n/g, ' '),
              clipped: e.scrollWidth > e.clientWidth + 1,
              // The status has two reserved lines and clamps past them, so a
              // status that overruns ends in an ellipsis and says nothing.
              clamped: e.scrollHeight > e.clientHeight + 1,
            };
          };
          const table = document.querySelector('.table');
          return {
            cardW: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-w')),
            pageScrolls: document.documentElement.scrollHeight > innerHeight + 1 || document.body.scrollHeight > innerHeight + 1,
            pageWiderThanWindow: document.documentElement.scrollWidth - innerWidth,
            noTopBar: !document.querySelector('.topbar'),
            feltTop: Math.round(document.querySelector('.felt').getBoundingClientRect().top),
            bandOverflows: (() => {
              const b = document.querySelector('.feltbar');
              return b.scrollWidth > b.clientWidth + 1;
            })(),
            band: box('.feltbar'),
            /* Every control in the band is on screen and shows its whole label. */
            badControls: [...document.querySelectorAll('.feltbar button')]
              .map((e) => {
                const r = e.getBoundingClientRect();
                return { label: e.getAttribute('aria-label') ?? e.innerText, off: r.left < 0 || r.right > innerWidth || r.width < 20, cut: e.scrollWidth > e.clientWidth + 1 };
              })
              .filter((c) => c.off || c.cut),
            stage: box('.stage'),
            table: box('.table'),
            overflowsX: table.scrollWidth > table.clientWidth + 1,
            /*
             * A seat's label is a fixed region like any other: it holds a name
             * and however many chips the seat has earned, and it must show all
             * of them. "East" once read "st" on a phone.
             */
            clippedLabels: [...document.querySelectorAll('[class$="seat__label"]')]
              .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)
              .map((e) => e.innerText.replace(/\n/g, ' ')),
            /*
             * A trick slot that reaches into a side seat paints a card over
             * that seat's name. It happens when a grid column is narrower than
             * the seat in it: the seat spills sideways rather than clipping.
             */
            slotSeatOverlaps: (() => {
              const seats = [...document.querySelectorAll('[class*="seat--left"], [class*="seat--right"]')];
              const slots = [...document.querySelectorAll('[class*="trick__slot"]')];
              const out = [];
              for (const st of seats) {
                const a = st.getBoundingClientRect();
                for (const sl of slots) {
                  const b = sl.getBoundingClientRect();
                  const over = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                  if (over > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
                    out.push({ seat: st.className, by: Math.round(over) });
                  }
                }
              }
              return out;
            })(),
            // Every name and every line under a total fits its column.
            score: (() => {
              const parts = [...document.querySelectorAll('.strip__name, .strip__total, .strip__under')];
              if (parts.length === 0) return null;
              const clipped = parts.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText);
              return { text: document.querySelector('.strip__cols').innerText.replace(/\n/g, ' '), clipped: clipped.length > 0, which: clipped };
            })(),
            /*
             * The scoreboard's columns, centred on the strip, and its target
             * (*to 50*) on a row under them (docs/design.md: the scoreboard is
             * the hero).
             */
            board: (() => {
              const strip = document.querySelector('.strip')?.getBoundingClientRect();
              const cols = document.querySelector('.strip__cols')?.getBoundingClientRect();
              const target = document.querySelector('.strip__target:not(.strip__target--mirror)');
              if (!strip || !cols || !target) return null;
              const t = target.getBoundingClientRect();
              return {
                target: target.innerText.replace(/\n/g, ' '),
                offCentre: Math.round(cols.left + cols.width / 2 - (strip.left + strip.width / 2)),
                overlaps: t.right > cols.left + 1 && t.bottom > cols.top + 1 && t.top < cols.bottom - 1,
                // No grab handle: the strip's second row says Log.
                grab: !document.querySelector('.strip__grab') || getComputedStyle(document.querySelector('.strip__grab')).display === 'none',
              };
            })(),
            meta: line('.strip__meta'),
            status: line('.strip__status'),
            /*
             * At a game the strip has two lines; its status is for a screen
             * reader only (docs/design.md: the strip loses its third line).
             */
            statusSeen: (() => {
              const e = document.querySelector('.strip__status');
              if (!e) return null;
              const r = e.getBoundingClientRect();
              return r.width > 1 || r.height > 1;
            })(),
            /*
             * Four seats: each side seat's hand, its place and its trick slot
             * share one line across the table, and its name ends above the
             * hand (the owner, 2026-10-04).
             */
            sideLine: (() => {
              /*
               * Three seats: each side hand is centred on the middle of the
               * trick (the box round its three slots), and its name ends above
               * the hand (the owner, 2026-10-04).
               */
              if (document.querySelector('.kit--3')) {
                const slots = [...document.querySelectorAll('[data-anchor^="slot-"]')].map((e) => e.getBoundingClientRect());
                const trickMid = (Math.min(...slots.map((r) => r.top)) + Math.max(...slots.map((r) => r.bottom))) / 2;
                return [1, 2].map((s) => {
                  const hand = document.querySelector(`[data-anchor="seat-${s}"]`).getBoundingClientRect();
                  const name = document.querySelector(`.kit3__name--${s === 1 ? 'left' : 'right'} .kit-name`).getBoundingClientRect();
                  return { seat: s, off: Math.round(Math.abs(hand.top + hand.height / 2 - trickMid)), nameClear: name.bottom <= hand.top + 1 };
                });
              }
              if (!document.querySelector('.kit--4')) return null;
              const mid = (sel) => {
                const e = document.querySelector(sel);
                if (!e) return null;
                const r = e.getBoundingClientRect();
                return { y: r.top + r.height / 2, top: r.top, bottom: r.bottom };
              };
              return [1, 3].map((s) => {
                const hand = mid(`[data-anchor="seat-${s}"]`);
                const place = mid(`[data-anchor="place-${s}"]`);
                const slot = mid(`[data-anchor="slot-${s}"]`);
                const name = mid(`.kit4__${s === 1 ? 'left' : 'right'} > :first-child`);
                return {
                  seat: s,
                  off: Math.round(Math.max(Math.abs(hand.y - slot.y), Math.abs(place.y - slot.y))),
                  nameClear: name.bottom <= hand.top + 1,
                };
              });
            })(),
          };
        });
        const where = `${view}/${game}`;
        check(`${where}: page does not scroll`, !m.pageScrolls, m);
        check(`${where}: page is no wider than the window`, m.pageWiderThanWindow <= 0, m.pageWiderThanWindow);
        check(`${where}: there is no top bar`, m.noTopBar);
        check(`${where}: the felt runs to the top of the screen`, m.feltTop <= 0, m.feltTop);
        check(`${where}: the felt's band fits`, !m.bandOverflows, m);
        check(`${where}: the band sits above the stage, not on the table`, m.band.bottom <= m.stage.top + 1, { band: m.band, stage: m.stage });
        check(`${where}: every band control is on screen and whole`, m.badControls.length === 0, m.badControls);
        // The band is split: the wordmark is Home, the game's name its menu, then the gear.
        const split = (await page.locator('.feltbar--split').count()) > 0;
        check(`${where}: the band holds ${split ? 'three doors' : 'two doors'}, and nothing else`, (await page.locator('.feltbar button').count()) === (split ? 3 : 2));
        for (const sel of ['.feltbar__title', '.feltbar__gear']) {
          const hit = await uncovered(page.locator(sel));
          check(`${where}: nothing covers ${sel}`, hit === true, hit);
        }
        check(`${where}: table fits the stage`, m.table.bottom <= m.stage.bottom + 1, m);
        check(`${where}: table does not overflow sideways`, !m.overflowsX, m);
        check(`${where}: card width in range`, m.cardW >= 32 && m.cardW <= 96, m.cardW); // matches useFitCards' MIN..MAX
        check(`${where}: no seat label is clipped`, m.clippedLabels.length === 0, m.clippedLabels);
        check(`${where}: no trick slot sits on a side seat`, m.slotSeatOverlaps.length === 0, m.slotSeatOverlaps);
        check(`${where}: no score column is clipped`, m.score && !m.score.clipped, m.score);
        // Oh Sh*t and Knockout Whist are so many hands of so many cards, not a race to a score.
        const target = game === 'ohSht' ? /^\d+ cards? \d+\/10$/ : game === 'knockoutWhist' ? /^\d cards? \d\/7$/ : /^to \d+$/;
        check(`${where}: the target is in the scoreboard, the columns centred, a grab handle on top`, m.board && target.test(m.board.target) && Math.abs(m.board.offCentre) <= 2 && !m.board.overlaps && m.board.grab, m.board);
        check(`${where}: meta line not clipped`, m.meta && !m.meta.clipped, m.meta);
        check(`${where}: the strip shows two lines; its status is a screen reader's`, m.status && m.status.text.length > 0 && m.statusSeen === false, m);
        if (m.sideLine) {
          const what = game === 'ninetyNine' ? 'hand sits on the middle of the trick' : 'hand, place and trick slot share one line';
          check(`${where}: each side seat's ${what}`, m.sideLine.every((x) => x.off <= 3), m.sideLine);
          check(`${where}: each side name ends above its hand`, m.sideLine.every((x) => x.nameClear), m.sideLine);
        }
        await shot(page, `shell-${view}-${game}`);
        await page.context().close();
      }
    }
  },
};
