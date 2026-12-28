// SPDX-License-Identifier: AGPL-3.0-or-later
/** Picks Spades's action off the main thread: every level, whole (aiGameWorker.ts). */
import ai from '../../ai/spades';
import { runAiWorker } from '../aiGameWorker';

runAiWorker(ai);
