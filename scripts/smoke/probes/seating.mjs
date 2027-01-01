// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A room's seating and stopping early, through the real UI (docs/flows.md: Arriving, the shuffle, Ghosts). A table
 * is for one game (the owner, 2026-10-25), so there is no ballot and no draw to see.
 *
 * Three people: a host on a short laptop window, a guest on a phone, and Sam,
 * who is only the API. It asserts:
 *
 * - following the link seats you, with your own name field focused;
 * - your name is edited in place, on your seat, and the others see it;
 * - the table shows its own game alone, and an invite says whose table it is, the game and how many are here;
 * - the strip says who the table is waiting on, then counts down;
 * - watching instead, and sitting back down;
 * - arriving mid-game, you watch it from the AI's chair, a tap from taking it;
 * - all Ready, the table deals its own game, undisputed;
 * - a majority voting to stop ends the game, and the table is back at seating
 *   saying so.
 */
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, uncovered, until, openTable } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// One past the room probe's port, so the two never share a server.
const PORT = Number(process.env.SMOKE_ROOMS_PORT ?? 8791) + 1;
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

async function browserAt(browser, view, path) {
  const ctx = await browser.newContext(VIEWS[view]);
  const page = await ctx.newPage();
  await page.addInitScript((url) => {
    window.__whimsyRoomsUrl = url;
    try {
      localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
      // The disclosure notice is a separate concern (see the privacy probe);
      // here it would just cover the table and break every click below.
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

const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight);
const status = (page) => page.locator('.strip__status').innerText().catch(() => '');
/** Where the band's two lasting doors sit: the wordmark and the gear (the game's name joins them at the deal). */
const doors = (page) =>
  page.evaluate(() =>
    ['.feltbar__home', '.feltbar__gear'].map((sel) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r ? [r.left, r.top, r.height].map(Math.round).join() : `no ${sel}`;
    }),
  );
export default {
  name: 'seating',
  async run({ browser, check }) {
    const server = spawn('npx', ['tsx', 'src/rooms/dev.ts'], { cwd: root, env: { ...process.env, ROOMS_PORT: String(PORT) }, stdio: 'ignore', detached: true });
    let keepAlive;
    try {
      check('the local rooms API starts', await apiUp());

      // --- The host opens Euchre, still at seating: the invite there opens
      // a plain fresh room (docs/plans/02-unify.md: "the invite is always
      // on the felt during seating").
      const a = await browserAt(browser, 'short', '/euchre');
      await a.waitForSelector('.seating__ready');
      check('a game with no house rules has no menu of them', (await a.locator('.seating__row--rules').count()) === 0);
      check('and the way to invite is in reach', (await uncovered(a.locator('.seating__row--invite'))) === true);
      await openTable(a);
      // Streamer-safe (roomCode.ts): the code leaves the address bar at once, and this tab keeps it.
      const code = await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'));
      check('the address bar never shows the room’s code', !a.url().includes(code ?? '-'), a.url());
      // The code is behind the table's door (docs/design.md: two doors), not in the band, and hidden until tapped.
      await a.locator('.feltbar__home').click();
      check('the room’s code is hidden behind the table’s door', !(await a.locator('.tablesheet__head').innerText()).includes(code));
      await a.locator('.tablesheet__reveal').click();
      check('until tapped', (await a.locator('.tablesheet__head').innerText()).includes(code));
      await a.reload();
      await a.waitForSelector('.seating__table');
      check('a reload comes back to the same table', (await a.evaluate(() => sessionStorage.getItem('whimsy-whist:room'))) === code && a.url().includes('?table'), a.url());
      await a.locator('#seat-name').fill('Host');
      await a.locator('#seat-name').press('Enter');

      // --- The guest follows the link: seated, name field focused.
      const b = await browserAt(browser, 'phone', `/euchre?room=${code}`);
      await b.waitForSelector('.seating__table');
      check('the guest arrives in a chair', await until(b, async () => (await b.locator('.seat-s--you').count()) === 1));
      check('with their name field focused', await until(b, () => b.evaluate(() => document.activeElement?.id === 'seat-name')));
      await b.locator('#seat-name').fill('Miriam');
      await b.locator('#seat-name').press('Enter');
      check('the name is edited in place, on your own seat', (await b.locator('.seat-s--you #seat-name').count()) === 1);
      check('the host sees Miriam at her seat', await until(a, async () => (await a.locator('.seat-s__name').allInnerTexts()).includes('Miriam'), { tries: 60 }));
      check('the invite is on everyone’s felt', (await uncovered(b.locator('.seating__row--invite'))) === true);

      // --- Sam arrives by the API alone, and keeps being seen.
      const sam = await api('POST', `/rooms/${code}/join`, { name: 'Sam' });
      keepAlive = setInterval(() => void fetch(`${API}/rooms/${code}?token=${sam.token}`).catch(() => {}), 4000);
      // A table is for one game (the owner, 2026-10-25): its screen says it, large.
      check('the screen names the table’s game: Euchre', (await b.locator('.seating__title').innerText()) === 'Euchre');
      check('no game to vote for at seating', (await b.locator('.seating .games__tile').count()) === 0);
      // The top row is one row, at the table and in a game: the doors don't move when the cards are dealt.
      const seatedDoors = await doors(b);
      await b.locator('.feltbar__home').click();
      check('the wordmark is the way Home, and a real table asks first, in its sheet', (await b.locator('.tablesheet__home').count()) === 1);
      await b.keyboard.press('Escape');
      check('its sheet closes again', await until(b, async () => (await b.locator('.tablesheet__home:visible').count()) === 0));
      // The QR code (the owner, 2026-10-26): a card turned up only on a tap, since a code on screen is a room anyone
      // watching could join (streamer-safe, roomCode.ts).
      check('no code is on screen unasked', (await b.locator('.invite__qr').count()) === 0);
      check('an invite says whose table, the game and how many are here', await until(b, async () => /^You’re at Host’s table · Euchre · 3 here$/.test(await b.locator('.seating__invited').innerText()), { tries: 60 }), await b.locator('.seating__invited').innerText());
      await b.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await b.locator('.seating__row--invite').click();
      check('Invite friends shows no code either, only the two ways', (await b.locator('.invite__qr').count()) === 0 && (await b.locator('.invite__copy').count()) === 1 && (await b.locator('.invite__show').count()) === 1);
      await b.locator('.invite__copy').click();
      check('Copy link puts it on the clipboard', await until(b, async () => /Link copied/.test(await b.locator('.invite__copy').innerText()), { tries: 20 }));
      check('and never on the screen', (await b.locator('.invite__qr').count()) === 0 && !(await b.locator('body').innerText()).includes(code));
      check('the link itself', (await b.evaluate(() => navigator.clipboard.readText())).endsWith(`/euchre?room=${code}`));
      await b.locator('.invite__show').click();
      check('Show QR code, a tap of its own, shows it', await until(b, async () => (await b.locator('.invite__qr').count()) === 1, { tries: 20 }));
      const tilt = await b.locator('.invite__card').evaluate((el) => getComputedStyle(el).transform + getComputedStyle(el).rotate);
      check('and it lies straight', tilt === 'nonenone', tilt);
      await shot(b, 'seating-phone-qr');
      check('the way out says Back to Table', (await b.locator('.sheet__head .btn').innerText()) === 'Back to Table');
      await b.locator('.sheet__head .btn').click();
      await b.waitForSelector('.invite', { state: 'detached' });
      await shot(b, 'seating-phone-guest');

      // --- The shuffle, from the middle of the table.
      check('the shuffle is in the middle of the table', (await b.locator('.seating__middle .seating__row--shuffle').count()) === 1);

      await b.locator('.seating__row--shuffle').click();

      // --- Watching instead, and sitting back down.
      await b.locator('.seating__ghost').click();
      check('watch instead: off the table', await until(b, async () => /watching/i.test(await status(b))));
      await b.getByRole('button', { name: 'Sit down' }).click();
      check('sit down: back at a seat', await until(b, async () => (await b.locator('.seating__table .seat-s--you').count()) === 1));
      // --- Partners at Hard (docs/backlog.md, phase A): in Euchre, three people and one AI, the AI is someone's partner.
      check('an AI partnering a person starts at Hard', (await b.locator('.seat-s--pick').first().getAttribute('data-level')) === 'hard');
      // --- The AI picker (plan 17: anarchy): Miriam moves the AI one level on, for everyone, at once.
      await b.locator('.seat-s--pick').first().click();
      check('Miriam’s tap moves the AI on to Easy, on her screen', (await b.locator('.seat-s--pick').first().getAttribute('data-level')) === 'easy');
      check('and on the host’s: no vote, no secret', await until(a, async () => (await a.locator('.seat-s--pick').first().getAttribute('data-level')) === 'easy', { tries: 40 }));
      check('the host’s strip says Miriam did it, to an AI not yet named', await until(a, async () => /Miriam set an AI to Easy/.test(await a.locator('.strip').innerText()), { tries: 20 }), await a.locator('.strip').innerText());
      check('every AI seat at seating is just "AI"', (await a.locator('.seat-s--pick .seat-s__name').allInnerTexts()).every((t) => t === 'AI'), await a.locator('.seat-s--pick .seat-s__name').allInnerTexts());

      // --- Ready. The strip names who is left.
      await a.locator('.seating__ready').click();
      await api('POST', `/rooms/${code}/table`, { token: sam.token, type: 'ready', ready: true });
      check('the strip says who the table is waiting on', await until(a, async () => /Waiting on Miriam/.test(await status(a)), { tries: 40 }), await status(a));
      check('seating fits a phone', await fits(b));
      check('seating fits a short laptop window', await fits(a));
      await shot(b, 'seating-phone');
      await shot(a, 'seating-short');
      await b.locator('.seating__ready').click();
      // The secret ballot: the countdown says nothing about whether the vote is split.
      check('once all are ready: a countdown that keeps the ballot secret', await until(b, async () => /^Sitting in \d/.test(await status(b)), { tries: 40 }), await status(b));
      await shot(b, 'seating-phone-countdown');

      // --- No draw: the table deals its own game.
      await b.waitForSelector('.table', { timeout: 15000 });
      const game = (await api('GET', `/rooms/${code}`)).room.games[0];
      check('the table deals its own game, undisputed', game?.game === 'euchre' && game?.draw.disputed === false, game?.draw);
      // Partner or not: a level someone set is the AI's everywhere.
      check('the AI plays at the level Miriam set, with no draw for it', game?.levels.filter((l) => l !== null).join() === 'easy', game?.levels);
      check('the door names the game being played', (await b.locator('.door__game').innerText()) === 'Euchre');
      const playedDoors = await doors(b);
      check('the top row sits in a game exactly where it sat at the table', seatedDoors.join(' ') === playedDoors.join(' '), { seatedDoors, playedDoors });

      // --- Mid-game, any player moves an AI on, and every screen sees it at once.
      await shot(b, 'seating-phone-midgame');
      await b.locator('.kit-name__text--pick').first().click();
      // The refresh shows names only (the owner's board, item 4): the level is read from the seat, as the felt keeps it.
      const aiText = async (p) => {
        const el = p.locator('.kit-name__text--ai').first();
        const t = (await el.innerText()).trim();
        const level = await el.getAttribute('data-level');
        return t.includes('\n') || !level ? t : `${t}\n${level[0].toUpperCase()}${level.slice(1)}`;
      };
      check('mid-game, Miriam moves the AI on: Easy to Medium', /\nMedium$/.test(await aiText(b)), await aiText(b));
      check('and the host sees it too', await until(a, async () => /\nMedium$/.test(await aiText(a)), { tries: 40 }), await aiText(a));
      check('with who did it in the strip', await until(a, async () => /Miriam set \w+ to Medium/.test(await a.locator('.strip').innerText()), { tries: 20 }), await a.locator('.strip').innerText());
      check('and the table plays it at Medium now', (await api('GET', `/rooms/${code}`)).room.games[0].levels.filter((l) => l !== null).join() === 'medium');

      // --- Someone arriving mid-game watches it from the AI's chair (the owner, 2026-10-26), with a tap to take it.
      const c = await browserAt(browser, 'phone', `/euchre?room=${code}`);
      check('arriving mid-game: the game itself, from the AI’s chair', await until(c, async () => (await c.locator('.stage__watched .table').count()) === 1, { tries: 60 }));
      check('the strip says whose hand', /^You’re watching .+’s hand\.$/.test(await status(c)), await status(c));
      check('a tap would take the AI’s seat', /^Take .+’s seat$/.test(await c.locator('.takeseat__btn').innerText()));
      check('the watching view fits a phone', await fits(c));
      await shot(c, 'seating-phone-watching');
      await c.context().close();

      // --- Stopping early: two of three.
      await a.waitForSelector('.table', { timeout: 15000 });
      // Ending the game is behind the table's door; a vote to end is news, so the strip says it.
      await a.locator('.feltbar__title').click();
      await a.locator('.tablesheet__end').click();
      await a.keyboard.press('Escape');
      check('a vote to end shows on everyone’s strip, by name', await until(b, async () => / votes to end the game/.test(await b.locator('.strip__meta').innerText().catch(() => '')), { tries: 60 }));
      await shot(b, 'seating-phone-stopvote');
      await b.locator('.feltbar__title').click();
      check('and the table’s door counts it too', /1 of 3 want to end it/.test(await b.locator('.sheet').innerText()));
      await b.locator('.tablesheet__end').click();
      check('a majority stops the game: back to seating', await until(b, async () => (await b.locator('.seating__table').count()) === 1, { tries: 60 }));
      check('and the strip says it was stopped', await until(b, async () => /stopped early/.test(await b.locator('.strip__score').innerText()), { tries: 20 }));
      await shot(b, 'seating-phone-after');

      check('no page errors', a.errors.length === 0 && b.errors.length === 0, [...a.errors, ...b.errors]);
      await a.context().close();
      await b.context().close();
    } finally {
      clearInterval(keepAlive);
      try {
        process.kill(-server.pid, 'SIGTERM');
      } catch {
        server.kill('SIGTERM');
      }
    }
  },
};
