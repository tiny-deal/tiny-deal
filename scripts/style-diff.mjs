// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Proof that a stylesheet change changed nothing: every element's computed style and box, on a fixed set of frozen
 * pages, before and after. For moving rules between files, merging overrides, deleting dead ones: work that should
 * leave every pixel where it was.
 *
 *   node scripts/style-diff.mjs shoot <dir> [phone|laptop [part of a page's name]]   # against the preview server (npm run build; npx vite preview)
 *   node scripts/style-diff.mjs compare <a> <b>      # every difference, by page and element
 *
 * The pages, on a phone and a laptop: each game's reference match (`?stage=replay#n`, frozen) at five points, with its
 * log sheet open at one of them; Schnapsen's deal, which has no reference match; Home, and each game's own home without
 * the match playing behind it; seating; the table's sheet and the three pages of the gear's; and the crowded tables,
 * seating, the sheets and game over on every surface, the last with the Classic face in four colours. Chance is seeded,
 * so two runs draw the same page, and staged pages save nothing.
 *
 * What it can't see is a state nothing here is in: a hover, a focus, a notice that needs a room.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BASE, VIEWS, launchOptions } from './smoke/lib.mjs';

const REPLAYS = { 'german-whist': 'whistReference.json', hearts: 'hearts/reference.json', euchre: 'euchre/reference.json', 'ninety-nine': 'ninetyNine/reference.json', 'oh-sht': 'ohSht/reference.json', 'oceans-eleven': 'oceans/reference.json' };
const POINTS = [0, 0.15, 0.4, 0.7, 1];
const SURFACES = ['baize', 'navy', 'charcoal', 'casino', 'walnut'];

const tap = (sel) => (page) => page.locator(sel).first().click();
const tab = (name) => (page) => page.getByRole('tab', { name, exact: true }).click();
/** The sheets, one after another on the same table: what to tap, and the name its picture gets. */
const SHEETS = [
  ['play', tap('.feltbar__gear')],
  ['look', tab('Look')],
  ['more', tab('More')],
];

function pages() {
  const steps = Object.fromEntries(Object.entries(REPLAYS).map(([game, file]) => [game, JSON.parse(readFileSync(new URL(`../src/ui/${file}`, import.meta.url), 'utf8')).steps]));
  const at = (game, p) => `/${game}?stage=replay#${Math.round(p * steps[game])}`;
  const games = [...Object.keys(REPLAYS), 'schnapsen'];
  const out = [{ name: 'home', path: '/' }, { name: 'schnapsen-deal', path: '/schnapsen?seed=11', then: [['log', tap('.strip')]] }];
  for (const game of Object.keys(REPLAYS)) for (const p of POINTS) out.push({ name: `${game}-${Math.round(p * 100)}`, path: at(game, p), then: p === 0.4 ? [['log', tap('.strip')]] : [] });
  for (const game of games) out.push({ name: `${game}-home`, path: `/#${game}`, skip: '.splash__layer' }, { name: `${game}-seating`, path: `/${game}` });
  for (const surface of SURFACES) {
    const look = { surface, ...(surface === 'walnut' ? { face: 'classic', colours: 'four', back: 'framed', ink: 'red' } : {}) };
    const on = (name, path, then = [], more = {}) => out.push({ name: `${surface}-${name}`, path, then, look, ...more });
    for (const game of ['german-whist', 'hearts', 'euchre', 'ninety-nine']) on(game, at(game, 0.4));
    on('clutter', '/oh-sht?stage=clutter', SHEETS);
    on('table-sheet', at('hearts', 0.4), [['open', tap('.feltbar__title')]]);
    on('gameover', at('hearts', 1));
    on('seating', '/euchre');
    on('home', '/');
    on('game-home', '/#hearts', [], { skip: '.splash__layer' });
  }
  return out;
}

function dump(skip) {
  const out = {};
  const keyOf = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const i = e.parentElement ? [...e.parentElement.children].indexOf(e) : 0;
      parts.unshift(`${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].sort().join('.') : ''}:${i}`);
    }
    return parts.join('>');
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (skip && el.closest(skip)) continue;
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    const cs = getComputedStyle(el);
    const style = {};
    for (let i = 0; i < cs.length; i++) if (!cs[i].startsWith('--')) style[cs[i]] = cs.getPropertyValue(cs[i]);
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content && ps.content !== 'none' && ps.content !== 'normal') for (let i = 0; i < ps.length; i++) style[`${pseudo}${ps[i]}`] = ps.getPropertyValue(ps[i]);
    }
    const r = el.getBoundingClientRect();
    style.__box = `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}`;
    out[keyOf(el)] = style;
  }
  return out;
}

async function shoot(dir, only, named) {
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch(launchOptions());
  for (const [view, opts] of [['phone', { ...VIEWS.phone, deviceScaleFactor: 1 }], ['laptop', VIEWS.laptop]]) {
    if (only && view !== only) continue;
    // Four pages at a time: each only waits to settle.
    const queue = pages().filter((p) => !named || p.name.includes(named));
    const lane = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) await one(p).catch(() => one(p)); // once more: a loaded machine misses a tap
    };
    const one = async (p) => {
      // A browser of its own: pages sharing one share their settings too, and the last to load picks the table.
      const ctx = await browser.newContext(opts);
      await ctx.addInitScript(() => {
        localStorage.setItem('whimsy-whist:disclosed:v3', '1');
        let n = 1;
        Math.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
        crypto.getRandomValues = (a) => a.map((_, i) => (a[i] = Math.floor(Math.random() * 2 ** 32)));
      });
      const page = await ctx.newPage();
      await page.addInitScript((look) => localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', look })), p.look ?? {});
      // A busy machine draws late: whatever is still sliding in comes to rest first.
      const still = () => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity);
      const keep = async (name) => {
        await page.waitForFunction(still, undefined, { timeout: 8000 }).catch(() => {});
        writeFileSync(join(dir, `${view}-${name}.json`), JSON.stringify(await page.evaluate(dump, p.skip)));
      };
      await page.goto(BASE + p.path);
      await page.waitForTimeout(3000);
      await keep(p.name);
      for (const [name, act] of p.then ?? []) {
        await act(page);
        await page.waitForTimeout(1200);
        await keep(`${p.name}-${name}`);
      }
      await ctx.close();
    };
    await Promise.all([lane(), lane(), lane(), lane()]);
  }
  await browser.close();
}

/** The box of an element that is not laid out at all. */
const NOWHERE = '0,0 0x0';

const same = (v) => (typeof v === 'string' ? v.replace(/https?:\/\/[^/"]+/g, '') : v);

function compare(a, b) {
  let pagesDiffering = 0;
  let total = 0;
  for (const f of readdirSync(a).filter((f) => f.endsWith('.json')).sort()) {
    const A = JSON.parse(readFileSync(join(a, f), 'utf8'));
    let B;
    try {
      B = JSON.parse(readFileSync(join(b, f), 'utf8'));
    } catch {
      console.log(`${f}: missing in ${b}`);
      continue;
    }
    const lines = [];
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
      if (!A[k] || !B[k]) {
        lines.push(`  ${A[k] ? '-' : '+'} ${k}`);
        continue;
      }
      // Not drawn before or after (display: none, or inside it): how it would look is nobody's business.
      if (A[k].__box === NOWHERE && B[k].__box === NOWHERE) continue;
      const undrawn = (prop) => ['::before', '::after'].some((p) => prop.startsWith(p) && [A[k], B[k]].every((s) => (s[`${p}display`] ?? 'none') === 'none'));
      for (const prop of new Set([...Object.keys(A[k]), ...Object.keys(B[k])]))
        // Custom properties are how a value gets somewhere, not the value: only what they resolve to counts. And the
        // two builds may be served from two addresses.
        if (!/^(::(before|after))?--/.test(prop) && !undrawn(prop) && same(A[k][prop]) !== same(B[k][prop])) lines.push(`  ${k.split('>').slice(-2).join('>')}  ${prop}: ${A[k][prop]} → ${B[k][prop]}`);
    }
    if (lines.length) {
      pagesDiffering++;
      total += lines.length;
      console.log(`${f}: ${lines.length} differences`);
      for (const l of lines.slice(0, 12)) console.log(l);
    }
  }
  console.log(pagesDiffering ? `\n${total} differences on ${pagesDiffering} pages` : '\nNo differences.');
  process.exit(pagesDiffering ? 1 : 0);
}

const [cmd, x, y, z] = process.argv.slice(2);
if (cmd === 'shoot' && x) await shoot(x, y, z);
else if (cmd === 'compare' && x && y) compare(x, y);
else {
  console.error('usage: node scripts/style-diff.mjs shoot <dir> [phone|laptop [name]] | compare <a> <b>');
  process.exit(2);
}
