// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen plays through: a full deal, at least one trick with a draw from
 * the talon, and — when the seed offers one — a marriage declared or a trump
 * exchange, then on to the log sheet.
 */
import { open, pilesReport, shot, until, wait, watchPiles, tapCard } from '../lib.mjs';
import { monitor, NEAR, TURN } from './landing.mjs';

const state = (page) =>
  page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.innerText ?? '';
    const btn = (re) => [...document.querySelectorAll('.snactions .btn')].find((b) => re.test(b.innerText)) ?? null;
    return {
      mine: !!document.querySelector('.snseat--bottom.snseat--active'),
      handCards: document.querySelectorAll('.snhand [data-card]').length,
      pickable: document.querySelectorAll('.snhand .card--playable').length,
      trickCards: document.querySelectorAll('.sntrick .card:not(.card--ghost)').length,
      talonCount: text('.stock__count'),
      marriageBtn: btn(/marriage/) ? btn(/marriage/).innerText : null,
      exchangeBtn: btn(/Exchange/) ? btn(/Exchange/).innerText : null,
      closeBtn: btn(/Close/) ? btn(/Close/).innerText : null,
      status: text('.strip__status'),
      meta: text('.strip__meta'),
      cols: text('.strip__cols'),
    };
  });

export default {
  name: 'schnapsen',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/schnapsen?seed=11' });
    await wait(page, 2000);

    // --- The deal
    let s = await state(page);
    check('five cards are dealt', s.handCards === 5, s.handCards);
    // Real Schnapsen keeps the card points in your head (docs/design.md): nothing counts them toward 66.
    check('nothing counts the card points toward 66', !/of 66/.test(s.cols) && !/of 66/.test(await page.locator('body').innerText()), s.cols);
    await shot(page, 'sn-phone-deal');

    // --- Take any free marriage or trump exchange this seed offers, otherwise just lead.
    await watchPiles(page);
    const deadline1 = Date.now() + 200_000;
    let sawTrickWithDraw = false;
    let handsAfterFirstTrick = -1;
    while (Date.now() < deadline1) {
      s = await state(page);
      if (s.trickCards === 2) sawTrickWithDraw = true;
      if (handsAfterFirstTrick === -1 && sawTrickWithDraw) handsAfterFirstTrick = s.handCards;
      if (sawTrickWithDraw && handsAfterFirstTrick !== -1) break;
      if (s.mine) {
        if (s.marriageBtn) {
          await shot(page, 'sn-phone-marriage');
          await page.locator('.snactions .btn', { hasText: 'marriage' }).first().click();
        } else if (s.exchangeBtn) {
          await shot(page, 'sn-phone-exchange');
          await page.locator('.snactions .btn', { hasText: 'Exchange' }).first().click();
        } else if (s.pickable > 0) {
          await tapCard(page.locator('.snhand .card--playable').first());
        } else {
          await wait(page, 120);
        }
      } else {
        await wait(page, 120);
      }
    }
    check('a trick with both cards played was shown', sawTrickWithDraw);
    check('hands are still five after the draw (open phase)', await until(page, async () => (await state(page)).handCards === 5, { tries: 60 }), (await state(page)).handCards);

    // --- Play out the rest of the hand (or match, if it finishes fast) to reach the log with a result.
    const deadline2 = Date.now() + 240_000;
    while (Date.now() < deadline2) {
      s = await state(page);
      const overOrHandOver = /wins? the match|reach(es)? \d+/.test(s.status);
      if (overOrHandOver) break;
      if (s.mine && s.pickable > 0) await tapCard(page.locator('.snhand .card--playable').first());
      else await wait(page, 120);
    }
    await shot(page, 'sn-phone-handover');
    const piles = await pilesReport(page);
    check('every seat’s tricks lie on its own left', piles.seats.length >= 2 && piles.wrongCount === 0, piles);

    // --- The log sheet shows the finished hand
    await page.locator('.strip').click();
    await wait(page, 400);
    const log = await page.evaluate(() => ({
      rows: document.querySelectorAll('.elog .ev--result').length,
      // Real Schnapsen keeps the card points in your head: no trick in the log says what it was worth.
      notes: [...document.querySelectorAll('.tt__note')].map((e) => e.innerText.trim()).filter(Boolean),
    }));
    check('the log shows at least one finished hand', log.rows >= 1, log);
    check('no trick in the log counts its card points', log.notes.length === 0, log.notes);
    await shot(page, 'sn-phone-log');

    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();

    // --- The exchange is seen: your trump Jack and the trump card cross, each landing just as it then lies.
    const x = await open(browser, { view: 'phone', path: '/schnapsen?seed=11' });
    const swap = x.locator('.snactions .btn', { hasText: 'Exchange' });
    if (check('this deal offers the exchange', await until(x, async () => (await swap.count()) > 0, { tries: 100 }))) {
      const trump = () => x.evaluate(() => document.querySelector('.sntalon__face [data-card]')?.dataset.card);
      const lay = await trump();
      await x.evaluate(monitor, { NEAR, TURN });
      await swap.click();
      const flown = () => x.evaluate(() => window.__landings);
      await until(x, async () => { const { seen } = await flown(); return !!seen.discard && !!seen.pickup; }, { tries: 60 });
      const { seen, bad } = await flown();
      check('the Jack flies to the talon and the trump card to your hand', seen.discard === 1 && seen.pickup === 1, seen);
      check('and both land as they then lie', bad.length === 0, bad);
      check('the trump card is in your hand, the Jack under the talon', (await trump())?.startsWith('J') && (await x.locator(`.snhand [data-card="${lay}"]`).count()) > 0, { lay, now: await trump() });
    }
    await x.context().close();

    // --- Closing the talon turns the trump card face down on top of it, still crosswise.
    const c = await open(browser, { view: 'phone', path: '/schnapsen?seed=11' });
    await wait(c, 2000);
    let closed = false;
    for (let i = 0; i < 400 && !closed; i++) {
      const t = await state(c);
      if (t.mine && t.closeBtn) {
        await c.locator('.snactions .btn', { hasText: 'Close' }).first().click();
        closed = true;
      } else if (t.mine && t.pickable > 0) await tapCard(c.locator('.snhand .card--playable').first());
      else await wait(c, 120);
    }
    if (check('the talon can be closed on your lead', closed)) {
      await wait(c, 700);
      const top = await c.evaluate(() => {
        const trump = document.querySelector('.sntalon__trump');
        const r = trump?.getBoundingClientRect();
        const hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { closed: !!trump?.classList.contains('sntalon__trump--closed'), wide: r ? r.width > r.height : null, onTop: !!hit?.closest('.sntalon__back') };
      });
      check('closed: the trump card lies face down on top of the talon', top.closed && top.onTop, top);
      check('and still crosswise', top.wide === true, top);
      await shot(c, 'sn-phone-closed');
    }
    await c.context().close();
  },
};
