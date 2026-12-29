// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A solo game reaches the records hand after hand (docs/records.md, rule 6), at a rooms API of the probe's own. Every
 * write must be accepted, and say which algorithm chose each AI's card. From plan 17 until 2026-12-29 the last card of
 * a hand went unnamed when an AI played it, and every later hand of that game was refused, with nothing to see.
 */
import { anyMove, BASE, quickContext, roomsServer, wait } from '../lib.mjs';

const PORT = Number(process.env.SMOKE_ROOMS_SOLO_PORT ?? 8796);
const GAMES = ['euchre', 'hearts', 'ninety-nine', 'oh-sht'];
const HANDS = 3;

async function solo(browser, check, api, game) {
  const ctx = await quickContext(browser, 'phone', { api });
  const page = await ctx.newPage();
  const writes = [];
  page.on('response', async (r) => {
    if (r.request().method() !== 'POST' || new URL(r.url()).pathname !== '/records') return;
    const { actions } = r.request().postDataJSON();
    writes.push({ status: r.status(), moves: actions.length, last: actions.at(-1) });
  });
  await page.goto(`${BASE}/${game}?seed=3`);
  const end = Date.now() + 150_000;
  while (writes.length < HANDS && Date.now() < end) if (!(await anyMove(page))) await wait(page, 60);
  check(`${game}: ${HANDS} hands are written, each accepted`, writes.length >= HANDS && writes.every((w) => w.status === 200), writes);
  check(`${game}: a hand's last card, if an AI's, says which algorithm chose it`, writes.length > 0 && writes.every((w) => w.last.seat === 0 || w.last.by), writes);
  const kept = (await (await fetch(`${api}/dev/records`)).json()).filter((r) => r.game === game);
  check(`${game}: they are one record, as long as the last write`, kept.length === 1 && kept[0].actions === writes.at(-1)?.moves, { kept: kept.map((r) => r.actions), writes });
  await ctx.close();
}

export default {
  name: 'soloRecord',
  async run({ browser, check }) {
    const server = await roomsServer(PORT);
    try {
      check('the local rooms API starts', server.up);
      await Promise.all(GAMES.map((g) => solo(browser, check, server.api, g).catch((e) => check(`${g}: threw`, false, String(e).split('\n')[0]))));
    } finally {
      server.stop();
    }
  },
};
