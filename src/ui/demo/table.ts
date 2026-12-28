// SPDX-License-Identifier: AGPL-3.0-or-later
/** The table as the page has it, told by TableGate (Root.tsx) so the demo reads whose move it is as every browser does. */
import type { GameView } from '../../rooms/protocol';
import type { RoomController } from '../useRoom';

export interface DemoTable {
  room: RoomController;
  /** The game being played or just over; null at seating. */
  game: GameView | null;
}

let table: DemoTable | null = null;
export const demoTable = (): DemoTable | null => table;
export function demoSees(t: DemoTable): void {
  table = t;
}
