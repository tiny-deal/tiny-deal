// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Size the cards to the screen. The table is a fixed canvas whose every row
 * is a multiple of the card width plus constants, so there is one largest
 * card width at which its natural height and width fit the stage. This finds
 * it by bisection on the real layout (about six measurements) and writes it
 * to --card-w on the root, where flights and both tables read it. Re-run on
 * every stage resize.
 *
 * Then your hand (the card-size board's B; the owner, 2026-10-24): drawn
 * --hs times the table's card, the most of 1.25, 1.2 … 1.05 at which the
 * table's own card loses no more than 5% of the size it had at 1.
 */
import { useLayoutEffect, type RefObject } from 'react';

/**
 * The range to search. The floor is a genuinely small card, reached only on a
 * short desktop window; below it the table would rather overflow than pretend.
 */
const MIN = 32;
const MAX = 96;
/** Your hand's sizes to try, largest first, and the most of its card the table may give up for it. */
const HAND_SCALES = [1.25, 1.2, 1.15, 1.1, 1.05];
const TABLE_GIVES = 0.05;
/** Below this card width, the root says the cards are small (data-cards), for CSS to leave out words. */
const SMALL = 52;

export function useFitCards(stage: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const root = document.documentElement;
    const set = (w: number) => root.style.setProperty('--card-w', `${w}px`);
    const scale = (hs: number) => root.style.setProperty('--hs', String(hs));
    const fit = () => {
      const table = el.querySelector<HTMLElement>('.table');
      if (!table) return;
      const H = el.clientHeight;
      const W = el.clientWidth;
      const fits = (w: number) => {
        set(w);
        table.classList.add('table--measure');
        // Your hand too: its legibility floor (a min-width, rule 6) can make it wider than its own place, and centred
        // it spills off both edges, the left spill no scroll width at all. So it must fit its place.
        const hand = table.querySelector<HTMLElement>('[data-anchor="hand"]');
        const ok = table.offsetHeight <= H && table.scrollWidth <= W && (!hand?.parentElement || hand.offsetWidth <= hand.parentElement.clientWidth);
        table.classList.remove('table--measure');
        return ok;
      };
      /** The largest table card that fits with your hand at `hs`, or MIN if none does. */
      const largest = (hs: number) => {
        scale(hs);
        let lo = MIN;
        let hi = MAX + 1;
        if (!fits(lo)) return MIN;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (fits(mid)) lo = mid;
          else hi = mid;
        }
        return lo;
      };
      const plain = largest(1);
      let best = { hs: 1, w: plain };
      for (const hs of HAND_SCALES) {
        const w = largest(hs);
        if (w >= Math.floor(plain * (1 - TABLE_GIVES))) {
          best = { hs, w };
          break;
        }
      }
      scale(best.hs);
      set(best.w);
      // For what only fits at a size, not in proportion (a chip's word): small cards are a small phone or a short window.
      root.dataset.cards = best.w < SMALL ? 'small' : 'normal';
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);
}
