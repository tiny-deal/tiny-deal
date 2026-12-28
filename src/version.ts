// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The build's version, stamped in by Vite (`vite.config.ts`'s `define`) from
 * the commit GitHub Actions is building. Sent with every record
 * (docs/records.md rule 5), so an old game still replays after a rule
 * change. `'dev'` locally and in any build that does not set it.
 */
declare const __APP_VERSION__: string | undefined;
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

declare const __APP_CHANNEL__: string | undefined;
/** Which site this build is for: 'pre' (the pre-release site), 'prod' (the released one) or 'dev'. */
export const APP_CHANNEL: 'pre' | 'prod' | 'dev' = typeof __APP_CHANNEL__ === 'string' && (__APP_CHANNEL__ === 'pre' || __APP_CHANNEL__ === 'prod') ? __APP_CHANNEL__ : 'dev';

declare const __APP_BRANCH__: string | undefined;
/**
 * The branch preview this build is (`branch-preview.yml`: the part of the branch's name after `claude/`), or `null`
 * for every other build. Shown in a corner of every page (PreviewTag.tsx) and in About, so the owner always knows
 * which change they are looking at.
 */
export const APP_BRANCH: string | null = typeof __APP_BRANCH__ === 'string' && __APP_BRANCH__ !== '' ? __APP_BRANCH__ : null;
