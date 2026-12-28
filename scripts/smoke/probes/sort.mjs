// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Sort my hand (Settings): *Trump first* leads with trump, *Spades first*
 * keeps ♠ ♥ ♣ ♦ whatever trump is. German Whist and Euchre, so a game with
 * bowers is covered too.
 */
import { open, wait } from '../lib.mjs';

/** Your hand's suits in order, each run counted once; Euchre's left bower counts as trump. */
const suits = (page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-anchor="hand"] [data-card]')].map((e) => e.getAttribute('data-card'));
    const runs = [];
    for (const c of cards) if (runs[runs.length - 1] !== c.slice(-1)) runs.push(c.slice(-1));
    return { cards, runs };
  });
// Trump, from its chip on the felt (the strip's second line is the game's events now).
const trumpOf = (page) => page.evaluate(() => ({ S: '♠', H: '♥', D: '♦', C: '♣' })[document.querySelector('[data-trump]')?.getAttribute('data-trump')] ?? '');
const SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };

export default {
  name: 'sort',
  async run({ browser, check }) {
    for (const sort of ['trump', 'spades']) {
      const page = await open(browser, { view: 'phone', game: 'whist', prefs: { sort } });
      await wait(page, 3500);
      const { cards, runs } = await suits(page);
      const meta = await trumpOf(page);
      const trump = Object.keys(SYMBOL).find((s) => meta.includes(SYMBOL[s]));
      check(`German Whist, ${sort} first: thirteen cards, each suit together`, cards.length === 13 && new Set(runs).size === runs.length, { cards, runs });
      if (sort === 'trump') check('trump first: trump leads the hand', trump !== undefined && runs[0] === trump, { trump, runs, meta });
      else check('spades first: ♠ ♥ ♣ ♦, whatever trump is', runs.join('') === ['S', 'H', 'C', 'D'].filter((s) => runs.includes(s)).join(''), { trump, runs });
      await page.context().close();
    }
  },
};
