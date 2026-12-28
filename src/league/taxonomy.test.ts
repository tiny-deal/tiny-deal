// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { engineId, engineName, notation, taxonomy } from './taxonomy';
import { whistLeague } from './whist';

describe('engines and alloys (docs/league.md)', () => {
  it('classifies every engine on the roster', () => {
    const missing = Object.keys(whistLeague.agents).filter((id) => taxonomy(id) === null);
    expect(missing).toEqual([]);
  });

  it('gives every alloy its parts and its switch, and no engine either', () => {
    for (const id of Object.keys(whistLeague.agents)) {
      const t = taxonomy(id)!;
      if (t.kind === 'alloy') expect([id, (t.parts?.length ?? 0) >= 2, !!t.switchAt]).toEqual([id, true, true]);
      else expect([id, t.parts, t.switchAt]).toEqual([id, undefined, undefined]);
      expect(t.search && t.evaluation, id).toBeTruthy();
    }
  });

  it('reads as the owner writes it', () => {
    expect(notation(taxonomy('hard@4')!)).toBe('PIMC(32, Count) → PIMC(16, Solve) @12');
    expect(taxonomy('hard@4')).toMatchObject({ kind: 'alloy', search: 'PIMC', evaluation: 'Count' });
    expect(notation(taxonomy('hard@3')!)).toBe('PIMC(32, Playout(Medium)) → PIMC(Solve) for the last 3 tricks');
    expect(taxonomy('hard@3')).toMatchObject({ search: 'PIMC', evaluation: 'Playout(Medium)' });
    expect(notation(taxonomy('mo-ismcts/medium')!)).toBe('MOISMCTS(Playout(Medium))');
    expect(taxonomy('bare/blind')).toMatchObject({ kind: 'engine', search: 'Bare', evaluation: 'BlindCount', scoring: 'Solve' });
    expect(taxonomy('medium@1')).toMatchObject({ search: 'Bare', evaluation: 'Medium', scoring: 'Rules' });
  });

  it('marks oracles by what they see; searching exactly at the end makes one an alloy', () => {
    expect(taxonomy('hard@1/sees-hand')).toMatchObject({ kind: 'engine', search: 'Bare', evaluation: 'Medium', sees: "the opponent's hand" });
    expect(taxonomy('hard@2+settled/sees-all+end3')).toMatchObject({ kind: 'alloy', sees: 'everything', switchAt: 'last 3 tricks' });
  });

  it('names every engine Search-Eval-Version, uniquely, and takes the name back to the id', () => {
    const ids = Object.keys(whistLeague.agents);
    const names = ids.map((id) => engineName(id));
    expect(ids.filter((id, k) => !names[k])).toEqual([]);
    expect(new Set(names).size).toBe(ids.length);
    for (const [k, id] of ids.entries()) {
      const t = taxonomy(id)!;
      if (t.kind === 'engine' && !t.sees) expect(names[k], id).toMatch(/^(Bare|PIMC|ISMCTS|MOISMCTS|Mecha)-[A-Za-z0-9()]+-\d+(\+[\w+-]+)?$/);
      expect(engineId(names[k]!)).toBe(id);
    }
    expect(engineName('bare/blind')).toBe('Bare-BlindCount-1');
    expect(engineId('bare-blindcount2-1')).toBe('blindcount@2/bare');
    expect(engineId('hard@4')).toBe('hard@4');
  });
});
