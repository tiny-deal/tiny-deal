// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The kit's two seats (docs/plans/07-kit-two-seats.md), on a whole deal of
 * German Whist: every place holds one position from the deal to the last
 * trick; build tricks lie face up in their winners' places until you turn
 * them over; then they are one heap where the stock was, the scoring tricks
 * pile up in front of whoever took them, and at the end every one of the 52
 * cards is still on the table (conservation of cards).
 */
import { euchreState, euchreStep, open, pilesReport, shot, wait, watchPiles, whistMyTurn, tapCard } from '../lib.mjs';

const PLACES = ['seat-1', 'place-1', 'stock', 'slot-1', 'slot-0', 'place-0', 'hand'];

export default {
  name: 'kit',
  async run({ browser, check }) {
    const w = await open(browser, { view: 'phone', game: 'whist' });
    await w.evaluate((names) => {
      window.__seen = Object.fromEntries(names.map((n) => [n, new Set()]));
      const tick = () => {
        for (const n of names) {
          const el = document.querySelector(`[data-anchor="${n}"]`);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          window.__seen[n].add(`${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, PLACES);
    await wait(w, 2600);
    await watchPiles(w);

    let turned = false;
    let over = false;
    const deadline = Date.now() + 240_000;
    while (!over && Date.now() < deadline) {
      over = (await w.locator('.gameover').count()) > 0;
      if (over) break;
      const turn = w.getByRole('button', { name: 'Turn them over' });
      if (!turned && (await turn.count())) {
        const pinned = await w.locator('[data-anchor^="place-"] .kit-pins__card').count();
        check('whist: at the turn, all 26 build cards lie face up in their winners’ places', pinned === 26, pinned);
        // Both places' tricks turn, so the button is the only thing marked: neither place is outlined.
        const outlined = await w.evaluate(() => [...document.querySelectorAll('[data-anchor^="place-"]')].filter((e) => getComputedStyle(e).outlineStyle !== 'none').length);
        check('whist: at the turn, no place is outlined; the button is the action', outlined === 0, outlined);
        await shot(w, 'kit-whist-turn');
        // Every flight of the sweep, pinned card to heap, keeps a lying card's size the whole way.
        // Widths as drawn, not bounding boxes: a tilted card's box is wider than the card.
        const pinW = await w.evaluate(() => {
          const e = document.querySelector('[data-anchor^="place-"] .kit-pins__card');
          const m = new DOMMatrix(getComputedStyle(e).transform === 'none' ? undefined : getComputedStyle(e).transform);
          return e.offsetWidth * Math.hypot(m.a, m.b);
        });
        // The sweep's flights are backs; a face-up flight is the first lead's.
        await w.evaluate(() => {
          window.__flightW = 0;
          window.__lastBack = null;
          window.__firstLead = null;
          const t0 = performance.now();
          const tick = () => {
            for (const f of document.querySelectorAll('.flight')) {
              const at = performance.now() - t0;
              if (f.querySelector('[data-card]')) {
                window.__firstLead ??= Math.round(at);
                continue;
              }
              window.__lastBack = Math.round(at);
              const m = new DOMMatrix(getComputedStyle(f).transform);
              window.__flightW = Math.max(window.__flightW, f.offsetWidth * Math.hypot(m.a, m.b));
            }
            if (window.__sampling) requestAnimationFrame(tick);
          };
          window.__sampling = true;
          requestAnimationFrame(tick);
        });
        await turn.click();
        turned = true;
        await wait(w, 2400);
        const { flightW, lastBack, firstLead } = await w.evaluate(() => ((window.__sampling = false), { flightW: window.__flightW, lastBack: window.__lastBack, firstLead: window.__firstLead }));
        check('whist: the sweep’s cards stay the size they lie at, the whole way', flightW > 0 && flightW <= pinW * 1.15, { flightW, pinW });
        // Seed 42 has the AI lead the first trick of the play: its card once flew through the sweep.
        check('whist: the first lead waits for the sweep', firstLead !== null && lastBack !== null && firstLead > lastBack, { firstLead, lastBack });
        const heap = await w.locator('[data-anchor="stock"] .kit-heap__card').count();
        check('whist: turned over, they are one heap where the stock was', heap === 26, heap);
        check('whist: and nothing is left pinned in the places', (await w.locator('[data-anchor^="place-"] .kit-pins__card').count()) === 0);
        continue;
      }
      // In the play, the highest card it may: the lowest loses every trick, and leaves one seat without a pile to check.
      if (await whistMyTurn(w)) await tapCard(w.locator('.hand .card--playable').nth(turned ? -1 : 0));
      await wait(w, 140);
    }
    check('whist: the deal played out', over && turned, { over, turned });
    const piles = await pilesReport(w);
    check('whist: every seat’s tricks lie on its own left', piles.seats.length >= 2 && piles.wrongCount === 0, piles);
    await wait(w, 400);
    const end = await w.evaluate(() => ({
      heap: document.querySelectorAll('[data-anchor="stock"] .kit-heap__card').length,
      piles: document.querySelectorAll('[data-anchor^="place-"] .kit-pile__card').length,
      hand: document.querySelectorAll('.hand [data-card]').length,
    }));
    check('whist: every card is still on the table at the end', end.heap + end.piles === 52 && end.hand === 0, end);
    const seen = await w.evaluate(() => Object.fromEntries(Object.entries(window.__seen).map(([k, v]) => [k, [...v]])));
    for (const [place, positions] of Object.entries(seen)) {
      check(`whist: ${place} holds one position all deal`, positions.length === 1, positions);
    }
    await shot(w, 'kit-whist-end');
    check('no console errors', w.errors.length === 0, w.errors.slice(0, 3));
    await w.context().close();

    // --- The hand's end, on Euchre (you deal the second hand): every card
    // of the finished hand gathers into one pack at the next Dealer's place,
    // and the puck slides after it.
    const e = await open(browser, { view: 'phone', game: 'euchre' });
    await e.evaluate(() => {
      // Every frame: how many cards are in the air, and whether Deal is offered.
      window.__frames = [];
      const tick = () => {
        const deal = [...document.querySelectorAll('.estatus .btn')].some((b) => b.innerText.trim() === 'Deal');
        const puck = document.querySelector('.kit-puck')?.getAnimations?.().length ?? 0;
        window.__frames.push({ t: performance.now(), flights: document.querySelectorAll('.flight').length, deal, puck });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await watchPiles(e);
    let ended = false;
    // Each pile counts its own tricks (docs/design.md → pile chips): the chip always says what the pile holds.
    const countFaults = [];
    let counted = 0;
    for (let i = 0; i < 240 && !ended; i++) {
      const piles = await e.evaluate(() =>
        [0, 1, 2, 3].map((seat) => {
          const place = document.querySelector(`[data-anchor="place-${seat}"]`);
          // A loner's tricks hold three cards, so the pile's own count is read, not its cards over four.
          const tricks = Number((/^(\d+) trick/.exec(place?.querySelector('.kit-pile')?.getAttribute('aria-label') ?? '') ?? [])[1] ?? 0);
          return { tricks, tally: place?.querySelector('.tally')?.innerText.trim() ?? null };
        }),
      );
      for (const p of piles) {
        if (p.tricks === 0 && p.tally === null) continue;
        counted++;
        if (p.tally !== String(p.tricks)) countFaults.push(p);
      }
      // One look decides both: asked apart, the hand could end in between and the step deal the next one past us.
      const s = await euchreState(e);
      ended = s.nextHand;
      if (!ended) {
        await euchreStep(e, s);
        await wait(e, 120);
      }
    }
    check('euchre: each pile’s chip counts its tricks', counted > 0 && countFaults.length === 0, { counted, faults: countFaults.slice(0, 3) });
    if (check('euchre: a hand ends with you to deal the next', ended)) {
      // The deal is offered as the puck arrives (round 6), so the slide is looked for in the frames before it.
      const slide = await e.evaluate(() => {
        const f = window.__frames;
        const first = f.findIndex((x) => x.deal);
        return f.slice(Math.max(0, first - 240), first).filter((x) => x.puck > 0).length;
      });
      check('euchre: the puck slides to the next Dealer', slide > 0, slide);
      await wait(e, 600);
      const g = await e.evaluate(() => {
        const f = window.__frames;
        const first = f.findIndex((x) => x.deal);
        const before = f.slice(Math.max(0, first - 180), first);
        // The kitty's place is at the edge by the Dealer's hand (plan 18): yours, here.
        const pack = document.querySelector('.kit4__you [data-anchor="pack"]');
        return {
          gathered: Math.max(0, ...before.map((x) => x.flights)),
          inAirAtDeal: f[first]?.flights ?? -1,
          piles: document.querySelectorAll('.kit-pile__card').length,
          pack: pack ? getComputedStyle(pack).visibility : null,
        };
      });
      check('euchre: the finished hand’s cards fly to the next Dealer', g.gathered >= 4, g);
      check('euchre: Deal is offered only once they have all landed', g.inAirAtDeal === 0, g);
      check('euchre: no pile is left in any place', g.piles === 0, g);
      check('euchre: the pack waits at your place, whole', g.pack === 'visible', g);
      await shot(e, 'kit-euchre-gathered');
    }
    {
      const piles = await pilesReport(e);
      check('euchre: every seat’s tricks lie on its line, between its hand and the trick', piles.seats.length >= 2 && piles.wrongCount === 0, piles);
    }
    check('euchre: no console errors', e.errors.length === 0, e.errors.slice(0, 3));
    await e.context().close();
  },
};
