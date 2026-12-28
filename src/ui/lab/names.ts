// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Engines by their names in the owner's scheme (Search-Eval-Version), for
 * every tab: the digest maps the roster's ids to names, and an id the digest
 * does not know shows as itself.
 */
import { createContext, useContext } from 'react';

export const NamesContext = createContext<(id: string) => string>((id) => id);
export const useName = () => useContext(NamesContext);
