// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything a player must do lives on the felt and is reachable: the bidding
 * row, the confirm-play button, and Deal when the next hand is yours. Nothing
 * on the table may cover them. A finished game leaves the table's own action
 * slot empty and moves nothing; `GameOver` offers to move on, and seating
 * (Ready) offers the next deal from there
 * (docs/plans/02-unify.md).
 */
import { euchreState, open, shot, uncovered, until, wait, whistMyTurn, tapCard } from '../lib.mjs';

export default {
  name: 'actions',
  async run({ browser, check }) {
    // --- Euchre with confirm-plays on, on a phone and a laptop.
    for (const view of ['phone', 'laptop']) {
      const page = await open(browser, { view, game: 'euchre', prefs: { confirmPlays: 'always' } });
      const seen = new Set();
      // A budget in seconds, not iterations: a hand takes as long as it takes,
      // and a slow machine must not read as a broken table.
      const deadline = Date.now() + 150_000;
      while (!seen.has('nextHand') && Date.now() < deadline) {
        const s = await euchreState(page);
        if (s.bidding) {
          if (!seen.has('bid')) {
            await shot(page, `actions-${view}-bid`);
            // The upcard is on offer on the Dealer's place, near the middle, and shows its big suit.
            const offer = await page.evaluate(() => {
              const e = document.querySelector('.eoffer__up .card__pip');
              const pack = document.querySelector('[data-anchor^="place-"] .eoffer .kit-pack');
              return {
                pip: e ? getComputedStyle(e).display : null,
                // The kitty lies under it: a pack of the three left, the upcard on top.
                under: pack ? pack.getAttribute('aria-label') : null,
                onTop: !!pack?.querySelector('.eoffer__up'),
                edge: document.querySelector('[data-anchor="pack"]')?.getAttribute('aria-label') ?? null,
              };
            });
            check(`euchre/${view}: the upcard is on offer on the kitty at the Dealer's place, its suit large`, offer.onTop && offer.under === '3 cards' && offer.pip !== null && offer.pip !== 'none', offer);
            check(`euchre/${view}: nothing is left at the edge while the kitty is on offer`, offer.edge === '0 cards', offer);
            // Gold on Pass, the ordinary move; the loner is a box ticked beside the bid, off by default.
            const row = await page.evaluate(() => {
              const bid = document.querySelector('.bid');
              const r = bid?.getBoundingClientRect();
              const box = bid?.querySelector('.bid__loner input[type="checkbox"]');
              return {
                loner: box ? { checked: box.checked, label: box.closest('label').textContent.trim() } : null,
                gold: [...(bid?.querySelectorAll('.btn--primary') ?? [])].map((b) => b.textContent.trim()),
                fits: !!r && r.left >= 0 && r.right <= window.innerWidth && bid.scrollWidth <= bid.clientWidth + 1,
              };
            });
            check(`euchre/${view}: a Go alone box, unticked, and gold is Pass`, row.loner?.label === 'Go alone' && row.loner.checked === false && row.gold.length === 1 && row.gold[0] === 'Pass', row);
            check(`euchre/${view}: the bid row fits`, row.fits, row);
            seen.add('bid');
          }
          const order = page.locator('.bid button', { hasText: /^(Order|Pick) it up/ });
          if (await order.count()) await order.click();
          else await page.locator('.bid button.btn--suit').first().click();
        } else if (s.nextHand) {
          const btn = page.locator('.estatus .btn', { hasText: /^Deal$/ });
          const hit = await uncovered(btn);
          check(`euchre/${view}: nothing covers Deal`, hit === true, hit);
          await shot(page, `actions-${view}-handover`);
          seen.add('nextHand');
        } else if (!seen.has('lone') && s.mine && s.cards === 1) {
          // One legal card: it is lifted already, so one tap on Play confirms it.
          await wait(page, 300);
          const lone = await page.evaluate(() => ({
            lifted: document.querySelectorAll('.ehand .card--selected').length,
            play: !!document.querySelector('.estatus .btn--play'),
          }));
          check(`euchre/${view}: a lone legal card is lifted, with Play offered`, lone.lifted === 1 && lone.play, lone);
          seen.add('lone');
        } else if (s.playButton) {
          const btn = page.locator('.estatus .btn--play');
          const hit = await uncovered(btn);
          if (!seen.has('confirm')) check(`euchre/${view}: nothing covers the play button`, hit === true, hit);
          seen.add('confirm');
          await btn.click();
        } else if (s.mine && s.cards > 0) {
          await tapCard(page.locator('.ehand .card--playable').first());
          // Let the lift render: a second tap on a lifted card now puts it back.
          await wait(page, 150);
        } else {
          await wait(page, 100);
        }
      }
      const reached = ['bid', 'confirm', 'lone', 'nextHand'].every((x) => seen.has(x));
      if (!reached) await shot(page, `actions-${view}-stuck`);
      check(`euchre/${view}: bidding, confirming and a hand ending all reachable`, reached, {
        seen: [...seen],
        status: await page.locator('.strip__status').innerText().catch(() => ''),
      });
      await page.context().close();
    }

    // --- German Whist played out to the end of a deal.
    const w = await open(browser, { view: 'phone', game: 'whist' });
    const rows = () =>
      w.evaluate(() =>
        ['.table__row--opp', '.status', '.table__row--me'].map((sel) => {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          return r ? `${Math.round(r.top)}-${Math.round(r.bottom)}` : null;
        }),
      );
    await wait(w, 2600);
    const layout = await rows();
    let over = false;
    const dealDeadline = Date.now() + 240_000;
    while (!over && Date.now() < dealDeadline) {
      // The end of a game: `GameOver` overlays the still-live table.
      over = (await w.locator('.gameover').count()) > 0;
      if (over) break;
      const turn = w.getByRole('button', { name: 'Turn them over' });
      if (await turn.count()) await turn.click();
      else if (await whistMyTurn(w)) await tapCard(w.locator('.hand .card--playable').first());
      await wait(w, 140);
    }
    if (check('whist: a deal played out to the end', over)) {
      const offered = await w.locator('.status .btn').allInnerTexts();
      check('whist: the finished deal leaves the table’s action slot empty', offered.length === 0, offered);
      // The scoring tricks lie in their winners' places (docs/design.md → The table and motion), all thirteen.
      const piled = await w.locator('[data-anchor^="place-"] .kit-pile__card').count();
      check('whist: the table still shows the final tricks', piled === 26, piled);
      check('whist: nothing on the felt moved for the end', JSON.stringify(await rows()) === JSON.stringify(layout), { before: layout, after: await rows() });
      const onward = w.locator('.gameover__rematch');
      const hit = await uncovered(onward);
      check('whist: nothing covers Rematch', hit === true, hit);
      // Alone there is no clock: Rematch and the way back are written on the standings sheet, so the table never shows through them.
      const offSheet = await w.evaluate(() => {
        const paper = document.querySelector('.gameover__paper')?.getBoundingClientRect();
        if (!paper || paper.width === 0) return 'no sheet';
        return ['.gameover__rematch', '.gameover__back'].filter((sel) => {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          return !r || r.left < paper.left - 1 || r.right > paper.right + 1 || r.top < paper.top - 1 || r.bottom > paper.bottom + 1;
        });
      });
      check('whist: Rematch and Back to German Whist lie on the standings sheet', Array.isArray(offSheet) && offSheet.length === 0, offSheet);
      check('whist: no analysis panel while the feature is parked', (await w.locator('.panel--analysis, .tricks__row--link').count()) === 0);
      check('whist: the page is no wider than the phone', await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(w, 'actions-whist-dealover');
      await wait(w, 1500);
      check('whist: alone, no clock hurries you', (await w.locator('.gameover__clock').count()) === 0 && (await onward.count()) === 1);
      await onward.click();
      await until(w, async () => (await w.locator('.gameover').count()) === 0);
      check('whist: Rematch goes straight to a new game, no screen between', (await w.locator('.seating__ready').count()) === 0 && (await w.locator('.table').count()) === 1);
      // Whoever won deals next (docs/flows.md): tap Deal if it's yours, or
      // give the AI dealer its own beat to deal by itself.
      const dealBtn = w.getByRole('button', { name: 'Deal', exact: true });
      await until(w, async () => (await dealBtn.count()) > 0 || (await w.locator('.hand [data-card]').count()) > 0, { tries: 40 });
      if (await dealBtn.count()) await dealBtn.click();
      const dealt = await until(w, async () => (await w.locator('.hand .card').count()) === 13, { tries: 40 });
      check('whist: and it deals a fresh hand', dealt, await w.locator('.hand .card').count());
    }
    await w.context().close();
  },
};
