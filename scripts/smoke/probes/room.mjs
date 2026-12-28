// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Two browsers, one room: multiplayer end to end, through the real UI.
 *
 * It runs its own rooms API (`src/rooms/dev.ts`, in memory) and points the
 * built site at it. The host opens a room from Hearts' settings; a guest on a
 * phone follows the link and arrives seated; both name themselves, someone
 * shuffles, both ready up, and the table deals with the AI in the two empty
 * seats. Then both play through the pass and into the tricks. It asserts:
 *
 * - you arrive seated, there is no Start button, and the table fits a phone;
 * - the table says who it's waiting on, and counts down once all are ready;
 * - each table names the other player where they sit, and the AI by compass;
 * - each browser sees its own hand at the bottom (the guest's game is
 *   rotated so seat 2 is "you"), and the two hands are different cards;
 * - the AI seats are played, by the host's browser, and land in the log;
 * - both browsers agree with the log;
 * - a reload rejoins the same seat and hand, and leaving goes back to solo.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, until, wait, tapCard } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Its own port, offset from the preview's so parallel suites never share one.
const PORT = Number(process.env.SMOKE_ROOMS_PORT ?? 8791);
const API = `http://localhost:${PORT}`;

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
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
      // The disclosure notice is a separate concern (see the privacy probe);
      // here it would just cover the table and break every click below.
      localStorage.setItem('whimsy-whist:disclosed:v3', '1');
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

/** Local seats 0–3 are bottom, left, top, right; `labels` reads them in that order. */
const reorder = (names) => names;

/** Seat labels on the Hearts table, by where they sit. */
const labels = (page) =>
  page.evaluate(() =>
    Object.fromEntries(['bottom', 'left', 'top', 'right'].map((p) => [p, document.querySelector(`.hseat--${p} .hseat__name`)?.innerText ?? null])),
  );

const state = (page) =>
  page.evaluate(() => ({
    hand: [...document.querySelectorAll('.hhand [data-card]')].map((e) => e.dataset.card),
    mine: !!document.querySelector('.hseat--bottom.hseat--active'),
    pickable: document.querySelectorAll('.hhand .card--playable:not(.card--selected)').length,
    picked: document.querySelectorAll('.hhand .card--selected').length,
    passButton: [...document.querySelectorAll('.haction .btn')].find((b) => /^(Pass|Choose)/.test(b.innerText))?.innerText ?? null,
    /* Every deal waits on the Dealer: Deal on their screen, only the ring on their name on everyone else's. */
    deal: [...document.querySelectorAll('.haction .btn')].some((b) => b.innerText === 'Deal'),
    waitingOn: document.querySelector('.haction').innerText.trim() === '' ? (document.querySelector('.htable .kit-name__text--waiting')?.innerText.trim() ?? null) : null,
  }));

/** One step for whoever is on turn at this table: deal, pick, confirm a pass, or play. */
async function step(page) {
  const s = await state(page);
  if (s.deal) {
    await page.locator('.haction .btn', { hasText: /^Deal$/ }).click();
    return true;
  }
  // The pass is open to everyone at once, turn or not (a simultaneous decision).
  if (s.passButton) {
    // Every third card, as the Hearts probe does: a chosen card lifts and
    // covers the edge of its neighbour.
    if (s.picked < 3 && s.pickable > 0) await tapCard(page.locator('.hhand .card--playable').nth(s.picked * 3));
    else if (s.picked === 3) await page.locator('.haction .btn--play').click();
    return true;
  }
  if (!s.mine) return false;
  if (s.pickable > 0) {
    await tapCard(page.locator('.hhand .card--playable').first());
    return true;
  }
  return false;
}

export default {
  name: 'room',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    try {
      check('the local rooms API starts', await apiUp());

      // --- The host opens Hearts, still at seating (no deal yet): Settings'
      // invite there opens a plain fresh room, the same as it always has
      // (docs/plans/02-unify.md: "the invite is always on the felt during
      // seating"; the *seeded* mid-hand promotion is `seating.mjs`'s to
      // cover — someone arriving mid-game there).
      // The first Dealer is drawn by lot (docs/flows.md), so a fresh room may
      // give the first deal to an AI. That AI deals by itself; then a new room,
      // until a person is drawn, so the person-dealer checks below always run.
      let a, b, code, view, seats, hostSeat, guestSeat;
      for (let attempt = 1; ; attempt++) {
        a = await browserAt(browser, 'laptop', '/hearts');
        await a.waitForSelector('.seating__ready');
        await a.locator('.invitecard__card').click();
        await a.waitForURL(/\?table/, { timeout: 15000 });
        await a.waitForSelector('.seating__table');
        // Streamer-safe (roomCode.ts): the code leaves the address bar at once, and this tab keeps it.
        code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
        check('the host lands at the seating of a new room', /^[0-9A-Z]{6}$/.test(code ?? ''), a.url());
        check('and the address bar does not show its code', !a.url().includes(code ?? '-'), a.url());
        check('the host arrives seated', await until(a, async () => (await a.locator('.seat-s--you').count()) === 1));
        check('with no name yet, the host’s own seat asks for one', await until(a, () => a.evaluate(() => document.activeElement?.id === 'seat-name')));
        await a.locator('#seat-name').fill('Host');
        await a.locator('#seat-name').blur();

        // --- The guest follows the link on a phone. They arrive in a chair.
        b = await browserAt(browser, 'phone', `/hearts?room=${code}`);
        await b.waitForSelector('.seating__table');
        check('following the link seats you — no picking a chair', await until(b, async () => (await b.locator('.seat-s--you').count()) === 1));
        check('the table fits a phone between games', await fits(b));
        await b.locator('#seat-name').fill('Guest');
        await b.locator('#seat-name').blur();
        check('the host sees the guest arrive by name', await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Guest'), { tries: 60 }));
        // A table is for one game (the owner, 2026-10-25): its card alone, no ballot.
        check('the table shows its own game in the door, and no other to vote for', (await a.locator('.seating .games__tile').count()) === 0 && (await a.locator('.door__game').innerText()) === 'Hearts');
        // An invite says so (F2 A): whose table, which game, how many here, until Ready.
        const invited = await b.locator('.seating__invited').innerText();
        check('the guest is told whose table it is, the game and how many are here', /^You’re at Host’s table · Hearts · 2 here$/.test(invited), invited);
        check('the host is told nothing of the kind', (await a.locator('.seating__invited').innerText()) === '');
        check('the table says this game will be recorded (nobody is Private)', (await api('GET', `/rooms/${code}?since=0`)).room.recorded === true);
        await shot(b, 'room-seating-guest-phone');

        // --- Anyone may shuffle; the host has no special button.
        check('there is no Start button: the host is just a player', (await a.getByRole('button', { name: 'Start' }).count()) === 0);
        await b.locator('.seating__shuffle').click();
        await a.locator('.seating__ready').click();
        check('the table says who it is waiting on', await until(a, async () => /Waiting on Guest/.test(await a.locator('.strip__status').innerText()), { tries: 40 }), await a.locator('.strip__status').innerText());
        await shot(a, 'room-seating-host');
        await b.locator('.seating__ready').click();
        check('once everyone is ready, the table counts down, naming no game (the ballot is secret)', await until(b, async () => /^Sitting in \d/.test(await b.locator('.strip__status').innerText()), { tries: 40 }));

        await a.waitForSelector('.table', { timeout: 20000 });
        await b.waitForSelector('.table', { timeout: 20000 });
        view = (await api('GET', `/rooms/${code}?since=0`)).room;
        seats = view.games[0].seats;
        hostSeat = seats.indexOf(0);
        guestSeat = seats.indexOf(1);
        check('the two empty seats go to the AI', seats.filter((s) => s === null).length === 2, seats);
        await wait(a, 3000);

        // --- Each table names the other player where they sit, and the AI by compass.
        const la = await labels(a);
        const lb = await labels(b);
        // Each screen's labels, by REAL seat. Compass names are relative, so at a
        // real card night "East" meant a different seat on each phone; every
        // seat must now be called the same thing on every screen.
        const byReal = (labels, mine) => Object.fromEntries(reorder(Object.values(labels)).map((name, local) => [(local + mine) % 4, name]));
        const ra = byReal(la, hostSeat);
        const rb = byReal(lb, guestSeat);
        check('the host sees the guest where the table seated them', ra[guestSeat] === 'Guest' && ra[hostSeat] === 'You', la);
        check('the guest sees the host where the table seated them', rb[hostSeat] === 'Host' && rb[guestSeat] === 'You', lb);
        const aiReal = [0, 1, 2, 3].filter((s) => s !== hostSeat && s !== guestSeat);
        check('each AI has the same name on both screens', aiReal.every((s) => ra[s] === rb[s] && !/^(West|North|East)$/.test(ra[s])), { host: ra, guest: rb });
        check('the game fits a phone', await fits(b));
        if (seats[view.games[0].dealer] !== null || attempt === 6) break;
        check('an AI drawn as the first Dealer deals by itself', await until(a, async () => (await api('GET', `/rooms/${code}?since=0`)).room.games[0].dealt === true, { tries: 80 }));
        await a.context().close();
        await b.context().close();
      }

      // --- The first hand waits for the Dealer: Deal on their screen only.
      const dealerId = seats[view.games[0].dealer];
      const [dealerPage, otherPage] = dealerId === 1 ? [b, a] : [a, b];
      const dealerName = dealerId === 1 ? 'Guest' : 'Host';
      check('the game has not been dealt yet', view.games[0].dealt === false, view.games[0]);
      check('a person deals the first hand', dealerId === 0 || dealerId === 1, { seats, dealer: view.games[0].dealer });
      const sd = await state(dealerPage);
      let so = await state(otherPage);
      check('before the deal, nobody holds a card', sd.hand.length === 0 && so.hand.length === 0, { dealer: sd.hand.length, other: so.hand.length });
      check('the Dealer’s screen offers Deal', sd.deal, sd);
      check('everyone else’s rings who deals, and says and offers nothing', !so.deal && so.waitingOn === dealerName, so);
      await shot(otherPage, 'room-waiting-on-dealer');
      await shot(dealerPage, 'room-dealer-deals');
      // Well past any beat: a present Dealer is waited on, not dealt for.
      await wait(a, 2500);
      so = await state(otherPage);
      check('nobody deals for a Dealer who is here', so.hand.length === 0 && !so.deal, so);
      await dealerPage.locator('.haction .btn', { hasText: /^Deal$/ }).click();
      check('the room hears the deal', await until(a, async () => (await api('GET', `/rooms/${code}?since=0`)).room.games[0].dealt === true, { tries: 40 }));
      await until(otherPage, async () => (await state(otherPage)).hand.length === 13, { tries: 60 });
      await wait(a, 2500);

      let sa = await state(a);
      let sb = await state(b);
      check('the host is dealt thirteen', sa.hand.length === 13, sa.hand.length);
      check('the guest is dealt thirteen', sb.hand.length === 13, sb.hand.length);
      check('each sees their own hand, not the host’s', sa.hand.filter((c) => sb.hand.includes(c)).length === 0, { host: sa.hand, guest: sb.hand });
      await shot(a, 'room-host-deal');
      await shot(b, 'room-guest-deal');

      // --- The pass is a simultaneous decision: both choose at once, whoever's
      // turn it is. (At a real card night, passing went round one at a time.)
      const dealDeadline = Date.now() + 30_000;
      while (Date.now() < dealDeadline && !((await state(a)).passButton && (await state(b)).passButton)) {
        await step(a);
        await step(b);
        await wait(a, 150);
      }
      const [pa, pb] = [await state(a), await state(b)];
      check('both players can choose their pass at once', !!pa.passButton && !!pb.passButton, { host: pa.passButton, guest: pb.passButton });
      // Both are ringed, both still owing a pass; whoever also sees another seat ringed is not the one the engine is at.
      check('both are ringed: the table waits on each', pa.mine && pb.mine, { host: pa.mine, guest: pb.mine });
      const elsewhere = (page) => page.locator('.hseat:not(.hseat--bottom) .kit-name__text--waiting').count();
      const offTurn = (await elsewhere(a)) > 0 ? a : (await elsewhere(b)) > 0 ? b : null;
      if (check('someone is choosing off their turn', offTurn !== null)) {
        for (let i = 0; i < 3; i++) await tapCard(offTurn.locator('.hhand .card--playable').nth(i * 3));
        await offTurn.locator('.haction .btn--play').click();
        check('and can confirm it before their turn comes', await until(offTurn, async () => /Your three are chosen|pass/i.test(await offTurn.locator('.strip__status').innerText()) && (await state(offTurn)).passButton === null, { tries: 20 }));
      }

      // --- Play: both browsers act whenever it is their turn, until three tricks are in.
      const target = 4 + 12;
      const deadline = Date.now() + 120_000;
      let log = [];
      while (Date.now() < deadline) {
        log = (await api('GET', `/rooms/${code}?since=0`)).actions;
        if (log.length >= target) break;
        const moved = (await step(a)) | (await step(b));
        if (!moved) await wait(a, 150);
      }
      check('the room gets through the pass and three tricks', log.length >= target, log.length);
      check('the log has no holes', log.every((e, i) => e.index === i), log.map((e) => e.index));
      const bySeat = [0, 1, 2, 3].map((seat) => log.filter((e) => e.seat === seat));
      check('every seat passed', bySeat.every((acts) => acts.some((e) => e.action.type === 'pass')), bySeat.map((x) => x.length));
      const aiSeats = seats.map((p, i) => (p === null ? i : -1)).filter((i) => i >= 0);
      check('the AI seats played', aiSeats.every((i) => bySeat[i].some((e) => e.action.type === 'play')));

      // --- Both browsers agree with the log. Let the last trick settle first.
      await wait(a, 2500);
      const final = (await api('GET', `/rooms/${code}?since=0`)).actions;
      const plays = (seat) => final.filter((e) => e.seat === seat && e.action.type === 'play').length;
      sa = await state(a);
      sb = await state(b);
      check('the host’s hand matches what the log says they played', sa.hand.length === 13 - plays(hostSeat), { hand: sa.hand.length, played: plays(hostSeat) });
      check('the guest’s hand matches what the log says they played', sb.hand.length === 13 - plays(guestSeat), { hand: sb.hand.length, played: plays(guestSeat) });
      const played = new Set(final.filter((e) => e.action.type === 'play').map((e) => e.action.card));
      check('no card anyone played is still in a hand', [...sa.hand, ...sb.hand].every((c) => !played.has(c)));
      await shot(a, 'room-host-play');
      await shot(b, 'room-guest-play');

      // --- A reload rejoins the same seat and the same hand, from the log.
      const handBefore = (await state(b)).hand;
      await b.reload();
      await b.waitForSelector('.table', { timeout: 15000 });
      await until(b, async () => (await state(b)).hand.length > 0);
      const handAfter = (await state(b)).hand;
      check('a reload keeps the guest’s seat and hand', handAfter.join() === handBefore.join(), { before: handBefore, after: handAfter });

      // --- Game over: the winners gloat on a podium (the top three), then everyone moves on.
      // The report is what a browser sends when its copy of the game ends.
      const hostToken = await a.evaluate((c) => JSON.parse(localStorage.getItem(`whimsy-whist.room.${c}`)).token, code);
      await api('POST', `/rooms/${code}/table`, { token: hostToken, type: 'over', game: 0, winners: [guestSeat], lastDealer: 0 });
      check('game over: the winner gloats on their own screen', await until(b, async () => (await b.locator('.gameover__headline').innerText().catch(() => '')) === 'You win!', { tries: 60 }));
      check('game over: and is named on everyone else’s', await until(a, async () => (await a.locator('.gameover__headline').innerText().catch(() => '')) === 'Guest wins!', { tries: 60 }));
      // Game over is a scoresheet of everyone at the table.
      const places = (await a.locator('.gameover__place').allInnerTexts()).map((t) => t.toUpperCase());
      check('game over: the paper lists every seat, first down', places.length === 4 && places.join() === '1ST,2ND,3RD,4TH', places);
      check('game over: confetti lies on the felt, under the stage', (await a.locator('.felt > .confetti i').count()) > 0);
      await shot(b, 'room-gameover-podium');
      check('game over: the winner is marked first', /Guest/.test(await a.locator('.gameover__row').first().innerText()));
      check('game over: it says when the table moves on', /Back to the table in \d+s/.test(await a.locator('.gameover__clock').innerText()));
      check('game over: fits a phone', await fits(b));
      check('game over offers Home beside Next game (N2 B)', (await b.locator('.gameover__home').count()) === 1 && (await b.locator('.gameover__home').getAttribute('href')) === '/');
      await shot(b, 'room-gameover-phone');
      await a.locator('.gameover__onward').click();
      check('game over: a vote to move on is counted', await until(b, async () => /1 of 2/.test(await b.locator('.gameover__onward').innerText())));
      await b.locator('.gameover__onward').click();
      check('game over: most voting moves the table on to seating', await until(a, async () => (await a.locator('.seating__table').count()) === 1, { tries: 60 }));

      // --- In a room, the table's door is the way around (the getting-around board): Home, asked once.
      await b.locator('.feltbar__title').click();
      const offered = await b.evaluate(() => [...document.querySelectorAll('.sheet .btn')].map((e) => e.innerText));
      check('the band shows the wordmark and the game', /tiny.*deal/.test(await b.locator('.feltbar__home .door__mark').innerText()) && (await b.locator('.feltbar__title .door__game').innerText()) === 'Hearts');
      check('its sheet offers Home, and no separate Leave', offered.includes('Home') && !offered.includes('Leave the table'), offered);
      check('and neither a new game nor another room', !offered.some((t) => /New game|Play with friends/.test(t)), offered);
      await b.getByRole('button', { name: 'Home', exact: true }).click();
      check('going anywhere from a real table asks first, since it leaves it', (await b.getByRole('button', { name: 'Stay' }).count()) === 1);
      await b.getByRole('button', { name: 'Leave', exact: true }).click();
      await b.waitForSelector('.splash__games', { timeout: 15000 });
      check('leaving lands on the splash, all games', new URL(b.url()).pathname === '/', b.url());

      check('no page errors', a.errors.length === 0 && b.errors.length === 0, [...a.errors, ...b.errors]);
      await a.context().close();
      await b.context().close();
    } finally {
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  },
};
