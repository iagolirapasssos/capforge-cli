// Builds an extension with CapForge CLI on GitHub Actions, in a private repository of
// the user's own account. Nothing runs on a server of ours: the browser talks to the
// GitHub API with the user's token, which never leaves this browser except to GitHub.
//
// 1. The project is committed (Git Data API) to a new branch build/<id> of the builds
//    repository, together with a workflow that runs `capforge build`.
// 2. The push starts the workflow, which commits out/, build.log and status.json to
//    the branch result/<id>.
// 3. The browser reads that branch through the API (CORS works there; Actions
//    artifacts can't be downloaded from a browser) and deletes both branches.

const API = 'https://api.github.com';
export const TOKEN_URL = 'https://github.com/settings/tokens/new?scopes=repo,workflow&description=CapForge%20web%20editor';

/** The workflow that runs in the builds repository. */
export function buildWorkflow(cliVersion = 'latest') {
  return `name: CapForge build
run-name: CapForge build \${{ github.ref_name }}

on:
  push:
    branches: ['build/**']

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 40
    steps:
      - uses: actions/checkout@v4
      - name: Set up CapForge CLI
        uses: iagolirapasssos/capforge-cli@v1
        with:
          version: ${cliVersion || 'latest'}
      - name: Build extension
        id: build
        shell: bash
        run: |
          set -o pipefail
          opts=" $(tr '\\n' ' ' < .capforge-web/options 2>/dev/null || true) "
          has() { case "$opts" in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
          v=""
          if has verbose; then v="-v"; fi
          run() { echo "> capforge $*"; capforge $v "$@"; }
          fetch() { curl -fsSL -A capforge-web-build --retry 4 --retry-delay 5 --retry-max-time 120 -o "$2" "$1"; }
          {
            set -e
            if has autolibs && [ -f .capforge-web/resolve_libs.py ]; then
              echo "> find on Maven the libraries capforge.yml lists without a file or version"
              python3 .capforge-web/resolve_libs.py . --report "$RUNNER_TEMP/resolved.json" || echo "warning: could not look up the libraries"
            fi
            rm -rf .capforge-web
            if [ -f deps/urls.txt ]; then
              while read -r name url _; do
                case "$name" in ''|'#'*) continue ;; esac
                case "$name" in */*|.*) echo "Skipping $name: not a file name"; continue ;; esac
                case "$url" in https://*) ;; *) echo "Skipping $name: its address must start with https://"; continue ;; esac
                if [ ! -f "deps/$name" ]; then
                  echo "> download deps/$name"
                  if ! fetch "$url" "deps/$name"; then
                    # Maven Central limits busy addresses; Google keeps a mirror of it.
                    case "$url" in
                      https://repo1.maven.org/maven2/*|https://repo.maven.apache.org/maven2/*)
                        echo "> download it from Google's mirror of Maven Central"
                        fetch "https://maven-central.storage-download.googleapis.com/maven2/\${url#*/maven2/}" "deps/$name" || { echo "error: could not download $url"; exit 1; } ;;
                      *) echo "error: could not download $url"; exit 1 ;;
                    esac
                  fi
                fi
              done < deps/urls.txt
            fi
            if has clean; then run clean; fi
            if has force; then run deps sync --force; elif has sync; then run deps sync; fi
            if has optimize; then run build --optimize; else run build; fi
            if has tree; then run deps tree; fi
            if has ios; then run ios; fi
          } 2>&1 | tee build.log
      - name: Publish result
        if: always()
        shell: bash
        env:
          OUTCOME: \${{ steps.build.outcome }}
          GITHUB_TOKEN: \${{ github.token }}
        run: |
          id="\${GITHUB_REF_NAME#build/}"
          result="$RUNNER_TEMP/result"
          mkdir -p "$result/out"
          if [ -d out ]; then cp -R out/. "$result/out/"; fi
          if [ -d ios ]; then cp -R ios "$result/"; fi
          if [ -f "$RUNNER_TEMP/resolved.json" ]; then cp "$RUNNER_TEMP/resolved.json" "$result/"; fi
          if [ -f build.log ]; then cp build.log "$result/"; else echo "The build did not start. See the workflow run." > "$result/build.log"; fi
          version=$( (capforge --version 2>/dev/null || true) | grep -Eo '[0-9]+\\.[0-9]+\\.[0-9]+' | head -1)
          printf '{"outcome":"%s","cli":"%s","run":"%s"}\\n' "$OUTCOME" "$version" "$GITHUB_RUN_ID" > "$result/status.json"
          cd "$result"
          git init -q
          git config user.name "CapForge web editor"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add -A
          git commit -qm "Result of build $id"
          git push -q "https://x-access-token:$GITHUB_TOKEN@github.com/$GITHUB_REPOSITORY.git" "HEAD:refs/heads/result/$id"
`;
}

function b64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

function unb64(text) {
  const bin = atob(text.replace(/\n/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GitHub didn't answer: no connection, or a reply the browser couldn't read. */
export class NetworkError extends Error {
  constructor(method, path, cause) {
    super(cause && cause.message ? cause.message : 'Failed to fetch');
    this.method = method;
    this.path = path.split('?')[0];
    this.cause = cause;
  }
}

export class GitHubError extends Error {
  constructor(status, message, scopes) {
    super(message);
    this.status = status;
    this.scopes = scopes;
  }
}

export class Builder {
  /** @param {{token: string, repo?: string, owner?: string}} opts */
  constructor({ token, repo = 'capforge-builds', owner = '' }) {
    this.token = token;
    this.repo = repo;
    this.owner = owner;
  }

  get slug() {
    return `${this.owner}/${this.repo}`;
  }

  async api(method, path, body, { raw = false, allow = [], retry = 0 } = {}) {
    for (let i = 0; ; i++) {
      try {
        return await this.call(method, path, body, { raw, allow });
      } catch (e) {
        // A new repository can answer 404 or 409 to the Git Data API for a few seconds.
        if (i >= retry || !(e instanceof GitHubError) || ![404, 409].includes(e.status)) throw e;
        await sleep(2000);
      }
    }
  }

  async call(method, path, body, { raw = false, allow = [] } = {}) {
    const init = {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    };
    // A dropped connection, or an error page without CORS headers, reaches the browser
    // as a TypeError. Try again a few times before giving up.
    let res = null;
    for (let i = 0; ; i++) {
      try {
        res = await fetch(API + path, init);
        if (res.status >= 500 && i < 3 && method === 'GET') {
          await sleep(1500 * (i + 1));
          continue;
        }
        break;
      } catch (e) {
        if (!(e instanceof TypeError)) throw e;
        if (i >= 3) throw new NetworkError(method, path, e);
        await sleep(1500 * (i + 1));
      }
    }
    if (allow.includes(res.status)) return { status: res.status };
    if (!res.ok) {
      let msg = res.statusText;
      try {
        const j = await res.json();
        msg = j.message || msg;
        if (j.errors) msg += ': ' + j.errors.map((e) => e.message || e.code || JSON.stringify(e)).join('; ');
      } catch (e) { /* not JSON */ }
      throw new GitHubError(res.status, msg, res.headers.get('x-oauth-scopes'));
    }
    if (raw) return res;
    if (res.status === 204) return null;
    return res.json();
  }

  /** The signed-in user and the token's scopes (classic tokens only). */
  async whoami() {
    const res = await this.api('GET', '/user', null, { raw: true });
    const user = await res.json();
    if (!this.owner) this.owner = user.login;
    return { login: user.login, avatar: user.avatar_url, name: user.name, scopes: res.headers.get('x-oauth-scopes') };
  }

  /** Makes sure the private builds repository exists and has a first commit. */
  async ensureRepo(onLog = () => {}) {
    if (!this.owner) await this.whoami();
    const found = await this.api('GET', `/repos/${this.slug}`, null, { allow: [404] });
    if (found.status === 404) {
      onLog('repoCreate');
      await this.api('POST', '/user/repos', {
        name: this.repo,
        private: true,
        auto_init: true,
        description: 'Builds of the CapForge web editor (https://iagolirapasssos.github.io/capforge-cli/). Safe to delete.',
      });
      // The first commit can take a moment to be visible.
      for (let i = 0; i < 10; i++) {
        const head = await this.api('GET', `/repos/${this.slug}/commits?per_page=1`, null, { allow: [409, 404] });
        if (!head.status) break;
        await sleep(1500);
      }
    } else {
      const head = await this.api('GET', `/repos/${this.slug}/commits?per_page=1`, null, { allow: [409] });
      if (head.status === 409) {
        // An empty repository: the Git Data API needs a first commit.
        // A repository created a moment ago can still look empty while it already has
        // its README; GitHub then answers 422, which is fine.
        await this.api('PUT', `/repos/${this.slug}/contents/README.md`, {
          message: 'Start the builds repository',
          content: btoa('# CapForge builds\n\nBuilds of the CapForge web editor. Safe to delete.\n'),
        }, { allow: [422] });
      }
    }
  }

  /**
   * Commits the project to build/<id>, which starts the workflow.
   * @param {Record<string, string|Uint8Array>} files
   */
  async start(files, { options = 'sync\n', cliVersion = 'latest', resolver = '', onLog = () => {} } = {}) {
    onLog('check');
    await this.ensureRepo(onLog);
    const id = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 7);
    onLog('upload');
    const tree = [];
    const skip = (p) => p.startsWith('.github/') || p.startsWith('out/') || p.startsWith('.capforge/') || p.startsWith('.rush/');
    for (const [path, data] of Object.entries(files)) {
      if (skip(path)) continue;
      if (typeof data === 'string') {
        tree.push({ path, mode: '100644', type: 'blob', content: data });
      } else {
        const blob = await this.api('POST', `/repos/${this.slug}/git/blobs`, { content: b64(data), encoding: 'base64' }, { retry: 5 });
        tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
      }
    }
    tree.push({ path: '.github/workflows/capforge-build.yml', mode: '100644', type: 'blob', content: buildWorkflow(cliVersion) });
    tree.push({ path: '.capforge-web/options', mode: '100644', type: 'blob', content: options });
    if (resolver) tree.push({ path: '.capforge-web/resolve_libs.py', mode: '100644', type: 'blob', content: resolver });
    const t = await this.api('POST', `/repos/${this.slug}/git/trees`, { tree }, { retry: 5 });
    const commit = await this.api('POST', `/repos/${this.slug}/git/commits`, {
      message: `Build ${id}`,
      tree: t.sha,
      parents: [],
    }, { retry: 3 });
    onLog('dispatch');
    await this.api('POST', `/repos/${this.slug}/git/refs`, { ref: `refs/heads/build/${id}`, sha: commit.sha });
    return { id, sha: commit.sha };
  }

  /** The workflow run of a build, once GitHub has created it. */
  async findRun(id, sha) {
    const runs = await this.api('GET', `/repos/${this.slug}/actions/runs?branch=${encodeURIComponent('build/' + id)}&per_page=5`);
    return (runs.workflow_runs || []).find((r) => r.head_sha === sha) || (runs.workflow_runs || [])[0] || null;
  }

  /** What a job reported as errors: [message]. Empty when the token can't read them. */
  async annotations(jobId) {
    const list = await this.api('GET', `/repos/${this.slug}/check-runs/${jobId}/annotations`, null, { allow: [403, 404] }).catch(() => []);
    return (Array.isArray(list) ? list : [])
      .filter((a) => a.annotation_level === 'failure' && a.message && !/^Process completed with exit code/.test(a.message))
      .map((a) => a.message);
  }

  async jobs(runId) {
    const j = await this.api('GET', `/repos/${this.slug}/actions/runs/${runId}/jobs`);
    return j.jobs || [];
  }

  /**
   * Waits for the build, calling onProgress({stage, run, steps}) as it goes.
   * Resolves with the result: { outcome, log, outputs: [{name, bytes}], run, jobs }.
   */
  async wait(id, sha, { onProgress = () => {}, signal } = {}) {
    let run = null;
    let jobs = [];
    const started = Date.now();
    while (!run) {
      if (signal && signal.aborted) throw new Error('aborted');
      run = await this.findRun(id, sha);
      if (!run) {
        if (Date.now() - started > 120000) {
          throw new Error('noRun');
        }
        onProgress({ stage: 'queued' });
        await sleep(3000);
      }
    }
    while (true) {
      if (signal && signal.aborted) throw new Error('aborted');
      jobs = await this.jobs(run.id).catch(() => jobs);
      const steps = jobs.flatMap((j) => j.steps || []);
      onProgress({ stage: run.status === 'queued' ? 'queued' : 'running', run, steps });
      if (run.status === 'completed') break;
      await sleep(4000);
      run = await this.api('GET', `/repos/${this.slug}/actions/runs/${run.id}`);
    }
    onProgress({ stage: 'download', run });
    const result = await this.readResult(id);
    if (!result) {
      return { outcome: run.conclusion || 'failure', log: '', outputs: [], generated: [], run, jobs, missing: true };
    }
    return { ...result, run, jobs };
  }

  /** Reads result/<id>. Returns null if the workflow didn't publish it. */
  async readResult(id) {
    let tree = null;
    for (let i = 0; i < 5 && !tree; i++) {
      const res = await this.api('GET', `/repos/${this.slug}/git/trees/${encodeURIComponent('result/' + id)}?recursive=1`, null, { allow: [404, 409, 422] });
      if (!res.status) tree = res;
      else await sleep(2000);
    }
    if (!tree) return null;
    const blob = async (sha) => unb64((await this.api('GET', `/repos/${this.slug}/git/blobs/${sha}`)).content);
    const dec = new TextDecoder();
    let status = {};
    let log = '';
    const outputs = [];
    const generated = [];
    let resolved = [];
    for (const e of tree.tree) {
      if (e.type !== 'blob') continue;
      if (e.path === 'status.json') status = JSON.parse(dec.decode(await blob(e.sha)));
      else if (e.path === 'build.log') log = dec.decode(await blob(e.sha));
      else if (e.path === 'resolved.json') resolved = JSON.parse(dec.decode(await blob(e.sha)));
      else if (e.path.startsWith('out/')) outputs.push({ name: e.path.slice(4), bytes: await blob(e.sha) });
      else if (/^ios\/[^/]+\.swift$/.test(e.path)) generated.push({ path: e.path, bytes: await blob(e.sha) });
    }
    return { outcome: status.outcome || 'failure', cli: status.cli || '', log, outputs, generated, resolved };
  }

  /** Deletes the branches of a build. */
  async cleanup(id) {
    for (const ref of [`build/${id}`, `result/${id}`]) {
      await this.api('DELETE', `/repos/${this.slug}/git/refs/heads/${ref}`, null, { allow: [404, 422] }).catch(() => {});
    }
  }

  /** Lists leftover build branches, to clean the repository. */
  async leftovers() {
    const refs = await this.api('GET', `/repos/${this.slug}/git/matching-refs/heads/`, null, { allow: [404] });
    if (refs.status) return [];
    return refs.map((r) => r.ref.replace('refs/heads/', '')).filter((r) => /^(build|result)\//.test(r));
  }
}
