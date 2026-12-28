// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game resumes where you left it.
 *
 * Every other probe opens with `?seed=N`, which starts that exact deal and
 * never reads what was saved — so the whole restore-from-storage path went
 * uncovered by this suite. It is also the path that changed when the four
 * games moved onto one `GameSpec`, including a one-time migration of German
 * Whist's older save format. Unit tests cover the record round-trip; what
 * needs a browser is the wiring: that a controller really does write after
 * every action and really does replay on load.
 */
import { BASE, open, until, VIEWS, wait, waitForSteady, tapCard } from '../lib.mjs';

/** The cards in your fan, plus enough state to tell whether it is your turn. */
const table = (page, hand, active) =>
  page.evaluate(
    ([handSel, activeSel]) => ({
      cards: [...document.querySelectorAll(`${handSel} [data-card]`)].map((e) => e.dataset.card),
      playable: document.querySelectorAll(`${handSel} .card--playable`).length,
      mine: !!document.querySelector(activeSel),
      score: document.querySelector('.strip__cols')?.innerText ?? '',
      meta: document.querySelector('.strip__meta')?.innerText ?? '',
    }),
    [hand, active],
  );

export default {
  name: 'resume',
  async run({ browser, check }) {
    // --- German Whist: one card played, then a reload.
    {
      // No ?seed=, so the deal is random and only storage can bring it back.
      const page = await open(browser, { path: '/german-whist' });
      await wait(page, 2600);
      check('whist: your turn on a fresh deal', await until(page, async () => (await table(page, '.hand', '.x')).playable > 0));
      const dealt = await table(page, '.hand', '.x');

      await tapCard(page.locator('.hand .card--playable').first());
      // Let the trick, the sweep and both draws finish before reading.
      await wait(page, 3000);
      const before = await table(page, '.hand', '.x');
      // The build phase draws as it plays, so the hand stays at thirteen and
      // what changed is which thirteen.
      check('whist: still thirteen cards, but different ones', before.cards.length === 13 && before.cards.join() !== dealt.cards.join(), {
        dealt: dealt.cards,
        now: before.cards,
      });
      check('whist: the save settles before reload', await waitForSteady(page, 'whimsy-whist:whist:v2'));

      await page.reload();
      await page.waitForSelector('.table');
      await wait(page, 2600);
      const after = await table(page, '.hand', '.x');
      check('whist: the same hand comes back', after.cards.join() === before.cards.join(), { before: before.cards, after: after.cards });
      check('whist: and the same scoreboard', after.meta === before.meta && after.score === before.score, { before, after });
      check('whist: no console errors', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
    }

    // --- Hearts: the pass is the most involved action any game records, and
    // it is the one most likely to break a replay if the record is wrong.
    {
      const page = await open(browser, { path: '/hearts' });
      await wait(page, 3200);
      check('hearts: your turn to choose a pass', await until(page, async () => (await table(page, '.hhand', '.hseat--bottom.hseat--active')).mine));

      const dealt = await table(page, '.hhand', '.hseat--bottom.hseat--active');
      const cards = page.locator('.hhand .card--playable');
      for (let i = 0; i < 3; i++) await tapCard(cards.nth(i * 3));
      await page.locator('.haction .btn--play').click();
      // The pass only lands once all four seats have chosen.
      const landed = await until(page, async () => (await table(page, '.hhand', '.x')).cards.join() !== dealt.cards.join(), { tries: 120 });
      check('hearts: the pass lands', landed);
      const before = await table(page, '.hhand', '.x');
      check('hearts: the save settles before reload', await waitForSteady(page, 'whimsy-whist:hearts:v1'));

      await page.reload();
      await page.waitForSelector('.table');
      await wait(page, 3200);
      const after = await table(page, '.hhand', '.x');
      check('hearts: the post-pass hand comes back', after.cards.join() === before.cards.join(), { before: before.cards, after: after.cards });
      check('hearts: still thirteen cards', after.cards.length === 13, after.cards.length);
      check('hearts: no console errors', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
    }

    // (A game chosen at seating, on another game's page, used to be checked here: its save was once filed under the
    // page's game. A table is for one game now (the owner, 2026-10-25), so no game can be chosen at seating.)


    // --- Ending a solo game comes back to a fresh seating, not a new deal (the owner, 2026-10-26), where
    // Watch instead is offered: alone, you may watch the AIs play (the owner, 2026-10-26; the watch probe).
    {
      const p = await open(browser, { view: 'phone', path: '/german-whist' });
      await wait(p, 2500);
      await p.locator('.feltbar__title').click();
      await wait(p, 400);
      await p.getByRole('button', { name: 'End the game' }).click();
      await wait(p, 400);
      await p.locator('.tablesheet__end').click();
      const seating = await until(p, async () => (await p.locator('.seating__ready').count()) > 0, { tries: 40 });
      check('solo: ending a game comes back to seating', seating);
      await wait(p, 1500);
      check('solo: and stays there, undealt', (await p.locator('.seating__ready').count()) > 0 && (await p.locator('.table').count()) === 0);
      check('solo: seating offers Watch instead', (await p.locator('.seating__ghost').count()) === 1);
      await p.context().close();
    }

    // --- Setting up the table throws (CLAUDE.md rule 9). Whatever in this
    // browser's storage it can't build from, the page once sat at "Setting
    // up the table…" on every reload for ever. Here the first id it asks for
    // throws, once: it must give up on what was stored and open a table.
    {
      const ctx = await browser.newContext(VIEWS.phone);
      const p = await ctx.newPage();
      const logged = [];
      p.on('console', (m) => logged.push(m.text()));
      await p.addInitScript(() => {
        const real = crypto.randomUUID.bind(crypto);
        let first = true;
        crypto.randomUUID = () => {
          if (first) {
            first = false;
            throw new Error('a stored table that will not build');
          }
          return real();
        };
      });
      await p.goto(BASE + '/hearts');
      const opened = await until(p, async () => (await p.locator('.seating__ready, .table').count()) > 0, { tries: 40 });
      check('a table that will not set up from storage opens fresh instead', opened, await p.locator('body').innerText());
      check('and says why in the console', logged.some((t) => /would not set up/.test(t)), logged.slice(0, 3));
      await ctx.close();
    }
  },
};
