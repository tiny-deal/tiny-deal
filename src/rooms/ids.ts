// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Room codes, seat tokens and the hash of a token. Node-only: it uses
 * `node:crypto`, so the browser never imports this — a client generates
 * nothing and hashes nothing, it is only ever handed a token to keep.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { ROOM_ALPHABET, ROOM_ID_LENGTH } from './protocol';
import type { Ids } from './rooms';

export const nodeIds: Ids = {
  roomId() {
    let out = '';
    for (let i = 0; i < ROOM_ID_LENGTH; i++) out += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)];
    return out;
  },
  token() {
    return randomBytes(24).toString('base64url');
  },
  hash(value) {
    return createHash('sha256').update(value).digest('base64');
  },
  random() {
    return randomInt(0x100000000) / 0x100000000;
  },
};
