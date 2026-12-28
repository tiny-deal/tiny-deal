// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven plays through on a phone: nothing turns up until you tap Flip (the AI shows it is ready first), then
 * both rows turn up; you draw and fold from the felt, and the buttons wait out each card's flight; cards lie askew;
 * the middle says how a hand ended; the next hand starts when both are ready again; a row's cards never outrun the
 * deck's count (52 each, every card somewhere: deck, row, or a seat's won and lost stacks); the two packs' backs
 * differ; nothing overflows.
 * From a row's first card, the cards that do not show its best hand are grey, and a card leaves its deck already
 * grey or not. Then the reference match's most crowded step, and rows of 20 and of 52, draw without overflowing, each
 * row with at most five cards that show its hand and every other card grey.
 */
import { open, shot, wait } from '../lib.mjs';

const state = (page) =>
  page.evaluate(() => {
    const count = (sel) => Number(document.querySelector(sel)?.textContent ?? 'NaN');
    const shown = (seat) => document.querySelectorAll(`[data-anchor="row-${seat}"] .oerow__slot .card:not(.card--ghost)`).length;
    const piles = [...document.querySelectorAll('.oepile')].reduce((n, el) => n + Number(/ (\d+) cards/.exec(el.getAttribute('aria-label') ?? '')?.[1] ?? 0), 0);
    const theirs = getComputedStyle(document.querySelector('[data-anchor="deck-1"] .card--back') ?? document.body).getPropertyValue('--card-back');
    const mine = getComputedStyle(document.querySelector('[data-anchor="deck-0"] .card--back') ?? document.body).getPropertyValue('--card-back');
    return {
      buttons: [...document.querySelectorAll('.oeactions button')].map((b) => b.textContent),
      ready: [...document.querySelectorAll('.oeready')].length,
      tilts: [...document.querySelectorAll('.oerow__slot')].map((el) => getComputedStyle(el).rotate),
      rows: [shown(0), shown(1)],
      decks: [count('[data-anchor="deck-0"] .oedeck__count'), count('[data-anchor="deck-1"] .oedeck__count')],
      discards: piles,
      backs: [mine, theirs],
      wide: document.documentElement.scrollWidth > window.innerWidth,
      over: /wins? the game|draw/i.test(document.querySelector('.strip')?.textContent ?? ''),
      // Landed cards only: every one either shows its row's hand or is grey, never both.
      marks: [0, 1].map((seat) => {
        const slots = [...document.querySelectorAll(`[data-anchor="row-${seat}"] .oerow__slot`)].filter((el) => !el.querySelector('.card--ghost'));
        const grey = (el) => getComputedStyle(el.querySelector('.card')).filter !== 'none';
        return { n: slots.length, best: slots.filter((el) => el.classList.contains('oerow__slot--best')).length, wrong: slots.filter((el) => el.classList.contains('oerow__slot--best') === grey(el)).length };
      }),
      flights: [...document.querySelectorAll('.flight')].map((f) => ({ grey: f.classList.contains('oe-grey'), filtered: getComputedStyle(f.querySelector('.card') ?? f).filter !== 'none' })),
    };
  });

export default {
  name: 'oceans',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/oceans-eleven?seed=11' });
    await wait(page, 2200);
    let s = await state(page);
    check('nothing is turned up before you are ready: Flip is on the felt, and the other seat shows it is ready', s.rows[0] + s.rows[1] === 0 && s.buttons.includes('Flip') && s.ready === 1, s);
    await shot(page, 'oe-phone-ready');
    await page.locator('.oeactions button', { hasText: 'Flip' }).click();
    await wait(page, 2200);
    s = await state(page);
    check('both rows open with a card', s.rows[0] >= 1 && s.rows[1] >= 1, s.rows);
    check('each card lies a little askew', s.tilts.some((t) => t !== 'none' && t !== '0deg'), s.tilts);
    check('the two packs have backs of different colours', s.backs[0] !== s.backs[1], s.backs);
    check('every card is somewhere: deck, row or stacks', s.decks[0] + s.decks[1] + s.rows[0] + s.rows[1] + s.discards === 104, s);
    await shot(page, 'oe-phone-open');

    let dealt = false;
    let conceded = false;
    let hands = 0;
    let note = '';
    let leaks = 0;
    let early = 0;
    let marksWrong = 0;
    let greyRows = 0;
    const flown = [];
    const deadline = Date.now() + 150_000;
    while (Date.now() < deadline && !(dealt && conceded && hands >= 2)) {
      s = await state(page);
      if (s.wide) leaks++;
      if (s.flights.length === 0 && s.buttons.length > 0) {
        marksWrong += s.marks.reduce((n, m) => n + m.wrong + (m.n > 0 && m.best === 0 ? 1 : 0), 0);
        greyRows += s.marks.filter((m) => m.n > m.best && m.n <= 5).length;
      }
      if (s.buttons.includes('Draw') && (!dealt || s.rows[0] < 3)) {
        if (!dealt) await shot(page, 'oe-phone-choice');
        await page.locator('.oeactions button', { hasText: 'Draw' }).click();
        await wait(page, 120);
        const mid = await state(page);
        if (mid.buttons.length > 0) early++;
        flown.push(...mid.flights);
        dealt = true;
      } else if (s.buttons.includes('Fold')) {
        await page.locator('.oeactions button', { hasText: 'Fold' }).click();
        if (!conceded) {
          await wait(page, 1200);
          note = await page.evaluate(() => document.querySelector('.oenote')?.textContent ?? '');
          await shot(page, 'oe-phone-folded');
        }
        conceded = true;
      } else if (s.buttons.includes('Flip')) {
        if (s.rows[0] > 0 && s.rows[1] > 0) hands++;
        await page.locator('.oeactions button', { hasText: 'Flip' }).click();
      }
      await wait(page, 300);
    }
    check('you dealt a card and conceded a hand, from the felt', dealt && conceded, { dealt, conceded });
    check('the middle of the felt says you folded, and not who won the hand (the strip shows that)', /You fold/.test(note) && !/wins? the hand/.test(note), note);
    check('hands go on: the next hand started from the felt, with Flip', hands >= 1, hands);
    check('Draw and Fold wait out the card’s flight', early === 0, early);
    check('every landed card shows its row’s hand or is grey, and every row shows a hand', marksWrong === 0, marksWrong);
    check('grey from the first cards, not only past five', greyRows > 0, greyRows);
    check('a card leaves its deck already grey or not, and a grey flight is drawn grey', flown.length > 0 && flown.every((f) => f.grey === f.filtered), flown);
    await wait(page, 2500);
    s = await state(page);
    check('every card is still somewhere, hands later, on its seat’s stacks', s.decks[0] + s.decks[1] + s.rows[0] + s.rows[1] + s.discards === 104, s);
    check('the page never scrolled sideways', leaks === 0, leaks);
    await shot(page, 'oe-phone-later');
    await page.close();

    // Every seat's name is whole on the felt, on every surface (the owner, 2026-12-21: Joey's name was cut off the top).
    for (const surface of ['baize', 'navy', 'charcoal', 'casino', 'walnut']) {
      const p = await open(browser, { view: 'phone', path: '/oceans-eleven?seed=11', prefs: { look: { surface } } });
      await wait(p, 1200);
      const n = await p.evaluate(() => {
        const felt = document.querySelector('.oetable').getBoundingClientRect();
        const band = document.querySelector('.felt__band, .gamebar, header')?.getBoundingClientRect();
        return [...document.querySelectorAll('.oetable .kit-name')].map((el) => {
          const b = el.getBoundingClientRect();
          return { top: Math.round(b.top), bottom: Math.round(b.bottom), felt: [Math.round(felt.top), Math.round(felt.bottom)], band: band ? Math.round(band.bottom) : null };
        });
      });
      check(`${surface}: both names sit whole inside the table`, n.length === 2 && n.every((x) => x.top >= x.felt[0] - 1 && x.bottom <= x.felt[1] + 1), n);
      await p.context().close();
    }

    // Your own pack is the one you chose in the Look; the other is the same back in another ink.
    for (const look of [{ ink: 'red', back: 'diamond' }, { ink: 'blue', back: 'rosette', surface: 'casino' }, { ink: 'green', back: 'framed' }]) {
      const p = await open(browser, { view: 'phone', path: '/oceans-eleven?seed=11', prefs: { look } });
      await wait(p, 1200);
      const b = await p.evaluate(() => {
        const of = (seat) => document.querySelector(`[data-anchor="deck-${seat}"] .card--back`);
        const ink = (el) => getComputedStyle(el).getPropertyValue('--card-back').trim().toLowerCase();
        const art = (el) => getComputedStyle(el, '::before').backgroundImage;
        return { mine: ink(of(0)), theirs: ink(of(1)), same: art(of(0)) === art(of(1)) };
      });
      const want = { red: '#b0242d', blue: '#1f4f9a', green: '#127556' }[look.ink];
      check(`your ${look.ink} ${look.back} pack is yours; the other's is the same back in another ink${look.surface ? ` (on ${look.surface})` : ''}`, b.mine === want && b.theirs !== want && b.same, b);
      await p.context().close();
    }

    for (const view of ['phone', 'laptop']) {
      const crowded = await open(browser, { view, path: '/oceans-eleven?stage=clutter' });
      await wait(crowded, 1500);
      const w = await crowded.evaluate(() => ({ page: document.documentElement.scrollWidth > window.innerWidth, table: document.querySelector('.oetable').scrollWidth > document.querySelector('.oetable').clientWidth + 1 }));
      check(`${view}: the most crowded table fits`, !w.page && !w.table, w);
      await shot(crowded, `oe-${view}-crowded`);
      await crowded.close();
      for (const scene of ['rows-20', 'rows-52']) {
        const long = await open(browser, { view, path: `/oceans-eleven?stage=${scene}` });
        await wait(long, 1500);
        const r = await long.evaluate(() => {
          const rows = [0, 1].map((seat) => {
            const slots = [...document.querySelectorAll(`[data-anchor="row-${seat}"] .oerow__slot`)];
            const box = document.querySelector(`[data-anchor="row-${seat}"]`).getBoundingClientRect();
            const out = slots.filter((el) => {
              const b = el.getBoundingClientRect();
              return b.right > box.right + 12 || b.left < box.left - 12;
            }).length;
            return { n: slots.length, best: slots.filter((el) => el.classList.contains('oerow__slot--best')).length, out };
          });
          return { rows, page: document.documentElement.scrollWidth > window.innerWidth, table: document.querySelector('.oetable').scrollWidth > document.querySelector('.oetable').clientWidth + 1 };
        });
        check(`${view}: ${scene}: fits, every card inside its row, at most five cards show each row’s hand`, !r.page && !r.table && r.rows.every((x) => x.out === 0 && x.best >= 1 && x.best <= 5), r);
        await shot(long, `oe-${view}-${scene}`);
        // A card laid later lies on top of the ones before, in both rows, so a flight never lands and then drops beneath.
        const order = await long.evaluate(() =>
          [0, 1].map((seat) => {
            const slots = [...document.querySelectorAll(`[data-anchor="row-${seat}"] .oerow__slot`)];
            return slots.every((el) => getComputedStyle(el).zIndex === 'auto');
          }),
        );
        check(`${view}: ${scene}: every later card lies on top of the ones before it`, order.every(Boolean), order);
        await long.close();
      }
      // Grey, not lifted: nothing stands out of line; the cards that are not the hand are grey.
      const grey = await open(browser, { view, path: '/oceans-eleven?stage=rows-20' });
      await wait(grey, 1500);
      const g = await grey.evaluate(() => {
        const slots = [...document.querySelectorAll('.oerow__slot')];
        const lifted = slots.filter((el) => parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '0') < -5).length;
        const greyed = slots.filter((el) => !el.classList.contains('oerow__slot--best') && getComputedStyle(el.querySelector('.card')).filter !== 'none').length;
        const best = slots.filter((el) => el.classList.contains('oerow__slot--best')).length;
        return { lifted, greyed, best, n: slots.length };
      });
      check(`${view}: nothing lifted, every card not in a hand grey`, g.lifted === 0 && g.greyed === g.n - g.best, g);
      await shot(grey, `oe-${view}-rows-20-grey`);
      await grey.context().close();
    }
  },
};
