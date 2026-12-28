// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the table says can be read, and what it offers can be tapped: in every game (games.mjs), at steps all through its
 * reference match, on a phone, a short phone and a laptop, and on every surface (each writes its names its own way).
 * A game with no reference match yet is played instead. It knows no game: it goes by the kit's pieces, so a new game
 * is held to it from its first day. At rest, with nothing in flight:
 *
 * - **Whole:** no name, chip, tally, label, button's words or score is cut off by its box or runs off the screen.
 *   With the longest names a room allows, a name may end in an ellipsis and nothing else may.
 * - **Clear:** nothing lies on any of those, and no card or other label lies under a name, a label or a button (a
 *   chip may lie on a card: a pile's tally does). A name crossed by the fan behind it is as hard to read as one under it.
 * - **In reach:** every button that is on, and every card you may play, has room for a finger on a part nothing covers.
 *
 * WHOLE=hearts,euchre runs only those games.
 */
import { GAMES, referenceSteps } from '../games.mjs';
import { anyMove, BASE, quickContext, shot, touchable, VIEWS, wait } from '../lib.mjs';

const PHONE = { ...VIEWS.phone, deviceScaleFactor: 1 };
const SHORT = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const SURFACES = ['navy', 'charcoal', 'casino', 'walnut'];

/** [what to call it, the view, its look, longest names, how many steps at most]. */
const LOOKS = [
  ['phone', PHONE, null, false, 32],
  ['short phone', SHORT, null, false, 32],
  ['laptop', VIEWS.laptop, null, false, 32],
  ['short phone, longest names', SHORT, null, true, 12],
  ['laptop, longest names', VIEWS.laptop, null, true, 12],
  ...SURFACES.map((surface) => [`phone, ${surface}`, PHONE, { surface }, false, 12]),
];

/** Room round the tap, in px each way: a finger lands within this, and a fan's narrowest sliver has it. */
const ROOM = 6;

/** Everything wrong with the table as it stands, as `what: text` lines. Runs in the page; `touchable` is lib.mjs's. */
function audit({ long, ROOM }) {
  const bad = [];
  const table = document.querySelector('.stage .table');
  if (!table) return ['no table'];
  const showing = (e) => {
    for (let x = e; x && x !== document.body; x = x.parentElement) if (Number(getComputedStyle(x).opacity) < 0.1) return false;
    return e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.flight');
  };
  const name = (e) => {
    const kind = e.matches('.kit-name__text') ? 'name' : e.matches('button') ? 'button' : (e.className.split(' ').find(Boolean) ?? e.tagName);
    return `${kind} "${(e.matches('.kit-name__text') ? [...e.querySelectorAll('.kit-name__label:not(.kit-name__label--off)')].map((x) => x.textContent).join('') || e.textContent : e.textContent).trim().replace(/\s+/g, ' ')}"`;
  };

  // --- In reach, as the page takes taps.
  for (const b of table.querySelectorAll('button:not(:disabled), [data-anchor="hand"] .card--playable')) {
    if (!showing(b)) continue;
    const t = window.__touchable(b);
    if (!t.at || t.room < ROOM) bad.push(`out of reach: ${b.dataset.card ?? name(b)} (${t.at ? `${t.room.toFixed(1)}px of room` : 'none of it shows'}; over it ${t.covers.slice(0, 3).join(', ')})`);
  }

  // --- Whole and clear, as it is painted: pointer-events hides much of the felt's writing from a hit test.
  const css = document.createElement('style');
  css.textContent = '* { pointer-events: auto !important; }';
  document.head.append(css);
  const LEAD = '.kit-name__text, .kit-phase__main, .kit-phase__note, .status__text, button:not(.card, .kit-name__text)';
  const CHIPS = '.chip, .tally, .trumpchip, .kit-puck';
  const SCORES = '.strip__name, .strip__total, .strip__target:not(.strip__target--mirror)';
  const SOLID = `.card, .kit-pack__card, .kit-pack__side, .kit-pile__card, ${LEAD}, ${CHIPS}`;
  const pieces = [...table.querySelectorAll(`${LEAD}, ${CHIPS}`), ...document.querySelectorAll(SCORES)].filter((e) => showing(e) && e.textContent.trim());
  for (const e of pieces) {
    // The words themselves, not the box they are given: a name's box is wider than the name.
    const words = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    const cut = new Set();
    const met = new Set();
    for (let n = words.nextNode(); n; n = words.nextNode()) {
      if (!n.data.trim() || !showing(n.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        // A line box is taller than its letters: the middle of it is what must show.
        const top = r.top + r.height * 0.2;
        const bottom = r.bottom - r.height * 0.2;
        // The longest names may end in an ellipsis: then what shows ends at the box that cuts them.
        const mayEnd = long && e.matches('.kit-name__text, .kit-name__text *, .strip__name');
        let [left, right] = [r.left, r.right];
        let ellipsis = false;
        for (let x = n.parentElement; x && x !== document.body; x = x.parentElement) {
          const cs = getComputedStyle(x);
          if (cs.display === 'inline' || (cs.overflowX === 'visible' && cs.overflowY === 'visible')) continue;
          ellipsis ||= cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
          const b = x.getBoundingClientRect();
          if (r.left < b.left - 1 || r.right > b.right + 1 || top < b.top - 1 || bottom > b.bottom + 1) {
            if (!(mayEnd && ellipsis)) cut.add(x.className || x.tagName);
            else [left, right] = [Math.max(left, b.left), Math.min(right, b.right)];
          }
        }
        if (left < -0.5 || right > innerWidth + 0.5 || top < 0 || bottom > innerHeight) cut.add('the screen');
        if (e.matches(SCORES)) continue;
        for (const fx of [0.08, 0.5, 0.92])
          for (const y of [top, (top + bottom) / 2, bottom]) {
            const x = r.left + r.width * fx;
            // Past an ellipsis there are no letters to cover.
            const box = e.getBoundingClientRect();
            if (x < box.left || x > box.right) continue;
            const stack = document.elementsFromPoint(x, y).filter((o) => !o.closest('.flight'));
            const at = stack.findIndex((o) => e.contains(o));
            stack.forEach((o, i) => {
              const s = o.closest(SOLID);
              if (!s || s.contains(e) || e.contains(s) || !showing(o)) return;
              if (i < at || at < 0) met.add(`under ${s.dataset.card ?? name(s)}`);
              else if (e.matches(LEAD)) met.add(`over ${s.dataset.card ?? name(s)}`);
            });
          }
      }
    }
    if (cut.size) bad.push(`cut off: ${name(e)} by ${[...cut].join(', ')}`);
    if (met.size) bad.push(`not clear: ${name(e)} ${[...met].slice(0, 3).join(', ')}`);
  }
  css.remove();
  return bad;
}

async function prepare(page) {
  await page.waitForSelector('.stage .table');
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await page.addScriptTag({ content: `window.__touchable = ${touchable.toString()}; window.__audit = ${audit.toString()};` });
}

async function one(browser, check, game, [label, view, look, long, most]) {
  const ctx = await quickContext(browser, view, { prefs: look ? { look } : {} });
  const page = await ctx.newPage();
  /** What is wrong → the steps it is wrong at. */
  let found = {};
  let looked = 0;
  const steps = referenceSteps(game);
  if (steps !== null) {
    await page.goto(`${BASE}/${game.key}?stage=replay${long ? '&names=long' : ''}#0`);
    await prepare(page);
    await wait(page, 500);
    const n = Math.min(most, steps + 1);
    const at = Array.from({ length: n }, (_, i) => Math.round((i * steps) / (n - 1)));
    looked = at.length;
    found = await page.evaluate(
      async ({ at, arg }) => {
        const found = {};
        for (const step of at) {
          location.hash = String(step);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          for (const b of window.__audit(arg)) (found[b] ??= []).push(step);
        }
        return found;
      },
      { at, arg: { long, ROOM } },
    );
  } else if (!long) {
    // Played, not staged: a deal and its first moves, looked at whenever the table is still.
    await page.goto(`${BASE}/${game.key}?seed=${game.seed}`);
    await prepare(page);
    for (let i = 0, moves = 0; i < 400 && moves < Math.min(most, 24); i++) {
      if (await anyMove(page)) moves++;
      await wait(page, 50);
      if ((await page.locator('.flight').count()) > 0) continue;
      looked++;
      for (const b of await page.evaluate((arg) => window.__audit(arg), { long, ROOM })) (found[b] ??= []).push(looked);
    }
  }
  const list = Object.entries(found).map(([what, at]) => `${what} [${at.length > 4 ? `${at.length} steps, from ${at[0]}` : at.join(', ')}]`);
  const ok = check(`${game.key}, ${label}: everything written is whole and clear, everything offered in reach (${looked} looks)`, list.length === 0, `${list.length}: ${list.slice(0, 6).join(' | ')}`);
  if (!ok && steps !== null) {
    const first = Object.values(found)[0][0];
    await page.evaluate((s) => (location.hash = String(s)), first);
    await wait(page, 200);
    await shot(page, `whole-${game.key}-${label.replace(/[ ,]+/g, '-')}-${first}`);
  }
  await ctx.close();
}

export default {
  name: 'whole',
  async run({ browser, check }) {
    const only = process.env.WHOLE?.split(',');
    const jobs = GAMES.filter((g) => !only || only.includes(g.key)).flatMap((g) => LOOKS.map((l) => [g, l]));
    const lane = async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await one(browser, check, ...job).catch((e) => check(`${job[0].key}, ${job[1][0]}: threw`, false, String(e).split('\n')[0]));
    };
    await Promise.all([lane(), lane(), lane()]);
  },
};
