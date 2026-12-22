// Records the AI mode video: describe an extension, copy the prompt for any AI chat,
// paste the answer back, and build it. Each scene lasts at least as long as its
// narration (durations.json from ai-demo/tts.py), and the time each scene starts goes
// to timeline.json, so ai-demo/mux.py can lay the voice over the video.
// The AI's answer is ai-demo/TextStats.java and .swift, sent as the JSON the prompt asks for.
//
// The build in the video is real: when the editor pushes the project, this script
// writes the same files to a folder and runs `capforge build` there, then answers the
// editor's GitHub API calls with that build's log and outputs. Only the GitHub round
// trip (repository, branch, Actions run) is played locally, because CI has no token
// for a personal account.
//
// Usage: node tool/web/ai_demo.mjs <base-url> <output-dir> <durations.json>
import { chromium } from 'playwright';
import { config, manifest, readme } from '../../web/js/templates.js';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const base = process.argv[2] || 'http://localhost:8123';
const out = process.argv[3] || 'ai-demo-out';
const durations = (() => {
  try {
    return JSON.parse(readFileSync(process.argv[4], 'utf8')).durations;
  } catch {
    return {};
  }
})();
const narration = JSON.parse(readFileSync(new URL('./ai-demo/narration.json', import.meta.url), 'utf8'));
mkdirSync(out, { recursive: true });

const W = 1600;
const H = 900;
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
    c.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);max-width:80%;padding:10px 18px;border-radius:12px;background:rgba(17,20,28,.88);color:#fff;font:600 24px/1.35 Inter,system-ui,sans-serif;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .25s;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.3)';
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
const t0 = Date.now();
page.on('pageerror', (e) => console.log('page error:', String(e)));
const caption = (text) => page.evaluate((t) => window.__caption(t), text);
const frame = (name) => page.screenshot({ path: join(out, name + '.png') });
let mouse = { x: W / 2, y: H / 2 };
async function moveTo(locator) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 22 });
  mouse = { x, y };
  await sleep(200);
}
async function click(locator) {
  await moveTo(locator);
  await page.mouse.down();
  await page.mouse.up();
}

// Scenes: each starts with its caption and lasts at least as long as its narration.
const timeline = [];
let current = null;
async function scene(id) {
  if (current) await hold();
  const n = narration.find((s) => s.id === id);
  current = { id, start: Date.now() };
  timeline.push({ id, ms: Date.now() - t0 });
  await caption(n ? n.caption : '');
}
async function hold(extra = 600) {
  const need = ((durations[current.id] || 3) * 1000) + extra;
  const left = need - (Date.now() - current.start);
  if (left > 0) await sleep(left);
}

// The answer an AI gives to the prompt: the JSON object it asks for.
const PKG = 'com.example.textstats';
const answerFiles = {
  'capforge.yml': config(false),
  'src/AndroidManifest.xml': manifest(PKG),
  'src/com/example/textstats/TextStats.java': readFileSync(new URL('./ai-demo/TextStats.java', import.meta.url), 'utf8'),
  'ios/TextStats.swift': readFileSync(new URL('./ai-demo/TextStats.swift', import.meta.url), 'utf8'),
  'README.md': readme('TextStats'),
};
const answer = 'Here is your extension project:\n\n```json\n' + JSON.stringify({
  name: 'TextStats', package: PKG, language: 'java',
  description: 'Counts words and sentences and estimates the reading time of a text.',
  files: answerFiles,
}, null, 2) + '\n```\n';

// An overlay for the step that happens outside the editor.
async function overlay(html) {
  await page.evaluate((h) => {
    let o = document.getElementById('demo-overlay');
    if (!o) {
      o = document.createElement('div');
      o.id = 'demo-overlay';
      o.style.cssText = 'position:fixed;inset:0;z-index:2147483640;display:grid;place-items:center;background:rgba(10,12,20,.82);backdrop-filter:blur(6px);opacity:0;transition:opacity .35s;font-family:Inter,system-ui,sans-serif;color:#fff';
      document.body.append(o);
    }
    o.innerHTML = h;
    requestAnimationFrame(() => { o.style.opacity = h ? '1' : '0'; });
    if (!h) setTimeout(() => o.remove(), 400);
  }, html);
}

// 1. The page
await page.goto(base + '/index.html');
await page.waitForLoadState('networkidle');
await page.mouse.move(mouse.x, mouse.y);
await scene('intro');
await sleep(1500);
await page.evaluate(() => window.scrollTo({ top: 520, behavior: 'smooth' }));
await sleep(1800);
await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
await frame('01-page');

// 2. The editor and its AI button
await scene('open');
await click(page.locator('a.btn.primary[href="editor.html"]').first());
await page.waitForSelector('#welcome:not(.hidden)');
await sleep(900);
await moveTo(page.locator('#btnAi'));
await sleep(700);
await click(page.locator('#btnAi'));
await page.waitForSelector('.ai-mode');
await frame('02-ai-dialog');

// 3. Describe the extension
await scene('describe');
const request = page.locator('.ai-mode textarea').first();
await click(request);
await page.keyboard.type('An extension that counts the words and sentences in a text and estimates how long it takes to read, with an event when the analysis is done.', { delay: 28 });
await frame('03-described');

// 4. Name and options
await scene('options');
const fields = page.locator('.ai-mode .row input');
await click(fields.nth(0));
await page.keyboard.type('TextStats', { delay: 70 });
await sleep(300);
await click(fields.nth(1));
await page.keyboard.press('Control+a');
await page.keyboard.type('com.example', { delay: 50 });
await sleep(400);
await moveTo(page.locator('.ai-mode select'));
await sleep(500);
await moveTo(page.locator('.ai-mode label.check').first());
await frame('04-options');

// 5. The prompt
await scene('prompt');
const prompt = page.locator('[data-test="ai-prompt"]');
await prompt.scrollIntoViewIfNeeded();
await moveTo(prompt);
await page.evaluate(() => {
  const ta = document.querySelector('[data-test="ai-prompt"]');
  let y = 0;
  const step = () => { y += 14; ta.scrollTop = y; if (y < ta.scrollHeight * 0.35) requestAnimationFrame(step); };
  step();
});
await sleep(1800);
await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
await click(page.locator('[data-test="ai-copy"]'));
await frame('05-prompt');

// 6. Any AI chat
await scene('chat');
await overlay(`<div style="text-align:center;max-width:980px;padding:40px">
  <div style="display:flex;justify-content:center;gap:22px;margin-bottom:28px">
    <span class="ms" style="font-size:72px;color:#ffb74d">content_paste</span>
    <span class="ms" style="font-size:72px;opacity:.7">arrow_forward</span>
    <span class="ms" style="font-size:72px;color:#90caf9">forum</span>
    <span class="ms" style="font-size:72px;opacity:.7">arrow_forward</span>
    <span class="ms" style="font-size:72px;color:#a5d6a7">data_object</span>
  </div>
  <div style="font-size:46px;font-weight:700;margin-bottom:16px">Paste the prompt into any free AI chat</div>
  <div style="font-size:28px;opacity:.85;margin-bottom:26px">ChatGPT · Gemini · Claude · DeepSeek · Copilot</div>
  <div style="font-size:24px;opacity:.7">It answers with one JSON object: capforge.yml, AndroidManifest.xml and the code</div>
</div>`);
await hold(400);
await overlay('');
await sleep(500);

// 7. Paste the answer and create the project
await scene('paste');
const reply = page.locator('[data-test="ai-reply"]');
await reply.scrollIntoViewIfNeeded();
await click(reply);
await page.evaluate((text) => {
  const ta = document.querySelector('[data-test="ai-reply"]');
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  let y = 0;
  const step = () => { y += 24; ta.scrollTop = y; if (y < ta.scrollHeight - ta.clientHeight) requestAnimationFrame(step); };
  step();
}, answer);
await sleep(2200);
await frame('06-answer');
await click(page.locator('[data-test="ai-create"]'));
await page.waitForFunction(() => window.capforge.S.project && window.capforge.S.project.name === 'TextStats', null, { timeout: 15000 });

// 8. The project
await scene('project');
await sleep(800);
await frame('07-project');
for (const name of ['TextStats.swift', 'capforge.yml', 'AndroidManifest.xml', 'TextStats.java']) {
  const item = page.locator('#tree [role="treeitem"]', { hasText: name }).first();
  if (await item.count() && await item.isVisible()) {
    await click(item);
    await sleep(1100);
  }
}
await frame('08-code');

// 9. Build
await scene('build');
await click(page.locator('#btnBuild'));
await page.waitForFunction(() => !!window.capforge.S.building, null, { timeout: 10000 }).catch(async () => {
  await frame('09-not-building');
  console.log('The build did not start. Visible dialog:', await page.locator('.modal').allInnerTexts().catch(() => []));
});
await sleep(2500);
await frame('09-building');
await page.waitForFunction(() => !window.capforge.S.building, null, { timeout: 240000 });

// 10. The result
await scene('done');
await click(page.locator('.bottom-tab[data-bottom="console"]'));
await page.evaluate(() => { const c = document.querySelector('#console'); c.scrollTop = c.scrollHeight; });
await sleep(2200);
await frame('10-log');
await click(page.locator('.bottom-tab[data-bottom="outputs"]'));
await sleep(1200);
const dl = page.locator('#bpOutputs .btn.primary').first();
if (await dl.count()) await moveTo(dl);
await frame('11-outputs');

// 11. Links
await scene('links');
await overlay(`<div style="text-align:left;max-width:1100px;padding:40px">
  <div style="font-size:54px;font-weight:800;margin-bottom:8px">CapForge</div>
  <div style="font-size:26px;opacity:.8;margin-bottom:36px">Free and open source · Build App Inventor extensions with any AI</div>
  <div style="display:grid;gap:22px;font-size:30px">
    <div style="display:flex;align-items:center;gap:16px"><span class="ms" style="font-size:40px;color:#ffb74d">edit_square</span><span>iagolirapasssos.github.io/capforge-cli/editor.html</span></div>
    <div style="display:flex;align-items:center;gap:16px"><span class="ms" style="font-size:40px;color:#90caf9">language</span><span>iagolirapasssos.github.io/capforge-cli</span></div>
    <div style="display:flex;align-items:center;gap:16px"><span class="ms" style="font-size:40px;color:#a5d6a7">code</span><span>github.com/iagolirapasssos/capforge-cli</span></div>
  </div>
  <div style="margin-top:40px;font-size:30px;font-weight:600;color:#ffd54f;display:flex;align-items:center;gap:14px"><span class="ms" style="font-size:38px">chat</span>Which extension would you build first? Tell me in the comments!</div>
</div>`);
await hold(1800);
await frame('12-links');

writeFileSync(join(out, 'timeline.json'), JSON.stringify(timeline, null, 1));
const video = page.video();
await context.close();
await browser.close();
renameSync(await video.path(), join(out, 'ai-demo.webm'));
console.log('video written to', join(out, 'ai-demo.webm'), 'scenes:', JSON.stringify(timeline));
if (!build || !build.ok) {
  console.error('The build in the video did not succeed.');
  process.exit(1);
}
