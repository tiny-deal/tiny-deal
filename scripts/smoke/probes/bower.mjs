// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre in four colours: the left bower keeps its own suit's shape but takes
 * trump's colour, the suit it plays as this hand (the owner, 2026-10-10).
 * Plays a hand until trump is made, then checks that the table says which
 * trump it is (data-bower on the root), that a left bower takes trump's
 * colour while the rest of its suit keeps theirs, and that leaving the table
 * clears it.
 */
import { euchreStep, open, until, wait } from '../lib.mjs';

const LEFT = { S: 'JC', C: 'JS', H: 'JD', D: 'JH' };

/** The computed colour of a card face for `card`, built as CardView builds one (outside the table, so no flight sees it). */
const colours = (page, cards) =>
  page.evaluate((cards) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(box);
    const out = {};
    for (const card of cards) {
      const s = card[1];
      const el = document.createElement('button');
      el.className = `card card--table ${s === 'H' || s === 'D' ? 'card--red' : 'card--black'} card--${s}`;
      el.dataset.card = card;
      box.append(el);
      out[card] = getComputedStyle(el).color;
    }
    box.remove();
    return out;
  }, cards);

export default {
  name: 'bower',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', game: 'euchre', prefs: { look: { colours: 'four' } } });
    const before = await page.evaluate(() => document.documentElement.dataset.bower ?? null);
    check('before trump is made, no bower colour is set', before === null, before);
    let trump = null;
    for (let i = 0; i < 60 && !trump; i++) {
      await euchreStep(page);
      await wait(page, 150);
      trump = await page.evaluate(() => document.documentElement.dataset.bower ?? null);
    }
    check('once trump is made, the table names it for the cards', trump !== null, trump);
    if (trump) {
      const chip = await until(page, () => page.evaluate(() => !!document.querySelector('.trumpchip')));
      const chipSuit = chip ? await page.evaluate(() => document.querySelector('.trumpchip')?.dataset.trump ?? null) : null;
      check('it is the trump the chip shows', chipSuit === null || chipSuit === trump, { trump, chipSuit });
      const left = LEFT[trump];
      const mate = `Q${left[1]}`;
      const c = await colours(page, [left, mate, `Q${trump}`]);
      check(`the left bower (${left}) wears trump's colour`, c[left] === c[`Q${trump}`], c);
      check(`the rest of its suit (${mate}) keeps its own colour`, c[mate] !== c[left], c);
    }
    await page.goto(page.url().replace(/\/euchre.*$/, '/'));
    await wait(page, 400);
    const after = await page.evaluate(() => document.documentElement.dataset.bower ?? null);
    check('leaving the table clears it', after === null, after);
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
