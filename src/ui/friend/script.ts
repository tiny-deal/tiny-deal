// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a pretend friend can be told to do, as text: steps parted by `;` or `,`, run one after another. The same words
 * go in the address (`?friend=wait 2;ready`), on the panel's buttons and in a smoke probe (`window.__friend.run`).
 */

export type Until = 'seating' | 'playing' | 'turn' | 'over' | 'youready' | 'youunready' | 'away';
const UNTIL: readonly Until[] = ['seating', 'playing', 'turn', 'over', 'youready', 'youunready', 'away'];

export type Step =
  | { do: 'wait'; ms: number }
  | { do: 'until'; what: Until }
  /** Seating: say Ready now, and from then on whenever you are; or take it back, and hold off until told. */
  | { do: 'ready' | 'unready' }
  /** Change a rule: `rule to 100` by name, or `rule` for the game's next one, moved on a choice. */
  | { do: 'rule'; asked?: string }
  /** Move the first AI's level on. */
  | { do: 'level' }
  | { do: 'shuffle' }
  | { do: 'ghost' | 'sit' }
  /** Sit down in the hand going on, in an AI's seat. */
  | { do: 'take' }
  /** Go: their page is shut, and an AI has the seat in a few seconds rather than the half minute it takes. */
  | { do: 'leave' }
  /** How long each decision takes from now on: anything from `min` to `max`. */
  | { do: 'think'; min: number; max: number }
  /** Decide nothing until `go`, which also makes the move being thought about now, and takes back a seat lost for being slow. */
  | { do: 'hold' | 'go' }
  /** Their connection stops; it comes back, and they sit down again if the seat was lost. */
  | { do: 'quiet' | 'back' }
  /** Yours does. */
  | { do: 'youquiet' | 'youback' }
  /** Every request of yours takes this long. */
  | { do: 'lag'; ms: number }
  | { do: 'stop' | 'unstop' }
  | { do: 'onward' }
  /** Start the script again from its first step. */
  | { do: 'repeat' };

const PLAIN = ['ready', 'unready', 'level', 'shuffle', 'ghost', 'sit', 'take', 'leave', 'hold', 'go', 'quiet', 'back', 'youquiet', 'youback', 'stop', 'unstop', 'onward', 'repeat'] as const;

/** The scripts with a name: each a button on the panel, and `?friend=<name>`. */
export const SCRIPTS = {
  steady: { label: 'Plays along', steps: 'think 1.5 4' },
  quick: { label: 'Plays fast', steps: 'think 0.2 0.5' },
  slow: { label: 'Thinks for ages', steps: 'think 12 25' },
  moody: { label: 'Fast, then slow', steps: 'think 0.3 1;until turn;wait 6;think 15 25;until turn;wait 26;repeat' },
  late: { label: 'Runs out of time', steps: 'until turn;hold;until away;wait 8;go;wait 10;repeat' },
  dither: { label: 'Ready, not ready', steps: 'until seating;ready;wait 3;unready;wait 3;ready;wait 2;unready;wait 4;ready' },
  rules: { label: 'Fiddles with rules', steps: 'until seating;wait 2;rule;wait 3;rule;until youready;wait 1;rule;wait 5;ready' },
  flicker: { label: 'Patchy signal', steps: 'until turn;quiet;wait 12;back;wait 10;repeat' },
  drops: { label: 'Drops, comes back', steps: 'until turn;quiet;wait 45;back' },
  leaves: { label: 'Leaves for good', steps: 'until turn;quiet' },
  youdrop: { label: 'You lose signal', steps: 'youquiet;wait 45;youback' },
} as const satisfies Record<string, { label: string; steps: string }>;
export type ScriptName = keyof typeof SCRIPTS;

const seconds = (word: string | undefined): number | null => {
  const n = Number(word);
  return word !== undefined && word !== '' && Number.isFinite(n) && n >= 0 ? n * 1000 : null;
};

function parseStep(text: string): Step {
  const [word = '', a, b] = text.split(/[\s:]+/);
  const bad = () => new Error(`the pretend friend doesn't know "${text}"`);
  if ((PLAIN as readonly string[]).includes(word)) return { do: word } as Step;
  switch (word) {
    case 'wait':
    case 'lag': {
      const ms = seconds(a);
      if (ms === null) throw bad();
      return { do: word, ms };
    }
    case 'until':
      if (!UNTIL.includes(a as Until)) throw bad();
      return { do: 'until', what: a as Until };
    case 'think': {
      const min = seconds(a);
      const max = seconds(b ?? a);
      if (min === null || max === null || max < min) throw bad();
      return { do: 'think', min, max };
    }
    case 'rule':
      if (a === undefined) return { do: 'rule' };
      if (b === undefined) throw bad();
      return { do: 'rule', asked: `${a}:${b}` };
    default:
      throw bad();
  }
}

/** A script by its name or its steps. Throws on a step it doesn't know, naming it. */
export function parseScript(text: string): Step[] {
  const name = text.trim().toLowerCase();
  const steps = Object.hasOwn(SCRIPTS, name) ? SCRIPTS[name as ScriptName].steps : name;
  return steps
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseStep);
}
