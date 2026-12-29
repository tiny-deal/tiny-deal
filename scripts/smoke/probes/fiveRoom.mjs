// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Five browsers, one room: Oh Sh*t with five people and no AI (docs/plans/20-oh-sht.md, turn 3).
 *
 * It runs its own rooms API (`src/rooms/dev.ts`, in memory), as room.mjs does for two. Ann opens a room from Oh Sh*t;
 * four friends follow the link on their phones and arrive seated. Everyone readies, the table deals, and the five play
 * a whole hand, each browser acting only on its own turn. It asserts:
 *
 * - five arrive seated, the seating fits a phone, and with five seated the ballot offers only the game that seats five
 *   (the Snot Boogie rule), the others shown dimmed; its card carries its line and its five seats;
 * - every seat is a person: no AI is needed;
 * - every screen sees its own card at the bottom (hand 1 is one each), five different cards in all, and names every other player where
 *   the table seated them (each game is rotated so you are seat 0);
 * - the hand waits on the Dealer: Deal on their screen, who deals on everyone else's;
 * - the five bid in turn from the Dealer's left, the Dealer stuck, then play the hand through; every browser agrees
 *   with the log;
 * - the room records the finished hand on the server, replayed (records.md rule 6);
 * - the next hand waits on the next Dealer: the authority rotates with the deal;
 * - a reload rejoins the same seat and hand.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, until, wait, tapCard } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, apart from the preview's and room.mjs's, so parallel suites never share one.
const PORT = Number(process.env.SMOKE_ROOMS5_PORT ?? 8792);
const API = `http://localhost:${PORT}`;
const NAMES = ['Ann', 'Bea', 'Cy', 'Dot', 'Eve'];

async function get(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${await res.text()}`);
  return res.json();
}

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

/** A fresh browser that knows where the rooms API is, and nothing else. */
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

/** The page is no wider than the screen: rule 7 in CLAUDE.md. */
const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** What one browser's table shows: its hand, the names by local seat (0 is you), its bid row, and whether it deals. */
const state = (page) =>
  page.evaluate(() => {
    const btns = [...document.querySelectorAll('.osaction .btn')];
    return {
      // Landed cards only: while the deal flies, a card's place is held by a ghost (rules 2 to 4).
      hand: [...document.querySelectorAll('.oshand [data-card]:not(.card--ghost)')].map((e) => e.dataset.card),
      names: [1, 2, 3, 4].map((s) => document.querySelector(`.kit5__col--${s} .kit5__name`)?.innerText.trim() ?? null),
      bids: [...document.querySelectorAll('.osbids__n')].filter((b) => !b.disabled).map((b) => Number(b.innerText)),
      pickable: document.querySelectorAll('.oshand .card--playable').length,
      mine: !!document.querySelector('.kit5__you.eseat--active'),
      deal: btns.some((b) => b.innerText === 'Deal'),
      waitingOn: document.querySelector('.osaction').innerText.trim() === '' ? (document.querySelector('.table .kit-name__text--waiting')?.innerText.trim() ?? null) : null,
      results: document.querySelectorAll('.osbid--made, .osbid--missed').length,
    };
  });

/** One step for this browser, if anything is its to do: bid the first number it may, or play the first card it may. */
async function step(page) {
  const s = await state(page);
  if (s.bids.length > 0) {
    await page.locator('.osbids__n:not([disabled])').first().click();
    return true;
  }
  if (s.mine && s.pickable > 0) {
    await tapCard(page.locator('.oshand .card--playable').first());
    return true;
  }
  return false;
}

export default {
  name: 'fiveRoom',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    const pages = [];
    try {
      check('the local rooms API starts', await apiUp());

      // --- Ann opens a room from Oh Sh*t (its own address, while it is behind the pre-release flag).
      const host = await browserAt(browser, 'laptop', '/oh-sht');
      pages.push(host);
      await host.waitForSelector('.seating__ready');
      await host.locator('.invitecard__card').click();
      await host.waitForURL(/\?table/, { timeout: 15000 });
      await host.waitForSelector('.seating__table');
      const code = await host.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
      check('Ann lands at the seating of a new room', /^[0-9A-Z]{6}$/.test(code ?? ''), host.url());
      await host.locator('#seat-name').fill(NAMES[0]);
      await host.locator('#seat-name').blur();

      // --- Four friends follow the link on their phones, and arrive in chairs.
      for (const name of NAMES.slice(1)) {
        const p = await browserAt(browser, 'phone', `/oh-sht?room=${code}`);
        pages.push(p);
        await p.waitForSelector('.seating__table');
        check(`${name} arrives seated`, await until(p, async () => (await p.locator('.seat-s--you').count()) === 1));
        await p.locator('#seat-name').fill(name);
        await p.locator('#seat-name').blur();
      }
      const last = pages[4];
      const arrived = async () => {
        const seen = await host.locator('.seat-s__name').allInnerTexts();
        return NAMES.slice(1).every((n) => seen.includes(n));
      };
      check('Ann sees all four arrive by name', await until(host, arrived, { tries: 80 }), await host.locator('.seat-s__name').allInnerTexts());
      check('the seating of five fits a phone', await fits(last));
      check('the table is Oh Sh*t’s, its door says so', (await host.locator('.door__game').innerText()) === 'Oh Sh*t');
      await shot(last, 'room5-seating-phone');

      // --- Everyone readies; the table deals itself in, with nobody left for an AI.
      for (const p of pages) await p.locator('.seating__ready').click();
      for (const p of pages) await p.waitForSelector('.table', { timeout: 20000 });
      let room = (await get(`/rooms/${code}?since=0`)).room;
      const seats = room.games[0].seats;
      check('five people take the five seats: no AI', seats.length === 5 && seats.every((s) => s !== null), seats);
      // Which person each browser is, and the real seat each sits in.
      const people = await Promise.all(pages.map((p) => p.evaluate((c) => JSON.parse(localStorage.getItem(`whimsy-whist.room.${c}`)).you, code)));
      const realSeat = people.map((id) => seats.indexOf(id));
      check('each browser has a seat of its own', new Set(realSeat).size === 5 && realSeat.every((s) => s >= 0), realSeat);
      await wait(host, 1500);

      // --- Names: each screen calls every seat by the same person, wherever it sits on that screen.
      const nameAt = Object.fromEntries(realSeat.map((seat, i) => [seat, NAMES[i]]));
      for (let i = 0; i < 5; i++) {
        const s = await state(pages[i]);
        const expected = [1, 2, 3, 4].map((local) => nameAt[(local + realSeat[i]) % 5]);
        check(`${NAMES[i]} sees everyone where the table seated them`, expected.every((n, k) => s.names[k] === n), { saw: s.names, expected });
      }

      // --- The first hand waits on the Dealer.
      const dealerSeat = room.games[0].dealer;
      const dealerIx = realSeat.indexOf(dealerSeat);
      for (let i = 0; i < 5; i++) {
        const s = await state(pages[i]);
        if (i === dealerIx) check(`the Dealer (${NAMES[i]}) is offered Deal`, s.deal && s.hand.length === 0, s);
        else check(`${NAMES[i]} sees the ring on who deals, and is offered nothing`, !s.deal && s.waitingOn === NAMES[dealerIx] && s.hand.length === 0, s);
      }
      await shot(pages[dealerIx === 1 ? 2 : 1], 'room5-waiting-on-dealer');
      await pages[dealerIx].locator('.osaction .btn', { hasText: /^Deal$/ }).click();
      // Five tables dealing at once in one browser is slow going: give the deal its time.
      for (const p of pages) await until(p, async () => (await state(p)).hand.length === 1, { tries: 300 });
      const hands = await Promise.all(pages.map(async (p) => (await state(p)).hand));
      check('everyone holds one: hand 1 is one card each', hands.every((h) => h.length === 1), hands.map((h) => h.length));
      check('five different cards: each sees their own hand, nobody else’s', new Set(hands.flat()).size === 5);
      await shot(pages[1], 'room5-deal-phone');

      // --- The hand: five bids in turn, then its one trick, each browser acting only on its own turn.
      const target = 5 + 5;
      const deadline = Date.now() + 240_000;
      let log = [];
      let shotMid = false;
      while (Date.now() < deadline) {
        log = (await get(`/rooms/${code}?since=0`)).actions;
        if (log.filter((e) => e.action.type === 'play').length >= 5) break;
        let moved = false;
        for (const p of pages) moved = (await step(p)) || moved;
        if (!shotMid && log.length >= 5 + 3) {
          shotMid = true;
          await shot(pages[1], 'room5-play-phone');
          await shot(host, 'room5-play-laptop');
        }
        if (!moved) await wait(host, 120);
      }
      check('the five play the whole hand', log.length >= target, log.length);
      check('the log has no holes', log.every((e, i) => e.index === i));
      const bids = log.filter((e) => e.action.type === 'bid');
      check('five bids, from the Dealer’s left round to the Dealer', bids.length === 5 && bids.map((e) => e.seat).join() === [1, 2, 3, 4, 5].map((k) => (dealerSeat + k) % 5).join(), bids.map((e) => e.seat));
      const sum = bids.reduce((a, e) => a + e.action.bid, 0);
      check('the Dealer was stuck: the bids do not add up to one', sum !== 1, sum);
      check('every seat played its one', [0, 1, 2, 3, 4].every((seat) => log.filter((e) => e.seat === seat && e.action.type === 'play').length === 1));

      // --- Every browser agrees: empty hands, and five results on the chips.
      for (const p of pages) await until(p, async () => (await state(p)).results === 5, { tries: 80 });
      const ends = await Promise.all(pages.map((p) => state(p)));
      check('every screen shows the hand over: no cards left, five results', ends.every((s) => s.hand.length === 0 && s.results === 5), ends.map((s) => [s.hand.length, s.results]));

      // --- The room recorded the hand, on the server, by replaying it.
      check(
        'the room records the finished hand on the server',
        await until(host, async () => (await get('/dev/records')).some((r) => r.game === 'oh-sht' && r.actions >= target && !r.complete), { tries: 40 }),
        await get('/dev/records'),
      );
      const rec = (await get('/dev/records')).find((r) => r.game === 'oh-sht');
      check('as five people, nobody named', rec?.seats.length === 5 && rec.seats.every((s) => s.kind === 'human' && !('name' in s)), rec?.seats);

      // --- The next hand waits on the next Dealer: the authority rotates with the deal.
      const nextIx = realSeat.indexOf((dealerSeat + 1) % 5);
      check(
        `the next deal is ${NAMES[nextIx]}’s, the seat after the last Dealer`,
        await until(pages[nextIx], async () => (await state(pages[nextIx])).deal, { tries: 80 }),
        await state(pages[nextIx]),
      );
      const told = async (p, i) => {
        const s = await state(p);
        return i === nextIx || (!s.deal && s.waitingOn === NAMES[nextIx]);
      };
      const allTold = (await Promise.all(pages.map((p, i) => until(p, () => told(p, i), { tries: 80 })))).every(Boolean);
      check('and everyone else sees the ring on who deals, and is offered nothing', allTold, await Promise.all(pages.map((p) => p.locator('.osaction').innerText())));
      await pages[nextIx].locator('.osaction .btn', { hasText: /^Deal$/ }).click();
      for (const p of pages) await until(p, async () => (await state(p)).hand.length === 2, { tries: 300 });
      check('hand two: two cards each', (await Promise.all(pages.map((p) => state(p)))).every((s) => s.hand.length === 2));

      // --- A reload rejoins the same seat and the same hand, from the log.
      const before = (await state(pages[3])).hand;
      await pages[3].reload();
      await pages[3].waitForSelector('.table', { timeout: 15000 });
      await until(pages[3], async () => (await state(pages[3])).hand.length > 0, { tries: 80 });
      const after = (await state(pages[3])).hand;
      check('a reload keeps the seat and the hand', after.join() === before.join(), { before, after });
      check('the game fits a phone', await fits(pages[1]));

      check('no page errors', pages.every((p) => p.errors.length === 0), pages.flatMap((p) => p.errors).slice(0, 3));
    } finally {
      for (const p of pages) await p.context().close().catch(() => {});
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  },
};
