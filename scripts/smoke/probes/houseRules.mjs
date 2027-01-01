// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * House rules in the game's own log (docs/decisions/0008-house-rules-in-the-log.md), in a real browser. It runs its
 * own rooms API (`src/rooms/dev.ts`, in memory), as room.mjs does, and asserts:
 *
 * - solo by address (`?rules=jack:off`): the save opens with the rules, the table sheet says them, a reload keeps
 *   them, and a game dealt without the address opens with none;
 * - two browsers, one room: the log's first entry is the Dealer's rules, written before the room is told of the deal,
 *   both screens play by them and agree, and a hand is played through;
 * - a room that never took the rules it was sent is played on without them;
 * - a room whose rules this build doesn't know says so, with a way on, rather than playing something else.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, until, wait, openTable, setRule } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, apart from the preview's and the other room probes'.
const PORT = Number(process.env.SMOKE_ROOMS_RULES_PORT ?? 8794);
const API = `http://localhost:${PORT}`;

const poll = async (code) => (await fetch(`${API}/rooms/${code}?since=0`)).json();

async function apiUp() {
  for (let i = 0; i < 80; i++) {
    try {
      await fetch(`${API}/rooms/ZZZZZZ`);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return false;
}

async function browserAt(browser, view, path) {
  const ctx = await browser.newContext(VIEWS[view]);
  const page = await ctx.newPage();
  await page.addInitScript((api) => {
    window.__whimsyRoomsUrl = api;
    try {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    } catch {
      /* the probe would fail loudly below */
    }
  }, API);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(BASE + path);
  return page;
}

const saved = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.actions ?? null, key);
const HEARTS_SAVE = 'whimsy-whist:hearts:v1';

/** The table sheet's line of house rules, or null. */
async function sheetRules(page) {
  await page.locator('.feltbar__title--button').first().click();
  await page.waitForSelector('.tablesheet');
  const line = page.locator('.tablesheet__rules');
  const text = (await line.count()) > 0 ? await line.innerText() : null;
  await page.keyboard.press('Escape');
  await page.waitForSelector('.tablesheet', { state: 'detached' });
  return text;
}

const row = (page, seat) => page.evaluate((s) => [...document.querySelectorAll(`[data-anchor="row-${s}"] .card[data-card]:not(.card--ghost)`)].map((e) => e.dataset.card), seat);

export default {
  name: 'houseRules',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());

      // --- Solo, by address.
      const s = await browserAt(browser, 'phone', '/hearts?go=play&rules=jack:off,to:100');
      const entry = JSON.stringify({ type: 'rules', v: 1, set: { jack: false, to: 100 } });
      const strips = new Set();
      const dealt = async () => {
        strips.add(await s.locator('.strip').innerText({ timeout: 200 }).catch(() => ''));
        const deal = s.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.isVisible().catch(() => false)) await deal.click().catch(() => {});
        return JSON.stringify((await saved(s, HEARTS_SAVE))?.[0]) === entry;
      };
      check('a solo game dealt by address opens with its rules', await until(s, dealt, { tries: 80 }), await saved(s, HEARTS_SAVE));
      check('the scoreboard never said today’s target, even before the deal', ![...strips].some((t) => /to 50/.test(t)), [...strips]);
      check('the hand is dealt to the table', await until(s, async () => {
        // The save has the rules before the deal, which may be yours to make.
        await dealt();
        return (await s.locator('.hand .card[data-card]:not(.card--ghost)').count()) === 13;
      }, { tries: 80 }));
      check('the table sheet says them', (await sheetRules(s))?.includes('J♦ bonus: off'));
      check('and the scoreboard its target', /to 100/.test(await s.locator('.strip').innerText()), await s.locator('.strip').innerText());
      await shot(s, 'houserules-solo-phone');
      await s.reload();
      await s.waitForSelector('.table');
      check('a reload keeps them', JSON.stringify((await saved(s, HEARTS_SAVE))?.[0]) === entry && (await sheetRules(s))?.includes('J♦ bonus: off'));
      check('no console errors, solo', s.errors.length === 0, s.errors.slice(0, 3));
      await s.goto(BASE + '/hearts?go=play&rules=');
      check('an address that names other rules starts a game by them', await until(s, async () => {
        const deal = s.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.isVisible().catch(() => false)) await deal.click().catch(() => {});
        const log = await saved(s, HEARTS_SAVE);
        return !!log && !JSON.stringify(log).includes('rules');
      }, { tries: 60 }));
      await s.context().close();

      const link = await browserAt(browser, 'phone', '/hearts?seed=7&rules=jack:off,to:100');
      await link.waitForSelector('.table');
      check('a deal link takes them too', await until(link, async () => JSON.stringify((await saved(link, HEARTS_SAVE))?.[0]) === entry, { tries: 40 }));
      await link.context().close();

      const plain = await browserAt(browser, 'phone', '/hearts?seed=7');
      await plain.waitForSelector('.table');
      await until(plain, async () => (await saved(plain, HEARTS_SAVE)) !== null, { tries: 40 });
      check('without the address the log holds no rules, and the sheet says nothing', !JSON.stringify(await saved(plain, HEARTS_SAVE)).includes('rules') && (await sheetRules(plain)) === null);
      await plain.context().close();

      // --- Two browsers, one room.
      const a = await browserAt(browser, 'laptop', '/oceans-eleven?rules=wild:none');
      await a.waitForSelector('.seating__ready');
      await openTable(a);
      const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
      const b = await browserAt(browser, 'phone', `/oceans-eleven?room=${code}`);
      await b.waitForSelector('.seating__table');
      check('the room has both', await until(a, async () => (await poll(code)).room.people.length === 2, { tries: 60 }));
      // The table's rules (ADR 0010): the address's came with the table, either may change them, and a change clears every Ready.
      const rules = async () => (await poll(code)).room.rules;
      check('the table opens with the rules its address asked for', (await rules()).wild === 'none', await rules());
      await a.locator('.seating__ready').click();
      check('one is Ready', await until(b, async () => (await poll(code)).room.people.some((p) => p.ready), { tries: 40 }));
      const change = async (page, value) => {
        await setRule(page, 'wild', value);
        await until(a, async () => (await rules()).wild === value.toLowerCase(), { tries: 20 });
      };
      await change(b, 'Twos');
      const after = (await poll(code)).room;
      check('the other’s change is the table’s, and clears every Ready', after.rules.wild === 'twos' && after.people.every((p) => !p.ready), after.rules);
      check('and the strip says whose it was', await until(a, async () => /set Wild cards/.test(await a.locator('.strip').innerText()), { tries: 30 }), await a.locator('.strip').innerText());
      await a.locator('.seating__row--rules').click();
      check('and the menu says who', /set it to Twos/i.test(await a.locator('.rules__rule[data-rule="wild"] .rules__who').innerText()), await a.locator('.rules').innerText());
      check('and that anyone may', /Anyone at the table can change these/.test(await a.locator('.rules').innerText()));
      await a.keyboard.press('Escape');
      await a.waitForSelector('.rules', { state: 'detached' });
      await shot(b, 'houserules-seating-phone');
      await change(b, 'None');
      await wait(a, 500);
      await a.locator('.seating__ready').click();
      await b.locator('.seating__ready').click();
      await a.waitForSelector('.table', { timeout: 20000 });
      await b.waitForSelector('.table', { timeout: 20000 });
      let early = false;
      const opened = await until(a, async () => {
        const { room, actions } = await poll(code);
        if (room.games[0].dealt && actions.length === 0) early = true;
        return room.games[0].dealt && actions.length > 0;
      }, { tries: 80 });
      const first = (await poll(code)).actions[0];
      const dealer = (await poll(code)).room.games[0].dealer;
      check('the log opens with the Dealer’s rules', opened && first.index === 0 && first.seat === dealer && first.action.type === 'rules' && first.action.set.wild === 'none', first);
      check('and the room is never told of the deal before them', !early);
      // Each page hears of them with its next poll, a beat after the log has them.
      const saysNone = (page) => until(page, async () => !!(await sheetRules(page))?.includes('Wild cards: none'), { tries: 10 });
      check('both screens say them', (await saysNone(a)) && (await saysNone(b)));
      await shot(b, 'houserules-room-phone');

      // Play a while: whoever may act does. The two screens must hold the same cards whenever both are still.
      let agreed = 0;
      let split = null;
      for (let i = 0; i < 40; i++) {
        for (const page of [a, b]) {
          const go = page.locator('.oeactions button').filter({ hasText: /Flip|Draw/ });
          if ((await go.count()) > 0 && (await go.first().isEnabled().catch(() => false))) await go.first().click({ timeout: 1000 }).catch(() => {});
        }
        await wait(a, 900);
        const [am, at, bm, bt] = [await row(a, 0), await row(a, 1), await row(b, 0), await row(b, 1)];
        if (am.join() === bt.join() && at.join() === bm.join() && am.length + at.length > 0) agreed++;
        else split = { am, at, bm, bt };
      }
      const log = (await poll(code)).actions;
      check('the room plays on from there, both screens agreeing', log.length > 15 && agreed > 20, { moves: log.length, agreed, split });
      check('with one entry of rules in all', log.filter((e) => e.action.type === 'rules').length === 1);
      check('no console errors, in the room', a.errors.length + b.errors.length === 0, [...a.errors, ...b.errors].slice(0, 3));
      await a.context().close();
      await b.context().close();

      // --- Rules the room never took: refused, and the game dealt without them. The browser that asked follows the room.
      const st = await browserAt(browser, 'phone', '/oceans-eleven?rules=wild:none');
      // Every rules entry is refused, as it is once the seat has gone to someone else.
      let refused = 0;
      await st.route(`${API}/rooms/*/actions`, (route) => {
        if (route.request().postDataJSON()?.action?.type !== 'rules') return route.continue();
        refused++;
        return route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"not your seat"}' });
      });
      await st.waitForSelector('.seating__ready');
      await openTable(st);
      const held = await st.evaluate(() => {
        const room = sessionStorage.getItem('whimsy-whist:room');
        return { room, token: JSON.parse(localStorage.getItem(`whimsy-whist.room.${room}`)).token };
      });
      await st.locator('.seating__ready').click();
      await st.waitForSelector('.table', { timeout: 20000 });
      const asked = await until(st, async () => {
        const deal = st.getByRole('button', { name: 'Deal', exact: true });
        if (refused === 0 && (await deal.isVisible().catch(() => false))) await deal.click({ timeout: 1000 }).catch(() => {});
        return refused > 0;
      }, { tries: 80 });
      const told = await fetch(`${API}/rooms/${held.room}/table`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: held.token, type: 'deal', game: 0 }) });
      check('a room refuses the rules, and is dealt without them', asked && told.ok, { refused, status: told.status });
      const goesOn = await until(st, async () => {
        const go = st.locator('.oeactions button').filter({ hasText: /Flip|Draw/ });
        if ((await go.count()) > 0 && (await go.first().isEnabled().catch(() => false))) await go.first().click({ timeout: 1000 }).catch(() => {});
        return (await poll(held.room)).actions.length > 3;
      }, { tries: 120 });
      const taken = (await poll(held.room)).actions;
      check('and the browser that asked plays on by the room’s', goesOn && !taken.some((e) => e.action.type === 'rules') && !(await sheetRules(st))?.includes('Wild cards'), taken.slice(0, 3));
      await st.context().close();

      // --- A room dealt by a newer build.
      const res = await fetch(`${API}/rooms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ game: 'hearts', name: 'Later', seed: 5, dealer: 0, actions: [{ seat: 0, action: { type: 'rules', v: 9, set: { moonshine: true } } }] }),
      });
      const later = (await res.json()).room;
      const old = await browserAt(browser, 'phone', `/hearts?room=${typeof later === 'string' ? later : later.room}`);
      check('rules this build does not know are said plainly', await until(old, async () => /newer rules/.test(await old.locator('body').innerText()), { tries: 60 }), (await old.locator('body').innerText()).slice(0, 200));
      check('with a refresh to go on by, and nothing thrown', (await old.getByRole('button', { name: 'Refresh' }).count()) === 1 && old.errors.length === 0, old.errors.slice(0, 3));
      await shot(old, 'houserules-newer-phone');
      await old.context().close();
    } finally {
      try {
        process.kill(-server.pid);
      } catch {
        /* already gone */
      }
    }
  },
};
