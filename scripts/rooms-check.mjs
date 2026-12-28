// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Is a rooms API alive and behaving? Works against anything:
 *
 *   npm run rooms:check                               # the local dev server
 *   npm run rooms:check -- https://abc.lambda-url...  # the deployed one
 *
 * It drives the whole happy path and the three refusals that matter, so a
 * green run means the bundle, the IAM role, the table, the conditional writes
 * and CORS are all working. That is the end-to-end proof, and it is the same
 * command before and after a deploy.
 *
 * Exits non-zero on the first thing that is wrong, and says what it expected.
 */
const BASE = (process.argv[2] ?? process.env.ROOMS_URL ?? 'http://localhost:8787').replace(/\/+$/, '');

let passed = 0;
const failures = [];

function check(label, ok, detail) {
  passed++;
  if (ok) {
    console.log(`  ok    ${label}`);
    return true;
  }
  const d = detail === undefined ? '' : `  — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`  FAIL  ${label}${d}`);
  failures.push(label);
  return false;
}

async function call(method, path, body, expect = 200) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  if (res.status !== expect) {
    const hint =
      res.status === 503
        ? ' (the stack is up but its code has not been published — push to main)'
        : res.status === 403
          ? ' (CORS or the Function URL refused this)'
          : '';
    throw new Error(`${method} ${path} expected ${expect}, got ${res.status}${hint}: ${JSON.stringify(json)}`);
  }
  return json;
}

console.log(`rooms api check: ${BASE}\n`);

try {
  // --- Open a room. Proves the function runs and can write to the table.
  const made = await call('POST', '/rooms', { game: 'hearts', name: 'Checker' });
  const id = made.room?.room;
  check('a room opens', typeof id === 'string' && id.length >= 4, made.room);
  check('you arrive seated', made.room?.people?.[0]?.role === 'seated', made.room?.people);
  check('it opens between games', made.room?.phase === 'seating', made.room?.phase);
  check('every game is on the ballot', made.room?.ballot?.length === 4, made.room?.ballot);
  check('a token comes back', typeof made.token === 'string' && made.token.length > 8);

  // --- A second person. Proves the conditional update on the meta item.
  const guest = await call('POST', `/rooms/${id}/join`, { name: 'Guest' });
  check('following the link seats you', guest.room?.people?.[1]?.role === 'seated', guest.room?.people);
  check('the guest gets their own token', guest.token && guest.token !== made.token);
  await call('POST', `/rooms/${id}/table`, { token: 'guessed', type: 'ready', ready: true }, 401);
  check('a wrong token is refused', true);

  // --- Everyone readies; the table deals after the resolving window.
  await call('POST', `/rooms/${id}/table`, { token: made.token, type: 'ready', ready: true });
  const ready = await call('POST', `/rooms/${id}/table`, { token: guest.token, type: 'ready', ready: true });
  check('once all are ready, the table counts down', typeof ready.resolveIn === 'number', ready.resolveIn);
  await new Promise((r) => setTimeout(r, (ready.resolveIn ?? 3000) + 300));
  const dealt = await call('GET', `/rooms/${id}?since=0&token=${encodeURIComponent(made.token)}`);
  const seats = dealt.room?.games?.[0]?.seats ?? [];
  check('then it deals a game', dealt.room?.phase === 'playing', dealt.room?.phase);
  check('empty seats go to the AI', seats.filter((s) => s === null).length === 2, seats);
  const dealing = await call('POST', `/rooms/${id}/table`, { token: made.token, type: 'deal', game: 0 });
  check('the Dealer deals', dealing.games?.[0]?.dealt === true);

  // --- Append, and the race. This is the property everything rests on.
  const host = seats.indexOf(0);
  const other = seats.indexOf(1);
  await call('POST', `/rooms/${id}/actions`, { token: made.token, game: 0, index: 0, seat: host, action: { type: 'pass', cards: ['AS', 'KS', 'QS'] } });
  check('an action appends', true);
  await call('POST', `/rooms/${id}/actions`, { token: guest.token, game: 0, index: 0, seat: other, action: { type: 'pass', cards: ['2C', '3C', '4C'] } }, 409);
  check('a second write to the same index is refused', true);
  await call('POST', `/rooms/${id}/actions`, { token: made.token, game: 0, index: 1, seat: other, action: { x: 1 } }, 403);
  check('nobody plays another player’s seat', true);

  // --- Poll. Proves the query, and that the loser did not overwrite the winner.
  const polled = await call('GET', `/rooms/${id}?game=0&since=0`);
  check('the poll returns the one action', polled.actions?.length === 1, polled.actions);
  check('the winner of the race is what stuck', polled.actions?.[0]?.action?.cards?.[0] === 'AS', polled.actions?.[0]);
  check('the index has moved on', polled.room?.index === 1, polled.room?.index);
  const caught = await call('GET', `/rooms/${id}?game=0&since=1`);
  check('a caught-up poll returns nothing', caught.actions?.length === 0, caught.actions);

  // --- The game ends; the table goes back to seating.
  const over = await call('POST', `/rooms/${id}/table`, { token: guest.token, type: 'over', game: 0, winners: [other], lastDealer: 0 });
  check('a finished game stays up for the winners to gloat', over.phase === 'over' && over.overIn > 0, { phase: over.phase, overIn: over.overIn });
  await call('POST', `/rooms/${id}/table`, { token: guest.token, type: 'onward', onward: true });
  const onward = await call('POST', `/rooms/${id}/table`, { token: made.token, type: 'onward', onward: true });
  check('when most vote to move on, it goes back to seating', onward.phase === 'seating', onward.phase);

  // --- The refusals.
  await call('GET', '/rooms/ZZZZZZ', undefined, 404);
  check('an unknown room is a 404', true);
  await call('POST', '/rooms', { game: 'bridge' }, 400);
  check('an unknown game is a 400', true);
} catch (err) {
  console.log(`\n  FAIL  ${err.message}`);
  failures.push(err.message);
}

console.log('');
if (failures.length > 0) {
  console.log(`${failures.length} of ${passed} checks failed.`);
  process.exit(1);
}
console.log(`All ${passed} checks passed. ${BASE} is healthy.`);
