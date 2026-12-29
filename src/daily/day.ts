// SPDX-License-Identifier: AGPL-3.0-or-later
/** Which day's hand it is (docs/daily.md). */

/** The first day there was one: number 1. */
const FIRST_DAY = Date.UTC(2026, 11, 29);
const DAY_MS = 86_400_000;

/** A day's number, from its date as the player's own calendar has it. Never below 1. */
export const dayNumber = (d: Date): number => Math.max(1, Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - FIRST_DAY) / DAY_MS) + 1);

/** The date of a day's number, as the calendar file writes it: 2026-12-29. */
export const dateOf = (day: number): string => new Date(FIRST_DAY + (day - 1) * DAY_MS).toISOString().slice(0, 10);
