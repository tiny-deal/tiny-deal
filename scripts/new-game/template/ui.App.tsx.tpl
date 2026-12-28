/** __Label__'s App: its parts, put together by trickApp.tsx. */
import { rotate__Name__, __name__Spec } from '../../engine/__name__';
import { trickApp } from '../trickApp';
import './__key__.css';
import { __name__Events } from './events';
import { __Name__Log } from './__Name__Log';
import { __Name__Table } from './__Name__Table';
import { __name__Primary, __name__Strip } from './narration';
import { __CONST___REFERENCE } from './reference';
import { COMPASS, frozen, SEAT_NAME, use__Name__ } from './use__Name__';

export const __Name__App = trickApp({
  key: '__key__',
  spec: __name__Spec,
  rotate: rotate__Name__,
  events: __name__Events,
  compass: COMPASS,
  seatNames: SEAT_NAME,
  useGame: use__Name__,
  frozen,
  Table: __Name__Table,
  Log: __Name__Log,
  strip: __name__Strip,
  primary: __name__Primary,
  reference: __CONST___REFERENCE,
});
