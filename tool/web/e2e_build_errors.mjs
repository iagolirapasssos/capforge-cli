// Builds a project with a mistake in the web editor, in Chromium, with GitHub's API
// played by this script and the log that CapForge CLI really wrote for that mistake.
// Checks the Problems panel, the marks in the code and the options that turn them off.
// Usage: node tool/web/e2e_build_errors.mjs <base-url> <output-dir>
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brokenProjects } from './broken_projects.mjs';

const base = process.argv[2] || 'http://localhost:8123';
const out = process.argv[3] || 'e2e-out';
mkdirSync(out, { recursive: true });

let failures = 0;
const check = (cond, msg) => {
  console.log((cond ? 'ok   ' : 'FAIL ') + msg);
  if (cond) return;
  failures++;
  if (process.env.GITHUB_ACTIONS) console.log('::error title=Editor check failed::' + msg);
};

const logOf = (name) => readFileSync(new URL(`test/logs/${name}.log`, import.meta.url), 'utf8');
/** What the next build answers. */
let next = { log: '', outcome: 'failure', annotations: [], failedStep: 'Build extension' };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 820 }, locale: 'en-US', acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

const b64 = (s) => Buffer.from(s).toString('base64');
await page.route('https://api.github.com/**', (route) => {
  const req = route.request();
  const path = new URL(req.url()).pathname.replace('/repos/tester/capforge-builds', '');
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'x-oauth-scopes', 'x-oauth-scopes': 'repo, workflow' };
  const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(body) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  const run = { id: 7, head_sha: 'c1', status: 'completed', conclusion: next.outcome, html_url: 'https://github.com/tester/capforge-builds/actions/runs/7' };
  if (path === '/user') return send({ login: 'tester', avatar_url: '', name: 'Tester' });
  if (path === '') return send({ name: 'capforge-builds' });
  if (path === '/commits') return send([{ sha: 'c0' }]);
  if (path === '/git/blobs') return send({ sha: 'b0' }, 201);
  if (path === '/git/trees') return send({ sha: 't1' }, 201);
  if (path === '/git/commits') return send({ sha: 'c1' }, 201);
  if (path === '/git/refs') return send({}, 201);
  if (path === '/actions/runs') return send({ workflow_runs: [run] });
  if (path === '/actions/runs/7/jobs') {
    return send({ jobs: [{ id: 70, conclusion: next.outcome, steps: [{ name: next.failedStep, status: 'completed', conclusion: next.outcome }] }] });
  }
  if (path === '/actions/runs/7') return send(run);
  if (path === '/check-runs/70/annotations') return send(next.annotations);
  if (path.startsWith('/git/trees/')) return send({ tree: [{ path: 'status.json', type: 'blob', sha: 'status' }, { path: 'build.log', type: 'blob', sha: 'log' }] });
  if (path === '/git/blobs/status') return send({ content: b64(JSON.stringify({ outcome: next.outcome, cli: '1.1.0', run: '7' })) });
  if (path === '/git/blobs/log') return send({ content: b64(next.log) });
  if (req.method() === 'DELETE') return route.fulfill({ status: 204, headers });
  return send({ message: 'Not found: ' + path }, 404);
});

const shot = (name) => page.screenshot({ path: join(out, name + '.png') });
const build = async (answer) => {
  next = { outcome: 'failure', annotations: [], failedStep: 'Build extension', ...answer };
  await page.evaluate(() => window.capforge.build());
  await page.waitForFunction(() => !window.capforge.S.building);
};
const open = (name) => page.evaluate(([n, files]) => window.capforge.createProject(n, files), [name, textOnly(brokenProjects()[name].files)]);
const textOnly = (files) => ({ ...Object.fromEntries(Object.entries(files).filter(([, v]) => typeof v === 'string')), 'assets/icon.png': 'icon' });
const option = async (id, on) => {
  await page.evaluate(([k, v]) => {
    const S = window.capforge.S;
    S.settings.afterBuild = { ...(S.settings.afterBuild || {}), [k]: v };
  }, [id, on]);
};
const rows = page.locator('#bpProblems .prob.built');

await page.goto(base + '/editor.html');
await page.waitForSelector('#welcome:not(.hidden)');
await page.evaluate(() => { window.capforge.S.settings.token = 'ghp_test'; });

// A Java error, from the build to the line of code.
await open('java-two-errors');
await build({ log: logOf('java-two-errors') });
check(await page.locator('#bpProblems').isVisible(), 'a failed build opens the Problems tab');
check(await rows.count() === 2, 'both compiler errors are listed');
const firstRow = await rows.first().textContent();
check(firstRow.includes('incompatible types: String cannot be converted to int'), 'the message is the compiler\'s');
check(firstRow.includes('Counter.java:63:17'), 'with its file, line and column');
check((await rows.nth(1).textContent()).includes('symbol:   class MissingError'), 'and its details');
check((await page.textContent('#problemCount')).trim().startsWith('2'), 'the tab counts them');
check(await page.locator('#bpProblems a', { hasText: 'Log on GitHub' }).getAttribute('href') === 'https://github.com/tester/capforge-builds/actions/runs/7', 'the full log is one click away');
await rows.first().click();
await page.waitForTimeout(200);
check(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getSelection()) === '"text"' ||
  await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getCursor('from').line) === 62, 'a click goes to the line');
check(await page.locator('.CodeMirror .cf-line-error').count() === 2, 'the lines are marked in the code');
await shot('20-build-errors');

// The place follows the edits, and the mark goes away when the line changes.
await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.replaceRange('// one more line\n', { line: 0, ch: 0 }));
await page.waitForTimeout(700);
check((await rows.first().textContent()).includes('Counter.java:64:17'), 'line numbers follow the edits');
await page.evaluate(() => {
  const cm = document.querySelector('.CodeMirror').CodeMirror;
  cm.replaceRange('int a = 1;', { line: 63, ch: 8 }, { line: 63, ch: cm.getLine(63).length });
});
await page.waitForTimeout(700);
check(await page.locator('#bpProblems .prob.edited').count() === 1, 'a line that changed is shown as edited');
check(await page.locator('.CodeMirror .cf-line-error').count() === 1, 'and loses its mark');
await shot('21-build-errors-edited');

// Marks can be turned off from the panel, at once.
await page.locator('#bpProblems .prob-head button[title="After the build"]').click();
await page.locator('.modal input[data-after="mark"]').uncheck();
check(await page.locator('.CodeMirror .cf-line-error').count() === 0, 'marks can be turned off');
await shot('22-after-build-options');
await page.locator('.modal input[data-after="mark"]').check();
await page.locator('.modal input[data-after="problems"]').uncheck();
check(await rows.count() === 0 && (await page.textContent('#problemCount')) === '0', 'the errors can be kept out of the panel');
await page.keyboard.press('Escape');

// With the option off, a failed build stays in the console.
await build({ log: logOf('java-two-errors') });
check(await page.locator('#bpConsole').isVisible(), 'without the option the console stays open');
check(await page.locator('#console a.loc', { hasText: 'Counter.java:63' }).count() > 0, 'where the lines are still links');
await option('problems', true);

// Kotlin, with the terminal commands to compare.
await option('compare', true);
await open('kotlin-symbol');
check(await rows.count() === 0, 'another project starts without them');
await build({ log: logOf('kotlin-symbol') });
check((await rows.first().textContent()).includes("unresolved reference 'missingValue'"), 'Kotlin errors are listed');
const consoleText = await page.textContent('#console');
check(consoleText.includes('Built with CapForge CLI 1.1.0') && consoleText.includes('capforge build 2>&1 | tee build.log'), 'the console says how to repeat the build');
const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#bpProblems button[title="Save build.log"]').click()]);
check(dl.suggestedFilename() === 'build.log', 'build.log can be saved');

// A build that stops before the compiler.
await build({ log: 'The build did not start. See the workflow run.\n', failedStep: 'Set up CapForge CLI', annotations: [{ annotation_level: 'failure', message: 'Process completed with exit code 1.' }] });
check((await rows.first().textContent()).includes('The GitHub Actions step "Set up CapForge CLI" failed'), 'a step that failed is named');
await build({ log: '', failedStep: 'Set up CapForge CLI', annotations: [{ annotation_level: 'failure', message: 'No release found for version 9.9.9' }] });
check((await rows.first().textContent()).includes('No release found for version 9.9.9'), 'with what GitHub Actions said about it');

// Warnings, and a build that works.
const warned = '┌ Compiling sources\n│ warn  src/com/capforge/greeter/Greeter.kt:20:5: variable is never used\n└ ✓    ... (7.12s)\n';
await build({ log: warned, outcome: 'success' });
check(await rows.count() === 0, 'a build that worked clears the errors');
await option('warnings', true);
await build({ log: warned, outcome: 'success' });
check(await page.locator('#bpProblems .prob.built.warn').count() === 1, 'warnings are listed when asked for');

check(errors.length === 0, 'no errors in the page' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
