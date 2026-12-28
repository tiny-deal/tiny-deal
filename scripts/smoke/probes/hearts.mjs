// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts plays through: three cards passed and three received, the 2♣ forced
 * as the opening lead, hearts shut until they break, thirteen tricks, and a
 * scored deal whose breakdown reaches the log.
 */
import { open, pilesReport, shot, uncovered, until, wait, watchPiles, tapCard } from '../lib.mjs';

/** Everything the driver needs about the table, in one round trip. */
const state = (page) =>
  page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.innerText ?? '';
    const btn = (re) => [...document.querySelectorAll('.haction .btn')].find((b) => re.test(b.innerText))?.innerText ?? null;
    return {
      mine: !!document.querySelector('.hseat--bottom.hseat--active'),
      passButton: btn(/^(Pass |Choose \d)/),
      /* The next hand is yours to deal: you sit after the first dealer. */
      nextDeal: btn(/^Deal$/),
      pickable: document.querySelectorAll('.hhand .card--playable').length,
      picked: document.querySelectorAll('.hhand .card--selected').length,
      received: document.querySelectorAll('.hhand .card--highlighted').length,
      handCards: document.querySelectorAll('.hhand [data-card]').length,
      trickCards: document.querySelectorAll('.htrick .card:not(.card--ghost)').length,
      slots: document.querySelectorAll('.htrick__slot').length,
      // Hearts' trump chip: whether hearts are broken, once a heart has landed (rule 3).
      broken: document.querySelector('[data-anchor="broken"]')?.textContent ?? null,
      // A trick's cards carry no points: the piles' tallies say what was won.
      trickBadges: document.querySelectorAll('.htrick .card__badge, .htrick .badge').length,
      status: text('.strip__status'),
      /* Two reserved lines: a status that overruns them ends in an ellipsis. */
      // What the deal cost each seat, beside its total, between deals.
      deltas: [...document.querySelectorAll('.strip__delta')].map((e) => e.innerText),
      meta: text('.strip__meta'),
      // Line 2's chips that say what a hand came to (events/hearts.ts).
      results: [...document.querySelectorAll('.line2 .ev--result')].map((e) => e.innerText.replace(/\s+/g, ' ')),
      // The pass's direction and whether hearts are broken are the strip's to say (docs/design.md: words on the felt are a budget).
      pack: text('.strip__meta'),
      /* Every seat's pile tallies (docs/design.md → pile chips): hearts, the queen, the J♦. */
      tallies: [0, 1, 2, 3].map((seat) => [...document.querySelectorAll(`[data-anchor="place-${seat}"] .tally`)].map((e) => e.innerText.replace(/\s+/g, ''))),
    };
  });

/** The cards the hand is showing, in fan order. */
const handCards = (page) => page.evaluate(() => [...document.querySelectorAll('.hhand [data-card]')].map((e) => e.dataset.card));

/** A full hand on phones: every card on the screen, the end ones picked too (a note from a player, 2026-12-22). */
async function wholeHand(browser, check) {
  for (const [width, height] of [[320, 640], [360, 740], [412, 780], [412, 924]]) {
    const page = await open(browser, { view: { viewport: { width, height }, isMobile: true, hasTouch: true }, path: '/hearts?stage=replay#0' });
    await page.waitForSelector('.hhand .card--playable');
    await wait(page, 400);
    const ends = () =>
      page.evaluate(() => {
        const r = [...document.querySelectorAll('.hhand .card')].map((c) => c.getBoundingClientRect());
        return { cards: r.length, picked: document.querySelectorAll('.hhand .card--selected').length, left: Math.min(...r.map((c) => c.left)), right: innerWidth - Math.max(...r.map((c) => c.right)) };
      });
    const rest = await ends();
    check(`${width}×${height}: thirteen cards clear of the screen's edges`, rest.cards === 13 && rest.left >= 4 && rest.right >= 4, rest);
    await tapCard(page.locator('.hhand .card').first());
    await tapCard(page.locator('.hhand .card').last());
    await wait(page, 500);
    const picked = await ends();
    check(`${width}×${height}: and with both end cards picked`, picked.picked === 2 && picked.left >= 2 && picked.right >= 2, picked);
    if (width === 412) await shot(page, `hearts-whole-hand-${height}`);
    await page.context().close();
  }
}

export default {
  name: 'hearts',
  async run({ browser, check }) {
    await wholeHand(browser, check);
    const page = await open(browser, { view: 'phone', path: '/hearts?seed=7' });
    // The pack deals every card, so it thins as they leave and is empty while
    // the last ones are still in the air, not after they land.
    await page.evaluate(() => {
      window.__deal = [];
      const tick = () => {
        // The pack's side: bands of card edges, more for more cards, with diminishing returns.
        const side = document.querySelector('[data-anchor="pack"] .kit-pack__side')?.style.boxShadow ?? '';
        window.__deal.push({ flights: document.querySelectorAll('.flight').length, pack: !!document.querySelector('[data-anchor="pack"] .kit-pack__card'), bands: (side.match(/var\(--edge-[ab]\)/g) ?? []).length });
        if (window.__deal.length < 600) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await wait(page, 3200);
    const deal = await page.evaluate(() => {
      const f = window.__deal;
      const last = f.map((x) => x.flights > 0).lastIndexOf(true);
      return { emptyInFlight: f.some((x) => x.flights > 0 && !x.pack), packAfter: f.slice(last + 1).some((x) => x.pack), frames: f.length };
    });
    check('the pack is empty once the last card leaves it', deal.emptyInFlight && !deal.packAfter, deal);
    const bands = await page.evaluate(() => window.__deal.map((x) => x.bands).filter((n) => n > 0));
    check('the full pack shows its thickness (but isn’t a brick), and thins as it deals', bands[0] >= 10 && bands[0] <= 13 && Math.min(...bands) < bands[0], { first: bands[0], least: Math.min(...bands) });

    // --- The deal
    let s = await state(page);
    check('thirteen cards are dealt', s.handCards === 13, s.handCards);
    check('there are four trick slots', s.slots === 4, s.slots);
    // A side pile lies midway between its seat's hand and the trick's side card (a player, 2026-12-21: the piles and
    // their chips crowded the trick, with empty felt out by the hands). At several phone sizes, laid out as played.
    const sides = [];
    for (const [w, h] of [[360, 640], [390, 844], [437, 880], [412, 780]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      sides.push(
        await page.evaluate(([w, h]) => {
          const x = (s) => document.querySelector(s)?.getBoundingClientRect();
          const [hl, pl, tl, tr, pr, hr] = ['.kit4__left .kit-side', '.kit4__place--left', '.kit4__slot--left', '.kit4__slot--right', '.kit4__place--right', '.kit4__right .kit-side'].map(x);
          return { size: `${w}x${h}`, left: [Math.round(pl.left - hl.right), Math.round(tl.left - pl.right)], right: [Math.round(pr.left - tr.right), Math.round(hr.left - pr.right)] };
        }, [w, h]),
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    check('each side pile lies midway between its hand and the trick, at every phone size', sides.every((v) => Math.abs(v.left[0] - v.left[1]) <= 8 && Math.abs(v.right[0] - v.right[1]) <= 8 && Math.min(...v.left, ...v.right) >= 4), sides);
    check('the first hand passes left', /passing left/i.test(s.pack), s.pack);
    check('the strip says which way the pass goes', /passing left/i.test(s.meta), s.meta);
    check('the action row asks for the three, so the strip need not', /Choose 3 more/.test(await page.locator('.kit__actions').innerText()), s.status);
    await shot(page, 'hearts-phone-pass');

    // --- The pass: three out, three in
    check('it is your turn to choose', await until(page, async () => (await state(page)).mine), s.status);
    const before = await handCards(page);
    const cards = page.locator('.hhand .card--playable');
    for (let i = 0; i < 3; i++) await tapCard(cards.nth(i * 3));
    await wait(page, 200);
    s = await state(page);
    check('three cards show as chosen', s.picked === 3, s.picked);
    // The AI's named from the persona pool now (docs/flows.md: AI personas),
    // not a compass direction — solo is a room like any other.
    check('the button names where they are going', /^Pass left to \w+$/.test(s.passButton ?? ''), s.passButton);
    const confirm = page.locator('.haction .btn--play');
    const hit = await uncovered(confirm);
    check('nothing covers the pass button', hit === true, hit);
    await confirm.click();

    /*
     * Confirming only records your choice: your hand keeps all thirteen cards
     * until the other three seats have chosen too, because the pass is
     * simultaneous. So wait for the hand's *contents* to change, not its size.
     */
    const landed = await until(page, async () => (await handCards(page)).join() !== before.join(), { tries: 120 });
    check('the pass lands once every seat has chosen', landed);
    const after = await handCards(page);
    check('the hand is thirteen again', after.length === 13, after.length);
    const gone = before.filter((c) => !after.includes(c));
    const got = after.filter((c) => !before.includes(c));
    check('exactly three cards left your hand', gone.length === 3, gone);
    check('exactly three arrived', got.length === 3, got);
    check('the three you were given are marked', await until(page, async () => (await state(page)).received === 3), (await state(page)).received);
    await shot(page, 'hearts-phone-passed');

    // --- The opening lead is the 2♣, wherever it ended up
    const opened = await until(page, async () => (await state(page)).trickCards > 0 || (await state(page)).mine, { tries: 120 });
    check('play begins', opened);
    s = await state(page);
    if (s.mine && s.pickable > 0) {
      const only = await page.evaluate(() => [...document.querySelectorAll('.hhand .card--playable')].map((e) => e.dataset.card));
      check('holding the 2♣ you may play nothing else', only.length === 1 && only[0] === '2C', only);
    }
    check('nothing says hearts are broken before one is played', !/broken/i.test((await state(page)).pack), (await state(page)).pack);
    check('the felt says hearts are unbroken, where other games keep trump', (await state(page)).broken === '♥Not Broken', (await state(page)).broken);

    // --- Thirteen tricks
    await watchPiles(page);
    // The frame the chip turns to Broken, the breaking heart must already be lying face up in the trick.
    // And once it says Broken it stays so, through the gathers (it once flickered back while a trick flew to its taker).
    await page.evaluate(() => {
      window.__broke = null;
      window.__unbroke = 0;
      const tick = () => {
        const chip = document.querySelector('[data-anchor="broken"]');
        if (window.__broke === null && chip?.dataset.broken === 'true') {
          window.__broke = [...document.querySelectorAll('.htrick .card:not(.card--ghost)')].some((e) => e.dataset.card?.endsWith('H'));
        }
        if (window.__broke !== null && chip?.dataset.broken === 'false') window.__unbroke++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const deadline = Date.now() + 240_000;
    let sawFull = false;
    let sawBroken = false;
    let chipBroken = false;
    let badges = 0;
    // The piles' tallies, as the hand goes: what they say, and anything they say wrong.
    const tallyFaults = [];
    let tallyMost = 0;
    while (Date.now() < deadline) {
      s = await state(page);
      if (s.nextDeal) break;
      const all = s.tallies.flat();
      tallyMost = Math.max(tallyMost, all.length);
      const hearts = all.reduce((n, t) => n + (Number((/^(\d+)♥$/.exec(t) ?? [])[1]) || 0), 0);
      const bad = all.filter((t) => !/^(\d+♥|13Q♠|−10J♦)$/.test(t));
      if (bad.length || hearts > 13 || all.filter((t) => t === '13Q♠').length > 1 || all.filter((t) => t === '−10J♦').length > 1) tallyFaults.push(s.tallies);
      if (s.trickCards === 4) sawFull = true;
      if (/broken/i.test(s.pack)) sawBroken = true;
      if (s.broken === '♥Broken') chipBroken = true;
      badges = Math.max(badges, s.trickBadges);
      if (s.mine && s.pickable > 0) await tapCard(page.locator('.hhand .card--playable').first());
      else await wait(page, 120);
    }
    s = await state(page);
    check('a full four-card trick appeared', sawFull);
    check('the piles tally their hearts, the queen and the J♦, and nothing else', tallyMost > 0 && tallyFaults.length === 0, { tallyMost, faults: tallyFaults.slice(0, 3) });
    const piles = await pilesReport(page);
    check('every seat’s tricks lie on its line, between its hand and the trick', piles.seats.length >= 3 && piles.wrongCount === 0, piles);
    check('hearts broke at some point in the deal', sawBroken, s.pack);
    check('and the felt’s chip said so', chipBroken, s.broken);
    const landedFirst = await page.evaluate(() => window.__broke);
    check('the chip says broken only once the breaking heart has landed', landedFirst === true, landedFirst);
    const unbroke = await page.evaluate(() => window.__unbroke);
    check('and never goes back to Not Broken in that deal', unbroke === 0, unbroke);
    check('the trick’s cards carry no point chips', badges === 0, badges);
    check('the deal finished, and the next is yours to deal', s.nextDeal !== null, s);
    check('line 2 says what the deal came to, seat by seat', s.results.length >= 4 && s.results.some((r) => /[+−]\d+/.test(r)), s.results);
    check('beside each total, what the deal cost', s.deltas.length === 4 && s.deltas.every((d) => /^[+−]\d+$/.test(d)), s.deltas);
    await shot(page, 'hearts-phone-dealover');

    // --- The log sheet has the scoring breakdown
    await page.locator('.strip').click();
    await wait(page, 400);
    const log = await page.evaluate(() => ({
      tricks: document.querySelectorAll('.tt__row:not(.tt__row--head)').length,
      scored: [...document.querySelectorAll('.elog .ev--result')].map((e) => e.innerText.replace(/\s+/g, ' ')),
      totals: [...document.querySelectorAll('.scoresheet__total')].map((t) => t.innerText).filter(Boolean),
    }));
    check('the log shows the finished deal, all thirteen tricks', log.tricks === 13, log);
    check('every seat has a running total', log.totals.length >= 4, log);
    // A seat's points say what made them up: the hearts, the Q♠, the J♦.
    check('the deal’s score says where the points came from', log.scored.length >= 4 && log.scored.some((t) => /♥/.test(t)) && log.scored.some((t) => /Q♠|moon/.test(t)), log.scored);
    await shot(page, 'hearts-phone-log');

    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
