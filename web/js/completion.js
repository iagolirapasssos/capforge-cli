// Code completion for the editor. Pure functions over the project's text, so it
// runs the same in the browser and in node's tests.
//
//   complete({ path, text, offset, files, explicit }) ->
//     { from, to, items: [{ label, text, snippet, kind, detail, imports }] } | null
//
// `text` is the file being edited, `offset` the cursor, `files` every file of the
// project (path -> text). Snippet text uses ${1:default} placeholders; the same
// number twice is a mirror, and ${0} is where the cursor ends.

import * as D from './completion-data.js';

const JAVA_LANG = new Set(Object.entries(D.CLASSES).filter(([, c]) => c.lang).map(([n]) => n));
['String', 'StringBuilder', 'Object', 'Override', 'Deprecated', 'SuppressWarnings'].forEach((n) => JAVA_LANG.add(n));

const STANDARD_ANNOTATIONS = [
  ['Override', 'java.lang.Override', ''],
  ['Deprecated', 'java.lang.Deprecated', ''],
  ['SuppressWarnings', 'java.lang.SuppressWarnings', '("${1:unchecked}")'],
];
const EXTRA_ANNOTATIONS = {
  UsesPermissions: { fqn: 'com.google.appinventor.components.annotations.UsesPermissions', snippet: '({${1:"android.permission.INTERNET"}})' },
  UsesLibraries: { fqn: 'com.google.appinventor.components.annotations.UsesLibraries', snippet: '(libraries = "${1:library.jar}")' },
  UsesAssets: { fqn: 'com.google.appinventor.components.annotations.UsesAssets', snippet: '(fileNames = "${1:file}")' },
  UsesActivities: { fqn: 'com.google.appinventor.components.annotations.UsesActivities', snippet: '' },
  UsesServices: { fqn: 'com.google.appinventor.components.annotations.UsesServices', snippet: '' },
  UsesBroadcastReceivers: { fqn: 'com.google.appinventor.components.annotations.UsesBroadcastReceivers', snippet: '' },
};

// ---------------------------------------------------------------- matching

/** How well `word` matches `cand`: 0 means no match. */
export function matchScore(word, cand) {
  if (!word) return 1;
  const w = word.toLowerCase();
  const c = cand.toLowerCase();
  if (c.startsWith(w)) return 100 + (cand.startsWith(word) ? 10 : 0) - Math.min(cand.length - word.length, 30) * 0.2;
  // camelCase humps: "gPN" or "gpn" -> getPackageName
  const humps = cand.replace(/^[^A-Za-z]+/, '').match(/^[a-z]|[A-Z]|(?<=_)[a-z]/g)?.join('').toLowerCase() || '';
  if (humps.startsWith(w)) return 70;
  if (w.length > 1 && humps.includes(w)) return 55;
  const at = c.indexOf(w);
  if (at > 0) return 50 - Math.min(at, 20);
  // in-order letters with gaps
  let i = 0;
  let gaps = 0;
  let last = -1;
  for (let j = 0; j < c.length && i < w.length; j++) {
    if (c[j] === w[i]) {
      if (last >= 0 && j - last > 1) gaps++;
      last = j;
      i++;
    }
  }
  if (i < w.length || c[0] !== w[0]) return 0;
  return Math.max(5, 30 - gaps * 4);
}

// ---------------------------------------------------------------- members

/** Parses '[static ][field ]name[(params)]:Type'. */
export function parseMember(src) {
  let s = src.trim();
  let isStatic = false;
  let isField = false;
  if (s.startsWith('static ')) { isStatic = true; s = s.slice(7); }
  if (s.startsWith('field ')) { isField = true; s = s.slice(6); }
  const colon = s.lastIndexOf(':');
  const ret = colon > s.lastIndexOf(')') ? s.slice(colon + 1).trim() : '';
  const head = colon > s.lastIndexOf(')') ? s.slice(0, colon) : s;
  const p = head.indexOf('(');
  if (p < 0) return { name: head.trim(), field: true, static: isStatic, type: ret, params: [] };
  const name = head.slice(0, p).trim();
  const inner = head.slice(p + 1, head.lastIndexOf(')'));
  return { name, field: isField, static: isStatic, type: ret, params: splitParams(inner) };
}

function splitParams(inner) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of inner) {
    if ('<([{'.includes(ch)) depth++;
    if ('>)]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The argument placeholders for a parameter list, in Java, Kotlin or Swift style. */
function argSnippet(params, lang) {
  return params.map((p, i) => {
    const n = i + 1;
    if (lang === 'swift' && p.includes(':')) {
      const [labels] = p.split(':');
      const parts = labels.trim().split(/\s+/);
      const label = parts[0];
      const name = parts[parts.length - 1];
      return label === '_' ? `\${${n}:${name}}` : `${label}: \${${n}:${name}}`;
    }
    const words = p.replace(/\.\.\./, ' ').replace(/<.*>/, '').trim().split(/\s+/);
    if (lang === 'kotlin' && p.includes(':')) return `\${${n}:${p.split(':')[0].trim()}}`;
    return `\${${n}:${words[words.length - 1]}}`;
  }).join(', ');
}

function memberItem(m, lang, owner) {
  if (m.field) return { label: m.name, text: m.name, kind: m.static ? 'constant' : 'field', detail: m.type ? `${m.type}` : '', owner };
  const sig = `${m.name}(${m.params.join(', ')})`;
  const args = argSnippet(m.params, lang);
  return {
    label: m.name,
    text: `${m.name}(${args})\${0}`,
    snippet: true,
    kind: m.block ? m.block : 'method',
    detail: sig + (m.type ? ` : ${m.type}` : ''),
    owner,
  };
}

// ---------------------------------------------------------------- scanning text

/** Replaces comments and string contents with spaces, keeping offsets. */
export function blankOut(text, lang = 'java') {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      const e = text.indexOf('\n', i);
      const end = e < 0 ? n : e;
      out += ' '.repeat(end - i);
      i = end;
    } else if (c === '/' && d === '*') {
      const e = text.indexOf('*/', i + 2);
      const end = e < 0 ? n : e + 2;
      out += text.slice(i, end).replace(/[^\n]/g, ' ');
      i = end;
    } else if (c === '"' || (c === "'" && lang !== 'swift')) {
      const triple = c === '"' && text.startsWith('"""', i);
      const q = triple ? '"""' : c;
      let j = i + q.length;
      let closed = false;
      while (j < n) {
        if (text[j] === '\\') { j += 2; continue; }
        if (text.startsWith(q, j)) { closed = true; break; }
        if (!triple && text[j] === '\n') break;
        j++;
      }
      j = Math.min(j, n);
      out += q + text.slice(i + q.length, j).replace(/[^\n]/g, ' ');
      if (closed) { out += q; j += q.length; }
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Where the cursor is: in a comment, in a string (with its start), or in code. */
export function cursorState(text, offset, lang = 'java') {
  let i = 0;
  while (i < offset) {
    const c = text[i];
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      const e = text.indexOf('\n', i);
      if (e < 0 || e >= offset) return { comment: true };
      i = e;
    } else if (c === '/' && d === '*') {
      const e = text.indexOf('*/', i + 2);
      if (e < 0 || e + 2 > offset) return { comment: true };
      i = e + 2;
    } else if (c === '"' || (c === "'" && lang !== 'swift')) {
      const start = i;
      i++;
      let closed = false;
      while (i < text.length) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === c) { closed = true; i++; break; }
        if (text[i] === '\n') break;
        i++;
      }
      if (!closed && i >= offset) return { string: true, start };
      if (closed && i > offset) return { string: true, start };
    } else i++;
  }
  return {};
}

/** Strips generics and arrays: 'List<String>' -> 'List', 'byte[]' -> 'byte[]' kept. */
function baseType(t) {
  if (!t) return '';
  let s = t.replace(/<.*>/g, '').replace(/\?$/, '').trim();
  if (s.includes('.')) s = s.slice(s.lastIndexOf('.') + 1);
  return s;
}

const JAVA_MODS = '(?:(?:public|private|protected|static|final|volatile|transient|synchronized|abstract|native|default)\\s+)*';

/** Classes, fields, methods and events declared in one source file. */
export function scanSource(path, text) {
  const lang = path.endsWith('.kt') ? 'kotlin' : path.endsWith('.swift') ? 'swift' : 'java';
  const clean = blankOut(text, lang);
  const pkg = (clean.match(/^\s*package\s+([\w.]+)/m) || [])[1] || '';
  const out = [];
  if (lang === 'swift') {
    const re = /\b(class|struct|enum|extension)\s+(\w+)(?:\s*:\s*([\w\s,.]+))?\s*\{/g;
    let m;
    while ((m = re.exec(clean))) {
      const body = bodyOf(clean, re.lastIndex - 1);
      const cls = { name: m[2], kind: m[1], fqn: m[2], pkg: '', lang, path, supers: (m[3] || '').split(',').map((s) => s.trim()).filter(Boolean), members: [], events: [], start: m.index, end: body.end };
      const top = depthZero(body.text);
      for (const f of top.matchAll(/(?:@objc\s+)?(?:(?:open|public|private|fileprivate|internal|override|static|class|final|lazy|weak)\s+)*(?:var|let)\s+(\w+)\s*(?::\s*([\w.?!\[\]<>]+))?\s*(=\s*([\w.]+)\s*\()?/g)) {
        cls.members.push({ name: f[1], field: true, static: /\bstatic\b/.test(f[0]), type: baseType(f[2] || f[4] || '') });
      }
      for (const f of top.matchAll(/(?:@objc\s+)?(?:(?:open|public|private|fileprivate|internal|override|static|class|final)\s+)*func\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s*)?(?:->\s*([\w.?!\[\]<>]+))?/g)) {
        cls.members.push({ name: f[1], field: false, static: /\b(static|class)\s+func/.test(f[0]), type: baseType(f[3] || 'Void'), params: splitParams(f[2]) });
      }
      for (const e of body.text.matchAll(/dispatchEvent\s*\(\s*of:\s*self\s*,\s*called:\s*"(\w*)"/g)) cls.events.push(e[1]);
      for (const e of text.slice(m.index, body.end).matchAll(/dispatchEvent\s*\(\s*of:\s*self\s*,\s*called:\s*"(\w+)"/g)) if (!cls.events.includes(e[1])) cls.events.push(e[1]);
      out.push(cls);
    }
    return out.filter(Boolean);
  }
  const re = lang === 'kotlin'
    ? /\b(?:(?:public|private|internal|open|abstract|data|sealed|enum|annotation)\s+)*(class|interface|object)\s+(\w+)(?:\s*\(([^)]*)\))?(?:\s*:\s*([^{]+))?\s*\{/g
    : /\b(class|interface|enum|@interface)\s+(\w+)(?:\s*<[^>]*>)?(?:\s+extends\s+([\w.<>, ]+?))?(?:\s+implements\s+([\w.<>, ]+?))?\s*\{/g;
  let m;
  while ((m = re.exec(clean))) {
    const body = bodyOf(clean, re.lastIndex - 1);
    const supers = lang === 'kotlin'
      ? (m[4] || '').split(',').map((s) => baseType(s.replace(/\(.*\)/, '')))
      : [...(m[3] || '').split(','), ...(m[4] || '').split(',')].map(baseType);
    const cls = {
      name: m[2], kind: m[1].replace('@', ''), pkg, fqn: pkg ? `${pkg}.${m[2]}` : m[2], lang, path,
      supers: supers.filter(Boolean), members: [], events: [], start: m.index, end: body.end, ctor: null,
    };
    const top = depthZero(body.text);
    const raw = text.slice(re.lastIndex, body.end);
    if (lang === 'java') {
      if (cls.kind === 'enum') {
        const list = top.split(';')[0];
        for (const c of list.matchAll(/(?:^|,)\s*(?:@\w+\s*)*([A-Z_][\w]*)\s*(?:\(|,|$)/g)) cls.members.push({ name: c[1], field: true, static: true, type: m[2] });
      }
      for (const f of top.matchAll(new RegExp(`(?:^|[;{}]|\\n)\\s*((?:@\\w+(?:\\([^)]*\\))?\\s*)*)${JAVA_MODS}([\\w.]+(?:<[^;=(){}]*>)?(?:\\[\\])*)\\s+(\\w+)\\s*(=|;|,)`, 'g'))) {
        if (/^(return|throw|new|else|package|import)$/.test(f[2])) continue;
        cls.members.push({ name: f[3], field: true, static: /\bstatic\b/.test(f[0]), type: baseType(f[2]) });
      }
      for (const f of top.matchAll(new RegExp(`((?:@\\w+(?:\\([^)]*\\))?\\s*)*)${JAVA_MODS}(?:<[^>]+>\\s*)?([\\w.]+(?:<[^;=(){}]*>)?(?:\\[\\])*)\\s+(\\w+)\\s*\\(([^)]*)\\)\\s*(?:throws[\\w.,\\s]+)?\\{`, 'g'))) {
        if (/^(new|return|else)$/.test(f[2])) continue;
        const block = /@SimpleFunction/.test(f[1]) ? 'block' : /@SimpleEvent/.test(f[1]) ? 'event' : /@SimpleProperty/.test(f[1]) ? 'property' : null;
        cls.members.push({ name: f[3], field: false, static: /\bstatic\b/.test(f[0]), type: baseType(f[2]), params: splitParams(f[4]), block });
        if (block === 'event') cls.events.push(f[3]);
      }
      const ctor = top.match(new RegExp(`\\b${m[2]}\\s*\\(([^)]*)\\)\\s*\\{`));
      if (ctor) cls.ctor = splitParams(ctor[1]).join(', ');
    } else {
      if (m[3]) {
        for (const p of splitParams(m[3])) {
          const v = p.match(/(?:val|var)\s+(\w+)\s*:\s*([\w.<>?]+)/);
          if (v) cls.members.push({ name: v[1], field: true, static: false, type: baseType(v[2]) });
        }
        cls.ctor = splitParams(m[3]).map((p) => p.replace(/^(?:private\s+|override\s+)*(?:val|var)\s+/, '')).join(', ');
      }
      for (const f of top.matchAll(/((?:@\w+(?:\([^)]*\))?\s*)*)(?:(?:private|public|internal|protected|override|open|lateinit|const)\s+)*(?:val|var)\s+(\w+)\s*(?::\s*([\w.<>?]+))?\s*(?:=\s*([\w.]+)\s*\(?)?/g)) {
        cls.members.push({ name: f[2], field: true, static: cls.kind === 'object', type: baseType(f[3] || (/^[A-Z]/.test(f[4] || '') ? f[4] : '')) });
      }
      for (const f of top.matchAll(/((?:@\w+(?:\([^)]*\))?\s*)*)(?:(?:private|public|internal|protected|override|open)\s+)*fun\s+(\w+)\s*\(([^)]*)\)\s*(?::\s*([\w.<>?]+))?/g)) {
        const block = /@SimpleFunction/.test(f[1]) ? 'block' : /@SimpleEvent/.test(f[1]) ? 'event' : /@SimpleProperty/.test(f[1]) ? 'property' : null;
        cls.members.push({ name: f[2], field: false, static: cls.kind === 'object', type: baseType(f[4] || 'Unit'), params: splitParams(f[3]), block });
        if (block === 'event') cls.events.push(f[2]);
      }
    }
    for (const e of raw.matchAll(/dispatchEvent\s*\(\s*this\s*,\s*"(\w+)"/g)) if (!cls.events.includes(e[1])) cls.events.push(e[1]);
    out.push(cls);
  }
  return out;
}

/** The text between the brace at `open` and its partner. */
function bodyOf(clean, open) {
  let depth = 0;
  for (let i = open; i < clean.length; i++) {
    if (clean[i] === '{') depth++;
    else if (clean[i] === '}' && --depth === 0) return { text: clean.slice(open + 1, i), end: i };
  }
  return { text: clean.slice(open + 1), end: clean.length };
}

/** Keeps only the text at brace depth zero (the class body without method bodies). */
function depthZero(s) {
  let depth = 0;
  let out = '';
  for (const ch of s) {
    if (ch === '}') depth--;
    out += depth === 0 ? ch : ch === '\n' ? '\n' : ' ';
    if (ch === '{') depth++;
  }
  return out;
}

// ---------------------------------------------------------------- the project model

function sourceLang(path) {
  if (path.endsWith('.java')) return 'java';
  if (path.endsWith('.kt')) return 'kotlin';
  if (path.endsWith('.swift')) return 'swift';
  return null;
}

const scanCache = new Map(); // path -> { text, classes }

function projectClasses(files) {
  const all = [];
  for (const [p, t] of Object.entries(files || {})) {
    if (typeof t !== 'string' || !sourceLang(p)) continue;
    let hit = scanCache.get(p);
    if (!hit || hit.text !== t) {
      let classes = [];
      try {
        classes = scanSource(p, t);
      } catch {
        // A half-written file never breaks completion.
      }
      hit = { text: t, classes };
      scanCache.set(p, hit);
      if (scanCache.size > 500) scanCache.delete(scanCache.keys().next().value);
    }
    all.push(...hit.classes);
  }
  return all;
}

/** Everything known about a type name: its members, constructor and fqn. */
function typeInfo(name, ctx) {
  const n = baseType(name);
  if (!n) return null;
  const own = ctx.classes.find((c) => c.name === n && c.path === ctx.path) || ctx.classes.find((c) => c.name === n);
  if (own) return { name: n, fqn: own.fqn, project: own, kind: own.kind };
  const lib = ctx.lang === 'swift' ? null : D.CLASSES[n];
  if (lib) return { name: n, fqn: lib.fqn, lib, kind: lib.kind };
  if (ctx.lang === 'swift' && (D.SWIFT_MEMBERS[n] || SWIFT_BASE[n])) return { name: n, fqn: n, swift: true, kind: 'class' };
  if ((ctx.lang === 'kotlin') && D.KOTLIN_MEMBERS[n]) return { name: n, fqn: n, kind: 'class' };
  return null;
}

/** Members of a type, following `like`, super classes and interfaces. */
function membersOf(name, ctx, seen = new Set()) {
  const n = baseType(name);
  if (!n || seen.has(n)) return [];
  seen.add(n);
  const out = [];
  if (n.endsWith('[]')) return [{ name: 'length', field: true, type: 'int' }, { name: 'clone', field: false, type: n, params: [] }];
  const info = typeInfo(n, ctx);
  if (ctx.lang === 'kotlin' && D.KOTLIN_MEMBERS[n]) out.push(...D.KOTLIN_MEMBERS[n].map(parseMember));
  if (ctx.lang === 'swift' && D.SWIFT_MEMBERS[n]) out.push(...D.SWIFT_MEMBERS[n].map(parseMember));
  if (info?.project) {
    out.push(...info.project.members);
    for (const s of info.project.supers) out.push(...membersOf(s, ctx, seen));
  } else if (info?.lib) {
    out.push(...(info.lib.members || []).map(parseMember));
    if (info.lib.like) out.push(...membersOf(info.lib.like, ctx, seen));
  }
  if (ctx.lang === 'swift' && SWIFT_BASE[n]) out.push(...SWIFT_BASE[n].map(parseMember));
  if (n === 'String' && ctx.lang !== 'swift') out.push(...STRING_MEMBERS.map(parseMember));
  if (n === 'StringBuilder') out.push(...STRING_BUILDER.map(parseMember));
  if (ctx.lang === 'java' && n !== 'Object' && info && info.kind !== 'annotation') out.push(...membersOf('Object', ctx, seen));
  return out;
}

const SWIFT_BASE = {
  NonvisibleComponent: ['_form:Form', 'dispatchDelegate:HandlesEventDispatching'],
  Form: ['dispatchErrorOccurredEvent(_ component: Component, _ functionName: String, _ errorNumber: ErrorMessage, _ messageArgs: Any...):Void',
    'view:UIView', 'navigationController:UINavigationController'],
  ErrorMessage: ['static ERROR_EXTENSION_ERROR:ErrorMessage'],
  NSNumber: ['int32Value:Int32', 'doubleValue:Double', 'boolValue:Bool', 'stringValue:String'],
};

const STRING_MEMBERS = ['length():int', 'isEmpty():boolean', 'charAt(int index):char', 'substring(int beginIndex, int endIndex):String',
  'indexOf(String str):int', 'lastIndexOf(String str):int', 'contains(CharSequence s):boolean', 'startsWith(String prefix):boolean',
  'endsWith(String suffix):boolean', 'equals(Object other):boolean', 'equalsIgnoreCase(String other):boolean', 'toLowerCase():String',
  'toUpperCase():String', 'trim():String', 'replace(CharSequence target, CharSequence replacement):String', 'replaceAll(String regex, String replacement):String',
  'split(String regex):String[]', 'toCharArray():char[]', 'getBytes(Charset charset):byte[]', 'matches(String regex):boolean',
  'static valueOf(Object value):String', 'static format(String format, Object... args):String', 'static join(CharSequence delimiter, Iterable elements):String'];
const STRING_BUILDER = ['append(Object value):StringBuilder', 'insert(int offset, String str):StringBuilder', 'reverse():StringBuilder',
  'length():int', 'setLength(int newLength):void', 'deleteCharAt(int index):StringBuilder', 'toString():String'];

/** The class whose body holds `offset`, innermost first. */
function enclosingClass(ctx, offset) {
  const here = ctx.classes.filter((c) => c.path === ctx.path && c.start <= offset && c.end >= offset);
  here.sort((a, b) => b.start - a.start);
  return here[0] || ctx.classes.find((c) => c.path === ctx.path) || null;
}

function literalType(lit, lang) {
  if (!lit) return '';
  if (lit === '"') return 'String';
  if (lit === 'true' || lit === 'false') return lang === 'swift' ? 'Bool' : 'Boolean';
  if (/^\d+\.\d$/.test(lit)) return 'Double';
  if (/^\d$/.test(lit)) return 'Int';
  return '';
}

/** Variables declared before `offset`: parameters, locals and fields. name -> type */
function variablesBefore(ctx, offset) {
  const clean = ctx.clean.slice(0, offset);
  const vars = new Map();
  if (ctx.lang === 'java') {
    const re = /(?:^|[\s(,;{])(?:final\s+)?((?:[a-z_]\w*\.)*[A-Z][\w.]*(?:<[^;=(){}]*>)?(?:\[\])*|int|long|double|float|boolean|char|byte|short|var)(\[\])?\s+(\w+)\s*(?=[=;,):])/g;
    let m;
    while ((m = re.exec(clean))) {
      if (/^(return|new|throw|else|case|import|package)$/.test(m[1])) continue;
      vars.set(m[3], baseType(m[1] + (m[2] || '')));
    }
    // var x = new Foo(...)
    for (const v of clean.matchAll(/\bvar\s+(\w+)\s*=\s*new\s+([\w.]+)/g)) vars.set(v[1], baseType(v[2]));
  } else if (ctx.lang === 'kotlin') {
    for (const v of ctx.clean.slice(0, offset).matchAll(/\b(?:val|var)\s+(\w+)\s*(?::\s*([\w.<>?]+))?\s*(?:=\s*("|\d+\.\d|\d|true\b|false\b|[\w.]+)\s*\(?)?/g)) {
      const t = v[2] || literalType(v[3], 'kotlin') || (/^[A-Z]/.test(v[3] || '') ? v[3] : '');
      if (t) vars.set(v[1], baseType(t));
    }
    for (const v of clean.matchAll(/[(,]\s*(\w+)\s*:\s*([\w.<>?]+)/g)) vars.set(v[1], baseType(v[2]));
  } else {
    for (const v of ctx.clean.slice(0, offset).matchAll(/\b(?:var|let)\s+(\w+)\s*(?::\s*([\w.?!\[\]<>]+))?\s*(?:=\s*("|\d+\.\d|\d|true\b|false\b|[\w.]+)\s*\(?)?/g)) {
      const t = v[2] || literalType(v[3], 'swift') || (/^[A-Z]/.test(v[3] || '') ? v[3] : '');
      if (t) vars.set(v[1], baseType(t.replace(/[!?]$/, '')));
    }
    for (const v of clean.matchAll(/[(,]\s*(?:_\s+)?(\w+)\s*:\s*([\w.?!\[\]<>]+)/g)) vars.set(v[1], baseType(v[2].replace(/[!?]$/, '')));
  }
  return vars;
}

// ---------------------------------------------------------------- expressions before a dot

/** Splits 'a.b(x, y).c[0]' (text ending right before the final dot) into segments. */
export function chainBefore(clean, end) {
  const segs = [];
  let i = end - 1;
  while (i >= 0) {
    while (i >= 0 && /\s/.test(clean[i])) i--;
    let call = false;
    if (clean[i] === ')' || clean[i] === ']') {
      const close = clean[i];
      const open = close === ')' ? '(' : '[';
      let depth = 0;
      for (; i >= 0; i--) {
        if (clean[i] === close) depth++;
        else if (clean[i] === open && --depth === 0) break;
      }
      i--;
      call = close === ')';
      while (i >= 0 && /\s/.test(clean[i])) i--;
      if (close === ']') {
        const s = i;
        while (i >= 0 && /[\w$]/.test(clean[i])) i--;
        segs.unshift({ name: clean.slice(i + 1, s + 1), index: true });
        if (clean[i] !== '.') break;
        i--;
        continue;
      }
    }
    const s = i;
    while (i >= 0 && /[\w$]/.test(clean[i])) i--;
    const name = clean.slice(i + 1, s + 1);
    if (!name) return null;
    segs.unshift({ name, call });
    let j = i;
    while (j >= 0 && /\s/.test(clean[j])) j--;
    if (clean[j] === '.' || (clean[j] === '?' && clean[j + 1] === '.')) {
      i = clean[j] === '?' ? j - 1 : j - 1;
      if (clean[j - 1] === '?') i = j - 2;
      continue;
    }
    // `new Foo()` -> a Foo
    const before = clean.slice(Math.max(0, j - 3), j + 1);
    if (/new$/.test(before) && segs.length) segs[0].created = true;
    break;
  }
  return segs.length ? segs : null;
}

/** The type of a chain, and whether it names a class (static access). */
function resolveChain(segs, ctx, offset) {
  const cls = enclosingClass(ctx, offset);
  const vars = variablesBefore(ctx, offset);
  let type = null;
  let isStatic = false;
  const first = segs[0];
  if (first.created) type = first.name;
  else if (first.name === 'this' || first.name === 'self') type = cls?.name;
  else if (first.name === 'super') type = cls?.supers[0];
  else if (first.call) {
    const m = cls ? membersOf(cls.name, ctx).find((x) => !x.field && x.name === first.name) : null;
    type = m?.type;
  } else if (vars.has(first.name)) type = vars.get(first.name);
  else if (cls && membersOf(cls.name, ctx).find((x) => x.field && x.name === first.name)) type = membersOf(cls.name, ctx).find((x) => x.field && x.name === first.name).type;
  else if (typeInfo(first.name, ctx) || /^[A-Z]/.test(first.name)) { type = first.name; isStatic = true; }
  if (first.index && type) type = type.replace(/\[\]$/, '');
  for (const seg of segs.slice(1)) {
    if (!type) return null;
    const m = membersOf(type, ctx).find((x) => x.name === seg.name && (seg.call ? !x.field : true));
    if (!m) {
      // A nested class such as Build.VERSION
      if (isStatic && typeInfo(seg.name, ctx)) { type = seg.name; continue; }
      return null;
    }
    type = m.type;
    isStatic = false;
    if (seg.index && type) type = type.replace(/\[\]$/, '');
  }
  return type ? { type, isStatic } : null;
}

// ---------------------------------------------------------------- snippets

const T = '    ';
const JAVA_CLASS_SNIPPETS = (cls) => [
  ['SimpleFunction', 'block', 'A block that does something', `@SimpleFunction(description = "\${1:What this block does.}")\npublic \${2:String} \${3:DoSomething}(\${4:String text}) {\n${T}\${0:return text;}\n}`, ['SimpleFunction']],
  ['SimpleProperty', 'property', 'A getter and setter block pair', `@SimpleProperty(description = "\${1:What it is.}")\npublic \${2:int} \${3:Value}() {\n${T}return \${4:value};\n}\n\n@SimpleProperty\npublic void \${3:Value}(\${2:int} \${4:value}) {\n${T}this.\${4:value} = \${4:value};\n}\${0}`, ['SimpleProperty']],
  ['DesignerProperty', 'property', 'A property set in the Designer', `@DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_\${1:STRING}, defaultValue = "\${2}")\n@SimpleProperty\npublic void \${3:Text}(\${4:String} \${5:value}) {\n${T}\${0}\n}`, ['DesignerProperty', 'SimpleProperty', 'PropertyTypeConstants']],
  ['SimpleEvent', 'event', 'An event block and how to fire it', `@SimpleEvent(description = "\${1:When it happens.}")\npublic void \${2:Done}(\${3:String result}) {\n${T}EventDispatcher.dispatchEvent(this, "\${2:Done}"\${4:, result});\n}\${0}`, ['SimpleEvent', 'EventDispatcher']],
  ...(cls ? [[cls.name, 'constructor', 'The extension constructor', `public ${cls.name}(ComponentContainer container) {\n${T}super(container.$form());\n${T}\${0}\n}`, ['ComponentContainer']]] : []),
  ['field', 'snippet', 'A private field', 'private ${1:String} ${2:name} = ${3:""};${0}', []],
  ['onDestroy', 'snippet', 'Clean up when the screen closes (implement OnDestroyListener)', `@Override\npublic void onDestroy() {\n${T}\${0}\n}`, []],
];
const JAVA_STATEMENT_SNIPPETS = [
  ['if', 'snippet', 'if statement', `if (\${1:condition}) {\n${T}\${0}\n}`],
  ['ifelse', 'snippet', 'if / else', `if (\${1:condition}) {\n${T}\${2}\n} else {\n${T}\${0}\n}`],
  ['for', 'snippet', 'for loop over a count', `for (int \${1:i} = 0; \${1:i} < \${2:count}; \${1:i}++) {\n${T}\${0}\n}`],
  ['foreach', 'snippet', 'for each item of a list', `for (Object \${1:item} : \${2:list}.toArray()) {\n${T}\${0}\n}`],
  ['while', 'snippet', 'while loop', `while (\${1:condition}) {\n${T}\${0}\n}`],
  ['try', 'snippet', 'try / catch', `try {\n${T}\${1}\n} catch (\${2:Exception} e) {\n${T}\${0}\n}`],
  ['dispatchEvent', 'snippet', 'Fire one of this extension\'s events', 'EventDispatcher.dispatchEvent(this, "${1:EventName}"${2})${0};', ['EventDispatcher']],
  ['runOnUiThread', 'snippet', 'Run on the main thread', `form.runOnUiThread(new Runnable() {\n${T}@Override\n${T}public void run() {\n${T}${T}\${0}\n${T}}\n});`],
  ['async', 'snippet', 'Run in the background, then report on the main thread', `AsynchUtil.runAsynchronously(new Runnable() {\n${T}@Override\n${T}public void run() {\n${T}${T}\${1}\n${T}${T}form.runOnUiThread(new Runnable() {\n${T}${T}${T}@Override\n${T}${T}${T}public void run() {\n${T}${T}${T}${T}\${0}\n${T}${T}${T}}\n${T}${T}});\n${T}}\n});`, ['AsynchUtil']],
  ['error', 'snippet', 'Report an error to the app', 'throw new YailRuntimeError("${1:message}", "${2:ErrorType}");${0}', ['YailRuntimeError']],
  ['log', 'snippet', 'Write to logcat', 'Log.d("${1:TAG}", ${2:"message"});${0}', ['Log']],
  ['sout', 'snippet', 'Print a line', 'System.out.println(${1});${0}', []],
];
const KOTLIN_CLASS_SNIPPETS = [
  ['SimpleFunction', 'block', 'A block that does something', `@SimpleFunction(description = "\${1:What this block does.}")\nfun \${2:DoSomething}(\${3:text: String}): \${4:String} {\n${T}\${0:return text}\n}`, ['SimpleFunction']],
  ['SimpleProperty', 'property', 'A getter and setter block pair', `@get:SimpleProperty(description = "\${1:What it is.}")\n@set:SimpleProperty\nvar \${2:Value}: \${3:Int} = \${4:0}\${0}`, ['SimpleProperty']],
  ['SimpleEvent', 'event', 'An event block and how to fire it', `@SimpleEvent(description = "\${1:When it happens.}")\nfun \${2:Done}(\${3:result: String}) {\n${T}EventDispatcher.dispatchEvent(this, "\${2:Done}"\${4:, result})\n}\${0}`, ['SimpleEvent', 'EventDispatcher']],
  ['fun', 'snippet', 'A function', `private fun \${1:name}(\${2}): \${3:Unit} {\n${T}\${0}\n}`],
];
const KOTLIN_STATEMENT_SNIPPETS = [
  ['if', 'snippet', 'if expression', `if (\${1:condition}) {\n${T}\${0}\n}`],
  ['for', 'snippet', 'for loop', `for (\${1:item} in \${2:items}) {\n${T}\${0}\n}`],
  ['when', 'snippet', 'when expression', `when (\${1:value}) {\n${T}\${2:else} -> \${0}\n}`],
  ['try', 'snippet', 'try / catch', `try {\n${T}\${1}\n} catch (e: \${2:Exception}) {\n${T}\${0}\n}`],
  ['dispatchEvent', 'snippet', 'Fire one of this extension\'s events', 'EventDispatcher.dispatchEvent(this, "${1:EventName}"${2})${0}', ['EventDispatcher']],
  ['runOnUiThread', 'snippet', 'Run on the main thread', `form.runOnUiThread {\n${T}\${0}\n}`],
];
const SWIFT_CLASS_SNIPPETS = [
  ['@objc func', 'block', 'A block (the name must match the Java method)', `@objc func \${1:DoSomething}(_ \${2:text}: \${3:String}) -> \${4:String} {\n${T}\${0:return text}\n}`],
  ['@objc var', 'property', 'A property block', `@objc var \${1:Value}: \${2:Int32} {\n${T}get { return \${3:_value} }\n${T}set { \${3:_value} = newValue }\n}\${0}`],
  ['event', 'event', 'An event and how to fire it', `@objc func \${1:Done}(_ \${2:result}: String) {\n${T}EventDispatcher.dispatchEvent(of: self, called: "\${1:Done}", arguments: \${2:result} as NSString)\n}\${0}`],
  ['@objc static let', 'snippet', 'A dropdown option', '@objc static let ${1:Option} = ${2:Name}(${3:"value"})${0}'],
];
const SWIFT_STATEMENT_SNIPPETS = [
  ['if', 'snippet', 'if statement', `if \${1:condition} {\n${T}\${0}\n}`],
  ['guard', 'snippet', 'guard let', `guard let \${1:value} = \${2:optional} else {\n${T}return \${3:0}\n}\${0}`],
  ['for', 'snippet', 'for loop', `for \${1:item} in \${2:items} {\n${T}\${0}\n}`],
  ['dispatchEvent', 'snippet', 'Fire one of this extension\'s events', 'EventDispatcher.dispatchEvent(of: self, called: "${1:EventName}", arguments: ${2:value as NSString})${0}'],
  ['main', 'snippet', 'Run on the main thread', `DispatchQueue.main.async {\n${T}\${0}\n}`],
  ['error', 'snippet', 'Report an error like Android does', `_form?.dispatchErrorOccurredEvent(self, "\${1:Block}", ErrorMessage.ERROR_EXTENSION_ERROR, \${2:"message"})\${0}`],
];

function snippetItems(list, word, extra = {}) {
  return list.map(([label, kind, detail, text, imports]) => ({ label, text, snippet: true, kind, detail, imports: imports || [], ...extra }))
    .filter((it) => matchScore(word, it.label) > 0);
}

// ---------------------------------------------------------------- imports

function importedSet(text) {
  return new Set([...text.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*;?\s*$/gm)].map((m) => (m[2] ? m[1] + '.*' : m[1])));
}

/** The imports an item needs that the file does not have yet. */
function missingImports(names, ctx) {
  const out = [];
  const have = importedSet(ctx.text);
  const pkg = (ctx.clean.match(/^\s*package\s+([\w.]+)/m) || [])[1] || '';
  for (const n of names) {
    if (ctx.lang === 'swift' || JAVA_LANG.has(n)) continue;
    const own = ctx.classes.find((c) => c.name === n);
    const fqn = own?.fqn || D.CLASSES[n]?.fqn || EXTRA_ANNOTATIONS[n]?.fqn;
    if (!fqn || !fqn.includes('.')) continue;
    const owner = fqn.slice(0, fqn.lastIndexOf('.'));
    if (owner === pkg || have.has(fqn) || have.has(owner + '.*')) continue;
    if (D.CLASSES[n]?.fqn?.startsWith('android.os.Build.')) continue;
    out.push(fqn);
  }
  return out;
}

/** Where a new import line goes, and the line itself. */
export function importEdit(text, fqn, lang) {
  const semi = lang === 'kotlin' ? '' : ';';
  const line = `import ${fqn}${semi}`;
  const imports = [...text.matchAll(/^import\s+[\w.*]+;?[ \t]*$/gm)];
  // Keep imports sorted when they already are.
  if (imports.length) {
    const after = imports.find((m) => m[0].replace(/^import\s+/, '') > fqn + semi);
    if (after) return { at: after.index, insert: line + '\n' };
    const last = imports[imports.length - 1];
    return { at: last.index + last[0].length, insert: '\n' + line };
  }
  const pkg = text.match(/^package\s+[\w.]+;?[ \t]*$/m);
  if (pkg) return { at: pkg.index + pkg[0].length, insert: '\n\n' + line };
  return { at: 0, insert: line + '\n\n' };
}

// ---------------------------------------------------------------- the entry point

function wordAt(text, offset, re = /[\w$]/) {
  let a = offset;
  while (a > 0 && re.test(text[a - 1])) a--;
  let b = offset;
  while (b < text.length && re.test(text[b])) b++;
  return { from: a, to: b, word: text.slice(a, offset) };
}

function finish(items, word, from, to, ctx, limit = 80) {
  const seen = new Set();
  const scored = [];
  for (const it of items) {
    const key = it.kind + ':' + it.label + ':' + (it.detail || '');
    if (seen.has(key)) continue;
    seen.add(key);
    const s = matchScore(word, it.label);
    if (s <= 0) continue;
    if (word && it.label === word && !it.snippet) continue;
    scored.push({ ...it, score: s + (it.boost || 0) });
  }
  scored.sort((a, b) => b.score - a.score || (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || a.label.localeCompare(b.label));
  const list = scored.slice(0, limit).map((it) => {
    const out = { label: it.label, text: it.text ?? it.label, kind: it.kind, detail: it.detail || '' };
    if (it.snippet) out.snippet = true;
    if (it.doc) out.doc = it.doc;
    const imps = ctx ? missingImports(it.imports || [], ctx) : [];
    if (imps.length) out.imports = imps;
    return out;
  });
  return list.length ? { from, to, items: list } : null;
}

const KIND_ORDER = { variable: 0, field: 1, property: 2, block: 2, event: 2, method: 3, constant: 3, constructor: 4, class: 5, interface: 5, enum: 5, annotation: 5, snippet: 6, keyword: 7, value: 1, key: 1, tag: 1, attribute: 1, file: 2 };

/**
 * Suggestions at `offset`. `explicit` is true when the user asked (Ctrl-Space);
 * typing only asks after a dot, an @, a < or two letters.
 */
export function complete({ path, text, offset, files = {}, explicit = false }) {
  if (path.endsWith('.yml') || path.endsWith('.yaml')) return completeYaml({ path, text, offset, files, explicit });
  if (path.endsWith('AndroidManifest.xml')) return completeManifest({ path, text, offset, files, explicit });
  if (path.endsWith('Info.plist')) return completePlist({ text, offset, explicit });
  const lang = sourceLang(path);
  if (!lang) return null;
  const all = { ...files, [path]: text };
  const ctx = { path, text, lang, clean: blankOut(text, lang), classes: projectClasses(all) };
  const state = cursorState(text, offset, lang);
  if (state.comment) return null;
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const lineBefore = text.slice(lineStart, offset);
  if (state.string) return completeInString({ ctx, offset, state, explicit });
  const { from, to, word } = wordAt(text, offset);

  // import / package lines
  let m = lineBefore.match(/^\s*import\s+(?:static\s+)?([\w.]*)$/);
  if (m) return completeImport(ctx, m[1], offset, text);
  m = lineBefore.match(/^\s*package\s+([\w.]*)$/);
  if (m) {
    const want = path.startsWith('src/') ? path.slice(4, path.lastIndexOf('/')).replace(/\//g, '.') : '';
    const pf = offset - m[1].length;
    return want ? finish([{ label: want, text: want + (lang === 'java' ? ';' : ''), kind: 'value', detail: 'This file\'s folder' }], m[1], pf, offset + (text.slice(offset).match(/^[\w.;]*/)[0].length), null) : null;
  }

  // annotations
  if (text[from - 1] === '@' && lang !== 'swift') return completeAnnotation(ctx, word, from, to, offset);
  const annot = openAnnotation(ctx.clean, offset);
  if (annot) {
    const r = completeAnnotationArgs(ctx, annot, word, from, to, lineBefore);
    if (r) return r;
  }

  // member access
  const dot = from - 1;
  if (text[dot] === '.' && !/\d/.test(text[dot - 1] || '')) return completeMember(ctx, dot, word, from, to, offset);

  // new Foo / Foo(
  if (/\bnew\s+[\w$]*$/.test(lineBefore) && lang === 'java') return completeNew(ctx, word, from, to);

  if (!explicit && word.length < 2) return null;
  return completeIdentifier(ctx, word, from, to, offset, lineBefore);
}

function completeImport(ctx, typed, offset, text) {
  const from = offset - typed.length;
  const to = offset + (text.slice(offset).match(/^[\w.]*/)[0].length);
  const items = [];
  const semi = ctx.lang === 'java' ? ';' : '';
  const ends = text.slice(to).startsWith(';') ? '' : semi;
  const pool = [
    ...Object.entries(D.CLASSES).filter(([, c]) => !c.lang && !c.hidden).map(([n, c]) => ({ n, fqn: c.fqn, kind: c.kind })),
    ...Object.entries(EXTRA_ANNOTATIONS).map(([n, c]) => ({ n, fqn: c.fqn, kind: 'annotation' })),
    ...ctx.classes.filter((c) => c.pkg && c.path !== ctx.path).map((c) => ({ n: c.name, fqn: c.fqn, kind: c.kind })),
  ];
  const lastDot = typed.lastIndexOf('.');
  for (const p of pool) {
    let score = 0;
    if (p.fqn.startsWith(typed)) score = 100;
    else if (lastDot < 0) score = matchScore(typed, p.n);
    if (score > 0) items.push({ label: p.fqn, text: p.fqn + ends, kind: p.kind === 'annotation' ? 'annotation' : 'class', detail: p.n, boost: score - matchScore(typed, p.fqn) });
  }
  // Rank by the full typed text against the fqn, falling back to the simple name.
  const res = items.map((it) => ({ ...it, label: it.label }));
  const scored = res.map((it) => ({ it, s: it.label.startsWith(typed) ? 200 - it.label.length * 0.1 : matchScore(typed.slice(lastDot + 1), it.detail) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 60);
  if (!scored.length) return null;
  return { from, to, items: scored.map(({ it }) => ({ label: it.label, text: it.text, kind: it.kind, detail: it.detail })) };
}

function completeAnnotation(ctx, word, from, to, offset) {
  const cls = enclosingClass(ctx, offset);
  const items = [];
  for (const [n, c] of Object.entries(D.CLASSES)) {
    if (c.kind !== 'annotation') continue;
    const attrs = c.attrs || [];
    const needsArgs = n === 'DesignerProperty' || n === 'Extension' || n === 'SimpleFunction' || n === 'SimpleEvent' || n === 'SimpleProperty';
    let text = n;
    if (n === 'DesignerProperty') text = 'DesignerProperty(editorType = PropertyTypeConstants.PROPERTY_TYPE_${1:STRING}, defaultValue = "${2}")${0}';
    else if (needsArgs && attrs.includes('description')) text = `${n}(description = "\${1}")\${0}`;
    items.push({ label: n, text, snippet: text !== n, kind: 'annotation', detail: c.fqn, imports: n === 'DesignerProperty' ? [n, 'PropertyTypeConstants'] : [n], boost: cls ? 5 : 0 });
  }
  for (const [n, c] of Object.entries(EXTRA_ANNOTATIONS)) items.push({ label: n, text: n + c.snippet + (c.snippet ? '${0}' : ''), snippet: !!c.snippet, kind: 'annotation', detail: c.fqn, imports: [n] });
  for (const [n, fqn, args] of STANDARD_ANNOTATIONS) items.push({ label: n, text: n + args + (args ? '${0}' : ''), snippet: !!args, kind: 'annotation', detail: fqn });
  if (ctx.lang === 'kotlin') {
    items.push({ label: 'get:SimpleProperty', text: 'get:SimpleProperty', kind: 'annotation', detail: 'Kotlin property getter block', imports: ['SimpleProperty'] });
    items.push({ label: 'set:SimpleProperty', text: 'set:SimpleProperty', kind: 'annotation', detail: 'Kotlin property setter block', imports: ['SimpleProperty'] });
  }
  for (const c of ctx.classes) if (c.kind === 'interface' && c.path === undefined) items.push({ label: c.name, kind: 'annotation' });
  return finish(items, word, from, to, ctx);
}

/** The annotation whose argument list holds the cursor, if any. */
function openAnnotation(clean, offset) {
  let depth = 0;
  for (let i = offset - 1; i >= 0 && offset - i < 2000; i--) {
    const c = clean[i];
    if (c === ')') depth++;
    else if (c === '(') {
      if (depth === 0) {
        const m = clean.slice(Math.max(0, i - 60), i).match(/@(?:get:|set:)?(\w+)\s*$/);
        return m ? { name: m[1], open: i } : null;
      }
      depth--;
    } else if ((c === ';' || c === '{' || c === '}') && depth === 0) return null;
  }
  return null;
}

function completeAnnotationArgs(ctx, annot, word, from, to, lineBefore) {
  const before = ctx.clean.slice(annot.open + 1, from);
  // A value: editorType = ..., category = ...
  const val = before.match(/(\w+)\s*=\s*([\w.]*)$/);
  if (val) {
    const key = val[1];
    if (key === 'editorType') {
      const items = D.CLASSES.PropertyTypeConstants.members.map(parseMember).map((m) => ({ label: `PropertyTypeConstants.${m.name}`, text: `PropertyTypeConstants.${m.name}`, kind: 'constant', detail: 'Designer editor', imports: ['PropertyTypeConstants'] }));
      const typed = val[2];
      return finish(items.map((it) => ({ ...it, label: it.label })), typed, from - (typed.length - word.length), to, ctx);
    }
    if (key === 'category') {
      const typed = val[2];
      const items = D.CLASSES.PropertyCategory.members.map(parseMember).map((m) => ({ label: `PropertyCategory.${m.name}`, text: `PropertyCategory.${m.name}`, kind: 'constant', detail: 'Property category', imports: ['PropertyCategory'] }));
      return finish(items, typed, from - (typed.length - word.length), to, ctx);
    }
    if (key === 'userVisible' || key === 'alwaysSend') return finish(['true', 'false'].map((v) => ({ label: v, kind: 'value' })), word, from, to, ctx);
    return null;
  }
  // An attribute name right after ( or ,
  if (/(?:^|,)\s*\w*$/.test(before)) {
    const attrs = D.CLASSES[annot.name]?.attrs || [];
    const used = new Set([...before.matchAll(/(\w+)\s*=/g)].map((x) => x[1]));
    const items = attrs.filter((a) => !used.has(a)).map((a) => ({
      label: a,
      text: a === 'description' || a === 'defaultValue' || a === 'icon' || a === 'editorArgs' ? `${a} = "\${1}"\${0}` : `${a} = \${0}`,
      snippet: true, kind: 'attribute', detail: `@${annot.name}`,
    }));
    return finish(items, word, from, to, ctx);
  }
  return null;
}

function completeInString({ ctx, offset, state }) {
  const before = ctx.text.slice(Math.max(0, state.start - 80), state.start);
  const { from, to, word } = wordAt(ctx.text, offset);
  // EventDispatcher.dispatchEvent(this, "|  -> this class's events
  if (/dispatchEvent\s*\(\s*(?:this|of:\s*self)\s*,\s*(?:called:\s*)?$/.test(before)) {
    const cls = enclosingClass(ctx, offset);
    const names = new Set(cls?.events || []);
    // Swift: the Java/Kotlin class with the same name has the events.
    if (ctx.lang === 'swift' && cls) for (const c of ctx.classes) if (c.name === cls.name) c.events.forEach((e) => names.add(e));
    return finish([...names].map((e) => ({ label: e, kind: 'event', detail: 'Event of ' + (cls?.name || 'this extension') })), word, from, to, null);
  }
  return null;
}

function completeMember(ctx, dot, word, from, to, offset) {
  const segs = chainBefore(ctx.clean, ctx.text[dot - 1] === '?' || ctx.text[dot - 1] === '!' ? dot - 1 : dot);
  if (!segs) return null;
  // A package path in code: com.google. -> nothing to say.
  const r = resolveChain(segs, ctx, offset);
  if (!r) return null;
  const members = membersOf(r.type, ctx).filter((m) => (r.isStatic ? m.static || /^[A-Z_]+$/.test(m.name) : !m.static || ctx.lang === 'kotlin'));
  const items = members.map((m) => memberItem(m, ctx.lang, r.type));
  // Swift and Kotlin read properties without parentheses.
  if (r.isStatic && ctx.lang === 'java') items.push({ label: 'class', text: 'class', kind: 'keyword', detail: 'Class literal' });
  if (r.isStatic) {
    // Nested classes such as Build.VERSION
    for (const [n, c] of Object.entries(D.CLASSES)) if (c.fqn.endsWith(`.${r.type}.${n}`)) items.push({ label: n, kind: 'class', detail: c.fqn });
  }
  return finish(items, word, from, to, ctx, 120);
}

function completeNew(ctx, word, from, to) {
  const items = [];
  for (const [n, c] of Object.entries(D.CLASSES)) {
    if (c.ctor === undefined || c.hidden) continue;
    const params = splitParams(c.ctor);
    items.push({ label: n, text: `${n}(${argSnippet(params, 'java')})\${0}`, snippet: true, kind: 'constructor', detail: `${n}(${c.ctor})`, imports: [n] });
  }
  for (const c of ctx.classes) {
    if (c.kind !== 'class' || c.lang !== 'java') continue;
    const params = c.ctor ? splitParams(c.ctor) : [];
    items.push({ label: c.name, text: `${c.name}(${argSnippet(params, 'java')})\${0}`, snippet: true, kind: 'constructor', detail: `${c.name}(${c.ctor || ''})`, imports: [c.name], boost: 10 });
  }
  items.push({ label: 'Runnable', text: `Runnable() {\n${T}@Override\n${T}public void run() {\n${T}${T}\${0}\n${T}}\n}`, snippet: true, kind: 'constructor', detail: 'Anonymous Runnable' });
  items.push({ label: 'StringBuilder', text: 'StringBuilder(${1})${0}', snippet: true, kind: 'constructor', detail: 'StringBuilder()' });
  return finish(items, word, from, to, ctx);
}

/** Brace depth at offset, counting only code. */
function depthAt(clean, offset) {
  let d = 0;
  for (let i = 0; i < offset; i++) {
    if (clean[i] === '{') d++;
    else if (clean[i] === '}') d--;
  }
  return d;
}

function completeIdentifier(ctx, word, from, to, offset, lineBefore) {
  const depth = depthAt(ctx.clean, offset);
  const cls = enclosingClass(ctx, offset);
  const items = [];
  const kw = ctx.lang === 'java' ? D.JAVA_KEYWORDS : ctx.lang === 'kotlin' ? D.KOTLIN_KEYWORDS : D.SWIFT_KEYWORDS;
  const inClassBody = cls && depth === depthAt(ctx.clean, cls.start) + 1;
  const statement = depth >= 2 && !inClassBody;
  const atLineStart = /^\s*[\w$]*$/.test(lineBefore);

  if (depth === 0) {
    const tops = ctx.lang === 'swift' ? ['import', 'class', 'extension', 'enum', 'struct'] : ['package', 'import', 'public', 'class', 'interface', 'enum', 'final', 'abstract'];
    for (const k of tops) items.push({ label: k, kind: 'keyword' });
    if (ctx.lang === 'java') items.push({ label: 'public class', text: `public class \${1:${(ctx.path.match(/(\w+)\.java$/) || [])[1] || 'Name'}} {\n${T}\${0}\n}`, snippet: true, kind: 'snippet', detail: 'A class named like the file' });
    return finish(items, word, from, to, ctx);
  }

  // Snippets that fit where the cursor is.
  if (inClassBody && atLineStart) {
    if (ctx.lang === 'java') items.push(...snippetItems(JAVA_CLASS_SNIPPETS(cls), word, { boost: 8 }));
    if (ctx.lang === 'kotlin') items.push(...snippetItems(KOTLIN_CLASS_SNIPPETS, word, { boost: 8 }));
    if (ctx.lang === 'swift') items.push(...snippetItems(SWIFT_CLASS_SNIPPETS, word, { boost: 8 }));
    // Listener methods the class promised to implement.
    for (const s of cls.supers) {
      const c = D.CLASSES[s];
      for (const o of c?.overrides || []) {
        const name = o.slice(0, o.indexOf('('));
        if (cls.members.some((x) => x.name === name)) continue;
        const params = splitParams(o.slice(o.indexOf('(') + 1, o.lastIndexOf(')')));
        const text = ctx.lang === 'kotlin'
          ? `override fun ${name}(${params.map((p) => { const w = p.split(/\s+/); return `${w[1]}: ${w[0]}`; }).join(', ')}) {\n${T}\${0}\n}`
          : `@Override\npublic void ${o} {\n${T}\${0}\n}`;
        items.push({ label: name, text, snippet: true, kind: 'method', detail: `Implement ${s}`, boost: 20 });
      }
    }
    for (const k of ['public', 'private', 'protected', 'static', 'final']) if (ctx.lang === 'java') items.push({ label: k, kind: 'keyword' });
  }
  if (statement) {
    if (ctx.lang === 'java') items.push(...snippetItems(JAVA_STATEMENT_SNIPPETS, word));
    if (ctx.lang === 'kotlin') items.push(...snippetItems(KOTLIN_STATEMENT_SNIPPETS, word));
    if (ctx.lang === 'swift') items.push(...snippetItems(SWIFT_STATEMENT_SNIPPETS, word));
    for (const [name, type] of variablesBefore(ctx, offset)) items.push({ label: name, kind: 'variable', detail: type, boost: 12 });
  }
  if (cls) {
    for (const m of membersOf(cls.name, ctx)) {
      if (m.name === cls.name) continue;
      const it = memberItem(m, ctx.lang, cls.name);
      items.push({ ...it, boost: statement ? 6 : 0 });
    }
  }
  // Types
  if (ctx.lang === 'swift') {
    for (const tname of D.SWIFT_TYPES) items.push({ label: tname, kind: 'class', detail: 'Swift' });
    for (const c of ctx.classes.filter((c) => c.lang === 'swift')) items.push({ label: c.name, kind: 'class', detail: c.path });
    items.push({ label: 'EventDispatcher', kind: 'class', detail: 'AIComponentKit' }, { label: 'ErrorMessage', kind: 'class', detail: 'AIComponentKit' });
  } else {
    for (const [n, c] of Object.entries(D.CLASSES)) {
      if (c.hidden || c.kind === 'annotation') continue;
      items.push({ label: n, kind: c.kind === 'interface' ? 'interface' : c.kind === 'enum' ? 'enum' : 'class', detail: c.fqn, imports: [n] });
    }
    for (const c of ctx.classes.filter((c) => c.lang !== 'swift')) items.push({ label: c.name, kind: c.kind === 'enum' ? 'enum' : 'class', detail: c.fqn, imports: [c.name], boost: 4 });
    for (const p of ctx.lang === 'java' ? D.JAVA_PRIMITIVES : D.KOTLIN_TYPES) items.push({ label: p, kind: 'keyword' });
    if (ctx.lang === 'java') items.push({ label: 'String', kind: 'class', detail: 'java.lang.String' }, { label: 'StringBuilder', kind: 'class', detail: 'java.lang.StringBuilder' });
  }
  for (const k of kw) items.push({ label: k, kind: 'keyword' });
  return finish(items, word, from, to, ctx);
}

// ---------------------------------------------------------------- capforge.yml

function completeYaml({ text, offset, files, explicit }) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const lineBefore = text.slice(lineStart, offset);
  const lineEnd = text.indexOf('\n', offset) < 0 ? text.length : text.indexOf('\n', offset);
  if (/#/.test(lineBefore.replace(/'[^']*'|"[^"]*"/g, ''))) return null;
  // Top-level key
  let m = lineBefore.match(/^([\w]*)$/);
  if (m) {
    if (!explicit && !m[1]) return null;
    const present = new Set([...text.matchAll(/^(\w+)\s*:/gm)].map((x) => x[1]));
    const items = D.YAML_KEYS.filter(([k]) => !present.has(k) || k === m[1]).map(([k, snip, doc]) => ({ label: k, text: snip + '${0}', snippet: true, kind: 'key', detail: doc }));
    return finish(items, m[1], lineStart, lineEnd, null);
  }
  const section = yamlSection(text, lineStart);
  // A value of a top-level key
  m = lineBefore.match(/^(\w+)\s*:\s*(\S*)$/);
  if (m) {
    const vals = { min_sdk: ['21', '23', '24', '26', '28'], license: Object.keys(files).filter((f) => /^LICENSE/i.test(f)) };
    const list = (vals[m[1]] || []).map((v) => ({ label: v, kind: 'value' }));
    return list.length ? finish(list, m[2], offset - m[2].length, lineEnd, null) : null;
  }
  // A list item under a section
  m = lineBefore.match(/^\s*-\s*(\S*)$/);
  if (m) {
    const typed = m[1].replace(/^['"]/, '');
    const from = offset - typed.length;
    let items = [];
    if (section === 'repositories') items = D.REPOSITORIES.map((r) => ({ label: r, kind: 'value', detail: 'Maven repository' }));
    if (section === 'dependencies') {
      items = D.POPULAR_DEPENDENCIES.map((d) => ({ label: d, kind: 'value', detail: 'Maven' }));
      for (const f of Object.keys(files)) if (/^deps\/.+\.(jar|aar)$/.test(f)) items.push({ label: f.slice(5), kind: 'file', detail: 'In deps/', boost: 20 });
    }
    if (section === 'assets') for (const f of Object.keys(files)) if (f.startsWith('assets/')) items.push({ label: f.slice(7), kind: 'file', detail: 'In assets/' });
    if (section === 'original_names') for (const c of projectClasses(files)) if (c.pkg) items.push({ label: c.pkg, kind: 'value' });
    return items.length ? finish(items, typed, from, lineEnd, null) : null;
  }
  // libraries:  group:artifact: scope
  if (section === 'libraries') {
    m = lineBefore.match(/^\s+([\w.\-]+:[\w.\-]+)\s*:\s*(\w*)$/);
    if (m) return finish(D.LIBRARY_SCOPES.map(([s, doc]) => ({ label: s, kind: 'value', detail: doc })), m[2], offset - m[2].length, lineEnd, null);
    m = lineBefore.match(/^\s+([\w.\-:]*)$/);
    if (m) {
      const deps = yamlList(text, 'dependencies').map((d) => d.split(':').slice(0, 2).join(':')).filter((d) => d.includes(':'));
      const items = deps.map((d) => ({ label: d, text: d + ': ${1:private}${0}', snippet: true, kind: 'value', detail: 'From dependencies' }));
      return items.length ? finish(items, m[1], offset - m[1].length, lineEnd, null) : null;
    }
  }
  if (section === 'kotlin') {
    m = lineBefore.match(/^\s+(\w*)$/);
    if (m) return finish([{ label: 'compiler_version', text: "compiler_version: '${1:2.4.20}'${0}", snippet: true, kind: 'key', detail: 'Kotlin compiler version' }], m[1], offset - m[1].length, lineEnd, null);
  }
  return null;
}

function yamlSection(text, lineStart) {
  const before = text.slice(0, lineStart).split('\n');
  for (let i = before.length - 1; i >= 0; i--) {
    const m = before[i].match(/^(\w+)\s*:/);
    if (m) return m[1];
  }
  return null;
}

function yamlList(text, key) {
  const m = text.match(new RegExp(`^${key}\\s*:\\s*\\n((?:[ \\t]*-.*\\n?)*)`, 'm'));
  if (!m) return [];
  return [...m[1].matchAll(/-\s*['"]?([^'"\n#]+)/g)].map((x) => x[1].trim());
}

// ---------------------------------------------------------------- AndroidManifest.xml

function completeManifest({ text, offset, files, explicit }) {
  const lt = text.lastIndexOf('<', offset - 1);
  const gt = text.lastIndexOf('>', offset - 1);
  if (text.lastIndexOf('<!--', offset) > text.lastIndexOf('-->', offset)) return null;
  const lineEnd = offset + (text.slice(offset).match(/^[\w.:\-]*/)[0].length);
  if (lt > gt) {
    const inside = text.slice(lt + 1, offset);
    // <tag
    let m = inside.match(/^([\w\-]*)$/);
    if (m) {
      const parent = openTagAt(text, lt);
      const tags = D.MANIFEST_TAGS[parent] || (parent ? [] : ['manifest']);
      const items = tags.map((tg) => ({ label: tg, text: tg, kind: 'tag', detail: parent ? `In <${parent}>` : '' }));
      return finish(items, m[1], offset - m[1].length, lineEnd, null);
    }
    const tag = (inside.match(/^([\w\-]+)/) || [])[1];
    // attribute value
    m = inside.match(/([\w:]+)\s*=\s*"([^"]*)$/);
    if (m) {
      const typed = m[2];
      const values = manifestValues(tag, m[1], files);
      return values.length ? finish(values, typed, offset - typed.length, offset + (text.slice(offset).match(/^[^"\s>]*/)[0].length), null) : null;
    }
    // attribute name
    m = inside.match(/\s([\w:]*)$/);
    if (m && tag) {
      const used = new Set([...inside.matchAll(/([\w:]+)\s*=/g)].map((x) => x[1]));
      const items = (D.MANIFEST_ATTRS[tag] || []).filter((a) => !used.has(a)).map((a) => ({ label: a, text: `${a}="\${1}"\${0}`, snippet: true, kind: 'attribute', detail: `<${tag}>` }));
      return finish(items, m[1], offset - m[1].length, lineEnd, null);
    }
    return null;
  }
  if (!explicit) return null;
  return null;
}

/** The innermost element still open before `at`. */
function openTagAt(text, at) {
  const stack = [];
  const re = /<(\/?)([\w\-]+)[^>]*?(\/?)>/g;
  let m;
  const head = text.slice(0, at).replace(/<!--[\s\S]*?-->/g, (s) => ' '.repeat(s.length));
  while ((m = re.exec(head))) {
    if (m[1]) {
      const i = stack.lastIndexOf(m[2]);
      if (i >= 0) stack.length = i;
    } else if (!m[3] && !m[0].startsWith('<?')) stack.push(m[2]);
  }
  return stack[stack.length - 1] || null;
}

function manifestValues(tag, attr, files) {
  const v = (list, detail) => list.map((x) => ({ label: x, kind: 'value', detail }));
  if (attr === 'android:name') {
    if (tag === 'uses-permission' || tag === 'permission') return v(D.PERMISSIONS, 'Permission');
    if (tag === 'action') return v(D.INTENT_ACTIONS, 'Intent action');
    if (tag === 'category') return v(D.INTENT_CATEGORIES, 'Intent category');
    if (tag === 'uses-feature') return v(D.FEATURES, 'Hardware feature');
    if (['activity', 'service', 'receiver', 'provider', 'activity-alias'].includes(tag)) {
      return projectClasses(files).filter((c) => c.pkg && c.kind === 'class').map((c) => ({ label: c.fqn, kind: 'class', detail: c.path }));
    }
  }
  if (attr === 'android:exported' || attr === 'android:required' || attr === 'android:enabled' || attr === 'android:usesCleartextTraffic' || attr === 'android:grantUriPermissions') return v(['true', 'false'], '');
  if (attr === 'android:screenOrientation') return v(['portrait', 'landscape', 'sensor', 'unspecified'], '');
  if (attr === 'android:foregroundServiceType') return v(['dataSync', 'location', 'mediaPlayback', 'camera', 'microphone', 'connectedDevice'], '');
  return [];
}

// ---------------------------------------------------------------- ios/Info.plist

export const PLIST_USAGE_KEYS = [
  ['NSCameraUsageDescription', 'Camera'],
  ['NSMicrophoneUsageDescription', 'Microphone'],
  ['NSPhotoLibraryUsageDescription', 'Reading photos'],
  ['NSPhotoLibraryAddUsageDescription', 'Saving photos'],
  ['NSLocationWhenInUseUsageDescription', 'Location while the app is open'],
  ['NSLocationAlwaysAndWhenInUseUsageDescription', 'Location in the background'],
  ['NSContactsUsageDescription', 'Contacts'],
  ['NSCalendarsUsageDescription', 'Calendars'],
  ['NSRemindersUsageDescription', 'Reminders'],
  ['NSBluetoothAlwaysUsageDescription', 'Bluetooth'],
  ['NSMotionUsageDescription', 'Motion sensors'],
  ['NSSpeechRecognitionUsageDescription', 'Speech recognition'],
  ['NSFaceIDUsageDescription', 'Face ID'],
  ['NSHealthShareUsageDescription', 'Reading Health data'],
  ['NSLocalNetworkUsageDescription', 'Local network'],
  ['NSUserTrackingUsageDescription', 'Tracking'],
  ['NFCReaderUsageDescription', 'NFC'],
  ['LSApplicationQueriesSchemes', 'URL schemes the app may open'],
  ['UIBackgroundModes', 'Background work'],
];

function completePlist({ text, offset }) {
  const before = text.slice(0, offset);
  const m = before.match(/<key>([\w]*)$/);
  if (!m) return null;
  const present = new Set([...text.matchAll(/<key>(\w+)<\/key>/g)].map((x) => x[1]));
  const end = offset + (text.slice(offset).match(/^\w*(<\/key>)?/)[0].length);
  const items = PLIST_USAGE_KEYS.filter(([k]) => !present.has(k)).map(([k, doc]) => ({
    label: k,
    text: k.endsWith('Description') ? `${k}</key>\n<string>\${1:Why the app needs this}</string>\${0}` : k === 'UIBackgroundModes' || k === 'LSApplicationQueriesSchemes' ? `${k}</key>\n<array>\n${T}<string>\${1}</string>\n</array>\${0}` : `${k}</key>`,
    snippet: true, kind: 'key', detail: doc,
  }));
  return finish(items, m[1], offset - m[1].length, end, null);
}

// ---------------------------------------------------------------- snippets as text

/**
 * Expands snippet text: returns the plain text and the placeholder ranges, in
 * tab order, each with its mirrors. Offsets are relative to the start.
 */
export function expandSnippet(src, indent = '') {
  let out = '';
  const stops = new Map(); // n -> [{from,to}]
  let i = 0;
  while (i < src.length) {
    if (src[i] === '\\' && src[i + 1] === '$') { out += '$'; i += 2; continue; }
    if (src[i] === '$' && src[i + 1] === '{') {
      const close = matchBrace(src, i + 1);
      const inner = src.slice(i + 2, close);
      const colon = inner.indexOf(':');
      const n = Number(colon < 0 ? inner : inner.slice(0, colon));
      let def = colon < 0 ? '' : inner.slice(colon + 1);
      // A mirror without its own default copies the first one.
      if (!def && stops.has(n)) def = stops.get(n)[0].text;
      const nested = expandSnippet(def, indent);
      const from = out.length;
      out += nested.text;
      const r = { from, to: out.length, text: nested.text };
      if (!stops.has(n)) stops.set(n, []);
      stops.get(n).push(r);
      i = close + 1;
      continue;
    }
    if (src[i] === '\n') { out += '\n' + indent; i++; continue; }
    out += src[i];
    i++;
  }
  // Mirrors take the first one's default.
  const order = [...stops.keys()].filter((n) => n !== 0).sort((a, b) => a - b);
  if (stops.has(0)) order.push(0);
  return { text: out, stops: order.map((n) => ({ n, ranges: stops.get(n).map(({ from, to }) => ({ from, to })) })) };
}

function matchBrace(s, open) {
  let d = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') d++;
    else if (s[i] === '}' && --d === 0) return i;
  }
  return s.length;
}
