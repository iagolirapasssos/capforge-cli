// Reads the output of `capforge deps sync` and `capforge build` and finds what the
// compilers said: javac, kotlinc, CapForge's annotation processor, the manifest
// parser, capforge.yml and the dependency resolver. The editor lists the result in
// the Problems panel.
//
// CapForge's logger frames each line ("│ error src/A.kt:3:1: message") and drops the
// compiler's own "error:"; the lines that follow are the code, a caret and details.

/** What the editor does with the result of a build. All of it can be turned off. */
export const AFTER_BUILD_OPTIONS = [
  { id: 'problems', def: true }, // compiler errors in the Problems panel
  { id: 'mark', def: true }, // error lines marked in the code
  { id: 'warnings', def: false }, // compiler warnings in the Problems panel too
  { id: 'compare', def: false }, // how to repeat the build in a terminal
];

export function afterBuildOptions(saved = {}) {
  const out = {};
  for (const o of AFTER_BUILD_OPTIONS) out[o.id] = saved[o.id] === undefined ? o.def : !!saved[o.id];
  return out;
}

const FILE_LOC = /^(.*?\.(?:java|kt|swift|xml|ya?ml|pro|json|properties|txt)):(\d+)(?::(\d+))?(?:-\d+(?::\d+)?)?(?::|\s|$)\s*(.*)$/;
const YAML_LOC = /^line (\d+), column (\d+) of ([^:]+):\s*(.*)$/;
const RUNNER_DIR = /(?:file:(?:\/\/)?)?\/home\/runner\/work\/(?:[^/\s]+\/)+?(?=(?:src|ios|assets|deps|res|\.capforge|\.rush)\/|capforge\.yml|rush\.yml)/g;

export const stripAnsi = (text) => text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');

/**
 * The project file that a path of the build machine stands for, or null.
 * Returns { path, exact }: exact is false when the line numbers belong to another
 * file, such as the Java stub that kapt writes for a Kotlin class.
 */
export function projectPath(raw, files) {
  const parts = raw.trim().replace(/^file:(\/\/)?/, '').split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const p = parts.slice(i).join('/');
    if (files[p] !== undefined) return { path: p, exact: true };
  }
  for (let i = 0; i < parts.length; i++) {
    const p = 'src/' + parts.slice(i).join('/');
    if (files[p] !== undefined) return { path: p, exact: true };
    const kt = p.replace(/\.java$/, '.kt');
    if (files[kt] !== undefined) return { path: kt, exact: false };
  }
  if (parts.length === 1) {
    const same = Object.keys(files).filter((f) => f.endsWith('/' + parts[0]));
    if (same.length === 1) return { path: same[0], exact: true };
  }
  return null;
}

/** Splits a line of the log into its frame, level and text. */
function readLine(raw) {
  if (/^[┌└•>]|^- /.test(raw)) return { kind: 'frame' };
  const boxed = raw.startsWith('│');
  const m = /^(?:│ ?)?(error|warn|info|debug|help) {1,2}(.*)$/.exec(raw);
  if (m && (boxed || /^(error|warn|info|debug|help) /.test(raw))) return { kind: m[1], text: m[2] };
  if (boxed) return { kind: 'more', text: raw.replace(/^│ {0,7}/, '') };
  return { kind: 'more', text: raw, loose: true };
}

/** Takes the place out of a message: { raw, line, col, text }, or null. */
function readPlace(text) {
  let m = YAML_LOC.exec(text);
  if (m) return { raw: m[3], line: Number(m[1]), col: Number(m[2]), text: m[4] };
  m = FILE_LOC.exec(text);
  if (m) return { raw: m[1], line: Number(m[2]), col: m[3] ? Number(m[3]) : null, text: m[4] };
  return null;
}

/**
 * The errors and warnings of a build log.
 * @param {string} log
 * @param {Record<string, string|Uint8Array>} files the project that was built
 * @returns {{level: 'error'|'warn', text: string, detail: string, path: string|null,
 *   line: number|null, col: number|null, len: number}[]} lines and columns start at 1
 */
export function parseBuildLog(log, files = {}) {
  const found = [];
  let cur = null;

  const open = (level, message) => {
    const place = readPlace(message);
    cur = { level, text: place ? place.text : message, more: [], path: null, line: null, col: null, len: 0 };
    if (place) {
      const at = projectPath(place.raw, files);
      if (at) {
        cur.path = at.path;
        if (at.exact) {
          cur.line = place.line;
          cur.col = place.col;
        }
      } else {
        cur.text = message;
      }
    }
    found.push(cur);
  };

  for (const raw of stripAnsi(log || '').split('\n')) {
    if (!raw.trim()) continue;
    const l = readLine(raw.replace(RUNNER_DIR, ''));
    if (l.kind === 'frame' || l.kind === 'info' || l.kind === 'debug') {
      cur = null;
      continue;
    }
    if (l.kind === 'error' || l.kind === 'warn') {
      // A line of code that mentions "error " or "warning " comes labelled, but it
      // keeps its indentation; the compilers' messages start at the first column.
      if (cur && /^\s/.test(l.text)) cur.more.push(l.text);
      else open(l.kind, l.text.trim());
      continue;
    }
    if (l.kind === 'help') {
      if (cur) cur.more.push(l.text);
      continue;
    }
    // Lines without a label.
    let m = /^\[(?:Fatal )?Error\]\s*(.*)$/i.exec(l.text);
    if (!m && l.loose) m = /^(?:e|error):\s*(.*)$/i.exec(l.text) || /^((?:Unhandled exception|Traceback)\b.*)$/.exec(l.text);
    if (m) {
      open('error', m[1]);
      continue;
    }
    m = l.loose && /^(?:w|warning):\s*(.*)$/i.exec(l.text);
    if (m) {
      open('warn', m[1]);
      continue;
    }
    if (cur) cur.more.push(l.text);
  }

  const out = [];
  for (const d of found) {
    finish(d, files);
    if (!d.text && !d.detail) continue;
    // The same message comes again when two commands read the same file, or once with
    // its place and once without.
    const twin = out.find((o) => o.level === d.level && o.text === d.text && (d.line === null || o.line === null || (o.path === d.path && o.line === d.line)));
    if (twin) {
      if (twin.line === null && d.line !== null) Object.assign(twin, { path: d.path, line: d.line, col: d.col, len: d.len });
      if (!twin.detail) twin.detail = d.detail;
      continue;
    }
    out.push(d);
    if (out.length >= 300) break;
  }
  return out;
}

/** Turns the lines after a message into its column and details. */
function finish(d, files) {
  const detail = [];
  const more = d.more;
  delete d.more;
  for (let i = 0; i < more.length; i++) {
    const line = more[i];
    if (/^\s*\d+ (errors?|warnings?)$/.test(line)) continue;
    if (/^\s*at [\w.$/<>]+\(.*\)\s*$/.test(line)) continue; // stack trace
    if (/[╷╵]|^\s*\d*\s*│/.test(line)) continue; // the code, framed by the YAML reader
    if (/^\s*[\w.$]+Exception; systemId:/.test(line)) continue; // repeats the message
    if (/^\s*\^+\s*$/.test(line)) {
      // The line before the caret is the code itself.
      if (detail.length) detail.pop();
      const at = line.indexOf('^');
      if (d.col === null && d.line !== null) d.col = at + 1;
      d.len = Math.max(d.len, line.trim().length);
      continue;
    }
    detail.push(line);
  }
  const indent = Math.min(...detail.map((x) => /^\s*/.exec(x)[0].length), 40);
  d.detail = detail.map((x) => x.slice(indent).trimEnd()).join('\n');
  if (!d.path) {
    // "src/AndroidManifest.xml must declare..." names the file to open.
    const m = /(?:(?:src|ios|assets|deps|res)\/[\w./$-]+\.\w+|capforge\.yml|rush\.yml)/g;
    for (const name of d.text.match(m) || []) {
      if (files[name] !== undefined) {
        d.path = name;
        break;
      }
    }
  }
  const src = d.line !== null && typeof files[d.path] === 'string' ? files[d.path].split('\n')[d.line - 1] : undefined;
  if (src !== undefined && d.col !== null) {
    if (d.col > src.length + 1) d.col = src.length + 1;
    const word = /^[\w$]+/.exec(src.slice(d.col - 1));
    d.len = Math.max(d.len, word ? word[0].length : 1);
  }
}

/** The end of a log, to show when no error could be read from it. */
export function lastLines(log, n = 8) {
  return stripAnsi(log || '').replace(RUNNER_DIR, '').split('\n').filter((l) => l.trim() && !/BUILD FAILED/.test(l)).slice(-n).join('\n');
}

/**
 * Where a line of the text that was built is now, after edits: the same line, or the
 * nearest one with the same code. edited is true when that code is gone.
 */
export function findLine(before, now, line) {
  const a = (before || '').split('\n')[line - 1];
  const b = (now || '').split('\n');
  if (b[line - 1] === a) return { line, edited: false };
  let best = -1;
  if (a !== undefined && a.trim()) {
    b.forEach((l, i) => {
      if (l === a && (best < 0 || Math.abs(i + 1 - line) < Math.abs(best - line))) best = i + 1;
    });
  }
  return best > 0 ? { line: best, edited: false } : { line: Math.min(line, b.length), edited: true };
}
