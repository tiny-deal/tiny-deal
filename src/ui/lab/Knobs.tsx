// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The knob sheet (docs/backlog.md, phase A; the owner, 2026-10-17: "I want the AIs that ship with each game to have
 * tunable knobs"): a game's Hard, knob by knob, as its knob file names them (src/ai/<game>/knobs.ts), started from
 * the Hard preset. Switched on, this device's solo tables play those knobs in every Hard seat of that game, on the
 * beat as Hard always is, and record the game as tuned (src/ui/tuned.ts).
 */
import { useState } from 'react';
import { knobProblems, type Knob, type KnobValue, type KnobValues } from '../../ai/engine/knobs';
import { Segmented } from '../Felt';
import { GAMES, type GameKey } from '../gameList';
import { GAME_UI } from '../gameRegistry';
import { loadTuned, saveTuned } from '../tuned';

const ON_OFF = [
  { value: 'off', label: 'Off' },
  { value: 'on', label: 'On' },
] as const;

/** A knob's value as the sheet says it. */
const shown = (v: KnobValue): string => (v === null ? 'no limit' : v === true ? 'on' : v === false ? 'off' : Array.isArray(v) ? v.join(', ') : String(v));

function Editor({ knob, value, onChange }: { knob: Knob; value: KnobValue; onChange(v: KnobValue): void }) {
  const id = `knob-${knob.key}`;
  switch (knob.kind) {
    case 'boolean':
      return <input id={id} type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />;
    case 'choice':
      return (
        <select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {(knob.choices ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      );
    case 'list':
      return (
        <input
          id={id}
          type="text"
          inputMode="numeric"
          defaultValue={Array.isArray(value) ? value.join(', ') : ''}
          onChange={(e) => onChange(e.target.value.split(/[\s,]+/).filter(Boolean).map(Number))}
        />
      );
    default:
      return (
        <span className="knobs__num">
          <input
            id={id}
            type="number"
            min={knob.min}
            max={knob.max}
            step={knob.step ?? (knob.kind === 'integer' ? 1 : 'any')}
            value={value === null ? '' : String(value)}
            placeholder={knob.optional ? 'no limit' : undefined}
            onChange={(e) => onChange(e.target.value === '' && knob.optional ? null : Number(e.target.value))}
          />
          {knob.min !== undefined && knob.max !== undefined && (
            <span className="knobs__range">
              {knob.min}–{knob.max}
            </span>
          )}
        </span>
      );
  }
}

export function Knobs() {
  const [game, setGame] = useState<GameKey>('hearts');
  const file = GAME_UI[game].knobs;
  const hard = file.presets.hard!;
  const [values, setValues] = useState<KnobValues>(() => loadTuned(game) ?? hard);
  const [on, setOn] = useState(() => loadTuned(game) !== null);
  const problems = knobProblems(file.knobs, values);

  const pick = (g: GameKey) => {
    setGame(g);
    const kept = loadTuned(g);
    setValues(kept ?? GAME_UI[g].knobs.presets.hard!);
    setOn(kept !== null);
  };
  const change = (key: string, v: KnobValue) => {
    const next = { ...values, [key]: v };
    setValues(next);
    if (on && knobProblems(file.knobs, next).length === 0) saveTuned(game, next);
  };
  const switchTo = (next: 'on' | 'off') => {
    if (next === 'on' && problems.length > 0) return;
    setOn(next === 'on');
    saveTuned(game, next === 'on' ? values : null);
  };
  const reset = () => {
    setValues(hard);
    if (on) saveTuned(game, hard);
  };
  // Copy hands the settings over to be committed as the game's Hard preset (src/ai/<game>/knobs.ts).
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${game} Hard knobs: ${JSON.stringify(values)}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  const changed = file.knobs.filter((k) => JSON.stringify(values[k.key]) !== JSON.stringify(hard[k.key])).length;

  return (
    <section className="knobs">
      <p className="hint knobs__lede">
        Each game’s Hard, knob by knob. Switched on, this device’s solo tables play these knobs in every Hard seat of the
        game, on the beat, and the records say the game was tuned, so it never counts as a game against Hard.
      </p>
      <div className="knobs__bar">
        <Segmented label="Game" options={GAMES.map((g) => ({ value: g.key, label: g.short }))} value={game} onChange={pick} />
      </div>
      <div className="knobs__bar">
        <span className="knobs__label">Hard plays these knobs</span>
        <Segmented label="Play on these knobs" options={ON_OFF} value={on ? 'on' : 'off'} onChange={switchTo} />
        <button type="button" className="btn btn--quiet btn--small" onClick={reset} disabled={changed === 0}>
          Back to Hard
        </button>
        <button type="button" className="btn btn--quiet btn--small" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <span className="hint">{changed === 0 ? 'Hard as it ships.' : `${changed} changed from Hard.`}</span>
      </div>
      {problems.length > 0 && (
        <p className="knobs__problems" role="alert">
          {problems.join('; ')}
        </p>
      )}
      <dl className="knobs__list">
        {file.knobs.map((k) => (
          <div key={`${game}-${k.key}`} className={`knobs__row ${JSON.stringify(values[k.key]) !== JSON.stringify(hard[k.key]) ? 'knobs__row--changed' : ''}`}>
            <dt>
              <label htmlFor={`knob-${k.key}`}>{k.label}</label>
              <span className="knobs__hard">Hard: {shown(hard[k.key] ?? null)}</span>
            </dt>
            <dd>
              <Editor knob={k} value={values[k.key] ?? null} onChange={(v) => change(k.key, v)} />
              <p className="hint">{k.about}</p>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
