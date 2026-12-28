// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Premoves: off your turn a tap queues a card, which is marked and announced,
 * cancels on a second tap, and plays itself when your turn comes round. With
 * confirm-plays on, the button offers a premove instead of a play.
 */
import { euchreMyTurn, euchreStep, open, until, wait, whistMyTurn, tapCard } from '../lib.mjs';

/** Wait until `card` has left the hand, meaning the premove fired. */
async function played(page, sel, card, tries = 60) {
  for (let i = 0; i < tries; i++) {
    if ((await page.locator(`${sel} [data-card="${card}"]`).count()) === 0) return true;
    await wait(page, 150);
  }
  return false;
}

export default {
  name: 'premove',
  async run({ browser, check }) {
    // --- German Whist, taps only. Slow speed so the AI's turn is a wide
    // enough window to queue, inspect and cancel inside it.
    const w = await open(browser, { view: 'laptop', game: 'whist', prefs: { speed: 'slow' } });
    if (check('whist: reached your lead', await until(w, () => whistMyTurn(w), { tries: 80 }))) {
      // First AI turn: queue a card and let it play itself.
      await tapCard(w.locator('.hand .card--playable').first());
      check('whist: the turn passed to the AI', await until(w, async () => !(await whistMyTurn(w))));
      const cards = w.locator('.hand .card--playable');
      const queued = await cards.nth(2).getAttribute('data-card');
      await tapCard(cards.nth(2));
      await wait(w, 120);
      check('whist: the queued card is marked', (await w.locator(`.hand .card--premove[data-card="${queued}"]`).count()) === 1);
      const said = await w.locator('.status').innerText();
      check('whist: the strip says what is queued', /Premove/.test(said), said);
      check('whist: the premove plays itself', await played(w, '.hand', queued, 80));

      // Next AI turn: queue another and cancel it instead.
      if (check('whist: reached another AI turn', await until(w, async () => !(await whistMyTurn(w)) && (await w.locator('.hand .card--playable').count()) > 1, { tries: 80 }))) {
        const again = w.locator('.hand .card--playable');
        const spare = await again.first().getAttribute('data-card');
        await tapCard(again.first());
        await wait(w, 120);
        check('whist: the second card queues', (await w.locator(`.hand .card--premove[data-card="${spare}"]`).count()) === 1);
        const card = w.locator(`.hand [data-card="${spare}"]`);
        if (check('whist: the queued card is still tappable', !(await card.isDisabled()))) {
          await tapCard(card);
          await wait(w, 120);
          check('whist: tapping it again cancels', (await w.locator('.hand .card--premove').count()) === 0);
        }
      }
    }
    await w.context().close();

    // --- German Whist with confirm-plays on: the button changes its offer.
    const c = await open(browser, { view: 'laptop', game: 'whist', prefs: { confirmPlays: 'always', speed: 'slow' } });
    if (check('whist/confirm: reached your lead', await until(c, () => whistMyTurn(c), { tries: 80 }))) {
      // A second tap on the lifted card puts it back; only the button plays.
      // (Found at a real card night: a double tap played a card on a phone.)
      const first = c.locator('.hand .card--playable').first();
      await tapCard(first);
      await tapCard(first);
      await wait(c, 300);
      check('whist/confirm: a second tap lowers the card, it does not play it', (await whistMyTurn(c)) && (await c.locator('.hand .card--selected').count()) === 0);
      await tapCard(c.locator('.hand .card--playable').first());
      await c.locator('.status .btn--play').click();
      check('whist/confirm: the turn passed to the AI', await until(c, async () => !(await whistMyTurn(c))));
      const queued2 = await c.locator('.hand .card--playable').nth(2).getAttribute('data-card');
      await tapCard(c.locator('.hand .card--playable').nth(2));
      await wait(c, 120);
      const label = await c.locator('.status .btn--play').innerText();
      check('whist/confirm: off-turn the button offers a premove', /^Premove/.test(label), label);
      await c.locator('.status .btn--play').click();
      check('whist/confirm: the confirmed premove plays itself', await played(c, '.hand', queued2, 80));
    }
    await c.context().close();

    // --- Euchre. A queued card can stop being legal (the next lead is a suit
    // you hold), and then it is dropped, not played; so the probe queues again
    // until one fires, and checks any it dropped on the way.
    const e = await open(browser, { view: 'laptop', game: 'euchre' });
    let fired = false;
    for (let attempt = 0; attempt < 5 && !fired; attempt++) {
      let queued3 = null;
      for (let i = 0; i < 80 && queued3 === null; i++) {
        if (await euchreMyTurn(e)) {
          const before = await e.locator('.estatus').innerText().catch(() => '');
          if (!/Discard/i.test(before) && (await e.locator('.ehand .card--playable').count())) {
            await tapCard(e.locator('.ehand .card--playable').first());
            await wait(e, 120);
            const rest = e.locator('.ehand .card--playable');
            if ((await rest.count()) && !(await euchreMyTurn(e))) {
              queued3 = await rest.first().getAttribute('data-card');
              await tapCard(rest.first());
              await wait(e, 120);
            }
            continue;
          }
        }
        await euchreStep(e);
        await wait(e, 160);
      }
      if (!check('euchre: a card could be queued off-turn', queued3 !== null)) break;
      if (attempt === 0) check('euchre: the queued card is marked', (await e.locator(`.ehand .card--premove[data-card="${queued3}"]`).count()) === 1);
      let outcome = null;
      for (let t = 0; t < 80 && outcome === null; t++) {
        if ((await e.locator(`.ehand [data-card="${queued3}"]`).count()) === 0) outcome = 'played';
        else if ((await euchreMyTurn(e)) && (await e.locator('.ehand .card--premove').count()) === 0) outcome = 'dropped';
        else await wait(e, 150);
      }
      if (outcome === 'dropped') {
        const card = e.locator(`.ehand [data-card="${queued3}"]`);
        check('euchre: a premove that is no longer legal is dropped, not played', (await card.count()) === 1 && !(await card.evaluate((c) => c.classList.contains('card--playable'))));
      }
      fired = outcome === 'played';
      if (outcome === null) break;
    }
    check('euchre: the premove plays itself', fired);
    await e.context().close();
  },
};
