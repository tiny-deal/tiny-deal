// SPDX-License-Identifier: AGPL-3.0-or-later
/** Picks Knockout Whist's action off the main thread: every level, whole (aiGameWorker.ts). */
import ai from '../../ai/knockoutWhist';
import { runAiWorker } from '../aiGameWorker';

runAiWorker(ai);
