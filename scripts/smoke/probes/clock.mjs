// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The turn's clock (docs/decisions/0013), at a table with a pretend friend and the Fast pace: the ring on whoever is
 * slow knocks, runs out with a number, and their name turns over to the AI's, on your screen when it is them and when
 * it is you. Your seat comes back with a tap. Nothing on the felt moves for any of it (rule 1).
 */
import { BASE, VIEWS, shot, until, wait } from '../lib.mjs';

async function table(browser, path, view = 'phone', look = {}) {
  const ctx = await browser.newContext(VIEWS[view]);
  const page = await ctx.newPage();
  await page.addInitScript((l) => {
    localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast', look: l }));
    localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    localStorage.setItem('whimsy-whist:name', 'Remy');
  }, look);
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(BASE + path);
  await page.waitForSelector('.seating__ready');
  return page;
}

const tell = (page, steps) => page.evaluate((s) => window.__friend.tell(s), steps);
/** Sam deals if the lot says so, and then holds before choosing anything. */
const DEALS_THEN_HOLDS = encodeURIComponent('think 0.5;until playing;wait 3;hold');
const strip = (page) => page.locator('.strip').innerText();
const seat = (page, n) => page.locator(`.table .kit-name__text[data-seat="${n}"]`);
const box = async (l) => { const b = await l.boundingBox(); return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) }; };
const same = (a, b) => !!a && !!b && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.w - b.w) <= 1;

export default {
  name: 'clock',
  async run({ browser, check }) {
    const theirs = async () => {
      const p = await table(browser, '/oceans-eleven?rules=pace:fast&friend=late');
      await p.locator('.seating__row--rules').click();
      check('the pace is one of the table’s rules', (await p.locator('.rules__rule[data-rule="pace"] [aria-checked="true"]').innerText()) === 'Fast');
      await p.keyboard.press('Escape');
      await p.waitForSelector('.rules', { state: 'detached' });
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      await p.getByRole('button', { name: 'Flip' }).click();
      check('the ring rests on them first', await until(p, async () => (await seat(p, 1).getAttribute('class')).includes('waiting') && (await p.locator('.kit-name__clock').count()) === 0, { tries: 20 }));
      const at = await box(seat(p, 1));
      check('it knocks', await until(p, async () => (await p.locator('.kit-name__clock--knock').count()) === 1, { tries: 80 }));
      check('it runs out, with the seconds beside it', await until(p, async () => /^[1-5]$/.test(await p.locator('.kit-name__left').innerText({ timeout: 200 }).catch(() => '')), { tries: 80 }));
      check('the resting ring is gone from under it', (await seat(p, 1).evaluate((el) => getComputedStyle(el, '::after').content)) === 'none');
      await wait(p, 1500);
      const ring = await p.locator('.kit-name__clock--count').evaluate((el) => Number(getComputedStyle(el).getPropertyValue('--ring-left')));
      check('part of the ring is gone by then', ring > 0.05 && ring < 0.95, ring);
      check('their name has not moved for it', same(at, await box(seat(p, 1))), { at, now: await box(seat(p, 1)) });
      await shot(p, 'clock-theirs-phone');
      check('the AI steps in, and the strip says who', await until(p, async () => /Sam is away\. \w+ is covering/.test(await strip(p)), { tries: 80 }), await strip(p));
      check('and it plays at once', await until(p, async () => (await p.locator('.oetable .card[data-card]').count()) >= 2, { tries: 40 }));
      check('nothing counts for an AI', (await p.locator('.kit-name__clock').count()) === 0 || (await seat(p, 0).locator('.kit-name__clock').count()) === 1);
      check('Sam comes back', await until(p, async () => /Sam is back/.test(await strip(p)), { tries: 120 }), await strip(p));
      check('and the name is theirs again', await until(p, async () => (await seat(p, 1).innerText()).startsWith('Sam'), { tries: 20 }));
      check('no errors', p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    const yours = async (view, look) => {
      const p = await table(browser, '/german-whist?rules=pace:fast&friend=quick', view, look);
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      // Whoever deals, the first thing you owe is left alone: a deal, or a card.
      check(`${view}: your own ring knocks`, await until(p, async () => (await seat(p, 0).locator('.kit-name__clock--knock').count()) === 1, { tries: 200 }));
      check(`${view}: and runs out`, await until(p, async () => (await seat(p, 0).locator('.kit-name__left').count()) === 1, { tries: 100 }));
      await shot(p, `clock-yours-${view}`);
      const back = p.getByRole('button', { name: 'Take my seat back' });
      check(`${view}: then your seat is offered back`, await until(p, async () => (await back.count()) === 1, { tries: 100 }));
      check(`${view}: and the strip says who is playing for you`, /\w+ is playing for you/.test(await strip(p)), await strip(p));
      await until(p, async () => !/You/.test(await seat(p, 0).innerText()), { tries: 20 });
      const cover = await seat(p, 0).boundingBox();
      const button = await back.boundingBox();
      check(`${view}: the button leaves the AI’s name in sight`, button.y + button.height <= cover.y + 1, { button, cover });
      await wait(p, 500);
      check(`${view}: your hand is dimmed`, Number(await p.locator('[data-anchor="hand"]').evaluate((el) => getComputedStyle(el).opacity)) < 0.6);
      await shot(p, `clock-covered-${view}`);
      await back.click();
      check(`${view}: a tap takes it back`, await until(p, async () => (await back.count()) === 0 && (await seat(p, 0).innerText()).trim().startsWith('You'), { tries: 40 }), await seat(p, 0).innerText());
      check(`${view}: no errors`, p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    // Hearts' pass is everyone's at once: one clock for all, off each name as its choice is made.
    const together = async (path, who) => {
      const p = await table(browser, path);
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      const label = () => p.locator('[data-phase-label]').innerText({ timeout: 200 }).catch(() => '');
      await until(p, async () => {
        const deal = p.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.count()) await deal.click().catch(() => {});
        return /Passing/.test(await label());
      }, { tries: 80 });
      const phases = () => p.evaluate(() => [...document.querySelectorAll('.table .kit-name__text')].filter((el) => el.classList.contains('kit-name__text--waiting')).map((el) => {
        const name = /Sam|You/.exec(el.textContent)?.[0] ?? 'AI';
        return `${name} ${el.querySelector('.kit-name__clock--count') ? 'counts' : el.querySelector('.kit-name__clock--knock') ? 'knocks' : 'rests'}`;
      }).sort());
      const is = (want, tries) => until(p, async () => (await phases()).join() === want, { tries });
      const choose = async () => {
        for (const i of [0, 1, 2]) await p.locator('.hand .card--playable').nth(i).click({ position: { x: 6, y: 20 } });
        await p.getByRole('button', { name: /^Pass / }).click();
      };
      if (who === 'both') {
        check('everyone is waited on at once', await until(p, async () => { const s = (await phases()).join(); return /AI rests/.test(s) && /Sam rests/.test(s) && /You rests/.test(s); }, { tries: 40 }), await phases());
        check('the AIs choose after a beat, and both people are still waited on', await is('Sam rests,You rests', 60), await phases());
        check('both rings knock together', await is('Sam knocks,You knocks', 150), await phases());
        await shot(p, 'clock-together-knock-phone');
        check('both count together', await is('Sam counts,You counts', 150), await phases());
        const left = await p.locator('.kit-name__left').allInnerTexts();
        check('from the same clock', left.length === 2 && Math.abs(Number(left[0]) - Number(left[1])) <= 1, left);
        await shot(p, 'clock-together-count-phone');
        await choose();
        check('yours goes off as you choose, and Sam’s counts on', await is('Sam counts', 10), await phases());
        check('then only Sam loses the seat', await until(p, async () => /Sam is away/.test(await strip(p)), { tries: 100 }), await strip(p));
        check('and yours is still yours', (await p.getByRole('button', { name: 'Take my seat back' }).count()) === 0);
      } else {
        check('Sam’s ring goes off once Sam has chosen, wherever the game has got to', await is('You rests', 80), await phases());
        await choose();
        // Once nobody is waited on, nothing is: the passes are only being collected (the owner, 2026-12-23).
        const from = Date.now();
        check('and the cards move at once', (await until(p, async () => !/Passing/.test(await label()), { tries: 60 })) && Date.now() - from < 2000, Date.now() - from);
      }
      check(`${who}: no errors`, p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    // Ninety-Nine's bids: each goes down as it is confirmed, whoever's turn the engine is at.
    const bids = async () => {
      const p = await table(browser, `/ninety-nine?friend=${DEALS_THEN_HOLDS}`);
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      const label = () => p.locator('[data-phase-label]').innerText({ timeout: 200 }).catch(() => '');
      await until(p, async () => {
        const deal = p.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.count()) await deal.click().catch(() => {});
        return /Sealing/.test(await label());
      }, { tries: 80 });
      // From the start of the name: "Theresa" over "Medium" has a "saM" in it too.
      const sam = Number(await p.locator('.table .kit-name__text', { hasText: /^Sam/ }).getAttribute('data-seat'));
      const laid = () => p.evaluate(() => [0, 1, 2].map((s) => document.querySelectorAll(`[data-anchor="bid-${s}"] .kit-pins__card:not(.card--ghost)`).length));
      const want = (you, them) => [0, 1, 2].map((s) => (s === 0 ? you : s === sam ? them : 3)).join();
      check('the AI’s bid goes down with nobody else’s in', await until(p, async () => (await laid()).join() === want(0, 0), { tries: 60 }), { laid: await laid(), sam });
      for (const i of [0, 1, 2]) await p.locator('.hand .card--playable').nth(i).click({ position: { x: 6, y: 20 } });
      await p.getByRole('button', { name: /^Bid / }).click();
      check('yours goes down as you confirm, with Sam still thinking', await until(p, async () => (await laid()).join() === want(3, 0), { tries: 15 }), { laid: await laid(), sam });
      check('and leaves nine in your hand', (await p.locator('.hand .card[data-card]').count()) === 9, await p.locator('.hand .card[data-card]').count());
      await shot(p, 'clock-bids-down-phone');
      await tell(p, 'go');
      check('and Sam’s once Sam does', await until(p, async () => (await laid()).join() === want(3, 3), { tries: 40 }), await laid());
      check('then the premium is asked', await until(p, async () => /Premium/.test(await label()), { tries: 20 }));
      check('bids: no errors', p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    // On your own there is no clock, and no pace to choose.
    const solo = async () => {
      const p = await table(browser, '/hearts');
await p.locator('.seating__row--rules').click();
      await p.waitForSelector('.rules__rule[data-rule="to"]');
      check('your own table has no pace', (await p.locator('.rules__rule[data-rule="pace"]').count()) === 0);
      await p.context().close();
    };

    await Promise.all([theirs(), yours('phone', {}), yours('laptop', { surface: 'walnut' }), together(`/hearts?rules=pace:fast&friend=${DEALS_THEN_HOLDS}`, 'both'), bids(), together('/hearts?friend=quick', 'sam'), solo()]);
  },
};
