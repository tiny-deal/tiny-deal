// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine plays through: three cards set aside as a bid, a declaration
 * round, nine tricks, and a scored deal with its breakdown in the log.
 */
import { open, pilesReport, shot, uncovered, until, wait, watchPiles, tapCard } from '../lib.mjs';

/** Everything the driver needs about the table, in one round trip. */
const state = (page) =>
  page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.innerText ?? '';
    const btn = (re) => [...document.querySelectorAll('.nnaction .btn')].find((b) => re.test(b.innerText))?.innerText ?? null;
    return {
      mine: !!document.querySelector('.nnseat--bottom.eseat--active'),
      bidButton: btn(/^(Bid \d|Choose \d)/),
      declareRow: !!btn(/^Declare$/),
      suitRow: !!document.querySelector('.nnaction .btn--suit'),
      /* The next hand is yours to deal: you sit after the first dealer. */
      nextDeal: btn(/^Deal$/),
      pickable: document.querySelectorAll('.nnhand .card--playable').length,
      picked: document.querySelectorAll('.nnhand .card--selected').length,
      handCards: document.querySelectorAll('.nnhand [data-card]').length,
      // Your three set-aside cards lie on your left (docs/design.md → The component kit).
      myBidPile: document.querySelectorAll('[data-anchor="bid-0"] .kit-pins__card').length,
      trickCards: document.querySelectorAll('.nntrick .card:not(.card--ghost)').length,
      status: text('.strip__status'),
      meta: text('.strip__meta'),
      trump: document.querySelector('[data-trump]')?.getAttribute('data-trump') ?? null,
      results: [...document.querySelectorAll('.line2 .ev--result')].map((e) => e.innerText.replace(/\s+/g, ' ')),
    };
  });

export default {
  name: 'ninetyNine',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/ninety-nine?seed=5' });
    // The pack deals every card, so it thins as they leave and is empty while
    // the last ones are still in the air, not after they land.
    await page.evaluate(() => {
      window.__deal = [];
      const tick = () => {
        window.__deal.push({ flights: document.querySelectorAll('.flight').length, pack: !!document.querySelector('[data-anchor="pack"] .kit-pack__card'), places: document.querySelectorAll('[data-anchor="seat-1"] [data-deal-slot]').length });
        if (window.__deal.length < 600) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await wait(page, 2600);
    const deal = await page.evaluate(() => {
      // Up to the deal's last landing: the first bids are in the air soon after.
      const begun = window.__deal.findIndex((x) => x.flights > 0);
      const landed = window.__deal.findIndex((x, i) => i > begun && x.flights === 0 && !x.pack);
      const f = window.__deal.slice(0, landed < 0 ? undefined : landed + 1);
      const last = f.map((x) => x.flights > 0).lastIndexOf(true);
      return { emptyInFlight: f.some((x) => x.flights > 0 && !x.pack), packAfter: f.slice(last + 1).some((x) => x.pack), frames: f.length, places: Math.min(...f.filter((x) => x.flights > 0).map((x) => x.places)) };
    });
    check('the pack is empty once the last card leaves it', deal.emptyInFlight && !deal.packAfter, deal);
    // Every back is thrown at its own place (round 9, step 5): the side fan lays out all twelve while the deal is in the air.
    check('a side seat holds a place for each of its twelve backs all through the deal', deal.places === 12, deal);

    // --- The deal
    let s = await state(page);
    check('twelve cards are dealt', s.handCards === 12, s.handCards);
    check('the first deal has no trump', s.trump === 'none', s.trump);
    await shot(page, 'nn-phone-bid');

    // --- Bidding: set three aside
    check('it is your turn to bid', await until(page, async () => (await state(page)).mine), s.status);
    const cards = page.locator('.nnhand .card--playable');
    for (let i = 0; i < 3; i++) await tapCard(cards.nth(i * 2));
    await wait(page, 200);
    s = await state(page);
    check('three cards show as chosen', s.picked === 3, s.picked);
    check('the button offers the bid the three add up to', /^Bid \d$/.test(s.bidButton ?? ''), s.bidButton);
    const confirm = page.locator('.nnaction .btn--play');
    const hit = await uncovered(confirm);
    check('nothing covers the bid button', hit === true, hit);
    await confirm.click();
    check('nine cards are left to play', await until(page, async () => (await state(page)).handCards === 9), (await state(page)).handCards);
    // They show on your left once their flight lands, never before (CLAUDE.md rule 4).
    check('your three set-aside cards sit beside you', await until(page, async () => (await state(page)).myBidPile === 3), (await state(page)).myBidPile);

    // --- The declaration round
    const reached = await until(page, async () => (await state(page)).declareRow, { tries: 120 });
    check('the declaration round comes round to you', reached, (await state(page)).status);
    if (reached) {
      await shot(page, 'nn-phone-declare');
      const sealed = await page.evaluate(() => [0, 1, 2].map((s) => document.querySelector(`[data-anchor="pile-${s}"] .tally`)?.innerText.trim() ?? null));
      check('while bidding goes on a chip says the bid: yours to you, the others’ not', /^Bid \d$/.test(sealed[0] ?? '') && sealed.slice(1).every((c) => c === 'Bid ?'), sealed);
      const gold = await page.evaluate(() => [...document.querySelectorAll('.nnaction .btn--primary')].map((b) => b.textContent.trim()));
      check('Pass is gold, and Declare and Reveal are not', gold.length === 1 && gold[0] === 'Pass', gold);
      // An answer moves no card: between it and the first card down, nobody's three are thrown again (a pass once
      // repeated the last seat's bid). Watched every frame, from once the bids are all down: a bid is three at once.
      const still = await until(page, async () => (await page.locator('.flight').count()) === 0);
      await page.evaluate(() => {
        window.__answers = { most: 0, led: false };
        const tick = () => {
          const a = window.__answers;
          a.most = Math.max(a.most, document.querySelectorAll('.flight').length);
          a.led = document.querySelectorAll('.nntrick .card:not(.card--ghost)').length > 0 || document.querySelectorAll('.nnhand .card--playable').length > 0;
          if (!a.led) requestAnimationFrame(tick);
        };
        tick();
      });
      // Take the declaration: it names no suit, and the deal's trump stands (the owner, 2026-10-21).
      await page.locator('.nnaction .btn', { hasText: 'Declare' }).first().click();
      await wait(page, 200);
      check('declaring is one tap: no suit to name', (await state(page)).suitRow === false);
      // Your bid's chip, tricks over bid, on your empty pile from the first lead (the owner, 2026-10-24).
      const chip = await until(page, async () => /^0 \/ \d$/.test(await page.evaluate(() => document.querySelector('[data-anchor="pile-0"] .tally')?.innerText.trim() ?? '')), { tries: 60 });
      check('your bid’s chip sits on your empty pile', chip);
      // You lead this deal, or a card is led to you.
      const led = await until(page, () => page.evaluate(() => window.__answers.led), { tries: 120 });
      const answers = await page.evaluate(() => window.__answers);
      check('answering the premium throws nobody’s bid again', still && led && answers.most < 3, { still, ...answers });
      check('and the first deal still has no trump', (await state(page)).trump === 'none', (await state(page)).trump);
    }

    // --- Nine tricks
    await watchPiles(page);
    // The hand's end shows each seat's result on its bid cards before they gather: watched every frame, as it can be brief.
    await page.evaluate(() => {
      window.__results = null;
      const tick = () => {
        const r = [...document.querySelectorAll('.nnbid__chip--result')].map((e) => e.innerText.trim());
        if (r.length === 3 && !window.__results) window.__results = r;
        if (!window.__results) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // The deal is offered only once the handover has been seen (round 9, step 4): the last packet down, the piles
    // gathered, the puck arrived. Watched every frame: the first frame with Deal must have nothing in the air.
    await page.evaluate(() => {
      window.__offer = null;
      const tick = () => {
        const deal = [...document.querySelectorAll('.nnaction .btn')].some((b) => /^Deal$/.test(b.innerText));
        if (deal) window.__offer = { flights: document.querySelectorAll('.flight').length, piles: document.querySelectorAll('.kit-pile__card:not(.card--ghost)').length, puck: document.querySelector('.kit-puck')?.getAnimations().length ?? 'no puck' };
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const deadline = Date.now() + 200_000;
    let sawTrick = false;
    while (Date.now() < deadline) {
      s = await state(page);
      if (s.nextDeal) break;
      if (s.trickCards === 3) sawTrick = true;
      if (s.mine && s.pickable > 0) await tapCard(page.locator('.nnhand .card--playable').first());
      else await wait(page, 120);
    }
    s = await state(page);
    check('a full three-card trick appeared', sawTrick);
    const piles = await pilesReport(page);
    check('every seat’s tricks lie just to its left of its line', piles.seats.length >= 2 && piles.wrongCount === 0, piles);
    check('the deal finished, and the next is yours to deal', s.nextDeal !== null, s);
    await shot(page, 'nn-phone-dealover');
    const offer = await page.evaluate(() => window.__offer);
    check('Deal is offered only once the hand has gathered and the puck has arrived', offer !== null && offer.flights === 0 && offer.piles === 0 && offer.puck === 0, offer);
    // A bid's result is said one way: Made 4 when hit exactly, 5 / 4 when missed either way.
    const results = await page.evaluate(() => window.__results ?? []);
    check('each seat’s result reads Made X or Y / X, on its bid cards', results.length === 3 && results.every((u) => /^(Made \d|\d \/ \d)$/.test(u)), results);
    check('line 2 says each seat’s result, and each total what the hand gave it', s.results.filter((r) => /Made \d|\d \/ \d/.test(r)).length === 3 && (await page.locator('.strip__delta').count()) === 3, s.results);
    check('the strip has no line under its totals (the piles count the tricks)', (await page.locator('.strip__under').count()) === 0);
    // A seat's bid and its tricks lie side by side, never one on the other (east's fan once tipped onto its pile).
    const touching = await page.evaluate(() =>
      [1, 2, 0].flatMap((seat) => {
        const box = (sel) => {
          const rs = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
          if (!rs.length) return null;
          return { l: Math.min(...rs.map((r) => r.left)), t: Math.min(...rs.map((r) => r.top)), r: Math.max(...rs.map((r) => r.right)), b: Math.max(...rs.map((r) => r.bottom)) };
        };
        const bid = box(`[data-anchor="bid-${seat}"] .kit-pins__card`);
        const pile = box(`[data-anchor="pile-${seat}"] .kit-pile__card`);
        if (!bid || !pile) return [];
        const w = Math.min(bid.r, pile.r) - Math.max(bid.l, pile.l), h = Math.min(bid.b, pile.b) - Math.max(bid.t, pile.t);
        return w > 2 && h > 2 ? [{ seat, w: Math.round(w), h: Math.round(h) }] : [];
      }),
    );
    check('no seat’s bid lies on its tricks', touching.length === 0, touching);
    // A bid chip is the HUD's (kit.css, the table's layers): over every card, flying ones too, but once it climbed over
    // the game-over podium (gameover.css, z 12), so it stays under that.
    const chipZ = await page.evaluate(() => {
      // Whatever chip shows now, and one laid in a spot, for a table showing none.
      const spot = document.querySelector('.nnspot');
      const probe = document.createElement('span');
      probe.className = 'chip nnbid__chip';
      spot?.append(probe);
      const z = [...document.querySelectorAll('.nnbid__chip')].map((e) => Number(getComputedStyle(e).zIndex));
      probe.remove();
      return z;
    });
    check('bid chips sit at the HUD’s height, over flights and under the game-over podium', chipZ.length > 0 && chipZ.every((z) => z > 5 && z < 12), chipZ);

    // --- The log sheet has the scoring breakdown
    await page.locator('.strip').click();
    await wait(page, 400);
    const log = await page.evaluate(() => ({
      tricks: document.querySelectorAll('.tt__row:not(.tt__row--head)').length,
      scored: [...document.querySelectorAll('.elog .ev--result')].map((e) => e.innerText.replace(/\s+/g, ' ')),
      totals: [...document.querySelectorAll('.scoresheet__total')].map((t) => t.innerText).filter(Boolean),
    }));
    check('the log shows the finished deal, all nine tricks, and each seat’s result', log.tricks === 9 && log.scored.filter((t) => /Made \d|\d \/ \d/.test(t)).length === 3, log);
    check('every seat has a total', log.totals.length >= 3, log);
    await shot(page, 'nn-phone-log');

    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
