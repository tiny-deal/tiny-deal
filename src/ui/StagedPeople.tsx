// SPDX-License-Identifier: AGPL-3.0-or-later
import { useCallback, useContext, type ReactNode } from 'react';
import { AiSeatsContext, type AiSeats } from './aiSeats';

/** A room's people, where a scene asks for them: their seats are no AI's, so each shows a name and no level. */
export function StagedPeople({ people, children }: { people?: readonly number[]; children: ReactNode }) {
  const outer = useContext(AiSeatsContext);
  const seats = useCallback<AiSeats>((local) => (people?.includes(local) ? null : outer(local)), [people, outer]);
  return <AiSeatsContext.Provider value={seats}>{children}</AiSeatsContext.Provider>;
}
