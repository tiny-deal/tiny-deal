// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Runs every probe in scripts/smoke/probes against a preview server, sharing
 * one browser. Exits non-zero if any assertion failed, so CI and agents can
 * trust it. Usage: npm run smoke [-- name ...]
 *
 * Probes run side by side, SMOKE_JOBS at a time (by default half the machine's
 * cores, at least one): each opens its own browser contexts, so they share
 * nothing but the server. SMOKE_JOBS=1 runs them one after another, which is
 * the way to rule out a probe that fails only on a loaded machine.
 */
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { BASE, Checks, launchOptions, OUT, PORT } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2);

async function serverUp(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(BASE, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

let server = null;
if (!(await serverUp(500))) {
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: join(here, '..', '..'), stdio: 'ignore', detached: true });
  server.unref();
  if (!(await serverUp(30000))) {
    console.error(`could not reach ${BASE}; run \`npm run build\` first`);
    process.exit(1);
  }
}

const files = readdirSync(join(here, 'probes'))
  .filter((f) => f.endsWith('.mjs'))
  .filter((f) => only.length === 0 || only.some((o) => f.startsWith(o)))
  .sort();

const JOBS = Math.max(1, Number(process.env.SMOKE_JOBS) || Math.floor(availableParallelism() / 2));
const browser = await chromium.launch(launchOptions());
let failed = 0;
async function runOne(file) {
  const probe = (await import(join(here, 'probes', file))).default;
  const c = new Checks(probe.name);
  const started = Date.now();
  try {
    await probe.run({ browser, c, check: c.check.bind(c), equal: c.equal.bind(c) });
  } catch (e) {
    c.check('threw', false, `${String(e).split('\n')[0]}${e.stack ? ` @ ${(e.stack.split('\n').find((l) => l.includes('probes/')) ?? '').trim()}` : ''}`);
  }
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  took[file] = Number(secs);
  // Each probe's lines print together, as it finishes.
  if (c.failures.length) {
    failed++;
    console.log([`FAIL  ${probe.name}  (${c.count} checks, ${secs}s)`, ...c.failures.map((f) => `      ${f}`)].join('\n'));
  } else {
    console.log(`ok    ${probe.name}  (${c.count} checks, ${secs}s)`);
  }
}
// The longest first, by how long each took last time here (out/ is this machine's own), so the slow ones don't
// start last and leave the other lanes idle.
const TIMES = join(OUT, 'durations.json');
const took = (() => {
  try {
    return JSON.parse(readFileSync(TIMES, 'utf8'));
  } catch {
    return {};
  }
})();
const queue = [...files].sort((a, b) => (took[b] ?? 60) - (took[a] ?? 60));
await Promise.all(
  Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
    while (queue.length) await runOne(queue.shift());
  }),
);
await browser.close();
writeFileSync(TIMES, JSON.stringify(took, null, 1));
if (server) {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill('SIGTERM');
  }
}

console.log(failed ? `\n${failed} of ${files.length} probes failed. Screenshots: ${OUT}` : `\nAll ${files.length} probes passed. Screenshots: ${OUT}`);
process.exit(failed ? 1 : 0);
