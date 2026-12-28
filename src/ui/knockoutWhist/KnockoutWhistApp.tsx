// SPDX-License-Identifier: AGPL-3.0-or-later
/** Knockout Whist's App: its parts, put together by trickApp.tsx. */
import { rotateKnockoutWhist, knockoutWhistSpec } from '../../engine/knockoutWhist';
import { trickApp } from '../trickApp';
import './knockout-whist.css';
import { knockoutWhistEvents } from './events';
import { KnockoutWhistLog } from './KnockoutWhistLog';
import { KnockoutWhistTable } from './KnockoutWhistTable';
import { knockoutWhistPrimary, knockoutWhistStrip } from './narration';
import { KNOCKOUT_WHIST_REFERENCE } from './reference';
import { COMPASS, frozen, SEAT_NAME, useKnockoutWhist } from './useKnockoutWhist';

export const KnockoutWhistApp = trickApp({
  key: 'knockout-whist',
  spec: knockoutWhistSpec,
  rotate: rotateKnockoutWhist,
  events: knockoutWhistEvents,
  compass: COMPASS,
  seatNames: SEAT_NAME,
  useGame: useKnockoutWhist,
  frozen,
  Table: KnockoutWhistTable,
  Log: KnockoutWhistLog,
  strip: knockoutWhistStrip,
  primary: knockoutWhistPrimary,
  reference: KNOCKOUT_WHIST_REFERENCE,
});
