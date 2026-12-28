// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Dealer deals (docs/flows.md: the Dealer). Every hand after the first
 * waits on whoever deals it: on your turn to deal the felt offers Deal and
 * nothing happens until you tap it; on an AI's, the ring says who deals and
 * the AI deals by itself after a beat.
 *
 * A finished game is no longer something a save can hand back on reload
 * (docs/plans/02-unify.md: a finished or stopped game is not resumed as a
 * game — there is nothing left to play, so it is simply not there next
 * time). What used to be tested here by seeding an old save and reloading —
 * a finished table's quiet felt, phone layout included — is `GameOver`'s to
 * cover live instead; it isn't yet, and is worth adding back.
 */
import { euchreState, euchreStep, open, shot, until, wait } from '../lib.mjs';

/** The hand number the strip is showing. */
const handNo = async (page) => Number((await page.locator('.strip').getAttribute('data-hand')) ?? 0);

/** Play Euchre until the table waits on a dealer: you (a Deal button) or someone else (the ring on their name). */
async function toHandEnd(page, deadlineMs = 90_000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    const s = await euchreState(page);
    if (s.nextHand || s.dealer) return s;
    // Everything but the Deal button: that is the thing being tested.
    if (!(await euchreStep(page, s))) await wait(page, 120);
    else await wait(page, 60);
  }
  return euchreState(page);
}

export default {
  name: 'dealer',
  async run({ browser, check }) {
    // --- Solo Euchre: East deals first, so the second hand is yours and the third West's.
    const page = await open(browser, { view: 'phone', game: 'euchre' });
    let s = await toHandEnd(page);
    if (check('the first hand ends waiting on you to deal', s.nextHand && !s.dealer, s)) {
      check('your seat is the one the table is waiting on', (await page.locator('.eseat--bottom.eseat--active').count()) === 1);
      check('the dealer button has passed to you', (await page.locator('.eseat--bottom .kit-puck').count()) === 1);
      await shot(page, 'dealer-phone-yours');
      // Well past an AI dealer's beat: nobody deals for you.
      await wait(page, 3500);
      s = await euchreState(page);
      check('nothing is dealt until you tap Deal', s.nextHand && (await handNo(page)) === 1, { s, hand: await handNo(page) });
      await page.locator('.estatus .btn', { hasText: /^Deal$/ }).click();
      check('Deal deals the next hand', await until(page, async () => (await handNo(page)) === 2), await handNo(page));
    }

    // The beat is timed in the page, from the frame the table first shows who
    // deals to the frame the third hand is up: the driver polls, and a slow
    // poll would otherwise start its stopwatch late and see a short beat.
    await page.evaluate(() => {
      const w = window;
      const tick = () => {
        const deals = !!document.querySelector('.estatus [data-waits-on]');
        if (deals && w.__dealsAt === undefined) w.__dealsAt = performance.now();
        const n = Number(document.querySelector('.strip')?.getAttribute('data-hand') ?? 0);
        if (n === 3 && w.__dealtAt === undefined) w.__dealtAt = performance.now();
        if (w.__dealtAt === undefined) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    s = await toHandEnd(page);
    // The AI at that seat is named from the persona pool now (docs/flows.md:
    // AI personas), not a compass direction — solo is a room like any other.
    if (check('the second hand ends waiting on the left-hand AI', !s.nextHand && !!s.dealer, s)) {
      check('the left-hand seat is the one the table is waiting on', (await page.locator('.eseat--left.eseat--active').count()) === 1);
      check('there is no Deal button when it is not yours', (await page.locator('.estatus .btn').count()) === 0);
      await shot(page, 'dealer-phone-west');
      const dealt = await until(page, async () => (await handNo(page)) === 3, { tries: 80, every: 100 });
      // The page notes the third hand on its next frame, which can be after the driver has seen it.
      await page.waitForFunction(() => window.__dealtAt !== undefined, null, { timeout: 5000 }).catch(() => {});
      const took = Math.round(await page.evaluate(() => window.__dealtAt - window.__dealsAt));
      check('the AI deals the third hand by itself', dealt, await handNo(page));
      // A beat long enough to read the hand by: at fast speed, well over a second.
      check('after a beat, not at once', took > 900, `${took}ms`);
    }
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
