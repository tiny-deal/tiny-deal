// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The choices (docs/plans/14-choices.md): the look is yours alone, and every
 * combination must hold. Each of the seven surfaces opens a Euchre table in a
 * different back, ink, face and colouring, and checks what the stylesheets
 * were asked for: the surface's tokens, its texture, what is printed on it,
 * the back's pattern, the face's second corner, and four-colour suits. Then
 * your gear's sheet changes the look live.
 */
import { open, shot, wait, settingsTab } from '../lib.mjs';

const LOOKS = [
  { surface: 'baize', back: 'rosette', ink: 'blue', face: 'jumbo', colours: 'two', colour: '#245a3c', texture: '/assets/felt', printed: 'rule' },
  { surface: 'navy', back: 'lattice', ink: 'red', face: 'jumbo', colours: 'two', colour: '#1c2d4a', texture: '/assets/felt', printed: 'rule' },
  // Round 7: charcoal is the black vinyl folding table (a fine pressed grain drawn in SVG), printed with nothing.
  { surface: 'charcoal', back: 'diamond', ink: 'black', face: 'jumbo', colours: 'four', colour: '#18191a', texture: 'data:image/svg+xml', printed: 'none' },
  { surface: 'casino', back: 'framed', ink: 'blue', face: 'classic', colours: 'two', colour: '#7a1a22', texture: '/assets/felt', printed: 'frame' },
  { surface: 'walnut', back: 'solid', ink: 'red', face: 'classic', colours: 'four', colour: '#583722', texture: 'data:image/svg+xml', printed: 'none' },
];
const INK = { blue: 'rgb(31, 79, 154)', red: 'rgb(176, 36, 45)', black: 'rgb(28, 27, 26)' };

export default {
  name: 'choices',
  async run({ browser, check }) {
    const bands = [];
    for (const want of LOOKS) {
      const { colour, texture, printed, ...look } = want;
      const p = await open(browser, { view: 'phone', game: 'euchre', prefs: { look } });
      await p.waitForSelector('.card:not(.card--back) .card__corner--br', { state: 'attached' });
      await wait(p, 2500); // the deal, landed
      const got = await p.evaluate(() => {
        const html = document.documentElement;
        const felt = document.querySelector('.felt');
        const back = document.querySelector('.card--back');
        const before = back && getComputedStyle(back, '::before');
        const after = back && getComputedStyle(back, '::after');
        const face = document.querySelector('[data-anchor="hand"] .card:not(.card--back):not(.card--ghost)');
        const br = face?.querySelector('.card__corner--br');
        const diamond = document.querySelector('.card--D:not(.card--ghost)');
        const club = document.querySelector('.card--C:not(.card--ghost)');
        return {
          surface: html.style.getPropertyValue('--surface').trim(),
          feltBg: getComputedStyle(felt).backgroundImage,
          rule: getComputedStyle(felt, '::before').display,
          frame: getComputedStyle(document.querySelector('.felt__frame')).display,
          backBg: before?.backgroundImage ?? '',
          backInk: before?.backgroundColor ?? '',
          // No medallion: the backs' ::after has no content at all now (2026-12-20), which still reads as display 'inline'.
          medallion: after ? (after.content === 'none' || after.content === 'normal' ? 'none' : after.display) : '',
          secondCorner: br ? getComputedStyle(br).display : null,
          diamond: diamond ? getComputedStyle(diamond).color : null,
          club: club ? getComputedStyle(club).color : null,
        };
      });
      const where = want.surface;
      check(`${where}: the surface's colour is on the page`, got.surface === colour, got.surface);
      check(`${where}: its texture is under the table`, got.feltBg.includes(texture), got.feltBg.slice(0, 120));
      // Only casino red has a frame; the club felts have the rule alone, corners and all.
      check(`${where}: printed on it: ${printed}`, printed === 'rule' ? got.rule !== 'none' && got.frame === 'none' : printed === 'frame' ? got.rule === 'none' && got.frame === 'block' : got.rule === 'none' && got.frame === 'none', got);
      // Small SVGs are inlined as data URIs, so each pattern is known by a piece of its drawing.
      // Each back is known by an id in its drawing, and none has a medallion.
      const pattern = { rosette: "id='petal'", lattice: 'repeating-linear-gradient', diamond: "id='large'", framed: "id='club'", solid: 'none' }[look.back];
      check(`${where}: backs are ${look.back}, in ${look.ink}`, got.backBg.includes(pattern) && got.backInk === INK[look.ink] && got.medallion === 'none', got);
      check(`${where}: the ${look.face} face`, (got.secondCorner === 'flex') === (look.face === 'classic'), got.secondCorner);
      if (got.diamond || got.club)
        check(`${where}: ${look.colours}-colour suits`, look.colours === 'four' ? (got.diamond ?? 'rgb(29, 95, 180)') === 'rgb(29, 95, 180)' && (got.club ?? 'rgb(31, 122, 58)') === 'rgb(31, 122, 58)' : got.diamond !== 'rgb(29, 95, 180)', got);
      // The doors sit in one place on every surface.
      const band = await p.evaluate(() => {
        const felt = document.querySelector('.felt').getBoundingClientRect();
        const name = document.querySelector('.feltbar__name').getBoundingClientRect();
        const gear = document.querySelector('.feltbar__gear').getBoundingClientRect();
        // The name's middle, not its top: on the wood it is a note turned a degree
        // or two, which moves its box's top edge but not where it sits.
        return { nameRight: Math.round(felt.right - name.right), nameLeft: Math.round(name.left - felt.left), nameTop: Math.round(name.top - felt.top), nameMid: Math.round((name.top + name.bottom) / 2 - felt.top), gearRight: Math.round(felt.right - gear.right), gearTop: Math.round(gear.top - felt.top) };
      });
      bands.push(band);
      // The doors are 44px targets flush in the band: on the felt, whole.
      check(`${where}: the game's name and the gear sit whole in the band`, band.nameLeft >= 0 && band.nameTop >= 0 && band.gearRight >= 0 && band.gearTop >= 0, band);
      await shot(p, `choices-${where}`);
      check(`${where}: no console errors`, p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    }

    const place = ({ nameLeft, nameMid, gearRight, gearTop }) => JSON.stringify({ nameLeft, nameMid, gearRight, gearTop });
    // The wood's note is turned a degree or two, which can move its box a pixel or two: within 3px is the same place.
    // The name sits right, by the gear (the split band), so its right edge is where it is.
    const near = (a, b) => ['nameRight', 'nameMid', 'gearRight', 'gearTop'].every((k) => Math.abs(a[k] - b[k]) <= 3);
    check('the doors are in the same place on every surface', bands.every((b) => place(b) === place(bands[0]) || near(b, bands[0])), bands);

    // --- Your gear's sheet changes the look, live, and it is remembered.
    const p = await open(browser, { view: 'phone', game: 'euchre' });
    await p.locator('.feltbar__gear').click();
    await settingsTab(p, 'Look');
    await p.getByRole('radio', { name: 'Kitchen table' }).click();
    await p.getByRole('radio', { name: 'Diamond' }).click();
    await p.getByRole('radio', { name: 'Four-colour' }).click();
    await shot(p, 'choices-sheet');
    const live = await p.evaluate(() => ({ surface: document.documentElement.dataset.surface, back: document.documentElement.dataset.back, colours: document.documentElement.dataset.colours }));
    check('the sheet changes the table live', live.surface === 'walnut' && live.back === 'diamond' && live.colours === 'four', live);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('whimsy-whist:prefs:v1')).look);
    check('and it is remembered', saved?.surface === 'walnut' && saved?.back === 'diamond' && saved?.colours === 'four', saved);
    check('sheet: no console errors', p.errors.length === 0, p.errors.slice(0, 3));
    await p.context().close();
  },
};
