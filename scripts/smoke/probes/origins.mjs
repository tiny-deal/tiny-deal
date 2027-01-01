// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game, watched (games.mjs: a new game is covered here the day it joins that list). The table's rules that
 * hold for any game, checked on all of them:
 *
 * - The fixed canvas (CLAUDE.md rule 1): every anchor on the table holds one place and size for the whole watch,
 *   except those games.mjs says move (a pack that goes to the next Dealer, a card laid askew).
 * - A card never appears before its flight lands (rule 4): no card in your hand shows its face while the deal's
 *   backs are still flying.
 * - No error in the console.
 *
 * And where the cards fly from and to (the owner, 2026-12-21). Every deal leaves the pack where the table draws it at
 * that moment, at its angle (an East or West Dealer's lies across), and every hand's end gathers into the pack where
 * it is then drawn. And every card in flight passes under the HUD: real objects under names, chips, labels and buttons. Oh Sh*t once dealt from the place the pack goes aside to, because the aside pack still held the
 * pack's anchor on the frame the deal measured. And while a hand gathers, the seats' chips stay on top of the cards.
 *
 * And a pack's side shows below it and a little left, however the pack is turned (the owner, 2026-12-24): its edges and
 * shadow once turned with an East or West Dealer's pack, so its thickness stood out sideways.
 *
 * Watched games (the AIs play every seat, fast), timed in the page: each flight's first and last place, against the
 * packs drawn on the frame it starts (or the one before) and once it has landed.
 */
import { ALWAYS_MOVES, GAMES } from '../games.mjs';
import { BASE } from '../lib.mjs';

/** The games whose pack is set down somewhere else once it has dealt. */
const PACK_MOVES = ['german-whist', 'euchre', 'oh-sht', 'schnapsen', 'knockout-whist'];

function monitor() {
  const HUD = '.kit-name, .kit-puck, .kit-phase, .kit-tallies, .kit-trumpspot, .kit__actions, .kit3__names, .eseat__label, .hseat__label, .hbroken, .nntrump, .kit5__trump, .chip, .tally, .btn, .status__text';
  const A = (window.__origins = { flights: [], covered: [], anchors: {}, faceInDeal: [], growths: [], sides: {}, packs: [] });
  const t0 = performance.now();
  const seen = new Map();
  let packs = [];
  let growing = null;
  const angle = (el) => {
    const t = getComputedStyle(el).transform;
    const m = /^matrix\(([^,]+), ([^,]+)/.exec(t);
    return m ? Math.round((Math.atan2(+m[2], +m[1]) * 180) / Math.PI) : 0;
  };
  const packRects = () =>
    [...document.querySelectorAll('[data-anchor="pack"], [data-anchor="kitty"]:not(:has([data-anchor="pack"]))')]
      .filter((e) => !e.closest('.splash'))
      .map((e) => {
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, vis: cs.visibility !== 'hidden' && r.width > 0, rot: parseFloat(cs.rotate) || 0 };
      });
  const tick = () => {
    const cur = new Set(document.querySelectorAll('.flight'));
    for (const el of cur) {
      const r = el.getBoundingClientRect();
      const c = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      if (!seen.has(el)) {
        const f = { kind: el.dataset.kind, handEnd: el.dataset.tag === 'hand-end', pack: Number(el.dataset.pack ?? 0), bands: el.querySelectorAll('.flight__band').length, t: performance.now(), start: c, angle: angle(el), packsBefore: [...packs, ...packRects()] };
        seen.set(el, f);
        A.flights.push(f);
      }
      seen.get(el).end = c;
    }
    for (const [el, f] of seen)
      if (!cur.has(el)) {
        seen.delete(el);
        f.done = performance.now();
        // The pack a pack became, wherever it was set down.
        if (f.pack)
          setTimeout(() => {
            const far = (r) => Math.hypot(r.x + r.width / 2 - f.end.x, r.y + r.height / 2 - f.end.y);
            const at = [...document.querySelectorAll('.kit-pack')]
              .filter((e) => !e.closest('.splash') && getComputedStyle(e).visibility !== 'hidden' && e.querySelector('.kit-pack__card'))
              .map((e) => ({ d: far(e.getBoundingClientRect()), bands: e.querySelector('.kit-pack__side')?.style.boxShadow.match(/var\(--edge-[ab]\)/g)?.length ?? 0 }))
              .sort((a, b) => a.d - b.d)[0];
            A.packs.push({ cards: f.pack, handEnd: f.handEnd, flew: f.bands, lay: at?.bands ?? 0, off: at?.d });
          }, 40);
        // Read once it has landed, before the next deal can start thinning the pack.
        setTimeout(() => (f.packsAfter = packRects()), 40);
      }
    // Real objects go under the HUD (the owner, 2026-12-21): every card in flight flies in the stage's own layer, and
    // whatever HUD piece it passes over paints above that layer. A watched table is inert, so this reads the stacking
    // rather than hit-testing: the piece's outermost layer below the stage is over the flights' z.
    const moving = [...cur].map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (const { el } of moving) if (!el.closest('.flights--within')) A.covered.push(`a ${el.dataset.kind} flight outside the table's layer`);
    const within = document.querySelector('.flights--within');
    if (within && moving.length) {
      const stage = within.parentElement;
      const flightZ = Number(getComputedStyle(within).zIndex);
      for (const hud of A.covered.length > 50 ? [] : stage.querySelectorAll(HUD)) {
        if (hud.parentElement.closest(HUD) || hud.closest('.flights')) continue;
        const r = hud.getBoundingClientRect();
        if (!r.width || !moving.some(({ r: f }) => r.left < f.right && r.right > f.left && r.top < f.bottom && r.bottom > f.top)) continue;
        let z = 0;
        for (let e = hud; e && e !== stage; e = e.parentElement) {
          const cs = getComputedStyle(e);
          const zApplies = cs.zIndex !== 'auto' && (cs.position !== 'static' || /flex|grid/.test(getComputedStyle(e.parentElement).display));
          if (zApplies) z = Number(cs.zIndex);
          else if (cs.transform !== 'none' || cs.translate !== 'none' || cs.rotate !== 'none' || cs.scale !== 'none' || cs.isolation === 'isolate' || cs.filter !== 'none' || Number(cs.opacity) < 1) z = 0;
        }
        if (!(z > flightZ)) A.covered.push(`${hud.className} at z ${z}`);
      }
    }
    // Which way each pack's side steps on the screen, by the angle the pack lies at: its furthest edge's offset, turned.
    for (const el of document.querySelectorAll('.kit-pack__side')) {
      if (el.closest('.splash')) continue;
      const rot = parseFloat(getComputedStyle(el.parentElement).rotate) || 0;
      const [x, y] = getComputedStyle(el).boxShadow.split(/,(?![^(]*\))/).at(-2).match(/-?[\d.]+px/g).map(parseFloat);
      const a = (rot * Math.PI) / 180;
      const at = { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
      if (!A.sides[rot] || !(at.y > 0 && at.x < 0 && -at.x < at.y)) A.sides[rot] = at;
    }
    // Every anchor's place and size, each time it changes.
    for (const el of document.querySelectorAll('[data-anchor]')) {
      if (el.closest('.splash, .flight')) continue;
      const r = el.getBoundingClientRect();
      const v = `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
      const seenAt = (A.anchors[el.dataset.anchor] ??= []);
      if (!seenAt.includes(v)) seenAt.push(v);
    }
    // The pack's height through a hand's gather, each time it changes: from none, up to the full pack.
    const gathering = [...cur].some((el) => el.dataset.tag === 'hand-end');
    if (gathering && !growing) A.growths.push((growing = { heights: [], until: 0, thick: 0 }));
    if (gathering && growing) {
      growing.until = performance.now() + 250;
      for (const el of cur) if (el.dataset.pack) growing.thick = Math.max(growing.thick, el.querySelectorAll('.flight__band').length);
    }
    if (growing) {
      const pack = document.querySelector('[data-anchor="pack"]');
      const side = pack && getComputedStyle(pack).visibility !== 'hidden' ? (pack.querySelector('.kit-pack__side')?.style.boxShadow.match(/var\(--edge-[ab]\)/g)?.length ?? 0) : 0;
      if (growing.heights.at(-1) !== side) growing.heights.push(side);
      if (performance.now() > growing.until) growing = null;
    }
    // Your hand's faces while a deal's backs fly.
    if ([...cur].some((el) => el.dataset.kind === 'deal')) {
      const faces = [...document.querySelectorAll('[data-anchor="hand"] [data-card]')].filter(
        (el) => !el.classList.contains('card--ghost') && !el.classList.contains('card--back') && getComputedStyle(el).visibility !== 'hidden',
      );
      if (faces.length) A.faceInDeal.push({ t: Math.round(performance.now() - t0), cards: faces.map((e) => e.dataset.card) });
    } else if (A.faceInDeal.length && !A.faceInDeal.at(-1).end) A.faceInDeal.at(-1).end = Math.round(performance.now() - t0);
    packs = packRects();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export default {
  name: 'origins',
  async run({ browser, check }) {
    for (const { key: game, watch, moves } of GAMES) {
      if (process.env.ORIGINS && !process.env.ORIGINS.split(',').includes(game)) continue;
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
        localStorage.setItem('whimsy-whist:disclosed:v4', '1');
      });
      await page.addInitScript(monitor);
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(`${BASE}/${game}`);
      await page.waitForSelector('.seating__ready');
      await page.getByRole('button', { name: 'Watch instead', exact: true }).click();
      await page.getByRole('button', { name: 'Watch the AIs play', exact: true }).click();
      await page.waitForTimeout(watch.ms);
      const A = await page.evaluate(() => window.__origins);
      await ctx.close();

      // Bursts: a deal's cards, a hand's gather; a pause of over a second and a half ends one.
      const bursts = [];
      for (const f of A.flights) {
        const b = bursts.at(-1);
        if (b && b.kind === f.kind && b.handEnd === f.handEnd && f.t - b.last < 1500) {
          b.fs.push(f);
          b.last = f.t;
        } else bursts.push({ kind: f.kind, handEnd: f.handEnd, fs: [f], last: f.t });
      }
      const near = (c, ps) => ps.filter((q) => q.vis).map((q) => ({ d: Math.hypot(q.x - c.x, q.y - c.y), q })).sort((a, b) => a.d - b.d)[0];
      const deals = bursts.filter((b) => b.kind === 'deal');
      // One still in the air when the watch ended has no landing to judge; one that landed on no pack does, and fails.
      const ends = bursts.filter((b) => b.handEnd && b.fs.every((f) => f.packsAfter));
      const badDeals = deals
        .map((b) => ({ f: b.fs[0], n: near(b.fs[0].start, b.fs[0].packsBefore) }))
        .filter(({ f, n }) => !n || n.d > 12 || Math.abs((((f.angle - n.q.rot) % 180) + 180) % 180) > 3)
        .map(({ f, n }) => ({ from: f.start, angle: f.angle, pack: n?.q ?? null }));
      const badEnds = ends
        // The last of the gather to land: the pack shows once all of it has.
        .map((b) => b.fs.reduce((a, f) => ((f.done ?? 0) > (a.done ?? 0) ? f : a)))
        .map((f) => ({ f, n: f.packsAfter && near(f.end, f.packsAfter) }))
        .filter(({ n }) => !n || n.d > 12)
        .map(({ f, n }) => ({ to: f.end, pack: n?.q ?? null }));
      if (watch.deals) {
        check(`${game}: ${watch.deals} deal(s) or more were watched`, deals.length >= watch.deals, deals.length);
        check(`${game}: every deal leaves the pack where it is drawn, at its angle`, badDeals.length === 0, badDeals.slice(0, 3));
      }
      if (watch.handEnd) {
        check(`${game}: a hand's end was watched`, ends.length >= 1, ends.length);
        check(`${game}: every hand's end gathers into the pack where it is drawn`, badEnds.length === 0, badEnds.slice(0, 3));
        // A busy machine drops frames, so not every edge is seen: enough of them that it can't have come at once.
        // What is left of the last pack lands on it whole, so there it has only the rest to grow by, and never thins.
        const abrupt = A.growths.filter((g) => (g.thick ? g.heights.some((h, i) => i > 0 && h < g.heights[i - 1]) : g.heights.length < 5)).map((g) => g.heights);
        check(`${game}: the pack grows as the hand gathers into it, never all at once (the owner, 2026-12-22)`, A.growths.length > 0 && abrupt.length === 0, A.growths.map((g) => g.heights));
      }
      // A pack on the move is as thick as the one it was and the one it becomes (the owner, 2026-12-24).
      if (PACK_MOVES.includes(game)) {
        const thin = A.packs.filter((p) => p.cards > 1 && (p.flew < 8 || !(p.off < 12) || (p.handEnd ? p.lay < p.flew : p.lay !== p.flew)));
        check(`${game}: a pack keeps its thickness as it moves (${A.packs.length} moves)`, A.packs.length > 0 && thin.length === 0, thin.slice(0, 3));
      }
      const badSides = Object.entries(A.sides).filter(([, at]) => !(at.y > 0 && at.x < 0 && -at.x < at.y));
      check(`${game}: a pack's side shows below it, however it is turned (${Object.keys(A.sides).join(', ')} degrees)`, badSides.length === 0, badSides);
      // Rule 1. A label sized by its words, a card laid askew and what games.mjs lists may move; nothing else.
      const moved = Object.entries(A.anchors).filter(([name, at]) => at.length > 1 && ![...ALWAYS_MOVES, ...moves].some((re) => re.test(name)));
      check(`${game}: every anchor on the table holds one place and size`, moved.length === 0, Object.fromEntries(moved.map(([n, at]) => [n, at.slice(0, 3)])));
      // Rule 4. The last back to land elsewhere may still be in the air for a frame or two as your hand turns up.
      const flashes = A.faceInDeal.filter((f, i, all) => i === 0 || f.t - all[i - 1].t > 100).filter((f) => {
        const run = A.faceInDeal.filter((g) => g.t >= f.t && g.t - f.t < 1000);
        return run.at(-1).t - f.t > 50;
      });
      check(`${game}: no card in your hand shows its face while the deal is flying`, flashes.length === 0, flashes.slice(0, 2));
      check(`${game}: no error in the console`, errors.length === 0, errors.slice(0, 3));
      check(`${game}: every card in flight passes under the HUD (names, chips, labels, buttons)`, A.covered.length === 0, [...new Set(A.covered)].slice(0, 4));
    }
  },
};
