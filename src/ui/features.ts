// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Feature flags. Compile-time for now: flip a value and rebuild.
 */
import { APP_CHANNEL } from '../version';

export const FEATURES = {
  /**
   * Post-game analysis and review for German Whist: solver grading of the
   * scoring phase, the eval graph, explanations, and stepping through the
   * deal. Parked: it was not adding to the play experience yet. The code
   * and its tests stay in place under src/analysis and src/ui/useAnalysis.ts.
   */
  analysis: false,
  /**
   * The lab (docs/lab-dashboard.md): the owner's dashboard and the Lab
   * opponents switch, at `/lab`, which nothing links to. Off, `/lab` is Hearts.
   * Pre-release only (the owner, 2026-10-24: the pre-release site holds the
   * owner's widgets; the released site holds the games).
   */
  lab: APP_CHANNEL !== 'prod',
  /**
   * Teach me this game (plan 22). Not in Release 1 (the owner, 2026-10-26: *"I am deciding to leave out explicit help
   * text for this current round of release"*): the table should explain itself. Pre-release keeps it, its lines still
   * Claude's drafts, for when it comes back.
   */
  teach: APP_CHANNEL !== 'prod',
  /** The pretend friend's switch, in Player Settings (friend/mode.ts). */
  friend: APP_CHANNEL !== 'prod',
  /** The demo, the app playing itself (demo/mode.ts), and its switch in Player Settings. */
  demo: APP_CHANNEL !== 'prod',
  /**
   * The daily moonshot (docs/daily.md): its page at `/daily` and its row on Home. Hidden on the released site until the
   * owner has decided how it feels (2026-12-29).
   */
  daily: APP_CHANNEL !== 'prod',
  /**
   * The moonshot puzzles by number (docs/daily.md, *To share*): `/moonshots` and `/moonshots/3`, on every site, for the
   * owner to send to friends. Nothing links to them.
   */
  moonshots: true,
  /** X-ray, the live outlines (xray/mode.ts), and its switch in Player Settings. */
  xray: APP_CHANNEL !== 'prod',
};
