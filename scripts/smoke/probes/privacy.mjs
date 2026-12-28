// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Recording, end to end from the browser (docs/records.md): the one-time
 * disclosure notice, Settings' three levels, and what a finished solo game
 * actually sends.
 *
 * The real archive is not reachable from here, so every request is routed to
 * a fake one that always answers 200 and remembers what it was sent — the
 * server side (replay validation, the three levels, room recording) is
 * `src/rooms/records.test.ts` and `src/rooms/rooms.test.ts`'s job; this is
 * only "does the browser send the right thing, and only once".
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, VIEWS, shot, wait, settingsTab } from '../lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WHIST_KEY = 'whimsy-whist:whist:v2';
const RECORDS_URL = 'http://records.invalid';

/**
 * A local table is a room now (docs/plans/02-unify.md): a resumed save is
 * seeded straight into play, but a truly fresh landing opens at seating and
 * needs its Ready (and, if it's yours, Deal) tap before `.table` appears.
 * Never called while the disclosure notice's backdrop is up — that covers
 * the tap, so callers who haven't dismissed it yet reach `.table` some
 * other way first.
 */
async function toTable(page) {
  await page.waitForSelector('.table, .seating__ready');
  if (await page.locator('.seating__ready').count()) {
    await page.locator('.seating__ready').click();
    await page.waitForSelector('.table');
  }
  const dealBtn = page.getByRole('button', { name: 'Deal', exact: true });
  if (await dealBtn.count()) await dealBtn.click();
}

/**
 * A page whose storage holds `saves` before the app first reads it, pointed
 * at a fake records server. Returns the page and the requests it received.
 * `saves` always includes the disclosure notice already seen, so the notice
 * never blocks reaching the table here — the first-load test below opens the
 * page itself instead, to see the notice before dismissing it.
 */
async function openWith(browser, view, saves = {}, { skipToTable = false } = {}) {
  const ctx = await browser.newContext(VIEWS[view]);
  const page = await ctx.newPage();
  const requests = [];
  // Visits are counted apart (src/ui/visits.ts): `requests` is only what the archive gets.
  const visits = [];
  await page.route(`${RECORDS_URL}/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      let body = null;
      try {
        body = JSON.parse(req.postData() ?? '{}');
      } catch {
        /* left null: a probe that hits this should fail on the body checks */
      }
      const path = new URL(req.url()).pathname;
      if (path === '/visits') visits.push(body);
      else requests.push({ path, body });
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'x', index: 0, complete: true, unlinked: 0, deleted: 0 }) });
  });
  await page.addInitScript(
    ({ url, saves }) => {
      window.__whimsyRoomsUrl = url;
      try {
        localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
        for (const [k, v] of Object.entries(saves)) localStorage.setItem(k, v);
      } catch {
        /* the probe fails loudly below */
      }
    },
    { url: RECORDS_URL, saves },
  );
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto(BASE + '/german-whist');
  if (!skipToTable) await toTable(page);
  return { page, requests, visits };
}

/**
 * A save one action short of `finished`'s own — resumable (docs/plans/02-
 * unify.md: an over game never is), and one legal move from ending live, so
 * the browser can actually finish it and exercise the real submit path
 * (`GameShell`'s effect, fired the moment `net.local` and `record` are both
 * true) instead of the old "resume a finished save" shortcut this retires.
 */
function almostFinished(seed) {
  const full = JSON.parse(execFileSync('npx', ['tsx', 'scripts/smoke/finished.ts', String(seed)], { cwd: root, encoding: 'utf8' }).trim());
  return JSON.stringify({ ...full, actions: full.actions.slice(0, -1) });
}

/** Play out whatever is left of the resumed deal: the AI plays itself; a card
 *  here is yours to click. Stops once a record request has landed. */
async function letItFinish(page, requests, tries = 80) {
  for (let i = 0; i < tries && requests.length === 0; i++) {
    const playable = page.locator('.hand .card--playable');
    if (await playable.count()) await playable.first().click({ position: { x: 8, y: 30 } });
    await wait(page, 150);
  }
}

export default {
  name: 'privacy',
  async run({ browser, check }) {
    const finished = almostFinished(99);

    // --- On a laptop the notice is centered on the table, not the window, whose right holds the side panel.
    {
      const { page } = await openWith(browser, 'laptop', {}, { skipToTable: true });
      await page.waitForSelector('.disclosure__card');
      await wait(page, 300);
      const at = await page.evaluate(() => {
        const mid = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
        const felt = document.querySelector('.felt').getBoundingClientRect();
        const card = document.querySelector('.disclosure__card').getBoundingClientRect();
        return { felt: mid(felt), card: mid(card), window: innerWidth / 2 };
      });
      check('on a laptop the notice is centered on the felt', Math.abs(at.card.x - at.felt.x) < 2 && Math.abs(at.card.y - at.felt.y) < 2, at);
      check('which is not the window\'s middle here (the probe means something)', Math.abs(at.felt.x - at.window) > 20, at);
      await shot(page, 'privacy-notice-laptop');
      await page.context().close();
    }

    // --- First load: the disclosure notice, then Settings.
    {
      const { page, requests, visits } = await openWith(browser, 'phone', {}, { skipToTable: true });
      check('the disclosure notice is shown on first load', (await page.locator('.disclosure__card').count()) === 1);
      await wait(page, 300); // past the 150 ms fade-in, or the picture shows the table through the card
      await shot(page, 'privacy-notice');
      const notice = await page.evaluate(() => ({
        title: document.querySelector('.disclosure__title')?.textContent,
        lines: document.querySelectorAll('.disclosure__list li').length,
        buttons: [...document.querySelectorAll('.disclosure__card .btn')].map((b) => b.innerText),
      }));
      check('the notice is headed Privacy notice', notice.title === 'Privacy notice', notice.title);
      check('and says it in six lines', notice.lines === 6, notice.lines);
      check('its one button is Okay', notice.buttons.join() === 'Okay', notice.buttons);
      const card = await page.locator('.disclosure__card').boundingBox();
      check('the notice fits the phone', card.y >= 0 && card.y + card.height <= VIEWS.phone.viewport.height, card);
      check('no visit is counted before the notice is closed', visits.length === 0, visits);
      await page.locator('.disclosure__card').getByRole('button', { name: 'Okay' }).click();
      check('Okay dismisses it', (await page.locator('.disclosure__card').count()) === 0);
      await page.reload();
      await page.waitForSelector('.table, .seating__ready');
      check('a reload does not show it again', (await page.locator('.disclosure__card').count()) === 0);
      await wait(page, 500);
      check('one visit is counted, as new, however often the page opens', visits.length === 1 && visits[0].kind === 'new', visits);
      check('and it says nothing else', Object.keys(visits[0] ?? {}).sort().join() === 'channel,day,invited,kind', visits[0]);

      await page.goto(BASE + '/german-whist?notice');
      check('?notice shows it again', await page.waitForSelector('.disclosure__card').then(() => true, () => false));
      await page.locator('.disclosure__card').getByRole('button', { name: 'Okay' }).click();
      await page.locator('.feltbar__gear').click();

      await settingsTab(page, 'More');
      const settings = await page.evaluate(() => ({
        levels: [...document.querySelectorAll('.seg[aria-label="Privacy"] .seg__opt')].map((e) => e.innerText),
        hasDisclosure: document.body.innerText.includes('We also count visits, and keep only the totals.'),
        pageWide: document.documentElement.scrollWidth - innerWidth,
      }));
      check('Settings offers the three privacy levels', settings.levels.join() === 'Private,Default,Keep stats', settings.levels);
      check('and the disclosure text', settings.hasDisclosure);
      check('the settings sheet is no wider than the phone', settings.pageWide <= 0, settings.pageWide);
      await shot(page, 'privacy-settings');
      await page.locator('.seg[aria-label="Privacy"] .seg__opt', { hasText: 'Private' }).click();
      check('Private deletes the note of your visits', (await page.evaluate(() => localStorage.getItem('whimsy-whist:visits:v1'))) === null);
      check('no page errors', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
      check('a fresh game (not yet over) sends nothing', requests.length === 0, requests.length);
    }

    // --- Default: one anonymous record for a finished solo game, sent once.
    {
      const { page, requests, visits } = await openWith(browser, 'phone', { [WHIST_KEY]: finished, 'whimsy-whist:disclosed:v2': '1', 'whimsy-whist:disclosed:v3': '1' });
      await letItFinish(page, requests);
      check('a finished game sends exactly one record', requests.length === 1, requests.length);
      const first = requests[0];
      check('to POST /records', first?.path === '/records', first?.path);
      check('anonymous by default: no player id', first?.body?.seats?.[0] && (first.body.seats[0].playerId === null || first.body.seats[0].playerId === undefined), first?.body?.seats);
      await wait(page, 300);
      check('a browser from before is not new, and finishing a hand says so once', visits.map((v) => v.kind).join() === 'before,played', visits);
      check('not marked assisted', first?.body?.assisted === false, first?.body);
      check(
        'every action carries a seat',
        Array.isArray(first?.body?.actions) && first.body.actions.length > 0 && first.body.actions.every((a) => typeof a.seat === 'number'),
        first?.body?.actions?.slice(0, 3),
      );

      // A reload once it's over: nothing left to resume (docs/plans/02-
      // unify.md), so it lands at a fresh seating — and must not resend.
      await page.reload();
      await page.waitForSelector('.table, .seating__ready');
      await wait(page, 1500);
      check('a reload of the same finished game sends nothing new', requests.length === 1, requests.length);
      check('no page errors', page.errors.length === 0, page.errors.slice(0, 3));
      await page.context().close();
    }

    // --- Keep stats: the record carries this device's id.
    {
      const { page, requests } = await openWith(browser, 'phone', {
        [WHIST_KEY]: finished,
        'whimsy-whist:disclosed:v3': '1',
        'whimsy-whist:privacy:v1': 'keep',
        'whimsy-whist:stats-id:v1': 'test-stats-id',
      });
      await letItFinish(page, requests);
      check(
        'Keep stats links the record to this device',
        requests.length === 1 && requests[0]?.body?.seats?.[0]?.playerId === 'test-stats-id',
        requests[0]?.body?.seats,
      );
      await page.context().close();
    }

    // --- Private: nothing is sent for a finished solo game.
    {
      const { page, requests, visits } = await openWith(browser, 'phone', {
        [WHIST_KEY]: finished,
        'whimsy-whist:disclosed:v3': '1',
        'whimsy-whist:privacy:v1': 'private',
      });
      await letItFinish(page, requests, 40);
      await wait(page, 500);
      check('Private sends nothing for a finished solo game', requests.length === 0, requests.length);
      check('and its visit is not counted', visits.length === 0, visits);
      await page.context().close();
    }
  },
};
