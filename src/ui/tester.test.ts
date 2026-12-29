// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { nodeIds } from '../rooms/ids';
import { deviceCode } from './tester';

it('a device’s code is the start of the hash the records keep it by', async () => {
  const code = await deviceCode('some-id');
  expect(code).toMatch(/^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  expect(Buffer.from(nodeIds.hash('some-id'), 'base64').toString('hex').startsWith(code.replaceAll('-', ''))).toBe(true);
});
