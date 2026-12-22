// External libraries and build options of a CapForge CLI project.
//
// Libraries are listed under `dependencies:` in capforge.yml, as Maven coordinates
// (group:artifact:version) or as JAR/AAR files in deps/. Where a library goes is set
// under `libraries:`, extra Maven repositories under `repositories:`.
//
// A library added by its web address is kept in deps/urls.txt as "<file> <url>"
// when the browser can't download it itself (most servers don't allow it). The build
// downloads every file listed there that deps/ lacks, before the build starts.

export const URLS_FILE = 'deps/urls.txt';
export const SCOPES = ['private', 'shared', 'provided', 'exclude'];

const COORD = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+(:[A-Za-z0-9_.-]+)?:[A-Za-z0-9_.+-]+$/;

/** Whether text is a Maven coordinate: group:artifact:version, or with a classifier. */
export function validCoordinate(text) {
  return COORD.test(String(text || '').trim());
}

/** Whether name is a JAR or AAR file name that can live in deps/. */
export function validLibFile(name) {
  return /^[A-Za-z0-9_.+-]+\.(jar|aar)$/i.test(name || '') && !name.startsWith('.');
}

/** The key that `libraries:` uses for a dependency: group:artifact, or the file name. */
export function libraryKey(dep) {
  const d = String(dep).trim();
  if (!d.includes(':')) return d;
  const parts = d.split(':');
  return `${parts[0]}:${parts[1]}`;
}

/** The file name a web address points to, or '' when it isn't a JAR or AAR. */
export function fileNameFromUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return '';
    const name = decodeURIComponent(u.pathname.split('/').pop() || '');
    return validLibFile(name) ? name : '';
  } catch {
    return '';
  }
}

export function validUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !!u.hostname && !/\s/.test(url);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- YAML lists

function keyLine(lines, key) {
  return lines.findIndex((l) => new RegExp(`^${key}:\\s*(#.*)?$`).test(l));
}

/** Index after the last line of the block that starts at line i (items, comments, blanks inside). */
function blockEnd(lines, i) {
  let j = i + 1;
  let last = i;
  while (j < lines.length) {
    const l = lines[j];
    if (/^\s+\S/.test(l) || /^-/.test(l)) last = j;
    else if (/^#\s*-/.test(l)) last = j; // commented items stay with the block
    else if (l.trim() && !/^\s*#/.test(l)) break;
    else if (!l.trim()) {
      // A blank line ends the block unless an item follows it.
      const next = lines.slice(j + 1).find((x) => x.trim());
      if (!next || !(/^\s+\S/.test(next) || /^-/.test(next))) break;
    }
    j++;
  }
  return last + 1;
}

/** Items of a top-level YAML list, ignoring comments. */
export function listItems(text, key) {
  const lines = String(text || '').split('\n');
  const i = keyLine(lines, key);
  if (i < 0) return [];
  const out = [];
  for (const l of lines.slice(i + 1, blockEnd(lines, i))) {
    const m = /^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/.exec(l);
    if (m) out.push(m[1].trim());
  }
  return out;
}

/** Adds items to a top-level YAML list, opening the key (or its commented form) when needed. */
export function addListItems(text, key, items) {
  const have = new Set(listItems(text, key));
  const add = [...new Set(items)].filter((x) => x && !have.has(x)).map((x) => `- ${x}`);
  if (!add.length) return text;
  const lines = String(text || '').split('\n');
  const i = keyLine(lines, key);
  if (i >= 0) {
    // After the last real item, or right under the key.
    let at = i + 1;
    for (let j = i + 1; j < blockEnd(lines, i); j++) if (/^\s*-/.test(lines[j])) at = j + 1;
    lines.splice(at, 0, ...add);
    return lines.join('\n');
  }
  const commented = lines.findIndex((l) => new RegExp(`^#\\s*${key}:\\s*$`).test(l));
  if (commented >= 0) {
    lines.splice(commented, 1, `${key}:`, ...add);
    return lines.join('\n');
  }
  return String(text || '').replace(/\n*$/, '\n') + `\n${key}:\n${add.join('\n')}\n`;
}

/** Removes an item from a top-level YAML list; an emptied list goes back to a comment. */
export function removeListItem(text, key, item) {
  const lines = String(text || '').split('\n');
  const i = keyLine(lines, key);
  if (i < 0) return text;
  const end = blockEnd(lines, i);
  const kept = [];
  let removed = false;
  for (let j = i + 1; j < end; j++) {
    const m = /^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/.exec(lines[j]);
    if (m && m[1].trim() === item) {
      removed = true;
      continue;
    }
    kept.push(lines[j]);
  }
  if (!removed) return text;
  const hasItems = kept.some((l) => /^\s*-/.test(l));
  lines.splice(i, end - i, hasItems ? lines[i] : `#${key}:`, ...kept);
  return lines.join('\n');
}

// ---------------------------------------------------------------- YAML maps (libraries:)

/** Entries of a top-level YAML map of scalars: { key: value }. */
export function mapEntries(text, key) {
  const lines = String(text || '').split('\n');
  const i = keyLine(lines, key);
  if (i < 0) return {};
  const out = {};
  for (const l of lines.slice(i + 1, blockEnd(lines, i))) {
    const m = /^\s+['"]?([^'"#\s][^'"#]*?)['"]?:\s+['"]?([^'"#\s]+)['"]?\s*(#.*)?$/.exec(l);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return out;
}

/** Sets or removes (value null) one entry of a top-level YAML map. */
export function setMapEntry(text, key, entry, value) {
  const lines = String(text || '').split('\n');
  const i = keyLine(lines, key);
  const line = `  ${entry}: ${value}`;
  const isEntry = (l) => {
    const m = /^\s+['"]?([^'"#\s][^'"#]*?)['"]?:\s/.exec(l);
    return m && m[1].trim() === entry;
  };
  if (i >= 0) {
    const end = blockEnd(lines, i);
    const at = lines.slice(i + 1, end).findIndex(isEntry);
    if (at >= 0) {
      if (value == null) lines.splice(i + 1 + at, 1);
      else lines[i + 1 + at] = line;
    } else if (value != null) {
      let last = i + 1;
      for (let j = i + 1; j < end; j++) if (/^\s+\S/.test(lines[j]) && !/^\s*#/.test(lines[j])) last = j + 1;
      lines.splice(last, 0, line);
    }
    // An emptied map goes back to a comment.
    const e2 = blockEnd(lines, i);
    if (!lines.slice(i + 1, e2).some((l) => /^\s+\S/.test(l) && !/^\s*#/.test(l))) lines[i] = `#${key}:`;
    return lines.join('\n');
  }
  if (value == null) return text;
  const commented = lines.findIndex((l) => new RegExp(`^#\\s*${key}:\\s*$`).test(l));
  if (commented >= 0) {
    lines.splice(commented, 1, `${key}:`, line);
    return lines.join('\n');
  }
  return String(text || '').replace(/\n*$/, '\n') + `\n${key}:\n${line}\n`;
}

// ---------------------------------------------------------------- the project's libraries

/**
 * Every library of the project.
 * @returns {{ dep: string, kind: 'maven'|'file'|'url', key: string, scope: string, url?: string, present?: boolean }[]}
 */
export function libraries(project, cfgPath) {
  const cfg = project.files[cfgPath] || '';
  const scopes = mapEntries(cfg, 'libraries');
  const urls = parseUrls(project.files[URLS_FILE]);
  return listItems(cfg, 'dependencies').map((dep) => {
    const key = libraryKey(dep);
    const isFile = !dep.includes(':');
    const url = isFile ? urls[dep] : undefined;
    return {
      dep,
      key,
      kind: !isFile ? 'maven' : url ? 'url' : 'file',
      scope: scopes[key] || 'private',
      url,
      present: isFile ? project.files['deps/' + dep] !== undefined : undefined,
    };
  });
}

/** deps/urls.txt as { file: url }. */
export function parseUrls(text) {
  const out = {};
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const [name, url] = l.split(/\s+/);
    if (validLibFile(name) && validUrl(url)) out[name] = url;
  }
  return out;
}

const URLS_HEADER = `# Libraries added by their web address. Each line is "<file> <url>".
# The web editor's build downloads every file deps/ doesn't have yet. In the
# terminal, download them into deps/ yourself before \`capforge build\`.
`;

export function setUrl(text, name, url) {
  const entries = parseUrls(text);
  if (url == null) delete entries[name];
  else entries[name] = url;
  const body = Object.entries(entries).map(([n, u]) => `${n} ${u}`).join('\n');
  return body ? URLS_HEADER + body + '\n' : null;
}

/**
 * Adds a library: updates capforge.yml, deps/urls.txt and deps/ in place.
 * @param {{ kind: 'maven'|'file'|'url', dep: string, scope?: string, repository?: string, url?: string, bytes?: Uint8Array }} lib
 * @returns {string[]} the paths that changed
 */
export function addLibrary(project, cfgPath, lib) {
  const changed = [cfgPath];
  let cfg = project.files[cfgPath];
  cfg = addListItems(cfg, 'dependencies', [lib.dep]);
  if (lib.repository) cfg = addListItems(cfg, 'repositories', [lib.repository]);
  const key = libraryKey(lib.dep);
  cfg = setMapEntry(cfg, 'libraries', key, lib.scope && lib.scope !== 'private' ? lib.scope : null);
  project.files[cfgPath] = cfg;
  if (lib.kind !== 'maven' && lib.bytes) {
    project.files['deps/' + lib.dep] = lib.bytes;
    changed.push('deps/' + lib.dep);
  }
  if (lib.kind === 'url' && !lib.bytes) {
    const next = setUrl(project.files[URLS_FILE], lib.dep, lib.url);
    project.files[URLS_FILE] = next;
    changed.push(URLS_FILE);
  }
  return changed;
}

/** Removes a library from capforge.yml, and its file and web address. */
export function removeLibrary(project, cfgPath, dep, { keepFile = false } = {}) {
  const changed = [cfgPath];
  let cfg = project.files[cfgPath];
  cfg = removeListItem(cfg, 'dependencies', dep);
  const key = libraryKey(dep);
  if (!listItems(cfg, 'dependencies').some((d) => libraryKey(d) === key)) cfg = setMapEntry(cfg, 'libraries', key, null);
  project.files[cfgPath] = cfg;
  if (!dep.includes(':')) {
    if (!keepFile && project.files['deps/' + dep] !== undefined) {
      delete project.files['deps/' + dep];
      changed.push('deps/' + dep);
    }
    if (parseUrls(project.files[URLS_FILE])[dep]) {
      const next = setUrl(project.files[URLS_FILE], dep, null);
      if (next) project.files[URLS_FILE] = next;
      else delete project.files[URLS_FILE];
      changed.push(URLS_FILE);
    }
  }
  return changed;
}

/** Sets where a library goes. */
export function setScope(project, cfgPath, dep, scope) {
  project.files[cfgPath] = setMapEntry(project.files[cfgPath], 'libraries', libraryKey(dep), scope === 'private' ? null : scope);
}

/** Renames a library file in capforge.yml, libraries: and deps/urls.txt. */
export function renameLibraryFile(project, cfgPath, from, to) {
  let cfg = project.files[cfgPath];
  const deps = listItems(cfg, 'dependencies');
  if (!deps.includes(from)) return false;
  const scope = mapEntries(cfg, 'libraries')[from];
  cfg = removeListItem(cfg, 'dependencies', from);
  cfg = addListItems(cfg, 'dependencies', [to]);
  cfg = setMapEntry(cfg, 'libraries', from, null);
  if (scope) cfg = setMapEntry(cfg, 'libraries', to, scope);
  project.files[cfgPath] = cfg;
  const url = parseUrls(project.files[URLS_FILE])[from];
  if (url) project.files[URLS_FILE] = setUrl(setUrl(project.files[URLS_FILE], from, null) || '', to, url);
  return true;
}

// ---------------------------------------------------------------- libraries found on Maven

/**
 * Whether the build looks a dependency up on Maven (web/js/resolve_libs.py does it):
 * a JAR or AAR that deps/ lacks and no web address downloads, a bare name such as
 * "okhttp", or a coordinate without a version ("group:artifact" or ":latest").
 */
export function needsLookup(dep, project) {
  const d = String(dep || '').trim();
  const parts = d.split(':');
  if (parts.length >= 2 && parts.every((x) => /^[A-Za-z0-9_.-]+$/.test(x))) {
    return parts.length === 2 || (parts.length === 3 && ['latest', '+', 'latest.release'].includes(parts[2].toLowerCase()));
  }
  if (/\.(jar|aar)$/i.test(d)) {
    return project.files['deps/' + d] === undefined && !parseUrls(project.files[URLS_FILE])[d];
  }
  return /^[A-Za-z0-9_-]+$/.test(d);
}

/**
 * Writes what the build found on Maven into capforge.yml: each entry becomes its
 * coordinate, and a file name's key under libraries: becomes group:artifact.
 * @param {{from: string, to: string|null}[]} found
 */
export function applyResolved(text, found) {
  let out = String(text || '');
  for (const f of found || []) {
    if (!f || !f.to || !validCoordinate(f.to)) continue;
    const have = listItems(out, 'dependencies');
    if (!have.includes(f.from)) continue;
    const lines = out.split('\n');
    const i = keyLine(lines, 'dependencies');
    const end = blockEnd(lines, i);
    for (let j = i + 1; j < end; j++) {
      const m = /^(\s*-\s*)(['"]?)([^'"#]+?)\2(\s*(#.*)?)$/.exec(lines[j]);
      if (m && m[3].trim() === f.from) {
        if (have.includes(f.to)) lines.splice(j, 1);
        else lines[j] = `${m[1]}${f.to}${m[4] || ''}`;
        break;
      }
    }
    out = lines.join('\n');
    if (!f.from.includes(':')) {
      const scope = mapEntries(out, 'libraries')[f.from];
      if (scope) out = setMapEntry(setMapEntry(out, 'libraries', f.from, null), 'libraries', libraryKey(f.to), scope);
    }
  }
  return out;
}

// ---------------------------------------------------------------- build log

/** e (error), w (warning), s (success) or '' for a line of the build log. */
export function logLineKind(line) {
  // A warning that mentions errors ("may cause errors at runtime") is still a warning.
  if (/^[\s│|┌└•-]*(warn(ing)?\b|w: )/i.test(line)) return 'w';
  if (/\b(error|failed|exception)\b|^\s*e: |✗/i.test(line)) return 'e';
  if (/\bwarn(ing)?\b|^\s*w: /i.test(line)) return 'w';
  if (/\b(success|built|done)\b|✓/i.test(line)) return 's';
  return '';
}

// ---------------------------------------------------------------- build options

export const BUILD_OPTIONS = [
  { id: 'autolibs', def: true },
  { id: 'sync', def: true },
  { id: 'force', def: false },
  { id: 'clean', def: false },
  { id: 'optimize', def: false },
  { id: 'verbose', def: false },
  { id: 'tree', def: false },
  { id: 'ios', def: false },
];

export function buildOptions(saved = {}) {
  const out = {};
  for (const o of BUILD_OPTIONS) out[o.id] = saved[o.id] === undefined ? o.def : !!saved[o.id];
  return out;
}

/** The terminal commands that the build runs, in order. */
export function buildCommands(opts, { downloads = false } = {}) {
  const v = opts.verbose ? ' -v' : '';
  const cmds = [];
  if (opts.autolibs) cmds.push('# find on Maven the libraries capforge.yml lists without a file or version');
  if (downloads) cmds.push('# download the files in deps/urls.txt into deps/');
  if (opts.clean) cmds.push(`capforge${v} clean`);
  if (opts.sync || opts.force) cmds.push(`capforge${v} deps sync${opts.force ? ' --force' : ''}`);
  cmds.push(`capforge${v} build${opts.optimize ? ' --optimize' : ''}`);
  if (opts.tree) cmds.push(`capforge${v} deps tree`);
  if (opts.ios) cmds.push(`capforge${v} ios`);
  return cmds;
}

/** The options file the build workflow reads: one option per line. */
export function optionsFile(opts) {
  return BUILD_OPTIONS.filter((o) => opts[o.id]).map((o) => o.id).join('\n') + '\n';
}
