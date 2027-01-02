// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t plays through (docs/plans/20-oh-sht.md): hand 1, three cards to each of five, the trump turned only once
 * the deal has landed and the pack set aside with it, out of every column, a bid by tapping a number, the trick a
 * pile in the middle where no card ever covers another's index, every seat's result on its bid chip, the plain
 * score sheet in the log, and hand 2 dealt by you, the Dealer, with your forbidden number
 * struck. The five-seat table is a fixed canvas: nothing in a column moves as cards leave it and bids are said. Then a
 * made zero by either *Scoring* (Standard, Alternate), and a game dealt from the rules menu by the other one. And the last hand
 * of a table of four, thirteen cards each: the whole pack, so nothing is turned or set aside and the chip says *No trump*,
 * with fourteen numbers to bid, each a finger wide on a small phone and clear of the words above them.
 */
import { BASE, open, setRule, shot, until, VIEWS, wait, tapCard } from '../lib.mjs';

/** Everything the driver needs about the table, in one round trip. */
const state = (page) =>
  page.evaluate(() => {
    const btns = [...document.querySelectorAll('.osaction .btn')];
    return {
      hand: document.querySelector('.strip')?.getAttribute('data-hand'),
      mine: !!document.querySelector('.kit5__you.eseat--active'),
      bids: [...document.querySelectorAll('.osbids__n')].map((b) => ({ n: Number(b.innerText), off: b.disabled, no: b.classList.contains('osbids__n--no') })),
      deal: btns.some((b) => b.innerText === 'Deal'),
      chips: [0, 1, 2, 3, 4].map((s) => document.querySelector(`[data-bid="${s}"]`)?.innerText ?? null),
      results: [...document.querySelectorAll('.osbid--made, .osbid--missed')].length,
      trick: document.querySelectorAll('.kit5__slot .card:not(.card--ghost)').length,
      handCards: document.querySelectorAll('.oshand [data-card]').length,
      backs: [1, 2, 3, 4].map((s) => document.querySelectorAll(`[data-anchor="seat-${s}"] .card`).length),
      pickable: document.querySelectorAll('.oshand .card--playable').length,
      faceup: document.querySelector('.stock__faceup')?.getAttribute('data-card') ?? null,
      trump: document.querySelector('.kit5__trump [data-trump]')?.getAttribute('data-trump') ?? null,
      aside: !!document.querySelector('.kit5__aside .stock__faceup'),
      colPacks: document.querySelectorAll('.kit5__col .kit5__deck').length,
      pack: document.querySelector('[data-anchor="pack"]')?.getAttribute('aria-label') ?? null,
      status: document.querySelector('.strip__status')?.innerText ?? '',
    };
  });

/** Where the fixed parts of the table are: each column, its hand's room, the puck's line, every played card's slot, your hand. */
const layout = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.kit5__col, .kit5__backs, .kit5__puckline, .kit5__strip, .kit5__trick, .kit5__pile--you, [data-anchor="hand"], .osaction')].map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
    }),
  );

/** The last hand of four: dealt live from the end of the hand before, then played to the game's end. */
async function noTrump(browser, check) {
  // Seats and steps: the rules' entry, ten hands of three to twelve (four bids and every card), and the nine deals between.
  const page = await open(browser, { view: 'phone', path: '/oh-sht?seed=3&rules=seats:4&from=350' });
  await page.evaluate(() => {
    window.__turned = false;
    const tick = () => {
      if (document.querySelector('.strip')?.getAttribute('data-hand') === '11' && document.querySelector('.stock__faceup, .kit5__deck--aside')) window.__turned = true;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  check('four seats, the last hand: your bid comes round', await until(page, async () => (await state(page)).bids.length > 0, { tries: 200 }), await state(page));
  const s = await state(page);
  check('thirteen cards each, and 0 to 13 to bid', s.hand === '11' && s.handCards === 13 && s.backs.slice(0, 3).every((n) => n === 13) && s.bids.length === 14, s);
  check('the chip says No trump, and nothing is turned or left aside', s.trump === 'none' && (await page.locator('.kit5__trump').innerText()) === 'No trump' && s.faceup === null && s.pack === null, s);
  await shot(page, 'ohsht-phone-no-trump');
  await page.locator('.osbids__n:not([disabled])').nth(3).click();
  const over = async () => (await page.locator('.gameover__row').count()) === 4;
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline && !(await over())) {
    if ((await state(page)).pickable > 0) await tapCard(page.locator('.oshand .card--playable').first()).catch(() => {});
    else await wait(page, 120);
  }
  check('it plays to the game’s end', await over(), await state(page));
  check('and no card was ever turned in it', !(await page.evaluate(() => window.__turned)));
  check('with no console errors', page.errors.length === 0, page.errors.slice(0, 3));
  await page.context().close();

  const small = await open(browser, { view: { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, path: '/oh-sht?stage=bid&seats=4' });
  await wait(small, 800);
  const row = await small.evaluate(() => {
    const boxes = [...document.querySelectorAll('.osbids__n')].map((b) => b.getBoundingClientRect());
    const words = document.createRange();
    words.selectNodeContents(document.querySelector('.kit-phase'));
    return { n: boxes.length, least: Math.min(...boxes.map((b) => b.width)), top: Math.min(...boxes.map((b) => b.top)), words: words.getBoundingClientRect().bottom, wide: document.documentElement.scrollWidth - innerWidth };
  });
  check('a small phone: fourteen bids, each a finger wide, clear of the words above', row.n === 14 && row.least >= 40 && row.top >= row.words - 1 && row.wide <= 0, row);
  await shot(small, 'ohsht-small-no-trump');
  await small.context().close();
}

export default {
  name: 'ohSht',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/oh-sht?seed=3' });
    // The turned card is the pack's next card: it shows only once every dealt card has landed (rules 3 and 4).
    await page.evaluate(() => {
      window.__deal = [];
      const tick = () => {
        window.__deal.push({ flights: document.querySelectorAll('.flight').length, faceup: !!document.querySelector('.stock__faceup') });
        if (!window.__dealStop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    check('your bid comes round, first: you sit at the Dealer’s left', await until(page, async () => (await state(page)).bids.length > 0, { tries: 80 }), await state(page));
    await page.evaluate(() => (window.__dealStop = true));
    const deal = await page.evaluate(() => ({ early: window.__deal.some((f) => f.flights > 0 && f.faceup), flew: window.__deal.some((f) => f.flights > 0), frames: window.__deal.length }));
    check('the trump card turns only once the deal has landed', deal.flew && !deal.early, deal);
    let s = await state(page);
    check('three cards each in hand 1: yours, and three backs at each of the four others', s.handCards === 3 && s.backs.every((n) => n === 3), s);
    check('the pack keeps what was not dealt, set aside with the turned card on it', s.pack === '37 cards' && s.aside && s.faceup !== null, s);
    check('and out of every column', s.colPacks === 0, s);
    check('the trump chip, beside it, says the turned card’s suit', s.trump !== null && s.faceup?.endsWith(s.trump) && (await page.locator('.kit5__aside .kit5__trump').count()) === 1, s);
    check('your bid is 0 to 3, all open to you', s.bids.length === 4 && s.bids.every((b, i) => b.n === i && !b.off && !b.no), s.bids);
    const before = await layout(page);
    await shot(page, 'ohsht-phone-bid');

    // --- Bid 1, out loud: the chip says it, beside you.
    await page.locator('.osbids__n', { hasText: /^1$/ }).click();
    check('your bid is said, on your chip', await until(page, async () => (await state(page)).chips[0] === 'Bid 1'), (await state(page)).chips);
    check('everyone bids, round to the Dealer', await until(page, async () => (await state(page)).chips.every((c) => c !== null), { tries: 120 }), (await state(page)).chips);
    check('once play starts every bid is a count from 0', await until(page, async () => (await state(page)).chips.every((c) => /^0 \/ \d$/.test(c ?? ''))), (await state(page)).chips);
    check('the pack stays aside while the hand is played', (await state(page)).aside && (await state(page)).colPacks === 0);

    // --- The hand: one trick in the ring of five.
    await page.evaluate(() => {
      window.__results = null;
      window.__covered = [];
      window.__strays = [];
      const tick = () => {
        // Every card in the pile keeps its index in sight, whatever lands on it after (pile.ts): rank and suit.
        for (const slot of document.querySelectorAll('[data-anchor^="slot-"]')) {
          const card = slot.querySelector('.card:not(.card--ghost)');
          if (!card) continue;
          for (const el of [card.querySelector('.card__rank'), card.querySelector('.card__suit')]) {
            if (!el) continue;
            const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (hit && !slot.contains(hit) && !hit.closest('.flight')) window.__covered.push(`${slot.dataset.anchor} under ${hit.closest('[data-anchor]')?.dataset.anchor ?? hit.className}`);
          }
        }
        // Each seat's tricks lie in its own strip: in its column, or beside your played card.
        for (const pile of document.querySelectorAll('.kit-pile')) {
          if (!pile.querySelector('.kit-pile__card:not(.card--ghost)')) continue;
          const seat = Number(pile.closest('[data-anchor^="pile-"]')?.dataset.anchor.split('-')[1]);
          const p = pile.getBoundingClientRect();
          const home = seat === 0 ? document.querySelector('.kit5__pile--you') : document.querySelector(`.kit5__col--${seat} .kit5__strip`);
          const h = home?.getBoundingClientRect();
          if (!h || p.left + p.width / 2 < h.left || p.left + p.width / 2 > h.right || p.top + p.height / 2 < h.top || p.top + p.height / 2 > h.bottom) window.__strays.push(seat);
        }
        const r = [...document.querySelectorAll('.osbid--made, .osbid--missed')].map((e) => e.innerText.trim());
        if (r.length === 5 && !window.__results) window.__results = r;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    let sawFive = false;
    let mid = null;
    const deadline = Date.now() + 200_000;
    while (Date.now() < deadline) {
      s = await state(page);
      if (s.deal) break;
      if (s.trick === 5 && !sawFive) {
        sawFive = true;
        await shot(page, 'ohsht-phone-pile');
      }
      if (mid === null && s.trick >= 2) mid = await layout(page);
      if (s.mine && s.pickable > 0) await tapCard(page.locator('.oshand .card--playable').first());
      else await wait(page, 120);
    }
    s = await state(page);
    check('a full trick of five lay in the pile', sawFive);
    check('nothing on the felt moved as the hand was played (rule 1)', mid !== null && mid.join('|') === before.join('|'), { before: before.slice(0, 4), mid: mid?.slice(0, 4) });
    const watched = await page.evaluate(() => ({ covered: window.__covered.slice(0, 3), strays: [...new Set(window.__strays)], results: window.__results }));
    check('no card in a trick ever has its index covered by a later one', watched.covered.length === 0, watched.covered);
    check('every seat’s tricks lie in its own strip', watched.strays.length === 0, watched.strays);
    check('each seat’s result reads Made X or Y / X, on its bid chip', watched.results?.length === 5 && watched.results.every((t) => /^(Made \d+|\d+ \/ \d+)$/.test(t)), watched.results);
    check('the next hand is yours to deal', s.deal, s);
    // Under each total, not beside it: five three-digit totals and their +20s are wider than a phone's strip.
    const unders = await page.locator('.strip__under').allInnerTexts();
    check('the strip says what the hand gave each of the five, under their totals', unders.length === 5 && unders.every((t) => /^[+−]\d+$/.test(t)), unders);
    check('the hand has gathered into your pack, all fifty-two, and nothing is left turned', s.pack === '52 cards' && s.faceup === null, s);
    await shot(page, 'ohsht-phone-handover');

    // --- The log: the score sheet, plain.
    await page.locator('.strip').click();
    await wait(page, 500);
    const sheet = await page.evaluate(() => ({
      cells: document.querySelectorAll('.ossheet__cell').length,
      made: document.querySelectorAll('.ossheet__bid--made').length,
      missed: document.querySelectorAll('.ossheet__bid--missed').length,
      fancy: document.querySelectorAll('.ossheet__one').length,
      totals: [...document.querySelectorAll('.ossheet__total')].map((t) => t.innerText).filter(Boolean),
      strip: [...document.querySelectorAll('.strip__total')].map((t) => t.firstChild?.textContent?.trim()),
    }));
    check('the score sheet has the hand: each bid, made or missed, with nothing written in front', sheet.made + sheet.missed === 5 && sheet.fancy === 0, sheet);
    check('its running totals are the strip’s', sheet.totals.join() === sheet.strip.join(), sheet);
    await shot(page, 'ohsht-phone-log');
    await page.getByRole('button', { name: 'Close' }).click();
    await wait(page, 300);

    // --- Hand 2: you deal, and bid last, the Dealer stuck.
    await page.locator('.osaction .btn', { hasText: 'Deal' }).click();
    check('as the Dealer you bid last', await until(page, async () => (await state(page)).bids.length > 0, { tries: 160 }), await state(page));
    s = await state(page);
    const others = s.chips.slice(1).map((c) => Number(/Bid (\d+)/.exec(c ?? '')?.[1]));
    const no = 4 - others.reduce((a, b) => a + b, 0);
    const struck = s.bids.filter((b) => b.no);
    check('four cards this hand: 0 to 4 to bid', s.handCards === 4 && s.bids.length === 5, s);
    if (no >= 0 && no <= 4) {
      check('the number that would make the bids add up is struck through and refused', struck.length === 1 && struck[0].n === no && struck[0].off, { struck, no, others });
      check('and the status says so', s.status.includes(`so not ${no}`), s.status);
    } else check('nothing is struck when the bids are already past the tricks', struck.length === 0, { struck, others });
    check('what you dealt from lies aside, trump turned on it', (await page.locator('.kit5__aside .stock__faceup').count()) === 1 && (await page.locator('.kit5__aside .kit5__trump').count()) === 1);
    await shot(page, 'ohsht-phone-dealer');

    check('no console errors', page.errors.length === 0, page.errors.slice(0, 3));
    await page.context().close();

    await noTrump(browser, check);

    // --- Scoring: the reference match's eight-card hand, where you missed a bid of 2 with 3 tricks and seat 3 made a zero.
    for (const [path, unders] of [['?stage=replay#201', '+0,+13,+11,+10,+11'], ['?stage=replay&scoring=glassman#201', '+3,+13,+11,+13,+11']]) {
      const p = await open(browser, { view: 'phone', path: `/oh-sht${path}` });
      const said = (await p.locator('.strip__under').allInnerTexts()).map((t) => t.trim()).join();
      check(`${path}: a made zero and a missed bid score what the table says`, said === unders, said);
      await shot(p, `ohsht-phone-zero-${unders.startsWith('+0') ? 'standard' : 'alternate'}`);
      await p.context().close();
    }
    // --- Chosen in the rules menu, and a game is dealt by it.
    const r = await (await browser.newContext(VIEWS.phone)).newPage();
    r.errors = [];
    r.on('pageerror', (e) => r.errors.push(String(e)));
    await r.goto(`${BASE}/oh-sht`);
    await r.locator('.seating__row--rules').click();
    await wait(r, 400);
    const credit = await r.locator('.rules__rule[data-rule="scoring"] .rules__note').innerText();
    check('the menu credits the Alternate scoring to Matt Glassman', /Alternate is by Matt Glassman/.test(credit), credit);
    await shot(r, 'ohsht-phone-rules');
    await r.keyboard.press('Escape');
    await setRule(r, 'scoring', 'Alternate');
    await r.locator('.seating__ready').click();
    await r.locator('.strip').click();
    const how = r.getByText('for a made zero, 5 plus the cards dealt');
    check('a game dealt from the menu’s other choice says so in its log', await until(r, async () => (await how.count()) === 1), await r.locator('.sheet').allInnerTexts());
    check('and no console errors', r.errors.length === 0, r.errors.slice(0, 3));
    await r.context().close();
  },
};
