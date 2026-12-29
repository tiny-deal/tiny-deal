// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What only Knockout Whist does, on the frozen reference match and then in a real game, played to its end:
 *
 * - the first hand's turned card lies on the pack aside with the trump chip, clear of your pile, the trick, every hand
 *   and the action row;
 * - naming trump is four suits, each in reach, and the felt says why it is you;
 * - on a dog's life, playing the one card and passing are both in reach, clear of the pack aside;
 * - every hand is a card shorter; a seat that took nothing is told it is out, holds no cards after, and is waited on for
 *   nothing, not even the next deal; and the last one in wins. Played by each way with the Dog's Life.
 * - five and six sit at the arc of seats: everything keeps to its own column and clear of the pack aside, on the smallest
 *   phone with three on a dog's life side by side, and a whole game plays to its end;
 * - out for good with only AIs still in, *Back to Table* is in reach, and one tap ends the game.
 */
import { readFileSync } from 'node:fs';
import { anyMove, BASE, open, progress, quickContext, shot, uncovered, VIEWS, wait } from '../lib.mjs';

const match = JSON.parse(readFileSync(new URL('../../../src/ui/knockoutWhist/reference.json', import.meta.url), 'utf8'));
const stepOf = (kind) => match.kinds.find((k) => k.kind === kind).step;
const at = (step) => `/knockout-whist?stage=replay#${step}`;

/** The other things on the table that the pack aside, or its chip, lies over. */
const under = (page) =>
  page.evaluate(() => {
    const boxes = (sel) => [...document.querySelectorAll(sel)].map((e) => [e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width > 0);
    const aside = boxes('.knockout-whist-aside .kit-pack, .knockout-whist-aside .trumpchip');
    const others = boxes('.kit4__place .kit-pile__card, .kit4__slot .card, .kit-side__card, .hand .card, .kit__actions button, .kit-name__text');
    return aside.flatMap(([, a]) => others.filter(([, b]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map(([name]) => String(name)));
  });

const table = (page) =>
  page.evaluate(() => {
    const seen = (e) => getComputedStyle(e).visibility !== 'hidden';
    const still = !document.querySelector('.flight, [data-flight]');
    return {
      still,
      naming: document.querySelectorAll('.kit__actions .btn--suit').length,
      status: document.querySelector('.strip__status')?.textContent ?? '',
      cols: [...document.querySelectorAll('.strip__total')].map((e) => e.textContent.trim()),
      struck: [...document.querySelectorAll('.strip__col')].map((e) => !!e.querySelector('s')),
      size: Number(/^(\d) card/.exec(document.querySelector('.strip__target')?.innerText ?? '')?.[1] ?? 0),
      held: [document.querySelectorAll('[data-anchor="hand"] [data-card]').length, ...[1, 2, 3].map((s) => [...document.querySelectorAll(`[data-anchor="seat-${s}"] [data-deal-slot]`)].filter(seen).length)],
      out: [0, 1, 2, 3].map((s) => /\bOut\b/.test(document.querySelector(`[data-says="${s}"]`)?.innerText ?? '')),
      kept: [0, 1, 2, 3].map((s) => document.querySelector(`[data-stands="${s}"]`)?.innerText.trim() ?? ''),
      waiting: [0, 1, 2, 3].map((s) => !!document.querySelector(`[data-pin="name-${s}"].kit-name__text--waiting`)),
    };
  });

export default {
  name: 'knockoutWhist',
  async run({ browser, check }) {
    for (const [name, view] of [['phone', 'phone'], ['small', { viewport: { width: 375, height: 667 } }], ['laptop', 'laptop'], ['short', 'short']]) {
      const ctx = await browser.newContext(typeof view === 'string' ? VIEWS[view] : view);
      const page = await ctx.newPage();
      for (const [what, step] of [['crowded', match.crowded], ['turned', stepOf('You throw off')], ['naming', stepOf('You name trump')], ['pass', stepOf('You pass on a dog’s life')], ['cut', stepOf('A cut for trump')]]) {
        await page.goto('about:blank');
        await page.goto(BASE + at(step));
        await page.waitForSelector('.knockout-whist-aside .kit-pack');
        await wait(page, 900);
        const over = await under(page);
        check(`${name}, ${what}: the pack aside lies clear of everything`, over.length === 0, over);
        await shot(page, `kw-${name}-${what}`);
        if (what === 'turned') check(`${name}: the turned card is trump, and up`, await page.evaluate(() => document.querySelector('.knockout-whist-aside [data-card]')?.dataset.card.endsWith(document.querySelector('.knockout-whist-aside .trumpchip')?.dataset.trump)));
        if (what === 'pass') {
          const does = page.locator('.knockout-whist-knock .btn');
          const words = await does.allInnerTexts();
          const said = await page.locator('.knockout-whist-knock').innerText();
          check(`${name}: play the one card, or pass`, /^Play[^]*Pass$/.test(said.trim()), said);
          for (let i = 0; i < words.length; i++) check(`${name}: ${words[i]} is in reach`, (await uncovered(does.nth(i))) === true);
          check(`${name}: a dog’s life holds one card, and says so`, (await page.locator('[data-anchor="hand"] [data-card]').count()) === 1 && /Dog’s Life/.test(await page.locator('[data-stands="0"]').innerText()));
          // Another on a dog's life has just passed: *Dog's Life* stays on their card, and *Pass* is a second chip.
          const chips = await page.evaluate(() => {
            const box = (q) => (({ left, top, right, bottom }) => ({ left, top, right, bottom }))(document.querySelector(q).getBoundingClientRect());
            const stands = document.querySelector('[data-stands="3"] .trumpchip');
            const [dog, pass, pack, card, felt] = [box('[data-stands="3"] .trumpchip'), box('[data-says="3"] .trumpchip'), box('.knockout-whist-aside'), box('[data-anchor="seat-3"] .card'), box('.stage')];
            const meet = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            const size = (e) => ((s) => [s.fontSize, s.fontWeight, s.height].join())(getComputedStyle(e));
            return {
              words: [stands.innerText, document.querySelector('[data-says="3"]').innerText.trim()],
              apart: !meet(dog, pass) && !meet(dog, pack) && !meet(pass, pack),
              // A small screen's back is shorter than the chip's offset: touching will do.
              onCard: meet(dog, { ...card, top: card.top - 3 }),
              inside: dog.right <= felt.right && dog.left >= felt.left,
              sizes: [...new Set([...document.querySelectorAll('.stage .trumpchip')].map(size))],
            };
          });
          check(`${name}: Dog’s Life on its card and Pass where the tricks would lie, two chips, clear of each other`, chips.words.join() === 'Dog’s Life,Pass' && chips.apart && chips.onCard && chips.inside, chips);
          check(`${name}: every word on a chip is set alike`, chips.sizes.length === 1, chips.sizes);
        }
        if (what === 'naming') {
          const suits = page.locator('.kit__actions .btn--suit');
          check(`${name}: four suits to name`, (await suits.count()) === 4, await suits.count());
          for (let i = 0; i < 4; i++) check(`${name}: suit ${i + 1} is in reach`, (await uncovered(suits.nth(i))) === true);
          check(`${name}: the felt says why it is you`, /most tricks/i.test(await page.locator('.kit-phase').innerText()));
        }
      }
      await ctx.close();
    }

    // The first hand's trump turns only once every card is down (rule 3).
    const live = await open(browser, { view: 'phone', path: '/knockout-whist?seed=7' });
    const early = await live.evaluate(async () => {
      for (let i = 0; i < 600; i++) {
        await new Promise((r) => requestAnimationFrame(r));
        if (document.querySelector('.knockout-whist-aside .stock__faceup')) return [...document.querySelectorAll('[data-anchor^="seat-"] [data-deal-slot]')].filter((e) => getComputedStyle(e).visibility === 'hidden').length;
      }
      return 'never turned';
    });
    check('the trump card turns once everyone has their cards', early === 0, early);
    check('no page errors, live', live.errors.length === 0, live.errors.slice(0, 3));
    await live.context().close();

    // From the reference match, live: two on a dog's life, each card held in its seat's hand, its chip on it.
    const from = await open(browser, { view: 'phone', path: `/knockout-whist?from=${stepOf('Somebody is spared')}` });
    const held = () =>
      from.evaluate(() => {
        const mid = (e) => (e ? (({ x, y, width, height }) => [x + width / 2, y + height / 2])(e.getBoundingClientRect()) : null);
        return [0, 1, 2, 3].map((s) => ({ says: document.querySelector(`[data-stands="${s}"]`)?.innerText.trim() ?? '', chip: mid(document.querySelector(`[data-stands="${s}"] .trumpchip`)), card: mid([...document.querySelectorAll(`[data-anchor="seat-${s}"] .card--back`)].find((e) => getComputedStyle(e).visibility !== 'hidden')) }));
      });
    // `open` may have dealt already.
    await from.getByRole('button', { name: 'Deal', exact: true }).click({ timeout: 3000 }).catch(() => {});
    let both = await held();
    for (let i = 0; i < 100 && !(both[3].card && both[0].says); i++) {
      await wait(from, 100);
      both = await held();
    }
    check('two on a dog’s life at once, each with its chip', [0, 3].every((s) => /Dog’s Life/.test(both[s].says)) && !both[1].says && !both[2].says, both);
    check('another seat’s one card is held under its chip', !!both[3].card && Math.hypot(both[3].card[0] - both[3].chip[0], both[3].card[1] - both[3].chip[1]) < 40, both[3]);
    check('and yours is in your hand', (await from.locator('[data-anchor="hand"] .card').count()) === 1);
    check('no page errors, from a step', from.errors.length === 0, from.errors.slice(0, 3));
    await from.context().close();

    // Any seed's game, played up to a step: here you take nothing in the first hand, and your one card saves you at once.
    const saved = await open(browser, { view: 'phone', path: '/knockout-whist?demo&friend=off&rules=dog:card&seed=1071&from=25' });
    const saw = await saved.evaluate(async () => {
      const seen = [];
      for (let i = 0; i < 600 && seen.at(-1) !== 'back in'; i++) {
        await new Promise((r) => setTimeout(r, 100));
        const dog = !!document.querySelector('[data-stands="0"]');
        const now = dog ? 'dog’s life' : seen.includes('dog’s life') ? (document.querySelector('[aria-label="You tricks"] .tally') ? 'back in' : null) : 'before';
        if (now && now !== seen.at(-1)) seen.push(now);
      }
      return seen;
    });
    check('from a step of a seed: you are given a dog’s life, and it is never off the table until it saves you', saw.join() === 'before,dog’s life,back in', saw);
    check('no page errors, from a step of a seed', saved.errors.length === 0, saved.errors.slice(0, 3));
    await saved.context().close();

    // Out for good against AIs: Back to Table is there from then on, in one place, and ends the game. The deal, which would have been yours, passes you by.
    for (const [name, view] of [['phone', 'phone'], ['laptop', 'laptop']]) {
      const ctx = await quickContext(browser, view, { times: 4 });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${BASE}/knockout-whist?seed=2&from=26`);
      await page.waitForSelector('.table');
      const back = page.locator('.stage [data-leaves]');
      const deal = page.locator('.kit__actions').getByRole('button', { name: 'Deal', exact: true });
      check(`${name}: still in, there is no way back on the felt`, (await back.count()) === 0);
      // Where the pack is drawn from the moment you are out: it is dealt from Jim's place, never yours.
      await page.evaluate(() => {
        window.__packs = [];
        const tick = () => {
          if (document.querySelector('[data-leaves]')) for (const s of [0, 1, 2, 3]) if (document.querySelector(`[data-anchor="place-${s}"] .kit-pack`) && !window.__packs.includes(s)) window.__packs.push(s);
          requestAnimationFrame(tick);
        };
        tick();
      });
      let asked = 0;
      for (let i = 0; i < 200 && !(await back.isVisible()); i++) if (!(await anyMove(page))) await wait(page, 100);
      const x = () => back.evaluate((e) => Math.round(e.getBoundingClientRect().left));
      const place = await x();
      check(`${name}: out, you may go back to the table`, (await uncovered(back)) === true && (await back.innerText()).trim() === 'Back to Table');
      for (let i = 0; i < 200 && (await progress(page)).hand < 2; i++, await wait(page, 50)) asked += await deal.count();
      await wait(page, 1500);
      const packs = await page.evaluate(() => window.__packs);
      check(`${name}: the next one in deals, from their own place, and you are never asked to`, asked === 0 && packs.join() === '1' && (await page.locator('.kit4__left .kit-puck').count()) === 1, { asked, packs });
      check(`${name}: the hand goes on without you, and the way back has not moved`, (await progress(page)).hand === 2 && (await deal.count()) === 0 && (await x()) === place && (await uncovered(back)) === true);
      await shot(page, `kw-${name}-leave`);
      await back.click();
      await page.waitForSelector('.seating', { timeout: 5000 }).catch(() => {});
      check(`${name}: one tap, and you are back at the table`, (await page.locator('.seating').count()) > 0 && (await page.locator('.stage .kit').count()) === 0);
      check(`${name}: no page errors on the way back`, errors.length === 0, errors.slice(0, 3));
      await ctx.close();
    }

    // Five and six: at the steps that crowd a column most. `from` plays a seed to there.
    const SMALL = { viewport: { width: 360, height: 640 } };
    const strays = (page) =>
      page.evaluate(() => {
        const out = [];
        const box = (e) => e.getBoundingClientRect();
        const meet = (a, b) => a.width > 0 && b.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        if (document.documentElement.scrollWidth > innerWidth) out.push('page');
        const cols = [...document.querySelectorAll('.kit5__col')];
        const parts = cols.map((c) => [...c.querySelectorAll('.kit-name__text, .kit5__backs .card, .kit-pile__card, .trumpchip, .kit-puck')].filter((e) => getComputedStyle(e).visibility !== 'hidden'));
        parts.forEach((mine, i) => {
          for (const e of mine) if (box(e).left < 0 || box(e).right > innerWidth) out.push(`${e.className} ${i + 1} off the felt`);
          for (const e of mine) for (const o of parts[i + 1] ?? []) if (meet(box(e), box(o))) out.push(`${e.className} ${i + 1} over ${o.className} ${i + 2}`);
          const chips = mine.filter((e) => e.matches('.trumpchip, .kit-puck, .kit-name__text'));
          chips.forEach((e, j) => chips.slice(j + 1).forEach((o) => meet(box(e), box(o)) && out.push(`${e.className} over ${o.className} in ${i + 1}`)));
          // The one card on a dog's life shows above its chip.
          const dog = cols[i].querySelector('.knockout-whist-dog .trumpchip');
          const back = cols[i].querySelector('.kit5__backs .card');
          if (dog && dog.scrollHeight > dog.clientHeight + 1) out.push(`the words of ${i + 1} don’t fit their chip`);
          if (dog && back && box(dog).top < box(back).top + 6) out.push(`the card of ${i + 1} is hidden`);
        });
        const others = [...document.querySelectorAll('.kit5__col .kit-pile__card, .kit5__pile--you .kit-pile__card, .kit5__slot .card, .hand .card, .kit__actions button, .knockout-whist-dog .trumpchip')];
        for (const e of document.querySelectorAll('.kit5__aside .kit-pack, .kit5__aside .trumpchip')) for (const o of others) if (meet(box(e), box(o))) out.push(`the pack aside over ${o.className}`);
        return out;
      });
    for (const [name, view] of [['small', SMALL], ['phone', VIEWS.phone], ['laptop', VIEWS.laptop]]) {
      const ctx = await browser.newContext(view);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.addInitScript(() => location.protocol !== 'about:' && localStorage.setItem('whimsy-whist:disclosed:v4', '1'));
      for (const [seats, seed, from, what] of [[6, 14, 34, 'full'], [6, 14, 48, 'dogs'], [5, 15, 41, 'dogs']]) {
        await page.goto('about:blank');
        await page.goto(`${BASE}/knockout-whist?rules=seats:${seats},dog:card&seed=${seed}&from=${from}`);
        await page.waitForSelector('.kit5__col');
        await wait(page, 700);
        check(`${name}, ${seats} seats, ${what}: that many at the table and on the scoreboard`, (await page.locator('.kit5__col').count()) === seats - 1 && (await page.locator('.strip__col').count()) === seats);
        const wrong = await strays(page);
        check(`${name}, ${seats} seats, ${what}: everything keeps to its place`, wrong.length === 0, wrong.slice(0, 5));
        if (what === 'dogs') check(`${name}, ${seats} seats: each on a dog’s life says so, side by side`, (await page.locator('[data-stands]').allInnerTexts()).filter((t) => /Dog’s\s+Life/.test(t)).length === 3, await page.locator('[data-stands]').allInnerTexts());
        await shot(page, `kw-${name}-${seats}-${what}`);
      }
      check(`${name}: no page errors at five and six`, errors.length === 0, errors.slice(0, 3));
      await ctx.close();
    }
    await Promise.all(
      [5, 6].map(async (seats) => {
        const ctx = await quickContext(browser, 'phone', { times: 5 });
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto(`${BASE}/knockout-whist?seed=14&rules=seats:${seats},dog:card`);
        await page.waitForSelector('.table');
        let was = '';
        for (let last = Date.now(); !(await progress(page)).over && Date.now() - last < 40_000; ) {
          const now = await page.locator('.strip').innerText().catch(() => '');
          const cards = await page.locator('.table [data-card]').count();
          if (`${now}${cards}` !== was) [was, last] = [`${now}${cards}`, Date.now()];
          if (!(await anyMove(page))) await wait(page, 50);
        }
        const { over } = await progress(page);
        check(`${seats} seats: the game is played to its end`, over);
        check(`${seats} seats: everyone is on the podium`, (await page.locator('.gameover__row').count()) === seats);
        await shot(page, `kw-phone-over-${seats}`);
        check(`${seats} seats: no page errors`, errors.length === 0, errors.slice(0, 3));
        await ctx.close();
      }),
    );

    // Whole games, whatever comes: hands shrink, whoever goes out is out for good, one is left.
    const whole = async (dog) => {
      const ctx = await quickContext(browser, 'phone', { times: 5 });
      const page = await ctx.newPage();
      const errors = [];
      const stood = new Set();
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${BASE}/knockout-whist?seed=${match.seed}&rules=dog:${dog}`);
      await page.waitForSelector('.table');
      const wrong = [];
      const gone = [false, false, false, false];
      let hand = 0;
      let last = Date.now();
      let was = '';
      while (!(await progress(page)).over && Date.now() - last < 40_000) {
        const p = await progress(page);
        const s = await table(page);
        // Two looks at a moving game: only a pair from the same hand can be compared.
        if ((await progress(page)).hand !== p.hand) continue;
        const now = JSON.stringify([p, s]);
        if (now !== was) [was, last] = [now, Date.now()];
        if (s.size && s.size !== 8 - p.hand) wrong.push({ hand: p.hand, size: s.size });
        if (p.hand > hand) {
          hand = p.hand;
          // Whoever the last hand put out stays out.
          s.out.forEach((o, i) => (gone[i] ||= o));
        }
        s.kept.forEach((k) => stood.add(k));
        gone.forEach((g, i) => g && (!s.out[i] || s.held[i] > 0 || s.waiting[i] || !/^\d(st|nd|rd|th)$/.test(s.cols[i]) || !s.struck[i]) && wrong.push({ hand: p.hand, seat: i, s }));
        if (!(await anyMove(page))) await wait(page, 50);
      }
      const { over } = await progress(page);
      check(`${dog}: the game is played to its end`, over, await table(page));
      check(`${dog}: hands shrink by one, and whoever is out holds nothing and is waited on for nothing`, wrong.length === 0, wrong.slice(0, 2));
      const end = await table(page);
      const podium = await page.locator('.gameover__row').evaluateAll((rows) => rows.map((r) => [r.querySelector('.gameover__place').textContent, r.querySelector('.gameover__score').textContent]));
      check(`${dog}: the podium is the order of knockout, as the scoreboard has it`, podium[0]?.join() === '1st,Last one in' && podium.slice(1).every(([, says]) => /^Out in hand \d$/.test(says)) && podium.map(([p]) => p).join() === [...end.cols].sort().join(), { podium, strip: end.cols });
      check(`${dog}: one is left in at the end`, end.out.filter((o) => !o).length === 1, end);
      check(`${dog}: ${dog === 'card' ? 'somebody was' : 'nobody was'} on one card`, stood.has('Dog’s Life') === (dog === 'card'), [...stood]);
      await shot(page, `kw-phone-over-${dog}`);
      check(`${dog}: no page errors`, errors.length === 0, errors.slice(0, 3));
      await ctx.close();
    };
    await Promise.all(['off', 'card', 'safe'].map(whole));
  },
};
