// SPDX-License-Identifier: AGPL-3.0-or-later
import { APP_BRANCH, APP_VERSION } from '../version';

/**
 * On a branch preview only (branch-preview.yml): which branch and which commit this page is, in a corner, so a
 * look at a change on a phone is never a look at the wrong one. Fixed and untouchable, so it moves nothing on the
 * table (CLAUDE.md, rule 1) and never takes a tap. The commit is the one Claude names when it sends the link; a
 * thread's branch is shown by its last part, the part that tells one thread's preview from another's.
 */
export function PreviewTag() {
  if (!APP_BRANCH) return null;
  return (
    <div className="preview-tag" aria-hidden="true">
      {APP_BRANCH.replace(/^project-thread-/, '')} · {APP_VERSION}
    </div>
  );
}
