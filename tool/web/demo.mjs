// Records a short demo video of the web editor.
//
// The build in the video is real: when the editor pushes the project, this script
// writes the same files to a folder and runs `capforge build` there, then answers the
// editor's GitHub API calls with that build's log and outputs. Only the GitHub round
// trip (repository, branch, Actions run) is played locally, because CI has no token
// for a personal account.
//
// Usage: node tool/web/demo.mjs <base-url> <output-dir>
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const base = process.argv[2] || 'http://localhost:8123';
const out = process.argv[3] || 'demo-out';
mkdirSync(out, { recursive: true });

const W = 1280;
const H = 720;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ fake GitHub

const blobs = new Map(); // sha -> Buffer
const putBlob = (buf) => {
  const sha = createHash('sha1').update(buf).digest('hex');
  blobs.set(sha, buf);
  return sha;
};
const trees = new Map(); // sha -> entries
let build = null; // { id, sha, t0, done, ok, log, files: [{path, sha}] }

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
}

function startBuild(id, commitSha, entries) {
  const dir = mkdtempSync(join(tmpdir(), 'capforge-demo-'));
  let args = '';
  for (const e of entries) {
    const data = e.content !== undefined ? Buffer.from(e.content) : blobs.get(e.sha);
    if (e.path === '.capforge-web/args') {
      args = data.toString().trim();
      continue;
    }
    if (e.path.startsWith('.github/')) continue;
    const file = join(dir, e.path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  build = { id, sha: commitSha, t0: Date.now(), done: false, ok: false, log: '', files: [] };
  const b = build;
  const child = spawn('bash', ['-c', `capforge build ${args} 2>&1`], { cwd: dir });
  child.stdout.on('data', (d) => { b.log += d; });
  child.on('close', (code) => {
    b.ok = code === 0;
    const version = (b.log.match(/CapForge\s+v?(\d+\.\d+\.\d+)/i) || [])[1] || '';
    const result = [
      { path: 'build.log', sha: putBlob(Buffer.from(b.log)) },
      { path: 'status.json', sha: putBlob(Buffer.from(JSON.stringify({ outcome: b.ok ? 'success' : 'failure', cli: version, run: '1' }))) },
    ];
    try {
      for (const f of walk(join(dir, 'out'))) result.push({ path: 'out/' + relative(join(dir, 'out'), f), sha: putBlob(readFileSync(f)) });
    } catch (e) { /* no out/ */ }
    b.files = result;
    b.done = true;
    console.log('capforge build finished:', b.ok ? 'success' : 'failure');
    process.stdout.write(b.log);
  });
}

// What GitHub would report about the run, a few seconds behind the real build.
function runState() {
  const t = Date.now() - build.t0;
  if (t < 2500) return null;
  if (t < 5000) return { status: 'queued', conclusion: null };
  if (!build.done || t < 9000) return { status: 'in_progress', conclusion: null };
  return { status: 'completed', conclusion: build.ok ? 'success' : 'failure' };
}

function steps() {
  const t = Date.now() - build.t0;
  const s = runState();
  const done = (name) => ({ name, status: 'completed', conclusion: 'success' });
  const running = (name) => ({ name, status: 'in_progress', conclusion: null });
  const waiting = (name) => ({ name, status: 'queued', conclusion: null });
  if (!s || s.status === 'queued') return [];
  if (s.status === 'completed') {
    const end = build.ok ? 'success' : 'failure';
    return [done('Set up job'), done('Run actions/checkout@v4'), done('Set up CapForge CLI'),
      { name: 'Build extension', status: 'completed', conclusion: end }, done('Publish result'), done('Complete job')];
  }
  if (t < 6500) return [done('Set up job'), running('Run actions/checkout@v4'), waiting('Set up CapForge CLI'), waiting('Build extension'), waiting('Publish result')];
  if (t < 8000) return [done('Set up job'), done('Run actions/checkout@v4'), running('Set up CapForge CLI'), waiting('Build extension'), waiting('Publish result')];
  return [done('Set up job'), done('Run actions/checkout@v4'), done('Set up CapForge CLI'), running('Build extension'), waiting('Publish result')];
}

const LOGIN = 'your-account';
const RUN_URL = `https://github.com/${LOGIN}/capforge-builds/actions/runs/1`;
const AVATAR = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#5b6cff"/></svg>');

async function github(route) {
  const req = route.request();
  const url = new URL(req.url());
  const path = decodeURIComponent(url.pathname);
  const method = req.method();
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-expose-headers': 'x-oauth-scopes',
    'x-oauth-scopes': 'repo, workflow',
  };
  const json = (status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const body = req.postData() ? JSON.parse(req.postData()) : null;

  if (path === '/user') return json(200, { login: LOGIN, avatar_url: AVATAR, name: 'You' });
  if (/^\/repos\/[^/]+\/[^/]+$/.test(path)) return json(200, { private: true });
  if (path.endsWith('/commits') && !path.endsWith('/git/commits') && method === 'GET') return json(200, [{ sha: 'init' }]);
  if (path.endsWith('/git/blobs') && method === 'POST') return json(201, { sha: putBlob(Buffer.from(body.content, 'base64')) });
  if (path.endsWith('/git/trees') && method === 'POST') {
    const sha = createHash('sha1').update(JSON.stringify(body.tree)).digest('hex');
    trees.set(sha, body.tree);
    return json(201, { sha });
  }
  if (path.endsWith('/git/commits') && method === 'POST') {
    const sha = createHash('sha1').update(body.tree + body.message).digest('hex');
    trees.set('commit:' + sha, trees.get(body.tree));
    return json(201, { sha });
  }
  if (path.endsWith('/git/refs') && method === 'POST') {
    const id = body.ref.replace('refs/heads/build/', '');
    startBuild(id, body.sha, trees.get('commit:' + body.sha));
    return json(201, { ref: body.ref });
  }
  if (path.endsWith('/actions/runs') && method === 'GET') {
    const s = build && runState();
    return json(200, { workflow_runs: s ? [{ id: 1, head_sha: build.sha, html_url: RUN_URL, ...s }] : [] });
  }
  if (path.endsWith('/actions/runs/1/jobs')) return json(200, { jobs: [{ steps: steps() }] });
  if (path.endsWith('/actions/runs/1')) return json(200, { id: 1, head_sha: build.sha, html_url: RUN_URL, ...runState() });
  const tree = path.match(/\/git\/trees\/result\/(.+)$/);
  if (tree) {
    if (!build || !build.done) return json(404, { message: 'Not Found' });
    return json(200, { tree: build.files.map((f) => ({ path: f.path, type: 'blob', sha: f.sha })) });
  }
  const blob = path.match(/\/git\/blobs\/([0-9a-f]+)$/);
  if (blob && blobs.has(blob[1])) return json(200, { content: blobs.get(blob[1]).toString('base64'), encoding: 'base64' });
  if (method === 'DELETE') return route.fulfill({ status: 204, headers: cors });
  if (path.includes('matching-refs')) return json(200, []);
  console.log('unhandled', method, path);
  return json(404, { message: 'Not Found' });
}

// ------------------------------------------------------------------ the browser

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: W, height: H },
  recordVideo: { dir: join(out, 'raw'), size: { width: W, height: H } },
  acceptDownloads: true,
  locale: 'en-US',
  colorScheme: 'light',
});
await context.route('https://api.github.com/**', github);
// A token so that Build goes ahead; GitHub's API is played by this script.
await context.addInitScript(() => {
  const key = 'capforge.web.settings';
  const s = JSON.parse(localStorage.getItem(key) || '{}');
  if (!s.token) localStorage.setItem(key, JSON.stringify({ ...s, token: 'ghp_demo', theme: 'light', lang: 'en', bottomH: 270 }));
});
// A visible pointer and captions, since a recording shows neither.
await context.addInitScript(() => {
  const ready = () => {
    if (!document.body || document.getElementById('demo-pointer')) return;
    const p = document.createElement('div');
    p.id = 'demo-pointer';
    p.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;border-radius:50%;background:rgba(255,196,0,.55);border:2px solid rgba(0,0,0,.55);z-index:2147483647;pointer-events:none;transform:translate(-50%,-50%);transition:transform .12s';
    document.body.append(p);
    addEventListener('mousemove', (e) => { p.style.left = e.clientX + 'px'; p.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { p.style.transform = 'translate(-50%,-50%) scale(.7)'; }, true);
    addEventListener('mouseup', () => { p.style.transform = 'translate(-50%,-50%)'; }, true);
    const c = document.createElement('div');
    c.id = 'demo-caption';
    c.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);max-width:80%;padding:10px 18px;border-radius:12px;background:rgba(17,20,28,.88);color:#fff;font:600 19px/1.35 Inter,system-ui,sans-serif;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .25s;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    document.body.append(c);
  };
  document.addEventListener('DOMContentLoaded', ready);
  window.__caption = (text) => {
    ready();
    const c = document.getElementById('demo-caption');
    c.textContent = text || '';
    c.style.opacity = text ? '1' : '0';
  };
});

const page = await context.newPage();
page.on('pageerror', (e) => console.log('page error:', String(e)));
const caption = (text) => page.evaluate((t) => window.__caption(t), text);
const frame = (name) => page.screenshot({ path: join(out, name + '.png') });
let mouse = { x: W / 2, y: H / 2 };
async function moveTo(locator) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 18 });
  mouse = { x, y };
  await sleep(180);
}
async function click(locator) {
  await moveTo(locator);
  await page.mouse.down();
  await page.mouse.up();
}
const cmEval = (fn, arg) => page.evaluate(([src, a]) => {
  const cm = document.querySelector('#editorHost .CodeMirror').CodeMirror;
  return new Function('cm', 'a', src)(cm, a);
}, [fn, arg]);

// 1. The landing page
await page.goto(base + '/index.html');
await page.waitForLoadState('networkidle');
await page.mouse.move(mouse.x, mouse.y);
await caption('CapForge: build App Inventor, Kodular and Niotron extensions in your browser');
await sleep(3200);
await frame('01-landing');
await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight * 0.28, behavior: 'smooth' }));
await caption('No server of ours and nothing to install: the build runs on GitHub Actions in your account');
await sleep(3200);
await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
await sleep(900);
await caption('');
await click(page.locator('a.btn.primary[href="editor.html"]').first());
await page.waitForSelector('#welcome:not(.hidden)');
await sleep(800);

// 2. An example
await caption('Start from one of 12 examples, a new project or your own .zip');
await sleep(1200);
await click(page.locator('#btnExamples'));
await page.waitForSelector('.modal .card-btn');
await sleep(1600);
await frame('02-examples');
await click(page.locator('.modal .card-btn', { hasText: 'Text tools' }).first());
await page.waitForSelector('.tab.active');
await sleep(1800);
await frame('03-example');

// 3. Rename the package from the code
await caption('Edit the package line: folders, manifest and imports follow');
const line1 = page.locator('#editorHost .CodeMirror-code .CodeMirror-line').first();
await click(line1);
await page.keyboard.press('Control+Home');
await page.keyboard.press('End');
await sleep(300);
for (let i = 0; i < 'texttools;'.length; i++) {
  await page.keyboard.press('Backspace');
  await sleep(45);
}
await page.keyboard.type('wordkit;', { delay: 90 });
await sleep(500);
await click(page.locator('#tree'));
await sleep(2600);
await frame('04-package-moved');

// 4. Add a function
await caption('Write your blocks in Java or Kotlin');
const last = await cmEval(`
  for (let i = cm.lastLine(); i >= 0; i--) if (cm.getLine(i).trim() === '}') return i;
  return cm.lastLine();
`);
await cmEval('cm.focus(); cm.setCursor({ line: a - 1, ch: cm.getLine(a - 1).length }); cm.scrollIntoView({ line: a, ch: 0 }, 160);', last);
await sleep(500);
const keys = [
  'Enter', 'Enter', '@SimpleFunction(description = "Makes the first letter of every word upper case.")',
  'Enter', 'public String TitleCase(String text) {', 'Enter',
  'StringBuilder out = new StringBuilder();', 'Enter',
  'boolean start = true;', 'Enter',
  'for (char c : text.toCharArray()) {', 'Enter',
  'out.append(start ? Character.toUpperCase(c) : c);', 'Enter',
  'start = Character.isWhitespace(c);', 'ArrowDown', 'End', 'Enter',
  'return out.toString();',
];
for (const k of keys) {
  if (['Enter', 'ArrowDown', 'End'].includes(k)) await page.keyboard.press(k);
  else await page.keyboard.type(k, { delay: 22 });
  await sleep(60);
}
await page.keyboard.press('Control+s');
await sleep(1200);
await frame('05-function');

// 5. Build
await caption('Press Build: GitHub Actions runs capforge build and sends back the .aix');
await click(page.locator('#btnBuild'));
await page.waitForFunction(() => !!window.capforge.S.building, null, { timeout: 8000 }).catch(async () => {
  await frame('06-not-building');
  console.log('The build did not start. Visible dialog:', await page.locator('.modal').allInnerTexts().catch(() => []));
  console.log('Problems:', await page.evaluate(() => JSON.stringify(window.capforge.S.problems)));
});
await sleep(2500);
await frame('06-building');
await page.waitForFunction(() => !window.capforge.S.building, null, { timeout: 180000 });
await sleep(800);
// The real build log first, then the outputs.
await click(page.locator('.bottom-tab[data-bottom="console"]'));
await page.evaluate(() => { const c = document.querySelector('#console'); c.scrollTop = c.scrollHeight; });
await caption('The log of the real build, with links to the lines of any error');
await sleep(3200);
await frame('07-log');
await click(page.locator('.bottom-tab[data-bottom="outputs"]'));
await caption('Your extension is ready to download and import');
await sleep(1500);
await frame('07-built');
const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
const btn = page.locator('#bpOutputs .btn.primary').first();
if (await btn.count()) await click(btn);
const file = await dl;
if (file) console.log('downloaded', file.suggestedFilename());
await sleep(1500);
const studio = page.locator('#bpOutputs .out-studio a');
if (await studio.count()) {
  await caption('Test it in CapForge Studio, an App Inventor based editor with a modern design');
  await moveTo(studio);
  await sleep(3000);
  await frame('07-studio');
}

// 6. Theme and language
await caption('Light or dark, English or Portuguese');
await click(page.locator('#btnTheme'));
await sleep(1500);
await frame('08-dark');
const lang = page.locator('#btnLang');
if (await lang.count()) {
  await click(lang);
  await sleep(1800);
}
await caption('iagolirapasssos.github.io/capforge-cli');
await sleep(3000);

const video = page.video();
await context.close();
await browser.close();
renameSync(await video.path(), join(out, 'demo.webm'));
console.log('video written to', join(out, 'demo.webm'));
if (!build || !build.ok) {
  console.error('The build in the demo did not succeed.');
  process.exit(1);
}
