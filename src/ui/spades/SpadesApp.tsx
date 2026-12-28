// SPDX-License-Identifier: AGPL-3.0-or-later
/** Spades's App: its parts, put together by trickApp.tsx. */
import { rotateSpades, spadesSpec } from '../../engine/spades';
import { trickApp } from '../trickApp';
import './spades.css';
import { spadesEvents } from './events';
import { SpadesLog } from './SpadesLog';
import { SpadesTable } from './SpadesTable';
import { spadesPrimary, spadesStrip } from './narration';
import { SPADES_REFERENCE } from './reference';
import { COMPASS, frozen, SEAT_NAME, useSpades } from './useSpades';

export const SpadesApp = trickApp({
  key: 'spades',
  spec: spadesSpec,
  rotate: rotateSpades,
  events: spadesEvents,
  compass: COMPASS,
  seatNames: SEAT_NAME,
  useGame: useSpades,
  frozen,
  Table: SpadesTable,
  Log: SpadesLog,
  strip: spadesStrip,
  primary: spadesPrimary,
  reference: SPADES_REFERENCE,
});
