// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What only Spades does, on the frozen reference match and then in a real game:
 *
 * - a bid is one of fourteen numbers, Nil first, each a finger wide and in reach on every screen, clear of everybody
 *   else's bid and of your hand, and nothing on the table moves when they come or go;
 * - a bid said is a chip on its seat's place, and once play starts the seat's tricks count over it, from 0;
 * - a spade may not be led until spades are broken, and the chip says which;
 * - a hand is scored a side, on the strip and in the log, with its bags;
 * - a new game is to 300, and one saved from when 500 was the usual goes on to 500.
 */
import { readFileSync } from 'node:fs';
import { BASE, open, shot, tapCard, uncovered, until, VIEWS, wait } from '../lib.mjs';

const match = JSON.parse(readFileSync(new URL('../../../src/ui/spades/reference.json', import.meta.url), 'utf8'));
const stepOf = (kind) => match.kinds.find((k) => k.kind === kind).step;

/** Where the fixed parts of the table are. */
const layout = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.spades-table .kit__actions, .spades-table .kit4__middle, .spades-table [data-anchor^="place-"], .spades-table [data-anchor^="seat-"], .spades-table [data-anchor="hand"]')].map((e) => {
      const r = e.getBoundingClientRect();
      return [e.dataset.anchor ?? e.className, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
    }),
  );

const state = (page) =>
  page.evaluate(() => ({
    bids: document.querySelectorAll('.spades-bids__n').length,
    chips: [0, 1, 2, 3].map((s) => document.querySelector(`[data-bid="${s}"]`)?.innerText.trim() ?? null),
    mine: !!document.querySelector('[data-pin="name-0"].kit-name__text--waiting'),
    broken: document.querySelector('.spades-broken')?.innerText.trim() ?? '',
    said: document.querySelector('.kit__actions')?.innerText.trim() ?? '',
    lead: document.querySelectorAll('.kit4__slot .card:not(.card--ghost)').length === 0,
    hand: [...document.querySelectorAll('[data-anchor="hand"] [data-card]')].map((e) => ({ card: e.dataset.card, can: e.classList.contains('card--playable') })),
    deltas: [...document.querySelectorAll('.strip__delta')].map((e) => e.textContent.trim()),
    flying: !!document.querySelector('.flight'),
  }));

export default {
  name: 'spades',
  async run({ browser, check }) {
    for (const [name, view] of [['phone', VIEWS.phone], ['small', { viewport: { width: 360, height: 640 } }], ['laptop', VIEWS.laptop], ['short', VIEWS.short]]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      const go = async (step) => {
        await page.goto('about:blank');
        await page.goto(`${BASE}/spades?stage=replay#${step}`);
        await page.waitForSelector('.spades-table');
        await wait(page, 900);
      };
      // Bidding last, everyone else's bid is on the table.
      await go(stepOf('You bid last'));
      const buttons = page.locator('.spades-bids__n');
      const words = await buttons.allInnerTexts();
      check(`${name}: fourteen bids, Nil first`, words.join() === 'Nil,1,2,3,4,5,6,7,8,9,10,11,12,13', words);
      for (let i = 0; i < words.length; i++) {
        const hit = await uncovered(buttons.nth(i));
        check(`${name}: ${words[i]} is in reach`, hit === true, hit);
      }
      const tight = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('.spades-bids__n')].map((e) => e.getBoundingClientRect());
        const others = [...document.querySelectorAll('[data-bid] .tally, .kit-name__text, .kit-side__card, .hand .card, .kit-phase')].map((e) => [e.className, e.getBoundingClientRect()]);
        return {
          least: Math.min(...boxes.map((r) => Math.min(r.width, r.height))),
          meets: others.filter(([, o]) => boxes.some((r) => r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom)).map(([c]) => c),
        };
      });
      check(`${name}: each is a finger wide`, tight.least >= 40, tight.least);
      check(`${name}: they lie over nothing`, tight.meets.length === 0, tight.meets);
      const said = (await state(page)).chips;
      check(`${name}: the other three bids are said`, said[0] === null && said.slice(1).every((c) => /^(Bid \d+|Nil)$/.test(c ?? '')), said);
      const before = await layout(page);
      await shot(page, `spades-${name}-bid`);
      await go(stepOf('You bid last') + 1);
      check(`${name}: nothing moves when the bids go`, (await layout(page)).join('|') === before.join('|'), { before, after: await layout(page) });
      await go(match.crowded);
      const clear = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const chip = box(document.querySelector('.spades-broken .trumpchip'));
        return [...document.querySelectorAll('.kit4__place .kit-pile__card, .kit4__place .tally, .kit4__slot .card, .kit-side__card, .hand .card, .kit-name__text')].filter((e) => ((r) => r.width > 0 && chip.left < r.right && r.left < chip.right && chip.top < r.bottom && r.top < chip.bottom)(box(e))).map((e) => String(e.className));
      });
      check(`${name}, crowded: whether spades are broken is clear of everything`, clear.length === 0, clear);
      await shot(page, `spades-${name}-crowded`);
      // The cue names your partner, and the longest name a room allows leaves it one line, number and all.
      for (const [names, partner] of [['', 'Theresa'], ['&names=long', 'Maximiliana Wolfenbarger']]) {
        await page.goto('about:blank');
        await page.goto(`${BASE}/spades?stage=replay${names}#${stepOf('You trump in')}`);
        await page.waitForSelector('.spades-partner');
        const cue = await page.evaluate(() => {
          const e = document.querySelector('.kit__actions .status__text');
          const [r, row] = [e.getBoundingClientRect(), e.parentElement.getBoundingClientRect()];
          return { text: e.textContent, fits: r.left >= row.left && r.right <= row.right && r.height < 30, cut: ((p) => p.scrollWidth > p.clientWidth)(e.querySelector('.spades-partner')) };
        });
        check(`${name}: your turn says what you and ${partner} need`, cue.text === `Your play · You & ${partner} need 5` && cue.fits && (names !== '' || !cue.cut), cue);
      }
      await ctx.close();
    }

    // A real hand, bid and played out.
    const page = await open(browser, { view: 'phone', path: '/spades?seed=7' });
    check('your bid comes round, first: you sit at the Dealer’s left', await until(page, async () => (await state(page)).bids === 14, { tries: 120 }), await state(page));
    await page.locator('.spades-bids__n[data-n="3"]').click();
    check('your bid is said, on your place', await until(page, async () => (await state(page)).chips[0] === 'Bid 3'), (await state(page)).chips);
    check('everyone bids', await until(page, async () => (await state(page)).chips.every((c) => c !== null), { tries: 120 }), (await state(page)).chips);
    // You lead, so the table waits: the chips have all turned before a card is down.
    check('once play starts every bid is a count from 0', await until(page, async () => (await state(page)).chips.every((c) => /^0 \/ (\d+|Nil)$/.test(c ?? ''))), (await state(page)).chips);
    const early = [];
    let needs = '';
    let counted = false;
    let s = await state(page);
    const deadline = Date.now() + 150_000;
    while (Date.now() < deadline && s.deltas.length === 0) {
      // Your turn once the felt says so: for a moment before, every card still takes a premove, legal or not.
      if (s.mine && s.said && !s.flying && s.hand.some((h) => h.can)) {
        needs ||= s.said;
        const held = s.hand.map((h) => h.card);
        if (s.lead && /Not Broken/.test(s.broken) && held.some((c) => !c.endsWith('S'))) early.push(...s.hand.filter((h) => h.can && h.card.endsWith('S')).map((h) => h.card));
        await tapCard(page.locator(`[data-anchor="hand"] [data-card="${s.hand.find((h) => h.can).card}"]`));
      }
      await wait(page, 120);
      s = await state(page);
      counted ||= s.chips.some((c) => /^\d+ \/ (\d+|Nil)$/.test(c ?? ''));
    }
    check('no spade may be led until they are broken', early.length === 0, early);
    check('your turn says what you and your partner need, by name', /You & \S.* need \d+/.test(needs) && !/North/.test(needs), needs);
    check('a seat’s tricks count over its bid', counted);
    check('the hand is scored, a side each', s.deltas.length === 2 && s.deltas.every((d) => /^[+−]\d+$/.test(d)), s.deltas);
    await page.locator('button.strip').click();
    await page.waitForSelector('.scoresheet');
    const log = await page.evaluate(() => document.querySelector('.scoresheet').closest('.sheet, [role="dialog"]')?.innerText ?? '');
    check('the log says each side’s tricks against its bid', (log.match(/took \d+ of \d+/g) ?? []).length === 2, log.slice(-300));
    await shot(page, 'spades-phone-log');
    // A new game is to 300. One from before that was the usual says nothing about it in its log, and is still to 500.
    const target = async () => {
      if ((await page.locator('.scoresheet').count()) === 0) await page.locator('button.strip').click();
      await page.waitForSelector('.scoresheet');
      return page.evaluate(() => /Score · to (\d+)/i.exec(document.querySelector('.scoresheet').closest('.sheet, [role="dialog"]').innerText)?.[1]);
    };
    check('a new game is to 300', (await target()) === '300', await target());
    const played = await page.evaluate(() => {
      for (const store of [sessionStorage, localStorage])
        for (const key of Object.keys(store)) {
          const saved = store[key].startsWith('{') ? JSON.parse(store[key]) : null;
          if (saved?.actions?.[0]?.type !== 'rules') continue;
          saved.actions = saved.actions.slice(1);
          store[key] = JSON.stringify(saved);
          return saved.actions.length;
        }
      return 0;
    });
    await page.goto(`${BASE}/spades`);
    await page.waitForSelector('.spades-table');
    await wait(page, 1500);
    check('a game already going keeps its 500', played > 0 && (await target()) === '500', { played, to: await target() });
    await shot(page, 'spades-phone-resumed');
    check('no page errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();
  },
};
