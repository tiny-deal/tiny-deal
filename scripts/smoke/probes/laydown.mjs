// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lay-down loner (docs/rules-euchre.md). Seed 3195 deals you A♠ A♥ J♥
 * 10♥ J♦ with K♥ turned: a loner you can prove from your own cards. Called,
 * it is never played: every hand goes down face up, confetti bursts over your
 * name, you score 4, and then the cards gather for the next deal like any
 * other hand's.
 */
import { open, shot, until, wait } from '../lib.mjs';

const state = (page) =>
  page.evaluate(() => ({
    laid: document.querySelectorAll('.kit-laid').length,
    faceUp: document.querySelectorAll('.kit-laid .card:not(.card--back)').length,
    confetti: document.querySelectorAll('.eseat--bottom .laydown-confetti__piece').length,
    status: document.querySelector('.strip__status')?.innerText ?? '',
    score: document.querySelector('.strip__cols')?.innerText ?? '',
    deal: [...document.querySelectorAll('.estatus .btn, .estatus .status__text')].some((e) => /deal/i.test(e.innerText)),
  }));

export default {
  name: 'laydown',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/euchre?seed=3195' });
    const ready = await until(page, async () => (await page.locator('.bid__loner input').count()) > 0, { tries: 80 });
    check('the bidding comes to you', ready);
    if (!ready) return;
    await page.locator('.bid__loner input').check();
    await page.locator('.bid button', { hasText: /^Order it up/ }).click();
    const laid = await until(page, async () => (await state(page)).laid === 4, { tries: 60 });
    const t0 = Date.now();
    let s = await state(page);
    check('every hand goes down face up, yours too', laid && s.faceUp === 20, s);
    check('confetti bursts over your name', s.confetti > 0, s);
    check('the strip says it was laid down, for 4', /laid down a loner/.test(s.status) && /\b4\b/.test(s.score), s);
    await wait(page, 300);
    await shot(page, 'laydown-phone');
    // Then it is a hand like any other: the cards gather and the next deal comes.
    const gone = await until(page, async () => (await state(page)).laid === 0, { tries: 120, every: 50 });
    const held = Date.now() - t0;
    // Fast speed (the smoke's) holds it 0.55 × 4.2s: long enough to read every hand.
    check('the open hands hold the table for a beat', gone && held > 1800, `${held}ms`);
    const next = await until(page, async () => (await state(page)).deal, { tries: 120 });
    s = await state(page);
    check('then the laid-down hands gather, and the next deal comes', next && s.laid === 0, s);
    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
