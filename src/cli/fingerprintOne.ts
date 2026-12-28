// SPDX-License-Identifier: AGPL-3.0-or-later
/** One agent's fingerprint, printed: the league test runs the slow ones here, in a child process, so its worker stays free to answer the runner. */
import { fingerprintOf } from '../league/fingerprint';
import { LEAGUES } from '../league/roster';

const [game, id] = process.argv.slice(2);
const league = game ? LEAGUES[game] : undefined;
if (!league || !id || !league.agents[id]) throw new Error(`usage: fingerprintOne <game> <id>; no ${id} in ${game}`);
console.log(fingerprintOf(league, id));
