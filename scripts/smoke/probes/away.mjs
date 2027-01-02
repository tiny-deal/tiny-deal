// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Coming back to a table that went on without you (docs/multiplayer.md): a hidden tab stops asking, its seat is lost
 * after 30 seconds, and the game goes on. On return the table is drawn as it stands now, nothing it missed played out,
 * and play goes on from there. With the pretend friend, so all of it is in one page.
 */
import { BASE, VIEWS, anyMove, shot, until, wait } from '../lib.mjs';

/** The tab goes out of sight, or comes back, as far as the app can tell. */
const hide = (page, hidden) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

/** The game by the friend's copy of the log, and what this page draws of it. */
const both = (page) =>
  page.evaluate(() => {
    const p = window.__friend.playing;
    const view = window.__friend.view;
    const you = view.games[view.games.length - 1].seats.indexOf(view.people.find((x) => x.id !== window.__friend.seat.id).id);
    const hand = document.querySelector('.stage .table [data-anchor="hand"]');
    return {
      moves: p.log.length,
      hand: p.state.handIndex ?? 0,
      cards: (p.state.hands[you] ?? []).length,
      drawnHand: Number(document.querySelector('.strip[data-hand]')?.dataset.hand ?? 1) - 1,
      drawnCards: hand?.querySelectorAll('.card:not(.card--ghost, .card--back)').length ?? 0,
      phase: p.state.phase,
      role: view.people.find((x) => x.id !== window.__friend.seat.id).role,
    };
  });

async function away(browser, check, { path, enough, name }) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'normal' }));
    localStorage.setItem('whimsy-whist:disclosed:v4', '1');
  });
  await page.goto(BASE + path);
  const demo = /demo/.test(path);
  if (!demo) await page.locator('.seating__ready').click();
  await page.waitForSelector('.stage .table', { timeout: 30_000 });
  // Into the game, by your own moves, until a few are in the log.
  await until(page, async () => {
    if (!demo) await anyMove(page);
    return (await both(page).catch(() => null))?.moves >= 3;
  }, { tries: 200, every: 200 });
  const left = await both(page);
  await hide(page, true);
  const went = await until(page, async () => enough(left, await both(page)), { tries: 400, every: 250 });
  check(`${name}: the game goes on without you`, went, { left, now: await both(page) });
  // Everything that appears from here on: a missed move played out would be a card in the air.
  await page.evaluate(() => {
    window.__flown = 0;
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => (window.__flown += n.nodeType === 1 && (n.matches('.flight') || n.querySelector('.flight')) ? 1 : 0)))).observe(document.body, { subtree: true, childList: true });
  });
  const missed = (await both(page)).moves - left.moves;
  await hide(page, false);
  // Drawn as it stands within a moment: the hand it is on, and the cards you hold (the friend may move meanwhile).
  const now = await until(page, async () => {
    const b = await both(page);
    return b.hand === b.drawnHand && b.cards === b.drawnCards;
  }, { tries: 12, every: 100 });
  const flown = await page.evaluate(() => window.__flown);
  check(`${name}: back, the table is drawn as it stands now`, now, await both(page));
  check(`${name}: and what it missed is not played out`, flown < Math.min(missed, 5), { flown, missed });
  await shot(page, `away-${name.replace(/\W+/g, '-')}`);
  // And on from there: the seat taken back, and moves of your own.
  const back = page.getByRole('button', { name: 'Take my seat back' });
  if (!demo) {
    await until(page, async () => (await back.count()) === 1, { tries: 30 });
    await back.click({ timeout: 3000 }).catch(() => {});
  }
  check(`${name}: your seat is yours again`, await until(page, async () => (await both(page)).role === 'seated', { tries: 80 }));
  const from = (await both(page)).moves;
  check(
    `${name}: and the game goes on, both of you at the same place`,
    await until(page, async () => {
      if (!demo) await anyMove(page);
      const b = await both(page);
      return b.moves > from + 6 && b.hand === b.drawnHand;
    }, { tries: 300, every: 200 }),
    await both(page),
  );
  check(`${name}: no errors`, errors.length === 0, errors.slice(0, 3));
  await wait(page, 100);
  await ctx.close();
}

export default {
  name: 'away',
  async run({ browser, check }) {
    const moves = (n) => (was, is) => is.moves >= was.moves + n && is.phase === 'play';
    await Promise.all(
      [
        { name: 'hearts, mid-hand', path: '/hearts?friend=quick', enough: moves(18) },
        // Its first hands are short: away past the end of one, and the next deal.
        { name: 'oh sh*t, hands later', path: '/oh-sht?friend=quick', enough: (was, is) => is.hand > was.hand && is.phase === 'play' && is.cards > 0 },
        { name: 'the demo', path: '/euchre?demo&friend=quick', enough: moves(12) },
      ].map((t) => away(browser, check, t).catch((e) => check(`${t.name}: threw`, false, String(e).split('\n').slice(0, 2).join(' ')))),
    );
  },
};
