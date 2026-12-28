/**
 * __Label__'s reference match (docs/plans/21-reference-matches.md): what `?stage=replay` steps through, and what plays
 * behind the game's home. Chosen by `npx tsx scripts/reference-match.mts __key__`: run it again whenever a rule or
 * the policy changes, since a match the engine no longer allows cannot be drawn.
 */
import type { Action } from '../../engine/__name__';
import type { Reference } from '../replayScene';
import match from './reference.json';

export const __CONST___REFERENCE = match as Reference<Action>;
