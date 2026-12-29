// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The other three at the daily moonshot (docs/daily.md): the solver picks each card, off the main thread, from the
 * whole table. If it can't be had, the lowest card that may be played, so the hand goes on.
 */
import programUrl from '../../daily/native/moon.wasm?url';
import { moonSolver, type MoonSolver } from '../../daily/solver';
import { rankOf } from '../../engine/cards';
import { legalCards, type Action, type HeartsState } from '../../engine/hearts';
import type { WorkerResponse } from '../workerFactory';

let loading: Promise<MoonSolver> | null = null;
async function load(): Promise<MoonSolver> {
  const r = await fetch(programUrl);
  if (!r.ok) throw new Error(`${programUrl}: ${r.status}`);
  return moonSolver(await WebAssembly.compile(await r.arrayBuffer()));
}

self.onmessage = async (e: MessageEvent<{ id: number; state: HeartsState }>) => {
  const { id, state } = e.data;
  let card = [...legalCards(state, state.turn)].sort((a, b) => rankOf(a) - rankOf(b))[0]!;
  try {
    card = (await (loading ??= load())).answer(state);
  } catch (err) {
    console.error('the daily: no solver', String(err));
    loading = null;
  }
  self.postMessage({ id, action: { type: 'play', card } } satisfies WorkerResponse<Action>);
};
