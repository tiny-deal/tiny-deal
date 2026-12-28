// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GAME_UI } from '../../ui/gameRegistry';
import { NINETY_NINE } from '../ninetyNine/knobs';
import { knobProblems } from './knobs';

/** Every game on the shared engine, by its knob file. */
const FILES = Object.values(GAME_UI).map((g) => g.knobs);

describe('the knob files', () => {
  for (const file of FILES)
    it(`${file.game}: every preset is a good set of its knobs, and every knob says what it does`, () => {
      for (const [level, preset] of Object.entries(file.presets)) expect([level, knobProblems(file.knobs, preset!)]).toEqual([level, []]);
      for (const k of file.knobs) expect(k.label.length > 0 && k.about.length > 0, k.key).toBe(true);
      expect(new Set(file.knobs.map((k) => k.key)).size).toBe(file.knobs.length);
    });

  it("Ninety-Nine's bid rounds and their keeps pair up", () => {
    for (const preset of Object.values(NINETY_NINE.presets)) expect(preset!.bidKeep.length).toBe(preset!.bidDeals.length);
  });
});
