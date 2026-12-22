import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Builder, NetworkError } from '../../../web/js/github.js';
import { parseAiReply } from '../../../web/js/ai.js';
import { exampleFiles } from '../../../web/js/examples.js';
import * as L from '../../../web/js/libraries.js';

/** A fake GitHub API. `fail` lists how many times a path drops the connection first. */
function fakeGitHub({ fail = {} } = {}) {
  const calls = [];
  const seen = {};
  globalThis.fetch = async (url, init = {}) => {
    const path = url.replace('https://api.github.com', '');
    const method = init.method || 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : null });
    const key = `${method} ${path}`;
    seen[key] = (seen[key] || 0) + 1;
    if ((fail[key] || 0) >= seen[key]) throw new TypeError('Failed to fetch');
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'repo, workflow' } });
    if (path === '/user') return json(200, { login: 'aril' });
    if (path === '/repos/aril/capforge-builds') return json(200, { name: 'capforge-builds' });
    if (path.startsWith('/repos/aril/capforge-builds/commits')) return json(200, [{ sha: 'abc' }]);
    if (path.endsWith('/git/blobs')) return json(201, { sha: 'blob' + calls.length });
    if (path.endsWith('/git/trees')) return json(201, { sha: 'tree1' });
    if (path.endsWith('/git/commits')) return json(201, { sha: 'commit1' });
    if (path.endsWith('/git/refs')) return json(201, { ref: 'x' });
    return json(404, { message: 'Not Found' });
  };
  return calls;
}

function billingProject() {
  const quotes = exampleFiles('quotes').files;
  const files = {};
  for (const [p, v] of Object.entries(quotes)) if (typeof v === 'string' && !p.startsWith('.')) files[p] = v;
  files['capforge.yml'] = L.addListItems(files['capforge.yml'], 'dependencies', ['billing-7.1.1.aar', 'okhttp']);
  return parseAiReply(JSON.stringify({ name: 'Quotes', files })).files;
}

test('a build sends the project, the options and the Maven lookup script', async () => {
  const calls = fakeGitHub();
  const b = new Builder({ token: 't' });
  await b.whoami();
  const resolver = readFileSync(new URL('../../../web/js/resolve_libs.py', import.meta.url), 'utf8');
  const stages = [];
  const res = await b.start(billingProject(), { options: L.optionsFile(L.buildOptions({})), resolver, onLog: (k) => stages.push(k) });
  assert.equal(res.sha, 'commit1');
  assert.deepEqual(stages, ['check', 'upload', 'dispatch']);
  const tree = calls.find((c) => c.path.endsWith('/git/trees')).body.tree;
  const paths = tree.map((x) => x.path);
  assert.ok(paths.includes('.capforge-web/resolve_libs.py'));
  assert.ok(paths.includes('.github/workflows/capforge-build.yml'));
  assert.equal(tree.find((x) => x.path === '.capforge-web/options').content, 'autolibs\nsync\n');
  assert.ok(tree.find((x) => x.path === 'assets/icon.png').sha, 'binary files go as blobs');
});

test('a dropped connection is tried again, and then named', async () => {
  fakeGitHub({ fail: { 'GET /repos/aril/capforge-builds': 2 } });
  const b = new Builder({ token: 't', owner: 'aril' });
  await b.ensureRepo();

  fakeGitHub({ fail: { 'GET /repos/aril/capforge-builds': 9 } });
  const b2 = new Builder({ token: 't', owner: 'aril' });
  await assert.rejects(b2.ensureRepo(), (e) => e instanceof NetworkError && e.path === '/repos/aril/capforge-builds');
});
