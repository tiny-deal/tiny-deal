// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades's reference match (docs/plans/21-reference-matches.md): what `?stage=replay` steps through, and what plays
 * behind the game's home. Chosen by `npx tsx scripts/reference-match.mts spades`: run it again whenever a rule or
 * the policy changes, since a match the engine no longer allows cannot be drawn.
 */
import type { Action } from '../../engine/spades';
import type { Reference } from '../replayScene';
import match from './reference.json';

export const SPADES_REFERENCE = match as Reference<Action>;
