// Checks that the web editor finds the mistakes of broken_projects.mjs in the logs
// that CapForge CLI wrote for them.
// Usage: node tool/web/check_build_errors.mjs <dir with <project>/build.log>
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBuildLog } from '../../web/js/build-log.js';
import { brokenProjects } from './broken_projects.mjs';

let failures = 0;
for (const [name, { files, expect }] of Object.entries(brokenProjects())) {
  const file = join(process.argv[2], name, 'build.log');
  const errors = existsSync(file) ? parseBuildLog(readFileSync(file, 'utf8'), files).filter((e) => e.level === 'error') : [];
  const matches = (e, want) => (!want.path || e.path === want.path) && (!want.line || e.line === want.line) &&
    (!want.text || (e.text + '\n' + e.detail).includes(want.text));
  const missing = expect.filter((want) => !errors.some((e) => matches(e, want)));
  const ok = !missing.length && errors.length === expect.length;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  for (const e of errors) console.log(`       ${e.path || '-'}:${e.line || '-'}:${e.col || '-'} ${e.text}${e.detail ? '\n         ' + e.detail.replace(/\n/g, '\n         ') : ''}`);
  if (!ok) {
    failures++;
    console.log(`::error title=Build errors in Problems::${name}: expected ${JSON.stringify(expect)}, read ${JSON.stringify(errors)}`);
  }
}
process.exit(failures ? 1 : 0);
