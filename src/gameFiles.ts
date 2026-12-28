// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where a game's files are, from its key: `oh-sht` lives in `ohSht/` under src/ai and src/ui, and in ohSht.ts under
 * src/engine. By this rule the arena, the reference match, the league's helper and game-check find a game without
 * keeping a list of them. Node only: nothing the app bundles imports this.
 */
import type { AnyGameAi } from './ai/engine/gameAi';
import type { GameKey } from './rooms/protocol';

export const camel = (key: string): string => key.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** The one game whose folder is not its key. */
const FOLDERS: Partial<Record<GameKey, string>> = { 'oceans-eleven': 'oceans' };

export const gameFolder = (key: GameKey): string => FOLDERS[key] ?? camel(key);

/** The game's AI by the shape every new game has; null for the games before it, wired by hand. */
export async function loadGameAi(key: GameKey): Promise<AnyGameAi | null> {
  try {
    return ((await import(`./ai/${gameFolder(key)}/index.ts`)) as { default: AnyGameAi }).default;
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_MODULE_NOT_FOUND') return null;
    throw err;
  }
}
