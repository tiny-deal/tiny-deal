// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Landing: a card in the air must become the card on the table with nothing to see (the owner, 2026-12-21: "as
 * seamless as possible from animation to landing"). Every game is watched, and on the very frame a flight is gone some
 * card lying on the table must be where it ended, at its size, its angle and its height (its shadow, drawn at that size),
 * showing the same side. No match means a jump, a gap with no card at all, or a shadow that appears on landing.
 *
 * What is checked: cards played to the trick; tricks (and Ocean's Eleven's rows) gathered to a pile; German Whist's
 * pairs; Ninety-Nine's three bid cards (tossed as plays are); Ocean's Eleven's cards turned up; German
 * Whist's draws; all twelve cards of Hearts' pass, from hand to hand. And no card on the trick changes its shadow as others come (the owner, 2026-12-22). A hand's end gathers
 * into the pack, which the origins probe follows. LANDING=hearts,euchre runs only those games.
 */
import { GAMES } from '../games.mjs';
import { BASE } from '../lib.mjs';

/** The kinds of flight to check in each game, and the fewest of each to see. */
const KINDS = {
  default: { play: 12, gather: 8 },
  'german-whist': { play: 12, gather: 8, draw: 5 },
  // One pass: nine cards into hands you can't see into, three into yours (the owner, 2026-12-23: every seat's pass is seen).
  hearts: { play: 12, gather: 8, discard: 9, pickup: 3 },
  'ninety-nine': { play: 18, gather: 6 },
  schnapsen: { play: 6, gather: 6 },
  'oceans-eleven': { deal: 6, gather: 4 },
};
/** Of a CSS pixel, and of a degree: less than anyone can see. */
export const NEAR = 0.6;
export const TURN = 0.6;

/** Watches every flight on the page into `window.__landings` (an init script; the schnapsen probe uses it too). */
export function monitor({ NEAR, TURN }) {
  const A = (window.__landings = { seen: {}, bad: [] });
  const px = (s) => (s === 'none' ? [] : s.split(/,(?![^(]*\))/).map((x) => (x.match(/-?[\d.]+px/g) ?? []).map(parseFloat)));
  const alphas = (s) => (s.match(/rgba?\([^)]+\)/g) ?? []).map((c) => Number(c.match(/[\d.]+/g)[3] ?? 1));
  /** Where a flight will end, from its own keyframes, so nothing hangs on which frame was seen last. */
  const endOf = (el) => {
    const frames = el.getAnimations()[0]?.effect.getKeyframes();
    const last = frames?.at(-1);
    if (!last) return null;
    const [x0, y0] = frames[0].transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
    // Resolved by hand: translate(x, y) rotate(a) scale(s) scaleX(f), about the element's middle.
    const [x, y, a, s] = last.transform.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
    const layer = el.parentElement.getBoundingClientRect();
    const w = el.offsetWidth ? parseFloat(el.style.width) : 0;
    const h = parseFloat(el.style.height);
    const over = [...el.querySelectorAll(':scope > .flight__over')].filter((o) => Number(o.getAnimations()[0]?.effect.getKeyframes().at(-1).opacity) === 1);
    const back = over.length ? !!over.at(-1).querySelector('.card--back') : !!el.querySelector(':scope > .card--back');
    const cast = [...el.querySelectorAll(':scope > .flight__cast')].filter((c) => {
      const f = c.getAnimations()[0]?.effect.getKeyframes().at(-1);
      return !f || Number(f.opacity) === 1;
    });
    const shadow = cast.map((c) => getComputedStyle(c).boxShadow);
    return { kind: el.dataset.kind, fades: Number(last.opacity) === 0, start: { x: layer.left + x0 + w / 2, y: layer.top + y0 + h / 2 }, x: layer.left + x + w / 2, y: layer.top + y + h / 2, w: w * s, a, back, shadow: shadow.map((c) => ({ px: px(c), alpha: alphas(c) })) };
  };
  const lying = () =>
    [...document.querySelectorAll('.stage .card')].flatMap((c) => {
      if (c.closest('.flight') || !c.offsetWidth) return [];
      const cs = getComputedStyle(c);
      if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.5) return [];
      const r = c.getBoundingClientRect();
      let a = 0;
      for (let e = c; e && !e.classList.contains('table'); e = e.parentElement) a += parseFloat(getComputedStyle(e).rotate) || 0;
      return [{ x: r.x + r.width / 2, y: r.y + r.height / 2, w: parseFloat(cs.width), a, back: c.classList.contains('card--back'), shadow: { px: px(cs.boxShadow), alpha: alphas(cs.boxShadow) } }];
    });
  const why = (f, c) => {
    const out = [];
    const turn = Math.abs((((f.a - c.a + 90) % 180) + 180) % 180 - 90);
    if (Math.abs(f.w - c.w) > NEAR) out.push(`size ${f.w.toFixed(1)} → ${c.w.toFixed(1)}`);
    if (turn > TURN) out.push(`angle ${f.a.toFixed(1)} → ${c.a.toFixed(1)}`);
    if (f.back !== c.back) out.push('the other side');
    const s = f.shadow;
    const same = s.length === 1 && s[0].px.length === c.shadow.px.length && s[0].px.every((l, i) => l.every((n, j) => Math.abs(n - c.shadow.px[i][j]) < 0.3)) && s[0].alpha.every((n, i) => Math.abs(n - c.shadow.alpha[i]) < 0.02);
    if (!same) out.push(`shadow ${JSON.stringify(s.map((x) => x.px))} → ${JSON.stringify(c.shadow.px)}`);
    return out;
  };
  /**
   * The shadows cards throw on one another hold still (the owner, 2026-12-22): a card's own never changes while it lies
   * in the trick, and in the air its shadows never add up to more than one.
   */
  const lain = new Map();
  A.shadows = { seen: 0, bad: [] };
  const steady = () => {
    const now = new Map();
    for (const c of document.querySelectorAll('.stage [data-anchor^="slot-"] .card')) {
      const cs = getComputedStyle(c);
      if (cs.visibility === 'hidden') continue;
      now.set(c, cs.boxShadow);
      A.shadows.seen++;
      if (lain.has(c) && lain.get(c) !== cs.boxShadow) A.shadows.bad.push({ from: lain.get(c), to: cs.boxShadow });
    }
    lain.clear();
    for (const [c, v] of now) lain.set(c, v);
    for (const f of document.querySelectorAll('.stage .flight[data-kind="play"]')) {
      const sum = [...f.querySelectorAll(':scope > .flight__cast')].reduce((n, c) => n + Number(getComputedStyle(c).opacity), 0);
      if (sum > 1.02) A.shadows.bad.push({ inTheAir: sum });
    }
  };
  const up = new Map();
  const tick = () => {
    steady();
    const now = new Set(document.querySelectorAll('.stage .flight'));
    for (const el of now) if (!up.has(el)) up.set(el, endOf(el));
    const gone = [...up].filter(([el]) => !now.has(el));
    if (gone.length) {
      const cards = lying();
      const exact = gone.filter(([, f]) => f && cards.some((c) => Math.hypot(c.x - f.x, c.y - f.y) < NEAR && !why(f, c).length)).map(([, f]) => f);
      for (const [el, f] of gone) {
        up.delete(el);
        // A hand's end, a card gone into a hand nobody sees, and a whole pack moved as one card are not landings.
        if (!f || f.fades || el.dataset.tag) continue;
        A.seen[f.kind] = (A.seen[f.kind] ?? 0) + 1;
        const at = cards.filter((c) => Math.hypot(c.x - f.x, c.y - f.y) < NEAR).map((c) => why(f, c)).sort((a, b) => a.length - b.length);
        // Gone again on the frame it landed: a hand's last trick, gathered with the hand (a slow frame). Its
        // packet is one card, leaving from the top of the pile, so the rest of the trick lay a pixel or three from it.
        const onward = at.length === 0 && [...up].some(([e, g]) => g && now.has(e) && e.dataset.tag === 'hand-end' && Math.hypot(g.start.x - f.x, g.start.y - f.y) < 4);
        if (onward) continue;
        if (at.length === 0) A.bad.push({ kind: f.kind, why: ['no card where it ended'], inTheAir: [...up].map(([e, g]) => `${e.dataset.tag ?? e.dataset.kind}${now.has(e) ? '' : ' gone'} ${g ? Math.hypot(g.start.x - f.x, g.start.y - f.y).toFixed(1) : '?'}`), nearest: Math.min(...cards.map((c) => Math.hypot(c.x - f.x, c.y - f.y))).toFixed(1) });
        // Under another card of its packet, which did land so, and drawn by it (Ocean's Eleven draws a hand as its top card).
        else if (at[0].length && !(at[0].length === 1 && f.shadow[0]?.px.length === 1 && exact.some((g) => Math.hypot(g.x - f.x, g.y - f.y) < 0.1))) A.bad.push({ kind: f.kind, why: at[0] });
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export default {
  name: 'landing',
  async run({ browser, check }) {
    const only = process.env.LANDING?.split(',');
    await Promise.all(
      GAMES.filter((g) => !only || only.includes(g.key)).map(async ({ key: game }) => {
        const kinds = KINDS[game] ?? KINDS.default;
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const page = await ctx.newPage();
        await page.addInitScript(() => {
          localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
          localStorage.setItem('whimsy-whist:disclosed:v4', '1');
        });
        await page.addInitScript(monitor, { NEAR, TURN });
        await page.goto(`${BASE}/${game}`);
        await page.waitForSelector('.seating__ready');
        await page.getByRole('button', { name: 'Watch instead', exact: true }).click();
        await page.getByRole('button', { name: 'Watch the AIs play', exact: true }).click();
        const until = Date.now() + 50_000;
        let A;
        do {
          await page.waitForTimeout(500);
          A = await page.evaluate(() => window.__landings);
        } while (Date.now() < until && Object.entries(kinds).some(([k, n]) => (A.seen[k] ?? 0) < n));
        await ctx.close();
        if (kinds.play) check(`${game}: no shadow on the trick changes while cards lie there or fly in`, A.shadows.seen > 0 && A.shadows.bad.length === 0, { n: A.shadows.bad.length, first: A.shadows.bad.slice(0, 2) });
        for (const [kind, n] of Object.entries(kinds)) {
          check(`${game}: ${n} or more ${kind} landings were seen`, (A.seen[kind] ?? 0) >= n, A.seen);
          const bad = A.bad.filter((b) => b.kind === kind);
          check(`${game}: every ${kind} flight ends as the card then lies (${bad.length} of ${A.seen[kind] ?? 0} do not)`, bad.length === 0, bad.slice(0, 3));
        }
      }),
    );
  },
};
