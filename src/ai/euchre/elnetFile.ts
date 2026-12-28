// SPDX-License-Identifier: AGPL-3.0-or-later
/** euchre-lab's network and win table, read from the repository (Node: the league, the tests, the scripts). */
import { readFileSync } from 'node:fs';
import { loadElNet, type ElNet, type WinTable } from './elnet';
import { loadStudent, type Student } from './student';

const here = new URL('./models/', import.meta.url);
let net: ElNet | null = null;
let net8: ElNet | null = null;
let student: Student | null = null;
let table: WinTable | null = null;
export const elNetFromFile = (): ElNet => (net ??= loadElNet(readFileSync(new URL('euchre-lab-v1.f16.bin', here))));
/** The same network with int8 weights, a float16 scale a row (2.7 MB rather than 5.4). */
export const elNet8FromFile = (): ElNet => (net8 ??= loadElNet(readFileSync(new URL('euchre-lab-v1.i8.bin', here))));
export const winTableFromFile = (): WinTable => (table ??= JSON.parse(readFileSync(new URL('euchre-lab-v1.wintable.json', here), 'utf8')) as WinTable);
/** The 256×256 student distilled from it (student.ts). */
export const studentFromFile = (): Student => (student ??= loadStudent(readFileSync(new URL('euchre-student-256x256.f16.bin', here))));
