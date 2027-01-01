// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The pretend server's own table codes (server.ts): known by how they begin, so a page that opens one knows its table is
 * inside this tab. No other module's business is imported here, since the earliest-read ones (demo/mode.ts) need it.
 */
import { ROOM_ALPHABET } from '../../rooms/protocol';

/** Too long to be a real one (ROOM_ID_LENGTH), so it can't be mistaken for one. */
const OURS = /^SAM[0-9A-Z]{5}$/;
export const isPretendCode = (code: string | null | undefined): boolean => !!code && OURS.test(code.toUpperCase());
export const pretendCode = (random: () => number = Math.random): string => `SAM${Array.from({ length: 5 }, () => ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)]).join('')}`;
