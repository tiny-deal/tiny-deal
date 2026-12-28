// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The log and line 2 (docs/design.md): the whole game, hand by hand, its
 * tricks in a table a column per seat, set accounting-style so the ▸ on a
 * led card never nudges it out of line with the cards above and below; and
 * line 2, what you missed since your last move, never more than one line.
 */
import { open, shot, until, wait, tapCard } from '../lib.mjs';

const mine = (page) => page.evaluate(() => !!document.querySelector('.hseat--bottom.hseat--active'));

export default {
  name: 'log',
  async run({ browser, check }) {
    const page = await open(browser, { view: 'phone', path: '/hearts?seed=7' });
    const strip0 = await page.evaluate(() => document.querySelector('.strip').getBoundingClientRect().height);

    // The pass: three cards, then the button.
    if (!check('reached the pass', await until(page, () => mine(page), { tries: 80 }))) return;
    const cards = page.locator('.hhand .card--playable');
    for (let i = 0; i < 3; i++) await tapCard(cards.nth(i * 3));
    await page.locator('.haction .btn', { hasText: /^Pass / }).click();

    // Four tricks, playing the first legal card each turn, watching line 2 as they go.
    const heights = new Set();
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      const piles = await page.locator('.kit-pile__card').count();
      if (piles >= 16) break;
      heights.add(await page.evaluate(() => Math.round(document.querySelector('.line2')?.getBoundingClientRect().height ?? 0)));
      if ((await mine(page)) && (await page.locator('.hhand .card--playable').count())) await tapCard(page.locator('.hhand .card--playable').first());
      else await wait(page, 120);
    }
    await wait(page, 800);
    const line = await page.evaluate(() => {
      const l = document.querySelector('.line2');
      const chips = [...l.querySelectorAll('.ev')];
      const last = chips[chips.length - 1]?.getBoundingClientRect();
      const box = l.getBoundingClientRect();
      return { chips: chips.length, text: l.innerText.replace(/\s+/g, ' '), newestInView: !last || last.right <= box.right + 1, collapsed: chips.some((c) => /→/.test(c.innerText)) };
    });
    check('line 2 says what happened since your move, a finished trick as one chip', line.chips > 0 && line.collapsed, line);
    check('line 2’s newest chip is always in view', line.newestInView, line);
    check('line 2 is one line, all hand long', [...heights].every((h) => h > 0 && h <= 22), [...heights]);
    const strip1 = await page.evaluate(() => document.querySelector('.strip').getBoundingClientRect().height);
    check('the strip never changes height', Math.abs(strip1 - strip0) < 1, { strip0, strip1 });
    // Round 14 (the owner, 2026-12-21): the strip says where the game is, not what happened; the events are unseen.
    const seen = await page.evaluate(() => {
      const r = document.querySelector('.line2')?.closest('.strip__unseen')?.getBoundingClientRect();
      return { hidden: !!r && r.width <= 1 && r.height <= 1, hand: /Hand \d/.test(document.querySelector('.strip__meta')?.innerText ?? '') };
    });
    check('the strip shows the hand, and keeps its line of events for a screen reader only', seen.hidden && seen.hand, seen);
    await shot(page, 'log-phone-line2');

    // --- The log sheet
    await page.locator('.strip').click();
    await wait(page, 500);
    const log = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.tt .tt__row:not(.tt__row--head)')];
      // Each column's name ends where its cards do.
      const heads = [...(document.querySelector('.tt .tt__row--head')?.querySelectorAll('.tt__card') ?? [])].map((e) => Math.round(e.getBoundingClientRect().right));
      // For each seat column: where its cards end, row by row. Accounting-style, they end together.
      const rights = [0, 1, 2, 3].map((s) =>
        rows.map((r) => r.querySelectorAll('.tt__cell')[s]?.querySelector('.cardtext')?.getBoundingClientRect().right).filter((x) => x !== undefined).map(Math.round),
      );
      const complete = rows.filter((r) => [...r.querySelectorAll('.tt__cell')].every((c) => c.querySelector('.cardtext')));
      return {
        hands: document.querySelectorAll('.elog__hand').length,
        head: document.querySelector('.elog__head')?.innerText ?? '',
        rows: rows.length,
        spread: rights.map((xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0)),
        headOff: rights.map((xs, s) => (xs.length && heads[s] !== undefined ? Math.abs(heads[s] - xs[0]) : 0)),
        leads: complete.map((r) => [...r.querySelectorAll('.tt__lead')].filter((e) => e.textContent === '▸').length),
        wins: complete.map((r) => r.querySelectorAll('.tt__cell--won').length),
        hidden: [...document.querySelectorAll('.elog .evs .ev--hidden')].map((e) => ({ text: e.innerText, cards: e.querySelectorAll('.cardtext').length })),
        mine: [...document.querySelectorAll('.elog .evs .ev--mine')].map((e) => e.querySelectorAll('.cardtext').length),
        atEnd: (() => {
          const body = document.querySelector('.sheet__body');
          return body ? body.scrollHeight - body.clientHeight - body.scrollTop < 40 : null;
        })(),
      };
    });
    check('the log opens on the game so far, from its first hand', log.hands >= 1 && /^Hand 1 · passing left/.test(log.head), log.head);
    check('a row per trick', log.rows >= 4, log.rows);
    check('every seat’s cards line up, the lead mark in a gutter of its own', log.spread.every((d) => d <= 1), log.spread);
    check('each seat’s name heads its own column of cards', log.headOff.every((d) => d <= 1), log.headOff);
    check('each finished trick marks one lead and one winner', log.leads.length >= 4 && log.leads.every((n) => n === 1) && log.wins.every((n) => n === 1), log);
    check('another seat’s pass is never told', log.hidden.length === 0, log.hidden);
    check('your three out and your three in, in italics', log.mine.length === 2 && log.mine.every((n) => n === 3), log.mine);
    check('the log opens at the bottom, on the latest', log.atEnd !== false, log.atEnd);
    await shot(page, 'log-phone-sheet');

    // --- The doors' sheets, at a Hearts table (phase 1's review): the look's rows are named, and Sort my hand says Hearts has no trump.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Player Settings' }).click();
    await wait(page, 300);
    // The refresh's settings are tabs (Astra, round 6): each look row is a named field on Look, Sort on Play.
    const tabs = (await page.getByRole('tab', { name: 'Look', exact: true }).count()) > 0;
    const yours = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('.look__label, .td-field h3')].map((e) => e.textContent.trim()),
      sort: [...document.querySelectorAll('.setting, .td-field')].find((e) => /Sort my hand/i.test(e.innerText || e.textContent))?.querySelector('.hint')?.textContent ?? '',
    }));
    const wanted = tabs ? ['Card back', 'Face'] : ['Back', 'Face'];
    check('Player Settings names the look’s Back and Face rows', tabs ? wanted.every((l) => yours.labels.includes(l)) : yours.labels.join(',') === 'Back,Face', yours.labels);
    check('in Hearts, Sort my hand says there is no trump', /Hearts has no trump/.test(yours.sort), yours.sort);
    await page.keyboard.press('Escape');
    await page.locator('.feltbar__title').click();
    await wait(page, 300);
    const table = await page.evaluate(() => ({
      labels: [...document.querySelectorAll('.setting__label')].map((e) => e.innerText.trim()),
      ais: [...document.querySelectorAll('.tablesheet__ai')].map((e) => e.innerText.trim()),
    }));
    check('Table Settings invites under Invite, and lists the AIs on two lines', table.labels.some((l) => /^invite$/i.test(l)) && !table.labels.some((l) => /^seats$/i.test(l)) && table.ais.length === 3 && table.ais.every((t) => t.split('\n').length === 2), table);
    await shot(page, 'log-phone-tablesheet');
    await page.keyboard.press('Escape');
    check('no errors', page.errors.length === 0, page.errors);
    check('a phone has no log beside the felt', (await page.locator('.sidelog').count()) === 0);
    await page.context().close();

    // --- A laptop: the log runs under the scoreboard, and the felt never moves for it.
    const w = await open(browser, { view: 'laptop', path: '/hearts?seed=7' });
    const felt0 = await w.evaluate(() => JSON.stringify(document.querySelector('.felt').getBoundingClientRect()));
    if (check('laptop: reached the pass', await until(w, () => w.evaluate(() => !!document.querySelector('.hseat--bottom.hseat--active')), { tries: 80 }))) {
      const wc = w.locator('.hhand .card--playable');
      for (let i = 0; i < 3; i++) await tapCard(wc.nth(i * 3));
      await w.locator('.haction .btn', { hasText: /^Pass / }).click();
      const end = Date.now() + 60_000;
      while (Date.now() < end && (await w.locator('.kit-pile__card').count()) < 12) {
        if ((await w.evaluate(() => !!document.querySelector('.hseat--bottom.hseat--active'))) && (await wc.count())) await tapCard(wc.first());
        else await wait(w, 120);
      }
      await wait(w, 800);
    }
    const side = await w.evaluate(() => {
      const box = document.querySelector('.sidelog');
      if (!box) return null;
      const b = box.getBoundingClientRect();
      const rows = [...box.querySelectorAll('.tt__row:not(.tt__row--head)')];
      const rights = [0, 1, 2, 3].map((s) => rows.map((r) => r.querySelectorAll('.tt__cell')[s]?.querySelector('.cardtext')?.getBoundingClientRect().right).filter((x) => x !== undefined).map(Math.round));
      // Each ▸: how far to its own card's text, and to the card before it.
      const leads = rows.flatMap((r) => {
        const cells = [...r.querySelectorAll('.tt__cell')];
        return cells.flatMap((c, i) => {
          const mark = c.querySelector('.tt__lead');
          if (mark?.textContent !== '▸' || i === 0) return [];
          const m = mark.getBoundingClientRect();
          const own = c.querySelector('.cardtext')?.getBoundingClientRect();
          const prev = cells[i - 1].querySelector('.cardtext')?.getBoundingClientRect();
          return own && prev ? [{ own: Math.round(own.left - m.right), prev: Math.round(m.left - prev.right) }] : [];
        });
      });
      // And every rank, whatever the deal: a row of the panel's own table, a ▸ before each card in turn, a 10 (the widest) before it.
      const tt = box.querySelector('.tt');
      const ranks = tt
        ? ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'].flatMap((r) => {
            const row = document.createElement('div');
            row.className = 'tt__row';
            const cell = (lead, card) => `<span class="tt__cell"><span class="tt__lead">${lead}</span><span class="tt__card"><span class="cardtext cardtext--S">${card}</span></span></span>`;
            row.innerHTML = `<span class="tt__n">1</span>${cell('', '10♦')}${cell('▸', `${r}♠`)}${cell('', '10♦')}${cell('', '10♦')}<span class="tt__note"></span>`;
            tt.appendChild(row);
            const [c0, c1] = row.querySelectorAll('.tt__cell');
            const m = c1.querySelector('.tt__lead').getBoundingClientRect();
            const own = c1.querySelector('.cardtext').getBoundingClientRect().left - m.right;
            const prev = m.left - c0.querySelector('.cardtext').getBoundingClientRect().right;
            row.remove();
            return [{ rank: r, own: Math.round(own * 10) / 10, prev: Math.round(prev * 10) / 10 }];
          })
        : [];
      return {
        ranks,
        inView: b.bottom <= innerHeight + 1 && b.right <= innerWidth + 1,
        live: !!box.querySelector('.sidelog__hand--live .tt'),
        spread: rights.map((xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0)),
        leads,
        pageScroll: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
      };
    });
    const felt1 = await w.evaluate(() => JSON.stringify(document.querySelector('.felt').getBoundingClientRect()));
    if (check('laptop: the log runs under the scoreboard, the hand being played whole', side && side.live && side.inView, side)) {
      check('laptop: the felt never moves for it, nor does the page scroll', felt0 === felt1 && !side.pageScroll, { felt0, felt1, side });
      check('laptop: its cards line up, accounting-style', side.spread.every((d) => d <= 1), side.spread);
      check('laptop: a ▸ is nearer its own card than the one before it', side.leads.length > 0 && side.leads.every((l) => l.own < l.prev), side.leads);
      // A jack is the widest slack: at a 0.6rem gap its ▸ sat nearer the card before it. A pixel's margin, every rank.
      check('laptop: and so is every rank’s, by a pixel at least', side.ranks.length === 13 && side.ranks.every((l) => l.own + 1 <= l.prev), side.ranks.filter((l) => l.own + 1 > l.prev));
    }
    await shot(w, 'log-laptop-side');
    check('laptop: no errors', w.errors.length === 0, w.errors);
    await w.context().close();
  },
};
