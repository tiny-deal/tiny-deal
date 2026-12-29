// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The pretend friend (src/ui/friend): `?friend` puts another person at the table, all of it inside the page, so this
 * probe needs no rooms API and no second browser. It asserts what you see while the other person dithers, changes a
 * rule, thinks, drops out and returns, and while your own signal is gone.
 */
import { BASE, VIEWS, shot, until, wait } from '../lib.mjs';

async function table(browser, path) {
  const ctx = await browser.newContext(VIEWS.phone);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('whimsy-whist:prefs:v1', JSON.stringify({ confirmPlays: 'never', speed: 'fast' }));
    localStorage.setItem('whimsy-whist:disclosed:v4', '1');
    localStorage.setItem('whimsy-whist:name', 'Remy');
  });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.asked = [];
  page.on('request', (r) => /\/(rooms|records)\b/.test(new URL(r.url()).pathname) && page.asked.push(r.url()));
  await page.goto(BASE + path);
  await page.waitForSelector('.friend__tab');
  await page.waitForSelector('.seating__ready');
  return page;
}

const tell = (page, steps) => page.evaluate((s) => window.__friend.tell(s), steps);
const strip = (page) => page.locator('.strip').innerText();
const says = (page, re, tries = 20) => until(page, async () => re.test(await strip(page)), { tries });
const ring = (page) => page.locator('.kit-name__text--waiting').allInnerTexts();

export default {
  name: 'friend',
  async run({ browser, check }) {
    const seating = async () => {
      const p = await table(browser, '/hearts?friend=unready');
      check('somebody else is at the table', (await p.locator('.seat-s__name').allInnerTexts()).includes('Sam'));
      check('nothing here is recorded, and it says so', await says(p, /won’t be recorded/), await strip(p));
      const band = await p.locator('.feltbar').boundingBox();
      const tab = await p.locator('.friend__tab').boundingBox();
      check('the panel’s tab is clear of the band', tab.y >= band.y + band.height - 1, { band, tab });
      await p.locator('.seating__ready').click();
      check('you are Ready and the table waits on them, for a screen reader', await says(p, /Waiting on Sam\./), await strip(p));
      const unseen = await p.locator('.strip__status .strip__unseen').boundingBox();
      check('and only for one', unseen.width <= 1 || unseen.height <= 1, unseen);
      check('the gold outline is on Sam alone', (await p.locator('.seat-s--waiting .seat-s__name').allInnerTexts()).join() === 'Sam' && (await p.locator('.seat-s--you.seat-s--waiting').count()) === 0);
      const middle = await p.locator('.seat-s--waiting').evaluate((el) => {
        const mid = (r) => r.top + r.height / 2;
        return mid(el.querySelector('.seat-s__name').getBoundingClientRect()) - mid(el.getBoundingClientRect());
      });
      check('with the name in the middle of it', Math.abs(middle) <= 1, middle);
      await shot(p, 'friend-not-ready-phone');
      check('and no chair says more than Ready', (await p.locator('.seat-s:not(.seat-s--ai) .seat-s__mark').allInnerTexts()).every((t) => ['', '✓ Ready'].includes(t.trim())));
      await tell(p, 'rule to 100');
      check('a rule they change is told', await says(p, /Sam set Play to: 100\. Ready again\?/), await strip(p));
      check('and clears your Ready', await says(p, /Waiting on you and Sam/), await strip(p));
      await p.locator('.friend__tab').click();
      await shot(p, 'friend-panel-phone');
      await p.locator('.friend__panel').getByRole('button', { name: 'Ready', exact: true }).click();
      check('a tap on the panel does it, and folds it away', (await until(p, async () => (await p.locator('.seat-s--ready').count()) === 1, { tries: 20 })) && (await p.locator('.friend__panel').count()) === 0);
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      check('both Ready deals, by the rule they chose', await says(p, /to 100/, 40), await strip(p));
      check('nothing left the page', p.asked.length === 0, p.asked.slice(0, 3));
      check('no errors at seating', p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    const gone = async () => {
      const p = await table(browser, '/oceans-eleven?friend=hold');
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      await p.getByRole('button', { name: 'Flip' }).click();
      check('the ring says it waits for them, and nothing else does', await until(p, async () => (await ring(p)).join() === 'Sam' && (await p.locator('.oeactions').innerText()).trim() === '', { tries: 20 }), await ring(p));
      await tell(p, 'quiet');
      check('gone quiet, the ring on them runs out', await until(p, async () => (await p.locator('.kit-name__text[data-seat="1"] .kit-name__clock--count').count()) === 1, { tries: 300 }));
      check('and the strip says nothing of it', !/Sam has/.test(await strip(p)), await strip(p));
      await shot(p, 'friend-going-phone');
      check('their seat is lost after a while, and the AI covering is named', await says(p, /Sam is away\. (\w+) is covering/, 300), await strip(p));
      const cover = /away\. (\w+) is covering/.exec(await strip(p))?.[1] ?? '?';
      const named = () => p.locator('.oetable [data-seat="1"]').first().innerText();
      check('who has the seat’s name while they cover it', await until(p, async () => (await named()).includes(cover), { tries: 20 }), { cover, seat: await named() });
      await shot(p, 'friend-away-phone');
      await tell(p, 'back');
      check('their return is told', await says(p, /Sam is back/, 40), await strip(p));
      check('and the seat has their name again', await until(p, async () => (await named()).includes('Sam'), { tries: 20 }), await named());
      check('no errors while they were gone', p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    const yours = async () => {
      const p = await table(browser, '/german-whist?friend=hold');
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      await until(p, async () => {
        const deal = p.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.count()) await deal.click().catch(() => {});
        return (await ring(p)).length > 0;
      }, { tries: 60 });
      await tell(p, 'stop');
      check('their vote to end the game shows', await says(p, /Sam votes to end the game/), await strip(p));
      await tell(p, 'unstop;youquiet');
      check('no signal of your own, and it says so', await says(p, /You’re offline\. Trying again…/, 60), await strip(p));
      await shot(p, 'friend-offline-phone');
      await wait(p, 32_000);
      await tell(p, 'youback');
      const back = p.getByRole('button', { name: 'Take my seat back' });
      check('gone too long yourself, your seat is offered back', await until(p, async () => (await back.count()) === 1, { tries: 60 }));
      await shot(p, 'friend-you-away-phone');
      await back.click();
      check('and a tap takes it', await until(p, async () => (await back.count()) === 0, { tries: 40 }));
      await p.locator('.friend__tab').click();
      await p.getByRole('button', { name: 'Play without Sam' }).click();
      await p.waitForSelector('.seating__ready');
      check('turned off, the table is your own', (await p.locator('.friend').count()) === 0 && !(await p.locator('.seat-s__name').allInnerTexts()).includes('Sam'));
      check('no errors with your signal gone', p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    // Your answer is in and theirs is not: the ring says whose the table waits on.
    const answers = async (path, round, answer, premium = false) => {
      const p = await table(browser, path);
      await p.locator('.seating__ready').click();
      await p.waitForSelector('.table', { timeout: 15000 });
      const label = () => p.locator('[data-phase-label]').innerText().catch(() => '');
      // Dealt by whoever the lot chose; Sam deals when told, and then holds.
      await until(p, async () => {
        const deal = p.getByRole('button', { name: 'Deal', exact: true });
        if (await deal.count()) await deal.click().catch(() => {});
        else if ((await p.locator('[data-waits-on="Sam"]').count()) > 0) await tell(p, 'go');
        return round.test(await label());
      }, { tries: 80 });
      await tell(p, 'hold');
      await wait(p, 2500);
      const before = await p.locator('.kit-phase__main').boundingBox();
      for (const i of [0, 1, 2]) await p.locator('.hand .card--playable').nth(i).click({ position: { x: 6, y: 20 } });
      await p.getByRole('button', { name: answer }).click();
      check(`${path}: once yours is in, the ring is on Sam`, await until(p, async () => (await ring(p)).join() === 'Sam', { tries: 60 }), await ring(p));
      check(`${path}: and nothing is said of waiting`, !/waiting/i.test(await p.locator('.table').innerText()), await p.locator('.table').innerText());
      const after = await p.locator('.kit-phase__main').boundingBox();
      check(`${path}: and the label has not moved`, Math.abs(before.y - after.y) < 1 && Math.abs(before.x - after.x) < 1, { before, after });
      if (premium) {
        // The premium is everyone's at once too: yours goes in whatever Sam is doing.
        await tell(p, 'go');
        await until(p, async () => /Premium/.test(await label()), { tries: 60 });
        await tell(p, 'hold');
        await p.locator('.table').getByRole('button', { name: 'Pass', exact: true }).click();
        check(`${path}: the premium is asked at once, and the ring is off you once answered`, await until(p, async () => !(await ring(p)).join().includes('You') && (await p.getByRole('button', { name: 'Declare' }).count()) === 0, { tries: 30 }), await ring(p));
      }
      await shot(p, `friend-waits-${path.slice(1).split('?')[0]}-phone`);
      check(`${path}: no errors`, p.errors.length === 0, p.errors.slice(0, 3));
      await p.context().close();
    };

    await Promise.all([seating(), gone(), yours(), answers('/hearts?friend=hold', /Passing/, /^Pass / ), answers('/ninety-nine?friend=hold', /Sealing/, /^Bid /, true)]);
  },
};
