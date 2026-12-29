// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The look (docs/plans/06-the-look.md): every table wears the design's
 * material and type. Instrument Sans and the drawn suits load from this site
 * and nowhere else; the felt is the surface's colour and a back is its ink;
 * the accent fills only a primary action; and in every hand, each card's
 * index stays uncovered by the card on top of it (the 13-card fan once hid
 * the 10's second digit); and everything drawn on the table is wholly on it. On the wood tables the table's writing is
 * handwritten notes on paper, and nowhere else is that hand fetched.
 */
import { BASE, GAMES, VIEWS, offFelt, open, shot, wait } from '../lib.mjs';

const SURFACE = 'rgb(36, 90, 60)';
const INK = 'rgb(31, 79, 154)';
const ACCENT = 'rgb(216, 179, 94)';

export default {
  name: 'look',
  async run({ browser, check }) {
    for (const game of Object.keys(GAMES)) {
      const page = await open(browser, { view: 'phone', game });
      await wait(page, 1800);
      // Ocean's Eleven turns nothing up until you tap Flip, and your cards are
      // a row on the felt, not a held hand; the other deck is the other ink.
      if (game === 'oceans') {
        await page.locator('.oeactions button', { hasText: 'Flip' }).click();
        await wait(page, 2400);
      }
      const handSel = game === 'oceans' ? '[data-anchor="row-0"]' : '[data-anchor="hand"]';
      const s = await page.evaluate(async (handSel) => {
        await document.fonts.ready;
        const faces = [...document.fonts];
        const loaded = (family) => faces.some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded');
        const back = [...document.querySelectorAll('.card--back')].find((b) => !b.closest('.oe-theirs'));
        const hand = [...document.querySelectorAll(`${handSel} .card:not(.card--back):not(.card--ghost)`)].filter((c) => c.querySelector('.card__rank'));
        // A fan is on an arc, so boxes overlap more than cards do: ask what is
        // actually on top at the index, a little inside each glyph's edges.
        const covered = [];
        for (const c of hand) {
          const points = [];
          for (const el of [c.querySelector('.card__rank'), c.querySelector('.card__suit')]) {
            const r = el.getBoundingClientRect();
            const x0 = r.left + r.width * 0.2, x1 = r.left + r.width * 0.8, y = r.top + r.height / 2;
            points.push([x0, y], [x1, y]);
          }
          if (points.some(([x, y]) => !c.contains(document.elementFromPoint(x, y)))) covered.push(c.dataset.card);
        }
        // Every option in a bid looks the same (the accent only commits): a bid's primary is not the accent.
        const primary = [...document.querySelectorAll('.btn--primary:not(:disabled)')].find((b) => b.offsetParent && !b.matches('.bid .btn--primary'));
        return {
          instrument: loaded('Instrument Sans Variable'),
          suits: loaded('Whimsy Suits'),
          suitFont: getComputedStyle(document.querySelector('.card__suit') ?? document.body).fontFamily,
          hosts: [...new Set(performance.getEntriesByType('resource').map((r) => new URL(r.name).origin))],
          felt: getComputedStyle(document.querySelector('.felt')).backgroundColor,
          ink: back ? getComputedStyle(back, '::before').backgroundColor : null,
          primary: primary ? getComputedStyle(primary).backgroundColor : null,
          handSize: hand.length,
          covered,
        };
      }, handSel);
      const own = new URL(BASE).origin;
      check(`${game}: Instrument Sans is loaded`, s.instrument, s);
      check(`${game}: the drawn suits are loaded and first for suits`, s.suits && /^"?Whimsy Suits/.test(s.suitFont), s.suitFont);
      check(`${game}: nothing is fetched from another host`, s.hosts.every((h) => h === own), s.hosts);
      check(`${game}: the felt is green baize`, s.felt === SURFACE, s.felt);
      check(`${game}: a back is its ink`, s.ink === null || s.ink === INK, s.ink);
      check(`${game}: a primary action wears the accent`, s.primary === null || s.primary === ACCENT, s.primary);
      check(`${game}: a hand is showing`, s.handSize > 0, s.handSize);
      check(`${game}: no card's index is covered in the hand`, s.covered.length === 0, s.covered);
      const off = await offFelt(page);
      check(`${game}: everything on the table is wholly on the felt, on a phone`, off.length === 0, off);
      await shot(page, `look-${game}`);
      await page.setViewportSize({ width: 1366, height: 768 });
      await wait(page, 700);
      const wide = await offFelt(page);
      check(`${game}: and on a laptop`, wide.length === 0, wide);
      await page.context().close();
    }

    // --- On the wood, the table's writing is handwritten notes on paper
    // (docs/design.md → Surfaces); everywhere else the hand is never fetched.
    const NOTES = '.feltbar__title, .kit-name__text, .kit .status__text:not(:empty)';
    for (const surface of ['baize', 'walnut']) {
      const page = await open(browser, { view: 'phone', game: 'euchre', prefs: { look: { surface } } });
      await wait(page, 2400);
      const n = await page.evaluate(async (sel) => {
        await document.fonts.ready;
        const hand = [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'Patrick Hand' && f.status === 'loaded');
        const notes = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent);
        return {
          hand,
          fetched: performance.getEntriesByType('resource').some((r) => /patrick-hand/.test(r.name)),
          notes: notes.map((e) => ({
            text: e.textContent,
            font: getComputedStyle(e).fontFamily,
            paper: getComputedStyle(e, '::before').backgroundColor,
            ink: getComputedStyle(e).color,
          })),
        };
      }, NOTES);
      const hands = n.notes.filter((x) => /Patrick Hand/.test(x.font));
      if (surface === 'baize') {
        check('baize: the table is written in Instrument Sans, not on notes', hands.length === 0, n.notes.slice(0, 3));
        check('baize: the hand is never fetched', !n.fetched, n);
      } else {
        check(`${surface}: the title, names and status are all notes in the hand`, n.notes.length >= 5 && hands.length === n.notes.length, n.notes);
        check(`${surface}: the hand is loaded, from this site`, n.hand && n.fetched, n);
        check(`${surface}: every note is ink on paper`, n.notes.every((x) => /^rgb\((246, 240, 226|245, 239, 223)\)$/.test(x.paper) && /^rgb\((42, 38, 34|95, 87, 77|40, 40, 35|87, 86, 78)\)$/.test(x.ink)), n.notes);
        await shot(page, `look-notes-${surface}`);
      }
      // Ending alone asks for a second tap in the door's sheet (the owner, 2026-10-26: no separate box). The armed
      // button writes in the page's ink, never the felt's: on oak that is dark, and once read dark on dark.
      await page.locator('.feltbar__title--button').click();
      await page.getByRole('button', { name: 'End the game' }).click();
      await page.waitForSelector('.tablesheet__end--arm');
      const legible = await page.evaluate(() => {
        const lum = (c) => {
          const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => {
            const x = Number(v) / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const btn = document.querySelector('.tablesheet__end--arm');
        // The colour behind it: the nearest box that paints one.
        let el = btn;
        let bgc = 'rgb(0, 0, 0)';
        while (el) {
          const c = getComputedStyle(el).backgroundColor;
          // An opaque colour: a see-through one (a hover's tint) is not what the words sit on.
          if (c && c.startsWith('rgb(')) {
            bgc = c;
            break;
          }
          el = el.parentElement;
        }
        const bg = lum(bgc);
        const fg = lum(getComputedStyle(btn).color);
        return [Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 10) / 10, bgc, getComputedStyle(btn).color];
      });
      check(`${surface}: End the game's second tap is legible (4.5:1 or better)`, legible[0] >= 4.5, legible);
      await page.context().close();
    }

    // --- Four colours reach the trump chip: diamonds blue, clubs green, like the cards.
    {
      const page = await open(browser, { view: 'phone', game: 'whist', prefs: { look: { colours: 'four' } } });
      await page.waitForSelector('.trumpchip');
      const chip = await page.evaluate(() => {
        const s = document.querySelector('.trumpchip__suit');
        const suit = document.querySelector('.trumpchip')?.dataset.trump;
        const card = document.querySelector(`.card--${suit} .card__rank`) ?? document.querySelector(`.card--${suit}`);
        return { suit, chip: s ? getComputedStyle(s).color : null, card: card ? getComputedStyle(card).color : null };
      });
      check('four colours: the trump chip’s suit is the cards’ colour for it', chip.chip !== null && chip.chip === chip.card, chip);
      await page.context().close();
    }

    // --- And Euchre's calls: the suit buttons, and Order it up's suit, are the cards' colours in four colours too
    // (the owner, 2026-10-16). Built on the felt as the bid row builds them, so the probe needn't wait for round two.
    {
      const page = await open(browser, { view: 'phone', game: 'euchre', prefs: { look: { colours: 'four' } } });
      await page.waitForSelector('.felt');
      const calls = await page.evaluate(() => {
        const row = document.createElement('div');
        row.className = 'bid';
        row.innerHTML = ['S', 'H', 'D', 'C'].map((s) => `<button class="btn btn--suit btn--suit-${s}">x</button><span class="bid__suit bid__suit--${s}">x</span>`).join('');
        document.querySelector('.felt').append(row);
        const out = ['S', 'H', 'D', 'C'].map((suit) => {
          const c = document.createElement('div');
          c.className = `card card--${suit} ${suit === 'H' || suit === 'D' ? 'card--red' : 'card--black'}`;
          row.append(c);
          return { suit, button: getComputedStyle(row.querySelector(`.btn--suit-${suit}`)).color, inline: getComputedStyle(row.querySelector(`.bid__suit--${suit}`)).color, card: getComputedStyle(c).color };
        });
        row.remove();
        return out;
      });
      check('four colours: every suit to call is its cards’ colour', calls.every((x) => x.button === x.card), calls);
      check('four colours: Order it up’s ♦ and ♣ are blue and green', calls[2].inline === calls[2].card && calls[3].inline === calls[3].card, calls);
      await page.context().close();
    }

    // --- And the seating screen's seats are notes too, on the wood.
    {
      const ctx = await browser.newContext(VIEWS.phone);
      const page = await ctx.newPage();
      await page.addInitScript(() => localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ look: { surface: 'walnut' } })));
      await page.goto(BASE + '/euchre');
      await page.waitForSelector('.seating__table .seat-s');
      const seats = await page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.querySelectorAll('.seat-s')].map((e) => ({
          font: getComputedStyle(e.querySelector('.seat-s__name') ?? e).fontFamily,
          paper: getComputedStyle(e, '::before').backgroundColor,
        }));
      });
      check('walnut: every seat at seating is a note in the hand', seats.length === 4 && seats.every((x) => /Patrick Hand/.test(x.font) && /^rgb\((246, 240, 226|245, 239, 223)\)$/.test(x.paper)), seats);
      await shot(page, 'look-notes-seating');
      await ctx.close();
    }
    // Every back in Look's chooser is drawn as itself whatever back the table wears: with Framed on, its two-layer
    // sizing once shrank the other swatches to its emblem's size (the owner, 2026-12-20).
    {
      const ctx = await browser.newContext(VIEWS.phone);
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ look: { back: 'framed' } }));
        localStorage.setItem('whimsy-whist:disclosed:v4', '1');
      });
      await page.goto(BASE + '/hearts?stage=replay#6');
      await page.waitForSelector('.table');
      const sizes = await page.evaluate(() =>
        ['rosette', 'lattice', 'diamond', 'solid'].map((b) => {
          const el = document.createElement('span');
          el.className = `card card--back card--mini back--${b}`;
          document.body.append(el);
          const size = getComputedStyle(el, '::before').backgroundSize;
          el.remove();
          return [b, size];
        }),
      );
      check('framed on: the other backs\' swatches keep their own full-size art', sizes.every(([, s]) => s.split(', ').every((l) => l === '100% 100%')), sizes);
      await ctx.close();
    }
  },
};
