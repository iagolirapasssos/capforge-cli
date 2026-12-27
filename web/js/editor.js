// CapForge web editor: the whole UI. Projects live in this browser (IndexedDB);
// builds run in GitHub Actions in the user's own account (see github.js).
import * as R from './refactor.js';
import * as Store from './store.js';
import { t, lang, setLang, applyI18n } from './i18n.js';
import { newProjectFiles, packageFor, pascalCase, swiftSource, javaSource, kotlinSource } from './templates.js';
import { CLI_VERSION } from './templates-data.js';
import { exampleList, exampleFiles } from './examples.js';
import { Builder, GitHubError, NetworkError, TOKEN_URL } from './github.js';
import * as B from './build-log.js';
import * as L from './libraries.js';
import { setupCompletion } from './completion-ui.js';
import { buildPrompt, parseAiReply } from './ai.js';

export const DONATE_URL = 'https://buy.stripe.com/14A8wO2Efb9teHd2JK04802';
export const STUDIO_URL = 'https://iagolirapasssos.github.io/capforge-studio/';
const SETTINGS_KEY = 'capforge.web.settings';
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

// ---------------------------------------------------------------- state

const S = {
  settings: loadSettings(),
  project: null,
  open: [], // open tab paths
  active: null,
  docs: new Map(), // path -> CodeMirror.Doc
  expanded: new Set(['src', 'assets', 'ios']),
  selected: null, // selected tree path
  knownPkg: null, // manifest package before the latest edit
  noSync: new Map(), // path -> signature that must not trigger a refactor
  applying: false,
  building: null,
  problems: [],
  buildResult: null, // what the last build said: { time, url, log, items }
  user: null,
};

function loadSettings() {
  const s = readSettings();
  // The optimize setting moved into the build options.
  if (!s.buildOpts) s.buildOpts = { optimize: !!s.optimize };
  delete s.optimize;
  return s;
}

function readSettings() {
  try {
    return { repo: 'capforge-builds', cliVersion: CLI_VERSION, optimize: false, panel: true, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch (e) {
    return { repo: 'capforge-builds', cliVersion: CLI_VERSION, optimize: false, panel: true };
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(S.settings));
}

// ---------------------------------------------------------------- helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const icon = (name, cls = '') => h('span', { class: 'ms ' + cls, text: name, 'aria-hidden': 'true' });

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function debounce(fn, ms) {
  let id;
  const d = (...a) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...a), ms);
  };
  d.cancel = () => clearTimeout(id);
  d.flush = (...a) => {
    clearTimeout(id);
    fn(...a);
  };
  return d;
}

function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function fmtTime(ts) {
  return new Date(ts).toLocaleString(lang() === 'pt' ? 'pt-BR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' });
}

function byteLength(v) {
  return typeof v === 'string' ? new TextEncoder().encode(v).length : v.length;
}

function download(name, data, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime || Store.mimeOf(name) });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function toast(text, { kind = '', icon: ic, action, timeout = 5000 } = {}) {
  const el = h('div', { class: 'toast ' + kind, role: 'status' },
    icon(ic || (kind === 'ok' ? 'check_circle' : kind === 'err' ? 'error' : 'info')),
    h('span', { text }));
  if (action) {
    el.append(h('button', {
      class: 'btn', text: action.label, onclick: () => {
        action.run();
        el.remove();
      },
    }));
  }
  $('#toasts').append(el);
  setTimeout(() => el.remove(), timeout);
  return el;
}

// ---------------------------------------------------------------- modals

function modal({ title, icon: ic, body, foot, wide, onClose }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' }, ic ? icon(ic, 'big') : null, h('h2', { text: title }),
      h('button', { class: 'icon-btn', title: t('close'), onclick: close }, icon('close'))),
    h('div', { class: 'modal-body' }, body),
    foot ? h('div', { class: 'modal-foot' }, foot) : null);
  back.append(box);
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) close();
  });
  document.addEventListener('keydown', onKey);
  $('#modalRoot').append(back);
  const first = box.querySelector('input:not([type=hidden]), select, textarea');
  if (first) setTimeout(() => first.focus(), 30);
  return { close, box };
}

function confirmBox(text, { title = t('confirm'), ok = t('ok'), danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const m = modal({
      title, icon: danger ? 'warning' : 'help',
      body: h('p', { text }),
      foot: [
        h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }),
        h('button', {
          class: 'btn ' + (danger ? 'danger solid' : 'primary'), text: ok, onclick: () => {
            answered = true;
            m.close();
            resolve(true);
          },
        }),
      ],
      onClose: () => {
        if (!answered) resolve(false);
      },
    });
  });
}

function promptBox({ title, label, value = '', hint = '', validate = () => null, ok = t('ok'), select }) {
  return new Promise((resolve) => {
    let done = false;
    const input = h('input', { class: 'input mono', value, spellcheck: 'false', autocomplete: 'off' });
    const err = h('div', { class: 'hint' });
    const submit = () => {
      const v = input.value.trim();
      const problem = validate(v);
      if (problem) {
        err.textContent = problem;
        err.style.color = 'var(--err)';
        input.classList.add('invalid');
        return;
      }
      done = true;
      m.close();
      resolve(v);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
    });
    input.addEventListener('input', () => {
      input.classList.remove('invalid');
      err.textContent = hint;
      err.style.color = '';
    });
    err.textContent = hint;
    const m = modal({
      title,
      body: h('div', { class: 'field' }, h('label', { text: label }), input, err),
      foot: [h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }),
        h('button', { class: 'btn primary', text: ok, onclick: submit })],
      onClose: () => {
        if (!done) resolve(null);
      },
    });
    setTimeout(() => {
      input.focus();
      if (select) input.setSelectionRange(select[0], select[1]);
      else input.select();
    }, 40);
  });
}

function closeMenu() {
  $('#menuRoot').innerHTML = '';
}

function menu(x, y, items) {
  closeMenu();
  const m = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (it === '-') {
      m.append(h('hr'));
      continue;
    }
    m.append(h('button', {
      class: it.danger ? 'danger' : '', role: 'menuitem', onclick: () => {
        closeMenu();
        it.run();
      },
    }, icon(it.icon), h('span', { text: it.label })));
  }
  $('#menuRoot').append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
}

document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.menu')) closeMenu();
});

// ---------------------------------------------------------------- files

function isText(path) {
  return typeof S.project.files[path] === 'string';
}

function allDirs() {
  const set = new Set(S.project.dirs || []);
  for (const p of Object.keys(S.project.files)) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
  }
  return set;
}

function pathExists(path) {
  return S.project.files[path] !== undefined || allDirs().has(path);
}

function fileKind(path) {
  const name = R.baseName(path).toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop() : '';
  if (ext === 'java') return ['coffee', 'java'];
  if (ext === 'kt' || ext === 'kts') return ['code', 'kotlin'];
  if (ext === 'swift') return ['phone_iphone', 'swift'];
  if (ext === 'xml') return ['data_object', 'xml'];
  if (ext === 'yml' || ext === 'yaml') return ['tune', 'yml'];
  if (ext === 'md') return ['description', 'md'];
  if (Store.isImage(path)) return ['image', 'img'];
  if (ext === 'jar' || ext === 'aar' || ext === 'aix') return ['deployed_code', 'lib'];
  if (ext === 'pro') return ['shield', ''];
  if (ext === 'json') return ['data_object', ''];
  if (name === '.gitignore') return ['visibility_off', ''];
  return ['draft', ''];
}

function modeOf(path) {
  const ext = path.split('.').pop().toLowerCase();
  return {
    java: 'text/x-java', kt: 'text/x-kotlin', kts: 'text/x-kotlin', swift: 'swift', xml: 'xml', yml: 'yaml', yaml: 'yaml',
    md: 'markdown', plist: 'xml', pro: 'properties', properties: 'properties', cfg: 'properties', json: { name: 'javascript', json: true },
    js: 'javascript', sh: 'shell', gradle: 'text/x-java', c: 'text/x-csrc', h: 'text/x-csrc',
  }[ext] || 'text/plain';
}

function modeLabel(path) {
  const ext = path.split('.').pop().toLowerCase();
  return { java: 'Java', kt: 'Kotlin', swift: 'Swift', xml: 'XML', yml: 'YAML', yaml: 'YAML', md: 'Markdown', pro: 'ProGuard', json: 'JSON' }[ext] || t('plainText');
}

// ---------------------------------------------------------------- persistence

const saveNow = async () => {
  if (!S.project) return;
  setSaved('saving');
  try {
    await Store.saveProject(S.project);
    setSaved('saved');
  } catch (e) {
    setSaved('error');
    toast(t('saveFailed', e.message), { kind: 'err' });
  }
};
const scheduleSave = debounce(saveNow, 700);

function setSaved(state) {
  const el = $('#sbSaved');
  el.innerHTML = '';
  if (state === 'saving') el.append(icon('sync', 'small'), h('span', { text: t('saving') }));
  else if (state === 'error') el.append(icon('cloud_off', 'small'), h('span', { text: t('saveError') }));
  else el.append(icon('cloud_done', 'small'), h('span', { text: t('savedLocal') }));
}

function touch() {
  scheduleSave();
  refreshProblems();
}

// ---------------------------------------------------------------- CodeMirror

let cm;
let completion;

function initEditor() {
  cm = CodeMirror($('#editorHost'), {
    value: '',
    theme: 'capforge',
    lineNumbers: true,
    indentUnit: 4,
    tabSize: 4,
    indentWithTabs: false,
    autoCloseBrackets: true,
    matchBrackets: true,
    autoCloseTags: true,
    styleActiveLine: true,
    foldGutter: true,
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
    extraKeys: {
      'Ctrl-Space': () => completion.showHint(true),
      'Cmd-Space': () => completion.showHint(true),
      Tab: (c) => {
        if (completion.tab()) return;
        if (c.somethingSelected()) c.indentSelection('add');
        else c.replaceSelection(' '.repeat(c.getOption('indentUnit')));
      },
      'Shift-Tab': (c) => {
        if (!completion.shiftTab()) c.indentSelection('subtract');
      },
      Esc: () => (completion.escape() ? undefined : CodeMirror.Pass),
      'Ctrl-B': () => build(),
      'Cmd-B': () => build(),
      'Ctrl-/': 'toggleComment',
      'Alt-G': 'jumpToLine',
    },
  });
  cm.on('cursorActivity', () => {
    const c = cm.getCursor();
    $('#sbCursor').textContent = t('cursor', c.line + 1, c.ch + 1);
  });
  cm.on('blur', () => syncActive());
  completion = setupCompletion(cm, {
    path: () => S.active,
    files: () => (S.project ? S.project.files : {}),
    enabled: () => S.settings.autocomplete !== false,
  });
}

function docFor(path) {
  let doc = S.docs.get(path);
  if (!doc) {
    doc = CodeMirror.Doc(S.project.files[path], modeOf(path));
    doc.on('change', () => onDocChange(path, doc));
    S.docs.set(path, doc);
  }
  return doc;
}

function onDocChange(path, doc) {
  const p = docPath(doc) || path;
  if (S.project.files[p] === undefined) return;
  S.project.files[p] = doc.getValue();
  if (S.applying) return;
  markDirtyTab(p);
  touch();
  scheduleSync();
}

function docPath(doc) {
  for (const [p, d] of S.docs) if (d === doc) return p;
  return null;
}

/** Replaces a document's text with the least change, keeping the cursor and undo history. */
function updateDocText(doc, text) {
  const old = doc.getValue();
  if (old === text) return;
  let a = 0;
  while (a < old.length && a < text.length && old[a] === text[a]) a++;
  let b = 0;
  while (b < old.length - a && b < text.length - a && old[old.length - 1 - b] === text[text.length - 1 - b]) b++;
  doc.replaceRange(text.slice(a, text.length - b), doc.posFromIndex(a), doc.posFromIndex(old.length - b), '+refactor');
}

// ---------------------------------------------------------------- automatic refactoring

const IDLE_SYNC_MS = 1300;
const scheduleSync = debounce(() => {
  if (!S.active || !cm) return;
  // Don't move files while the user is still typing on the line that names them.
  if (cm.hasFocus()) {
    const line = cm.getLine(cm.getCursor().line) || '';
    if (/^\s*package\b|\b(class|object|interface)\s+\w*$|package\s*=\s*"[^"]*$/.test(line.slice(0, cm.getCursor().ch)) ||
      /^\s*package\b/.test(line) || /package\s*=/.test(line)) {
      scheduleSync();
      return;
    }
  }
  syncActive();
}, IDLE_SYNC_MS);

function signature(path) {
  const text = S.project.files[path];
  if (typeof text !== 'string') return '';
  if (path === 'src/AndroidManifest.xml') return R.manifestPackage(S.project) || '';
  const ext = path.split('.').pop();
  return (R.declaredPackage(text) || '') + '|' + (R.declaredClass(text, ext) || '');
}

function snapshot() {
  return {
    files: { ...S.project.files },
    dirs: [...(S.project.dirs || [])],
    open: [...S.open],
    active: S.active,
    knownPkg: S.knownPkg,
  };
}

function restore(snap, skipPaths = []) {
  S.project.files = { ...snap.files };
  S.project.dirs = [...snap.dirs];
  S.docs.clear();
  S.open = snap.open.filter((p) => S.project.files[p] !== undefined);
  S.knownPkg = snap.knownPkg;
  for (const p of skipPaths) if (S.project.files[p] !== undefined) S.noSync.set(p, signature(p));
  const target = S.project.files[snap.active] !== undefined ? snap.active : S.open[0];
  S.active = null;
  if (target) openFile(target);
  else showWelcome();
  renderAll();
  touch();
}

/** Applies the result of a refactor to the open documents, tabs and tree. */
function afterRefactor(summary, message, snap, focusPath) {
  S.applying = true;
  try {
    const moves = summary.moved || [];
    for (const [from, to] of moves) {
      const doc = S.docs.get(from);
      if (doc) {
        S.docs.delete(from);
        S.docs.set(to, doc);
      }
      S.open = S.open.map((p) => (p === from ? to : p));
      if (S.active === from) S.active = to;
      if (S.selected === from) S.selected = to;
      for (let d = R.dirName(to); d; d = R.dirName(d)) S.expanded.add(d);
    }
    for (const [p, doc] of S.docs) {
      const v = S.project.files[p];
      if (v === undefined) S.docs.delete(p);
      else if (typeof v === 'string') updateDocText(doc, v);
    }
    S.open = [...new Set(S.open.filter((p) => S.project.files[p] !== undefined))];
    if (S.active && S.project.files[S.active] === undefined) S.active = S.open[0] || null;
  } finally {
    S.applying = false;
  }
  S.knownPkg = R.manifestPackage(S.project);
  if (focusPath && S.project.files[focusPath] !== undefined && S.active !== focusPath) openFile(focusPath);
  else if (S.active) showDoc(S.active);
  else showWelcome();
  renderAll();
  touch();
  if (message) {
    toast(message, {
      icon: 'auto_fix_high', timeout: 9000,
      action: snap ? { label: t('undo'), run: () => restore(snap, focusPath ? [focusPath] : []) } : null,
    });
    log(message, 'i');
  }
}

function describe(summary, extra) {
  const moved = (summary.moved || []).length;
  const edited = new Set(summary.edited || []).size;
  const parts = [];
  if (extra) parts.push(extra);
  if (moved) parts.push(t('nMoved', moved));
  if (edited) parts.push(t('nEdited', edited));
  return parts.join(' · ');
}

function syncActive() {
  scheduleSync.cancel();
  if (!S.project || !S.active) return;
  syncPath(S.active);
}

function syncPath(path) {
  if (S.applying || !isText(path)) return;
  const sig = signature(path);
  if (S.noSync.has(path)) {
    if (S.noSync.get(path) === sig) return;
    S.noSync.delete(path);
  }
  if (path === 'src/AndroidManifest.xml') {
    const before = S.knownPkg;
    const now = R.manifestPackage(S.project);
    if (!before || !now || before === now) {
      S.knownPkg = now || before;
      return;
    }
    if (!R.validPackage(now)) return;
    const snap = snapshot();
    // Undo puts the old package back in the manifest too, or it would move again.
    const undoMf = { files: { [path]: S.project.files[path] } };
    R.setManifestPackage(undoMf, before);
    snap.files[path] = undoMf.files[path];
    const res = R.syncManifestPackage(S.project, before);
    if (!res) {
      S.knownPkg = now;
      return;
    }
    if (res.conflict) {
      toast(t('conflict', res.conflict), { kind: 'err' });
      S.noSync.set(path, sig);
      return;
    }
    afterRefactor(res.summary, describe(res.summary, t('pkgRenamed', res.pkgChange[0], res.pkgChange[1])), snapWith(snap, before), path);
    return;
  }
  if (!R.isSource(path)) return;
  const snap = snapshot();
  const res = R.syncSourceWithText(S.project, path);
  if (!res) return;
  if (res.conflict) {
    toast(t('conflict', res.conflict), { kind: 'err' });
    S.noSync.set(path, sig);
    return;
  }
  // Undo also puts back the package and class lines the user changed, so that the
  // restored file matches its folder and name and does not move again.
  const ext = path.split('.').pop();
  let undoText = snap.files[path];
  if (res.pkgChange) undoText = R.setDeclaredPackage(undoText, R.packageOfPath(path), ext);
  if (res.classChange) {
    const [oldCls, newCls] = res.classChange;
    undoText = undoText.replace(new RegExp(`\\b(class|interface|object|enum|record)(\\s+)${newCls}\\b`), `$1$2${oldCls}`)
      .replace(new RegExp(`\\bpublic(\\s+)${newCls}(\\s*)\\(`, 'g'), `public$1${oldCls}$2(`);
  }
  snap.files[path] = undoText;
  let what = '';
  if (res.whole && res.pkgChange) what = t('pkgRenamed', res.pkgChange[0], res.pkgChange[1]);
  else if (res.pkgChange) what = t('fileMovedTo', R.baseName(res.path), res.pkgChange[1]);
  if (res.classChange) what = (what ? what + ' · ' : '') + t('classRenamed', res.classChange[0], res.classChange[1]);
  afterRefactor(res.summary, describe(res.summary, what), snap, res.path);
}

function snapWith(snap, pkg) {
  snap.knownPkg = pkg;
  return snap;
}

// ---------------------------------------------------------------- tabs and views

function openFile(path, { line, ch, len } = {}) {
  if (!S.project || S.project.files[path] === undefined) return;
  if (S.active && S.active !== path) syncActive();
  if (S.project.files[path] === undefined) return; // moved by the sync
  if (!S.open.includes(path)) S.open.push(path);
  S.active = path;
  S.selected = path;
  for (let d = R.dirName(path); d; d = R.dirName(d)) S.expanded.add(d);
  showDoc(path);
  renderTabs();
  renderTree();
  if (line !== undefined && isText(path)) {
    const from = { line, ch: ch || 0 };
    cm.setSelection(from, { line, ch: (ch || 0) + (len || 0) });
    cm.scrollIntoView(from, 120);
    cm.focus();
  }
  if (innerWidth < 900) $('#sidebar').classList.remove('open');
}

function showDoc(path) {
  $('#welcome').classList.add('hidden');
  if (isText(path)) {
    $('#viewer').classList.add('hidden');
    $('#editorHost').classList.remove('hidden');
    const doc = docFor(path);
    if (cm.getDoc() !== doc) cm.swapDoc(doc);
    cm.setOption('readOnly', false);
    setTimeout(() => cm.refresh(), 0);
    $('#sbMode').textContent = modeLabel(path);
    const c = doc.getCursor();
    $('#sbCursor').textContent = t('cursor', c.line + 1, c.ch + 1);
  } else {
    $('#editorHost').classList.add('hidden');
    showBinary(path);
    $('#sbMode').textContent = t('binary');
    $('#sbCursor').textContent = '';
  }
}

function showBinary(path) {
  const v = $('#viewer');
  v.innerHTML = '';
  v.classList.remove('hidden');
  const bytes = S.project.files[path];
  const card = h('div', { class: 'card' });
  if (Store.isImage(path)) {
    const url = URL.createObjectURL(new Blob([bytes], { type: Store.mimeOf(path) }));
    const img = h('img', { src: url, alt: R.baseName(path) });
    img.onload = () => {
      meta.textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${fmtSize(bytes.length)}`;
    };
    card.append(img);
  } else {
    card.append(icon(fileKind(path)[0], 'big'));
  }
  const meta = h('div', { class: 'meta', text: `${R.baseName(path)} · ${fmtSize(bytes.length)}` });
  card.append(h('h3', { text: R.baseName(path) }), meta,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => replaceFile(path) }, icon('swap_horiz'), t('replace')),
      h('button', { class: 'btn', onclick: () => download(R.baseName(path), bytes) }, icon('download'), t('download'))));
  v.append(card);
}

function showWelcome() {
  $('#editorHost').classList.add('hidden');
  $('#viewer').classList.add('hidden');
  const w = $('#welcome');
  w.classList.remove('hidden');
  w.innerHTML = '';
  $('#sbMode').textContent = '';
  $('#sbCursor').textContent = '';
  const inner = h('div', { class: 'welcome-inner' });
  inner.append(h('h1', { text: S.project ? S.project.name : t('welcomeTitle') }),
    h('p', { class: 'lead', text: S.project ? t('welcomeProject') : t('welcomeLead') }));
  const cards = h('div', { class: 'cards' },
    cardBtn('add_box', t('newProject'), t('newProjectAbout'), () => newProjectDialog()),
    cardBtn('auto_awesome_mosaic', t('examples'), t('examplesAbout'), () => examplesDialog()),
    cardBtn('auto_awesome', t('aiMode'), t('aiModeAbout'), () => aiDialog()),
    cardBtn('folder_zip', t('importZip'), t('importAbout'), () => $('#fileZip').click()),
    cardBtn('construction', t('howBuild'), t('howBuildAbout'), () => (S.settings.token ? build() : settingsDialog())));
  inner.append(cards);
  Store.listProjects().then((list) => {
    if (!list.length) return;
    inner.append(h('h2', { text: t('recentProjects') }));
    const box = h('div', { class: 'cards' });
    for (const p of list.slice(0, 6)) {
      box.append(cardBtn('folder_code', p.name, `${t('nFiles', p.count)} · ${fmtTime(p.updated)}`, () => openProject(p.id)));
    }
    inner.append(box);
  });
  inner.append(h('h2', { text: t('testTitle') }),
    h('div', { class: 'cards' }, cardBtn('phone_android', t('studio'), t('studioAbout'), () => window.open(STUDIO_URL, '_blank', 'noopener'))));
  inner.append(h('h2', { text: t('support') }),
    h('div', { class: 'cards' }, cardBtn('volunteer_activism', t('donate'), t('donateAbout'), () => window.open(DONATE_URL, '_blank', 'noopener'))));
  w.append(inner);
}

function cardBtn(ic, title, about, run, tags = []) {
  return h('button', { class: 'card-btn', onclick: run }, icon(ic), h('b', { text: title }), h('span', { class: 'd', text: about }),
    tags.length ? h('div', { class: 'tags' }, tags.map((x) => h('span', { class: 'chip', text: x }))) : null);
}

function markDirtyTab() { /* files save on their own; no dirty marker needed */ }

function renderTabs() {
  const bar = $('#tabs');
  bar.innerHTML = '';
  for (const p of S.open) {
    const [ic, cls] = fileKind(p);
    const tab = h('div', { class: 'tab' + (p === S.active ? ' active' : ''), title: p, draggable: 'true' },
      icon(ic, 'ficon ' + cls), h('span', { class: 'name', text: R.baseName(p) }),
      h('button', {
        class: 'close', title: t('close'), onclick: (e) => {
          e.stopPropagation();
          closeTab(p);
        },
      }, icon('close')));
    tab.addEventListener('click', () => openFile(p));
    tab.addEventListener('auxclick', (e) => {
      if (e.button === 1) closeTab(p);
    });
    tab.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      menu(e.clientX, e.clientY, [
        { icon: 'close', label: t('close'), run: () => closeTab(p) },
        { icon: 'tab_close', label: t('closeOthers'), run: () => { S.open = [p]; openFile(p); } },
        { icon: 'clear_all', label: t('closeAll'), run: () => closeAllTabs() },
        '-',
        { icon: 'my_location', label: t('revealInTree'), run: () => { S.selected = p; renderTree(); scrollToNode(p); } },
      ]);
    });
    bar.append(tab);
  }
  if (S.active) {
    const el = bar.querySelector('.tab.active');
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function closeTab(path) {
  if (path === S.active) syncActive();
  const i = S.open.indexOf(path);
  if (i < 0) return;
  S.open.splice(i, 1);
  if (S.active === path) {
    S.active = S.open[Math.min(i, S.open.length - 1)] || null;
    if (S.active) showDoc(S.active);
    else showWelcome();
  }
  renderTabs();
  renderTree();
}

function closeAllTabs() {
  syncActive();
  S.open = [];
  S.active = null;
  showWelcome();
  renderTabs();
  renderTree();
}

// ---------------------------------------------------------------- tree

function buildTree() {
  const root = { name: '', path: '', dir: true, children: new Map() };
  const add = (path, dir) => {
    const parts = path.split('/');
    let node = root;
    parts.forEach((name, i) => {
      const p = parts.slice(0, i + 1).join('/');
      const isDir = i < parts.length - 1 || dir;
      if (!node.children.has(name)) node.children.set(name, { name, path: p, dir: isDir, children: new Map() });
      node = node.children.get(name);
    });
  };
  for (const d of S.project.dirs || []) add(d, true);
  for (const p of Object.keys(S.project.files)) add(p, false);
  return root;
}

function sortedChildren(node) {
  return [...node.children.values()].sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
}

function hasSourceChild(node) {
  for (const c of node.children.values()) if (!c.dir && R.isSource(c.path)) return true;
  return false;
}

function renderTree() {
  const el = $('#tree');
  el.innerHTML = '';
  if (!S.project) {
    el.append(h('div', { class: 'empty', text: t('noProject') }));
    return;
  }
  const frag = document.createDocumentFragment();
  const walk = (node, depth) => {
    for (const c of sortedChildren(node)) {
      frag.append(treeRow(c, depth));
      if (c.dir && S.expanded.has(c.path)) walk(c, depth + 1);
    }
  };
  walk(buildTree(), 0);
  el.append(frag);
}

function treeRow(node, depth) {
  const open = node.dir && S.expanded.has(node.path);
  const isPkg = node.dir && node.path.startsWith('src/') && hasSourceChild(node);
  let ic;
  let cls;
  if (node.dir) {
    ic = isPkg ? 'package_2' : open ? 'folder_open' : 'folder';
    cls = isPkg ? 'pkg' : 'folder';
  } else {
    [ic, cls] = fileKind(node.path);
  }
  const row = h('div', {
    class: 'node' + (S.selected === node.path ? ' active' : ''),
    style: { paddingLeft: 4 + depth * 14 + 'px' },
    draggable: 'true',
    'data-path': node.path,
    'data-dir': node.dir ? '1' : '',
    title: node.path,
    role: 'treeitem',
  },
  h('span', { class: 'ms twisty' + (open ? ' open' : '') + (node.dir ? '' : ' none'), text: 'chevron_right' }),
  icon(ic, 'ficon ' + cls),
  h('span', { class: 'name', text: node.name }),
  isPkg ? h('span', { class: 'pkg-tag', text: R.packageOfPath(node.path + '/x') }) : null,
  h('button', {
    class: 'icon-btn sm more', title: t('more'), onclick: (e) => {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      nodeMenu(node, r.left, r.bottom);
    },
  }, icon('more_horiz')));
  row.addEventListener('click', () => {
    S.selected = node.path;
    if (node.dir) {
      if (S.expanded.has(node.path)) S.expanded.delete(node.path);
      else S.expanded.add(node.path);
      renderTree();
    } else {
      openFile(node.path);
    }
  });
  row.addEventListener('dblclick', (e) => {
    if (node.dir) return;
    e.preventDefault();
  });
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    S.selected = node.path;
    renderTree();
    nodeMenu(node, e.clientX, e.clientY);
  });
  row.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('application/x-capforge-path', node.path);
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => row.classList.remove('dragging'));
  return row;
}

function scrollToNode(path) {
  for (let d = R.dirName(path); d; d = R.dirName(d)) S.expanded.add(d);
  renderTree();
  const el = $(`#tree .node[data-path="${CSS.escape(path)}"]`);
  if (el) el.scrollIntoView({ block: 'nearest' });
}

function targetDirOf(path) {
  if (!path) return '';
  return allDirs().has(path) && S.project.files[path] === undefined ? path : R.dirName(path);
}

function nodeMenu(node, x, y) {
  const items = [];
  if (node.dir) {
    items.push({ icon: 'note_add', label: t('newFile'), run: () => newFileDialog(node.path) });
    items.push({ icon: 'create_new_folder', label: t('newFolder'), run: () => newFolderDialog(node.path) });
    items.push({ icon: 'upload_file', label: t('uploadHere'), run: () => uploadInto(node.path) });
    if (node.path.startsWith('src/')) {
      items.push('-');
      items.push({ icon: 'package_2', label: t('renamePackage'), run: () => renamePackageDialog(R.packageOfPath(node.path + '/x')) });
    }
    items.push('-');
    items.push({ icon: 'edit', label: t('rename'), run: () => renameDialog(node) });
    items.push({ icon: 'folder_zip', label: t('downloadZip'), run: () => exportZip(node.path) });
    items.push('-');
    items.push({ icon: 'delete', label: t('delete'), danger: true, run: () => deletePath(node) });
  } else {
    items.push({ icon: 'open_in_new', label: t('open'), run: () => openFile(node.path) });
    items.push({ icon: 'edit', label: t('rename'), run: () => renameDialog(node) });
    items.push({ icon: 'content_copy', label: t('duplicate'), run: () => duplicateFile(node.path) });
    items.push({ icon: 'download', label: t('download'), run: () => download(R.baseName(node.path), S.project.files[node.path]) });
    if (node.path.startsWith('src/') && /\.(java|kt)$/.test(node.path)) {
      const cls = R.baseName(node.path).replace(/\.\w+$/, '');
      if (S.project.files[`ios/${cls}.swift`] === undefined) {
        items.push({ icon: 'phone_iphone', label: t('createSwift'), run: () => createSwift(cls) });
      }
    }
    items.push('-');
    items.push({ icon: 'delete', label: t('delete'), danger: true, run: () => deletePath(node) });
  }
  menu(x, y, items);
}

function setupTreeEvents() {
  const tree = $('#tree');
  tree.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.node') || !S.project) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [
      { icon: 'note_add', label: t('newFile'), run: () => newFileDialog('') },
      { icon: 'create_new_folder', label: t('newFolder'), run: () => newFolderDialog('') },
      { icon: 'upload_file', label: t('uploadHere'), run: () => uploadInto('') },
      { icon: 'drive_folder_upload', label: t('uploadFolder'), run: () => uploadFolderInto('') },
    ]);
  });
  let over = null;
  const clear = () => {
    $$('#tree .node.drop').forEach((n) => n.classList.remove('drop'));
    tree.classList.remove('drop-root');
  };
  tree.addEventListener('dragover', (e) => {
    if (!S.project) return;
    e.preventDefault();
    e.stopPropagation();
    const row = e.target.closest('.node');
    const dir = row ? targetDirOf(row.dataset.path) : '';
    if (dir === over) return;
    over = dir;
    clear();
    if (!dir) tree.classList.add('drop-root');
    else {
      const el = $(`#tree .node[data-path="${CSS.escape(dir)}"]`);
      if (el) el.classList.add('drop');
    }
  });
  tree.addEventListener('dragleave', (e) => {
    if (!tree.contains(e.relatedTarget)) {
      clear();
      over = null;
    }
  });
  tree.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    clear();
    hideDropOverlay();
    const dir = over || '';
    over = null;
    const from = e.dataTransfer.getData('application/x-capforge-path');
    if (from) {
      const isDir = allDirs().has(from) && S.project.files[from] === undefined;
      const to = (dir ? dir + '/' : '') + R.baseName(from);
      if (to === from || (isDir && (dir + '/').startsWith(from + '/'))) return;
      movePathCommand(from, to, isDir);
      return;
    }
    if (e.dataTransfer.files.length) await addDropped(e.dataTransfer, dir);
  });
  tree.addEventListener('keydown', (e) => {
    if (!S.selected || e.target !== tree) return;
    const isDir = allDirs().has(S.selected) && S.project.files[S.selected] === undefined;
    const node = { path: S.selected, name: R.baseName(S.selected), dir: isDir };
    if (e.key === 'F2') renameDialog(node);
    else if (e.key === 'Delete') deletePath(node);
    else if (e.key === 'Enter' && !isDir) openFile(S.selected);
  });
}

// ---------------------------------------------------------------- file commands

function validName(name) {
  if (!name) return t('nameRequired');
  if (/[\\:*?"<>|]/.test(name) || name.split('/').some((p) => !p || p === '.' || p === '..')) return t('nameInvalid');
  return null;
}

function starterFor(path) {
  const name = R.baseName(path).replace(/\.\w+$/, '');
  const pkg = R.packageOfPath(path);
  if (path.startsWith('src/') && path.endsWith('.java') && R.validClassName(name)) {
    return `package ${pkg};\n\npublic class ${name} {\n\n}\n`;
  }
  if (path.startsWith('src/') && path.endsWith('.kt') && R.validClassName(name)) {
    return `package ${pkg}\n\nclass ${name} {\n\n}\n`;
  }
  if (path.startsWith('ios/') && path.endsWith('.swift') && R.validClassName(name)) return swiftSource(name);
  return '';
}

async function newFileDialog(dir) {
  if (!S.project) return;
  const base = dir ? dir + '/' : '';
  const name = await promptBox({
    title: t('newFile'), label: t('fileNameIn', base || '/'), hint: t('newFileHint'), value: dir.startsWith('src/') ? 'Helper.java' : '',
    select: dir.startsWith('src/') ? [0, 6] : undefined,
    validate: (v) => validName(v) || (pathExists(base + v) ? t('exists') : null),
  });
  if (!name) return;
  const path = base + name;
  S.project.files[path] = Store.isImage(path) ? new Uint8Array() : starterFor(path);
  touch();
  openFile(path);
  renderAll();
}

async function newFolderDialog(dir) {
  if (!S.project) return;
  const base = dir ? dir + '/' : '';
  const name = await promptBox({
    title: t('newFolder'), label: t('folderNameIn', base || '/'), hint: base.startsWith('src/') ? t('newFolderSrcHint') : '',
    validate: (v) => validName(v) || (pathExists(base + v) ? t('exists') : null),
  });
  if (!name) return;
  const path = base + name;
  S.project.dirs = [...new Set([...(S.project.dirs || []), path])];
  for (let d = path; d; d = R.dirName(d)) S.expanded.add(d);
  S.selected = path;
  touch();
  renderAll();
}

async function renameDialog(node) {
  const dir = R.dirName(node.path);
  const name = await promptBox({
    title: t('rename'), label: node.dir ? t('folderName') : t('fileName'), value: node.name,
    select: node.dir ? undefined : [0, node.name.includes('.') ? node.name.lastIndexOf('.') : node.name.length],
    validate: (v) => validName(v) || (v !== node.name && pathExists((dir ? dir + '/' : '') + v) ? t('exists') : null),
  });
  if (!name || name === node.name) return;
  movePathCommand(node.path, (dir ? dir + '/' : '') + name, node.dir);
}

function movePathCommand(from, to, isDir) {
  if (pathExists(to)) {
    toast(t('exists') + ': ' + to, { kind: 'err' });
    return;
  }
  syncActive();
  const snap = snapshot();
  const oldPkg = R.manifestPackage(S.project);
  let summary;
  try {
    summary = R.movePath(S.project, from, to, isDir);
  } catch (e) {
    toast(e.message, { kind: 'err' });
    return;
  }
  if (isDir) {
    // Keep expanded state for the moved folder.
    for (const p of [...S.expanded]) {
      if (p === from || p.startsWith(from + '/')) {
        S.expanded.delete(p);
        S.expanded.add(to + p.slice(from.length));
      }
    }
    S.project.dirs = (S.project.dirs || []).map((d) => (d === from || d.startsWith(from + '/') ? to + d.slice(from.length) : d));
    if (S.selected === from) S.selected = to;
  }
  // Libraries follow their files in and out of deps/.
  const cfgPath = R.configPath(S.project);
  const isLib = (p) => /^deps\/[^/]+\.(jar|aar)$/i.test(p);
  if (cfgPath && !isDir && isLib(from) && isLib(to)) {
    if (L.renameLibraryFile(S.project, cfgPath, R.baseName(from), R.baseName(to))) summary.edited = [...(summary.edited || []), cfgPath];
  } else if (cfgPath && !isDir && isLib(from)) {
    L.removeLibrary(S.project, cfgPath, R.baseName(from), { keepFile: true });
    summary.edited = [...(summary.edited || []), cfgPath];
  } else if (cfgPath && !isDir && isLib(to)) {
    S.project.files[cfgPath] = L.addListItems(S.project.files[cfgPath], 'dependencies', [R.baseName(to)]);
    summary.edited = [...(summary.edited || []), cfgPath];
  }
  let what = t('movedTo', R.baseName(from), to);
  if (summary.renamedPackage) what = t('pkgRenamed', summary.renamedPackage[0], summary.renamedPackage[1]);
  const newPkg = R.manifestPackage(S.project);
  if (oldPkg && newPkg && oldPkg !== newPkg && !summary.renamedPackage) what += ' · ' + t('manifestUpdated');
  const focus = isDir ? null : to;
  afterRefactor(summary, describe(summary, what), snap, S.open.includes(from) ? focus : null);
}

async function renamePackageDialog(current) {
  syncActive();
  const pkg = await promptBox({
    title: t('renamePackage'), label: t('newPackage'), value: current, hint: t('renamePackageHint'),
    validate: (v) => (!R.validPackage(v) ? t('packageInvalid') : v !== current && Object.keys(S.project.files).some((p) => p.startsWith(R.dirOfPackage(v)) && R.packageOfPath(p) === v) ? t('exists') : null),
  });
  if (!pkg || pkg === current) return;
  renamePackageCommand(current, pkg);
}

function renamePackageCommand(from, to) {
  const snap = snapshot();
  const main = R.manifestPackage(S.project);
  const summary = R.renamePackage(S.project, from, to);
  let extra = t('pkgRenamed', from, to);
  if (main === from) {
    R.setManifestPackage(S.project, to);
    summary.edited.push('src/AndroidManifest.xml');
  } else if (main && main.startsWith(from + '.')) {
    R.setManifestPackage(S.project, to + main.slice(from.length));
    summary.edited.push('src/AndroidManifest.xml');
  }
  for (const p of [...S.expanded]) {
    const d = R.dirOfPackage(from).slice(0, -1);
    if (p === d || p.startsWith(d + '/')) S.expanded.add(R.dirOfPackage(to).slice(0, -1) + p.slice(d.length));
  }
  if (summary.edited.includes('src/AndroidManifest.xml')) extra += ' · ' + t('manifestUpdated');
  afterRefactor(summary, describe(summary, extra), snap, null);
}

function duplicateFile(path) {
  const dir = R.dirName(path);
  const name = R.baseName(path);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let i = 2;
  let target;
  const javaLike = /\.(java|kt|swift)$/.test(name);
  do target = (dir ? dir + '/' : '') + stem + (javaLike ? i : ` ${i}`) + ext; while (pathExists(target) && ++i);
  let v = S.project.files[path];
  if (typeof v === 'string' && javaLike) {
    const cls = stem;
    const newCls = R.baseName(target).replace(/\.\w+$/, '');
    v = v.replace(new RegExp(`\\b${cls}\\b`, 'g'), newCls);
  } else if (typeof v !== 'string') {
    v = new Uint8Array(v);
  }
  S.project.files[target] = v;
  touch();
  openFile(target);
  renderAll();
}

async function deletePath(node) {
  const files = node.dir ? Object.keys(S.project.files).filter((p) => p.startsWith(node.path + '/')) : [node.path];
  const ok = await confirmBox(node.dir ? t('deleteFolderQ', node.path, files.length) : t('deleteFileQ', node.path), { ok: t('delete'), danger: true, title: t('delete') });
  if (!ok) return;
  const snap = snapshot();
  for (const p of files) {
    delete S.project.files[p];
    S.docs.delete(p);
  }
  const unlinked = unlinkDepsFiles(files);
  if (node.dir) S.project.dirs = (S.project.dirs || []).filter((d) => d !== node.path && !d.startsWith(node.path + '/'));
  else {
    // Keep the folder visible when its last file goes.
    const parent = R.dirName(node.path);
    if (parent && !Object.keys(S.project.files).some((p) => p.startsWith(parent + '/'))) S.project.dirs = [...new Set([...(S.project.dirs || []), parent])];
  }
  S.open = S.open.filter((p) => S.project.files[p] !== undefined);
  if (S.active && S.project.files[S.active] === undefined) {
    S.active = S.open[0] || null;
    if (S.active) showDoc(S.active);
    else showWelcome();
  }
  touch();
  renderAll();
  toast(t('deleted', node.path) + (unlinked.length ? ' · ' + t('libUnlinked', unlinked.join(', ')) : ''), { icon: 'delete', action: { label: t('undo'), run: () => restore(snap) } });
}

function createSwift(cls) {
  const path = `ios/${cls}.swift`;
  S.project.files[path] = swiftSource(cls);
  touch();
  openFile(path);
  renderAll();
}

// ---------------------------------------------------------------- adding files from the computer

let uploadTarget = '';
let replaceTarget = null;

function uploadInto(dir) {
  uploadTarget = dir;
  replaceTarget = null;
  $('#fileAny').value = '';
  $('#fileAny').click();
}

function uploadFolderInto(dir) {
  uploadTarget = dir;
  $('#fileFolder').value = '';
  $('#fileFolder').click();
}

function replaceFile(path) {
  replaceTarget = path;
  $('#fileAny').value = '';
  $('#fileAny').click();
}

async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

async function addFiles(entries, dir) {
  // entries: [{ rel: 'a/b.txt', file: File }]
  if (!S.project) {
    await createProject(t('untitled'), {});
  }
  const base = dir ? dir + '/' : '';
  let n = 0;
  for (const { rel, file } of entries) {
    const path = base + rel;
    S.project.files[path] = Store.decodeFile(path, await readFileBytes(file));
    const doc = S.docs.get(path);
    if (doc && typeof S.project.files[path] === 'string') updateDocText(doc, S.project.files[path]);
    else S.docs.delete(path);
    n++;
  }
  for (let d = dir; d; d = R.dirName(d)) S.expanded.add(d);
  touch();
  renderAll();
  if (S.active) showDoc(S.active);
  const linked = linkDepsFiles(entries.map((e) => base + e.rel));
  toast(linked.length ? t('nAddedLinked', n, linked.join(', ')) : t('nAdded', n), { kind: 'ok', icon: linked.length ? 'library_add' : undefined });
  maybeSuggestDeclare(entries.map((e) => base + e.rel));
}

/** Lists new JARs and AARs of deps/ as dependencies. Returns their names. */
function linkDepsFiles(paths) {
  const cfgPath = R.configPath(S.project);
  if (!cfgPath) return [];
  const have = L.listItems(S.project.files[cfgPath], 'dependencies');
  const names = paths.filter((p) => /^deps\/[^/]+\.(jar|aar)$/i.test(p)).map((p) => R.baseName(p)).filter((d) => !have.includes(d));
  if (!names.length) return [];
  S.project.files[cfgPath] = L.addListItems(S.project.files[cfgPath], 'dependencies', names);
  refreshFiles([cfgPath]);
  return names;
}

/** Takes JARs and AARs that left deps/ out of the dependencies. */
function unlinkDepsFiles(paths) {
  const cfgPath = R.configPath(S.project);
  if (!cfgPath) return [];
  const have = L.listItems(S.project.files[cfgPath], 'dependencies');
  const names = paths.filter((p) => /^deps\/[^/]+\.(jar|aar)$/i.test(p)).map((p) => R.baseName(p)).filter((d) => have.includes(d));
  for (const d of names) L.removeLibrary(S.project, cfgPath, d, { keepFile: true });
  if (names.length) refreshFiles([cfgPath, L.URLS_FILE]);
  return names;
}

/** Offers to list new assets and dependencies in the config file. */
function maybeSuggestDeclare(paths) {
  const cfgPath = R.configPath(S.project);
  if (!cfgPath) return;
  const cfg = S.project.files[cfgPath];
  const assets = paths.filter((p) => p.startsWith('assets/') && p.split('/').length === 2 && p !== 'assets/icon.png')
    .map((p) => R.baseName(p)).filter((a) => !R.yamlList(cfg, 'assets').includes(a));
  const deps = []; // JARs and AARs in deps/ are linked on their own (linkDepsFiles).
  if (!assets.length && !deps.length) return;
  toast(t('declareQ', [...assets, ...deps].join(', '), cfgPath), {
    icon: 'playlist_add', timeout: 12000,
    action: {
      label: t('declare'), run: () => {
        let text = S.project.files[cfgPath];
        text = addYamlItems(text, 'assets', assets);
        text = addYamlItems(text, 'dependencies', deps);
        S.project.files[cfgPath] = text;
        const doc = S.docs.get(cfgPath);
        if (doc) updateDocText(doc, text);
        touch();
        openFile(cfgPath);
      },
    },
  });
}

function addYamlItems(text, key, items) {
  if (!items.length) return text;
  const lines = text.split('\n');
  const i = lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
  const add = items.map((x) => `- ${x}`);
  if (i >= 0) {
    let j = i + 1;
    while (j < lines.length && /^\s*(-|#)/.test(lines[j]) && !/^#\S/.test(lines[j]) && lines[j].trim()) j++;
    lines.splice(j, 0, ...add);
    return lines.join('\n');
  }
  const commented = lines.findIndex((l) => new RegExp(`^#\\s*${key}:\\s*$`).test(l));
  if (commented >= 0) {
    lines.splice(commented + 1, 0, `${key}:`, ...add);
    return lines.join('\n');
  }
  return text.replace(/\n*$/, '\n') + `\n${key}:\n${add.join('\n')}\n`;
}

async function entriesFromDataTransfer(dt) {
  const out = [];
  const items = [...(dt.items || [])].map((i) => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
  if (!items.length || items.some((x) => !x)) {
    return [...dt.files].map((f) => ({ rel: f.name, file: f }));
  }
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ rel: prefix + entry.name, file });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const c of batch) await walk(c, prefix + entry.name + '/');
      } while (batch.length);
    }
  };
  for (const e of items) await walk(e, '');
  return out.filter((e) => !/(^|\/)(\.git|\.capforge|\.rush|out|__MACOSX|\.DS_Store)(\/|$)/.test(e.rel));
}

async function addDropped(dt, dir) {
  const entries = await entriesFromDataTransfer(dt);
  if (entries.length) await addFiles(entries, dir);
}

// ---------------------------------------------------------------- zip import and export

const IGNORE = /(^|\/)(\.git|\.capforge|\.rush|out|__MACOSX|\.idea|\.vscode|\.gradle|build)(\/|$)|(^|\/)\.DS_Store$/;

async function importZip(file) {
  let zip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch (e) {
    toast(t('zipInvalid'), { kind: 'err' });
    return;
  }
  const names = Object.keys(zip.files);
  // Strip one common top folder, as GitHub's and most zips have.
  const tops = new Set(names.map((n) => n.split('/')[0]));
  let strip = '';
  if (tops.size === 1 && names.every((n) => n.includes('/') || zip.files[n].dir)) strip = [...tops][0] + '/';
  const files = {};
  const dirs = [];
  for (const n of names) {
    const rel = n.startsWith(strip) ? n.slice(strip.length) : n;
    if (!rel || IGNORE.test(rel)) continue;
    const entry = zip.files[n];
    if (entry.dir) {
      dirs.push(rel.replace(/\/$/, ''));
      continue;
    }
    files[rel] = Store.decodeFile(rel, await entry.async('uint8array'));
  }
  if (!Object.keys(files).length) {
    toast(t('zipEmpty'), { kind: 'err' });
    return;
  }
  const isProject = files['capforge.yml'] !== undefined || files['rush.yml'] !== undefined;
  const ext = R.extensionClasses({ files });
  const name = (ext[0] && ext[0].name) || (strip ? strip.slice(0, -1) : file.name.replace(/\.zip$/i, ''));
  await createProject(name, files, dirs.filter((d) => !Object.keys(files).some((p) => p.startsWith(d + '/'))));
  if (!isProject) toast(t('notAProject'), { kind: 'err', timeout: 9000 });
  else toast(t('imported', name), { kind: 'ok' });
}

async function exportZip(dir = '') {
  if (!S.project) return;
  syncActive();
  const zip = new JSZip();
  const prefix = dir ? dir + '/' : '';
  for (const [p, v] of Object.entries(S.project.files)) {
    if (!p.startsWith(prefix)) continue;
    zip.file(p.slice(prefix.length), v, typeof v === 'string' ? {} : { binary: true });
  }
  for (const d of S.project.dirs || []) if (d.startsWith(prefix)) zip.folder(d.slice(prefix.length));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  download((dir ? R.baseName(dir) : S.project.name) + '.zip', blob);
}

// ---------------------------------------------------------------- projects

async function createProject(name, files, dirs = []) {
  if (S.project) {
    syncActive();
    scheduleSave.flush();
  }
  const p = { id: Store.newId(), name, files, dirs, builds: [], created: Date.now() };
  await Store.saveProject(p);
  await loadProject(p);
  return p;
}

async function openProject(id) {
  if (S.project && S.project.id === id) return;
  if (S.project) {
    syncActive();
    scheduleSave.flush();
  }
  const p = await Store.getProject(id);
  if (!p) {
    toast(t('projectMissing'), { kind: 'err' });
    return;
  }
  await loadProject(p);
}

async function loadProject(p) {
  p.dirs = p.dirs || [];
  p.builds = p.builds || [];
  S.project = p;
  S.docs.clear();
  S.noSync.clear();
  S.open = [];
  S.active = null;
  S.selected = null;
  S.expanded = new Set(['src', 'ios', 'assets']);
  S.knownPkg = R.manifestPackage(p);
  const main = R.mainPackage(p);
  if (main) {
    const parts = R.dirOfPackage(main).slice(0, -1).split('/');
    for (let i = 1; i <= parts.length; i++) S.expanded.add(parts.slice(0, i).join('/'));
  }
  S.settings.lastProject = p.id;
  saveSettings();
  $('#projectName').textContent = p.name;
  document.title = `${p.name} · CapForge Editor`;
  const ext = R.extensionClasses(p)[0];
  renderAll();
  if (ext) openFile(ext.path);
  else if (p.files['README.md'] !== undefined) openFile('README.md');
  else showWelcome();
  renderOutputs();
}

function projectsDialog() {
  const list = h('div');
  const m = modal({
    title: t('projects'), icon: 'folder_code', body: list, wide: false,
    foot: [
      h('button', { class: 'btn', onclick: () => { m.close(); $('#fileZip').click(); } }, icon('upload'), t('import')),
      h('button', { class: 'btn', onclick: () => { m.close(); examplesDialog(); } }, icon('auto_awesome_mosaic'), t('examples')),
      h('button', { class: 'btn primary', onclick: () => { m.close(); newProjectDialog(); } }, icon('add'), t('newProject')),
    ],
  });
  const render = async () => {
    list.innerHTML = '';
    const all = await Store.listProjects();
    if (!all.length) list.append(h('div', { class: 'empty', text: t('noProjects') }));
    for (const p of all) {
      const row = h('div', { class: 'proj-row' + (S.project && S.project.id === p.id ? ' current' : '') },
        icon('folder_code'),
        h('div', { class: 'grow' }, h('div', { text: p.name, style: { fontWeight: 600 } }),
          h('div', { class: 'meta', text: `${t('nFiles', p.count)} · ${t('edited')} ${fmtTime(p.updated)}` })),
        h('button', {
          class: 'icon-btn sm', title: t('rename'), onclick: async (e) => {
            e.stopPropagation();
            const name = await promptBox({ title: t('renameProject'), label: t('projectName'), value: p.name, validate: (v) => (!v ? t('nameRequired') : null) });
            if (!name) return;
            const full = await Store.getProject(p.id);
            full.name = name;
            await Store.saveProject(full);
            if (S.project && S.project.id === p.id) {
              S.project.name = name;
              $('#projectName').textContent = name;
              renderPanel();
            }
            render();
          },
        }, icon('edit')),
        h('button', {
          class: 'icon-btn sm', title: t('duplicate'), onclick: async (e) => {
            e.stopPropagation();
            const full = await Store.getProject(p.id);
            await Store.saveProject({ ...full, id: Store.newId(), name: full.name + ' ' + t('copySuffix'), builds: [] });
            render();
          },
        }, icon('content_copy')),
        h('button', {
          class: 'icon-btn sm', title: t('delete'), onclick: async (e) => {
            e.stopPropagation();
            if (!(await confirmBox(t('deleteProjectQ', p.name), { danger: true, ok: t('delete') }))) return;
            await Store.deleteProject(p.id);
            if (S.project && S.project.id === p.id) {
              S.project = null;
              S.open = [];
              S.active = null;
              S.docs.clear();
              $('#projectName').textContent = t('noProjectShort');
              renderAll();
              showWelcome();
            }
            render();
          },
        }, icon('delete')));
      row.addEventListener('click', () => {
        m.close();
        openProject(p.id);
      });
      list.append(row);
    }
  };
  render();
}

function newProjectDialog() {
  const name = h('input', { class: 'input', value: 'MyExtension', spellcheck: 'false' });
  const org = h('input', { class: 'input mono', value: S.settings.org || (S.user ? `io.github.${S.user.login.toLowerCase().replace(/[^a-z0-9_]/g, '')}` : 'com.example'), spellcheck: 'false' });
  const language = h('select', { class: 'select' }, h('option', { value: 'java', text: 'Java' }), h('option', { value: 'kotlin', text: 'Kotlin' }));
  const agents = h('input', { type: 'checkbox', checked: true });
  const preview = h('div', { class: 'preview-path' });
  const err = h('div', { class: 'hint', style: { color: 'var(--err)' } });
  const update = () => {
    const cls = pascalCase(name.value.trim() || 'MyExtension');
    const pkg = packageFor(org.value.trim(), cls);
    const ext = language.value === 'kotlin' ? 'kt' : 'java';
    preview.textContent = [
      `${cls}/`,
      '  capforge.yml',
      '  assets/icon.png',
      '  deps/',
      `  ios/${cls}.swift`,
      '  src/AndroidManifest.xml',
      `  src/${pkg.split('.').join('/')}/${cls}.${ext}`,
      '  src/proguard-rules.pro',
      agents.checked ? '  AGENTS.md, CLAUDE.md, .claude/skills/' : null,
    ].filter(Boolean).join('\n');
    const problems = [];
    if (!R.validClassName(cls)) problems.push(t('nameInvalid'));
    if (!R.validPackage(pkg)) problems.push(t('packageInvalid'));
    err.textContent = problems.join(' ');
    return !problems.length;
  };
  [name, org, language, agents].forEach((el) => el.addEventListener('input', update));
  update();
  const create = async () => {
    if (!update()) return;
    const cls = pascalCase(name.value.trim());
    S.settings.org = org.value.trim();
    saveSettings();
    const { files } = newProjectFiles({ name: cls, org: org.value.trim(), language: language.value, agents: agents.checked });
    m.close();
    await createProject(cls, files);
    toast(t('created', cls), { kind: 'ok' });
  };
  const m = modal({
    title: t('newProject'), icon: 'add_box',
    body: h('div', {},
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { text: t('extName') }), name, h('div', { class: 'hint', text: t('extNameHint') })),
        h('div', { class: 'field' }, h('label', { text: t('language') }), language)),
      h('div', { class: 'field' }, h('label', { text: t('organization') }), org, h('div', { class: 'hint', text: t('organizationHint') })),
      h('label', { class: 'check' }, agents, h('span', { text: t('agentFiles') })),
      h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', { text: t('structure') }), preview), err),
    foot: [h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }),
      h('button', { class: 'btn primary', onclick: create }, icon('add'), t('create'))],
  });
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') create();
  });
}

// ---------------------------------------------------------------- AI mode

const aiDraft = { request: '', name: '', reply: '' };

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function aiErrorText(e) {
  const m = String(e && e.message || e);
  if (m === 'empty') return t('aiErrEmpty');
  if (m === 'nojson') return t('aiErrNoJson');
  if (m.startsWith('json:')) return t('aiErrJson', m.slice(5));
  if (m === 'nofiles') return t('aiErrNoFiles');
  if (m.startsWith('missing:')) return t('aiErrMissing', m.slice(8));
  if (m === 'nosource') return t('aiErrNoSource');
  return m;
}

/** AI mode: a prompt for any AI chat, and the project from the JSON it answers. */
function aiDialog() {
  const request = h('textarea', { class: 'input', rows: 4, spellcheck: 'true', placeholder: t('aiRequestHint') });
  request.value = aiDraft.request;
  const name = h('input', { class: 'input', value: aiDraft.name, placeholder: t('aiNameAuto'), spellcheck: 'false' });
  const org = h('input', { class: 'input mono', value: S.settings.org || (S.user ? `io.github.${S.user.login.toLowerCase().replace(/[^a-z0-9_]/g, '')}` : 'com.example'), spellcheck: 'false' });
  const language = h('select', { class: 'select' }, h('option', { value: 'java', text: 'Java' }), h('option', { value: 'kotlin', text: 'Kotlin' }));
  language.value = S.settings.aiLanguage || 'java';
  const ios = h('input', { type: 'checkbox', checked: S.settings.aiIos !== false });
  const guide = h('input', { type: 'checkbox', checked: S.settings.aiGuide !== false });
  const prompt = h('textarea', { class: 'input mono ai-prompt', rows: 8, readonly: true, 'data-test': 'ai-prompt' });
  const size = h('span', { class: 'hint' });
  const copyBtn = h('button', { class: 'btn', disabled: true, 'data-test': 'ai-copy' }, icon('content_copy'), t('aiCopy'));
  const reply = h('textarea', { class: 'input mono', rows: 8, spellcheck: 'false', placeholder: t('aiReplyHint'), 'data-test': 'ai-reply' });
  reply.value = aiDraft.reply;
  const err = h('div', { class: 'hint ai-err', style: { color: 'var(--err)' } });

  const makePrompt = () => {
    aiDraft.request = request.value;
    aiDraft.name = name.value;
    S.settings.aiLanguage = language.value;
    S.settings.aiIos = ios.checked;
    S.settings.aiGuide = guide.checked;
    if (org.value.trim()) S.settings.org = org.value.trim();
    saveSettings();
    if (!request.value.trim()) {
      prompt.value = '';
      size.textContent = '';
      copyBtn.disabled = true;
      return;
    }
    prompt.value = buildPrompt({ request: request.value, name: name.value, org: org.value, language: language.value, ios: ios.checked, guide: guide.checked });
    size.textContent = t('aiSize', prompt.value.length.toLocaleString());
    copyBtn.disabled = false;
  };
  [request, name, org, language, ios, guide].forEach((el) => el.addEventListener('input', makePrompt));
  [language, ios, guide].forEach((el) => el.addEventListener('change', makePrompt));
  copyBtn.addEventListener('click', async () => {
    makePrompt();
    const ok = await copyText(prompt.value);
    toast(ok ? t('aiCopied') : t('aiCopyFailed'), { kind: ok ? 'ok' : 'err', icon: ok ? 'content_paste_go' : 'error' });
    if (!ok) prompt.select();
  });
  reply.addEventListener('input', () => { aiDraft.reply = reply.value; err.textContent = ''; });

  const create = async () => {
    let res;
    try {
      res = parseAiReply(reply.value, { language: language.value });
    } catch (e) {
      err.textContent = aiErrorText(e);
      reply.focus();
      return;
    }
    m.close();
    aiDraft.reply = '';
    await createProject(res.name, res.files);
    const moved = res.warnings.filter((w) => w.startsWith('moved:')).length;
    const skipped = res.warnings.filter((w) => w.startsWith('skip:')).map((w) => w.slice(5));
    toast(t('aiCreated', res.name), { kind: 'ok', icon: 'auto_awesome', timeout: 9000 });
    if (res.warnings.includes('noextension')) toast(t('aiNoExtension'), { kind: 'err', timeout: 12000 });
    if (moved) toast(t('aiMoved', moved), { icon: 'drive_file_move', timeout: 9000 });
    if (skipped.length) toast(t('aiSkipped', skipped.join(', ')), { icon: 'block', timeout: 12000 });
  };

  const m = modal({
    title: t('aiMode'), icon: 'auto_awesome', wide: true,
    body: h('div', { class: 'ai-mode' },
      h('p', { class: 'hint', text: t('aiLead') }),
      h('h3', { class: 'ai-step' }, h('span', { class: 'n', text: '1' }), t('aiStep1')),
      h('div', { class: 'field' }, h('label', { text: t('aiRequest') }), request),
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { text: t('extName') }), name),
        h('div', { class: 'field' }, h('label', { text: t('organization') }), org),
        h('div', { class: 'field' }, h('label', { text: t('language') }), language)),
      h('label', { class: 'check' }, ios, h('span', { text: t('aiIos') })),
      h('label', { class: 'check' }, guide, h('span', { text: t('aiGuide') })),
      h('h3', { class: 'ai-step' }, h('span', { class: 'n', text: '2' }), t('aiStep2')),
      prompt,
      h('div', { class: 'ai-actions' }, copyBtn, size),
      h('h3', { class: 'ai-step' }, h('span', { class: 'n', text: '3' }), t('aiStep3')),
      reply, err),
    foot: [h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }),
      h('button', { class: 'btn primary', onclick: create, 'data-test': 'ai-create' }, icon('auto_awesome'), t('aiCreate'))],
  });
  makePrompt();
  request.focus();
}

function examplesDialog() {
  const grid = h('div', { class: 'cards' });
  const m = modal({ title: t('examples'), icon: 'auto_awesome_mosaic', wide: true, body: h('div', {}, h('p', { text: t('examplesLead') }), grid) });
  for (const ex of exampleList()) {
    grid.append(cardBtn(ex.icon, ex.title[lang()] || ex.title.en, ex.about[lang()] || ex.about.en, async () => {
      m.close();
      const { files, name } = exampleFiles(ex.id);
      await createProject(name, files);
      toast(t('exampleOpened', ex.title[lang()] || ex.title.en), { kind: 'ok' });
    }, ex.tags));
  }
}

// ---------------------------------------------------------------- right panel

function renderPanel() {
  const panel = $('#panel');
  panel.classList.toggle('hidden-panel', !S.settings.panel);
  const body = $('#panelBody');
  body.innerHTML = '';
  if (!S.project) {
    body.append(h('div', { class: 'empty', text: t('noProject') }));
    return;
  }
  const p = S.project;
  // Name
  const nameIn = h('input', { class: 'input', value: p.name });
  nameIn.addEventListener('change', () => {
    p.name = nameIn.value.trim() || p.name;
    $('#projectName').textContent = p.name;
    touch();
  });
  body.append(section('badge', t('project'), h('div', { class: 'field' }, h('label', { text: t('projectName') }), nameIn)));

  // Package
  const main = R.mainPackage(p) || '';
  const pkgIn = h('input', { class: 'input mono', value: main, spellcheck: 'false' });
  const apply = h('button', { class: 'btn', disabled: true }, icon('auto_fix_high'), t('apply'));
  pkgIn.addEventListener('input', () => {
    const v = pkgIn.value.trim();
    apply.disabled = !R.validPackage(v) || v === main;
    pkgIn.classList.toggle('invalid', !!v && !R.validPackage(v));
  });
  apply.addEventListener('click', () => renamePackageCommand(main, pkgIn.value.trim()));
  pkgIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !apply.disabled) apply.click();
  });
  body.append(section('package_2', t('mainPackage'),
    h('div', { class: 'field' }, pkgIn, h('div', { class: 'hint', text: t('mainPackageHint') })), apply));

  // Config
  const cfgPath = R.configPath(p);
  if (cfgPath) {
    const cfg = p.files[cfgPath];
    const ver = h('input', { class: 'input mono', value: R.yamlScalar(cfg, 'version').replace(/^['"]|['"]$/g, '') });
    const sdk = h('input', { class: 'input mono', type: 'number', min: 7, max: 36, value: R.yamlScalar(cfg, 'min_sdk') });
    const setVal = (key, v, quote) => {
      const text = R.setYamlScalar(p.files[cfgPath], key, v, quote);
      p.files[cfgPath] = text;
      const doc = S.docs.get(cfgPath);
      if (doc) {
        S.applying = true;
        updateDocText(doc, text);
        S.applying = false;
      }
      touch();
    };
    ver.addEventListener('change', () => setVal('version', ver.value.trim(), true));
    sdk.addEventListener('change', () => setVal('min_sdk', sdk.value.trim(), false));
    const sec = section('settings_applications', t('config'),
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { text: t('version') }), ver),
        h('div', { class: 'field' }, h('label', { text: 'min_sdk' }), sdk)),
      h('div', { class: 'kv' }, h('span', { text: t('file') }), h('a', { href: '#', text: cfgPath, onclick: (e) => { e.preventDefault(); openFile(cfgPath); } })),
      h('div', { class: 'kv' }, h('span', { text: t('dependencies') }), h('span', { text: String(R.yamlList(cfg, 'dependencies').length) })),
      h('div', { class: 'kv' }, h('span', { text: t('assets') }), h('span', { text: String(R.yamlList(cfg, 'assets').length) })));
    if (cfgPath === 'rush.yml') {
      sec.append(h('div', { class: 'notice info', style: { marginTop: '10px' } }, icon('info'), h('span', { text: t('rushYml') })),
        h('button', {
          class: 'btn', onclick: () => movePathCommand('rush.yml', 'capforge.yml', false),
        }, icon('drive_file_rename_outline'), t('convertYml')));
    }
    body.append(sec);
    body.append(librariesSection(cfgPath));
  }

  // Extensions
  const exts = R.extensionClasses(p);
  const list = h('div');
  for (const e of exts) {
    const swift = p.files[`ios/${e.name}.swift`] !== undefined;
    const row = h('div', { class: 'ext-item', title: e.path },
      icon(e.path.endsWith('.kt') ? 'code' : 'coffee'), h('span', { class: 'grow', text: e.name }),
      swift ? h('span', { class: 'ms ok', title: t('iosReady'), text: 'phone_iphone' })
        : h('button', {
          class: 'btn', title: t('createSwift'), onclick: (ev) => {
            ev.stopPropagation();
            createSwift(e.name);
          },
        }, icon('add'), 'iOS'));
    row.addEventListener('click', () => openFile(e.path));
    list.append(row);
  }
  if (!exts.length) list.append(h('div', { class: 'hint', text: t('pNoExtension') }));
  body.append(section('extension', t('extensions'), list));

  // Builds
  const hist = h('div');
  for (const b of (p.builds || []).slice(-6).reverse()) {
    hist.append(h('div', { class: 'history-item' },
      h('span', { class: 'ms', style: { color: b.outcome === 'success' ? 'var(--ok)' : 'var(--err)' }, text: b.outcome === 'success' ? 'check_circle' : 'cancel' }),
      h('span', { class: 'grow', text: fmtTime(b.time) }),
      h('span', { class: 'hint', text: b.seconds ? `${b.seconds}s` : '' }),
      b.url ? h('a', { href: b.url, target: '_blank', rel: 'noopener', title: t('openRun') }, icon('open_in_new', 'small')) : null));
  }
  if (!(p.builds || []).length) hist.append(h('div', { class: 'hint', text: t('noBuilds') }));
  body.append(section('build_circle', t('buildOptions'), buildOptionsForm({ compact: true })));
  body.append(section('history', t('builds'), hist));
  body.append(h('a', { class: 'btn', href: STUDIO_URL, target: '_blank', rel: 'noopener', title: t('studioAbout'), style: { width: '100%', justifyContent: 'center', marginBottom: '8px' } }, icon('phone_android'), t('testIt')));
  body.append(h('a', { class: 'btn ghost', href: DONATE_URL, target: '_blank', rel: 'noopener', style: { width: '100%', justifyContent: 'center' } }, icon('volunteer_activism'), t('donate')));
}

// ---------------------------------------------------------------- external libraries

/** Brings open documents, tabs and the tree in line after files changed in code. */
function refreshFiles(paths) {
  for (const p of paths) {
    const doc = S.docs.get(p);
    const v = S.project.files[p];
    if (doc && typeof v === 'string') {
      S.applying = true;
      updateDocText(doc, v);
      S.applying = false;
    } else if (doc) S.docs.delete(p);
    if (p.startsWith('deps/')) S.expanded.add('deps');
  }
  S.open = S.open.filter((p) => S.project.files[p] !== undefined);
  if (S.active && S.project.files[S.active] === undefined) {
    S.active = S.open[0] || null;
    if (S.active) showDoc(S.active);
    else showWelcome();
  }
  touch();
  renderAll();
}

function libConfig() {
  const cfgPath = R.configPath(S.project);
  if (!cfgPath) toast(t('pNoConfig'), { kind: 'err' });
  return cfgPath;
}

/** Reads a coordinate typed or pasted in any common form: Gradle, Maven XML or plain. */
function parseCoordinate(text) {
  const s = String(text || '').trim();
  const xml = (tag) => (new RegExp(`<${tag}>\\s*([^<\\s]+)\\s*</${tag}>`).exec(s) || [])[1];
  if (/<artifactId>/.test(s)) {
    const g = xml('groupId');
    const a = xml('artifactId');
    const v = xml('version');
    return g && a && v ? `${g}:${a}:${v}` : s;
  }
  const quoted = /['"]([^'"\s]+:[^'"\s]+:[^'"\s]+)['"]/.exec(s);
  if (quoted) return quoted[1].replace(/@(aar|jar)$/, '');
  return s.replace(/@(aar|jar)$/, '');
}

const KIND_ICON = { maven: 'deployed_code', url: 'link', file: 'draft' };

function addLibraryCommand(lib, { quiet = false } = {}) {
  const cfgPath = libConfig();
  if (!cfgPath) return false;
  const snap = snapshot();
  const changed = L.addLibrary(S.project, cfgPath, lib);
  refreshFiles(changed);
  if (!quiet) {
    toast(t('libAdded', lib.dep, cfgPath), {
      icon: 'library_add', kind: 'ok', timeout: 9000,
      action: { label: t('undo'), run: () => restore(snap) },
    });
  }
  return true;
}

async function removeLibraryCommand(dep) {
  const cfgPath = libConfig();
  if (!cfgPath) return;
  const ok = await confirmBox(t('libRemoveQ', dep), { ok: t('delete'), danger: true, title: t('libRemove') });
  if (!ok) return;
  const snap = snapshot();
  const changed = L.removeLibrary(S.project, cfgPath, dep);
  refreshFiles(changed);
  toast(t('libRemoved', dep), { icon: 'delete', action: { label: t('undo'), run: () => restore(snap) } });
}

function setScopeCommand(dep, scope) {
  const cfgPath = libConfig();
  if (!cfgPath) return;
  L.setScope(S.project, cfgPath, dep, scope);
  refreshFiles([cfgPath]);
}

function scopeSelect(value, onChange) {
  const sel = h('select', { class: 'select input', title: t('libScopeHint') });
  for (const s of L.SCOPES) sel.append(h('option', { value: s, text: t('scope_' + s), selected: s === value }));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

/** The Libraries section of the project panel. */
function librariesSection(cfgPath) {
  const libs = L.libraries(S.project, cfgPath);
  const list = h('div', { class: 'libs' });
  for (const lib of libs) {
    const lookup = L.needsLookup(lib.dep, S.project);
    const auto = lookup && currentBuildOptions().autolibs;
    const missing = !auto && (lookup || (lib.kind === 'file' && !lib.present));
    const sub = auto ? t('libFromMaven')
      : lib.kind === 'url' ? (lib.present ? t('libFromUrlHere') : t('libFromUrlLater'))
      : lib.kind === 'file' ? (missing ? t('libMissingFile') : 'deps/' + lib.dep)
      : lookup ? t('libNoVersion') : t('kind_maven');
    const row = h('div', { class: 'lib-item' + (missing ? ' bad' : ''), title: lib.url || lib.dep },
      icon(missing ? 'error' : auto ? 'travel_explore' : KIND_ICON[lib.kind], 'small'),
      h('div', { class: 'grow lib-text' }, h('div', { class: 'lib-name', text: lib.dep }), h('div', { class: 'hint', text: sub })),
      scopeSelect(lib.scope, (v) => setScopeCommand(lib.dep, v)),
      h('button', { class: 'icon-btn sm', title: t('libRemove'), onclick: () => removeLibraryCommand(lib.dep) }, icon('delete')));
    if (lib.kind === 'file' && lib.present) {
      row.querySelector('.lib-name').addEventListener('click', () => {
        S.selected = 'deps/' + lib.dep;
        S.expanded.add('deps');
        renderTree();
        scrollToNode('deps/' + lib.dep);
      });
    }
    list.append(row);
  }
  if (!libs.length) list.append(h('div', { class: 'hint', text: t('libNone') }));
  return section('library_books', t('libraries'), list,
    h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => libraryDialog() }, icon('library_add'), t('addLibrary')));
}

async function fetchLibrary(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal, mode: 'cors', credentials: 'omit' });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    // JARs and AARs are zip files.
    return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b ? bytes : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Adds a library by Maven coordinate, web address or file. */
function libraryDialog(tab = 'maven') {
  const cfgPath = libConfig();
  if (!cfgPath) return;
  const deps = L.listItems(S.project.files[cfgPath], 'dependencies');
  let current = tab;
  const err = h('div', { class: 'hint lib-err' });
  const fail = (text) => {
    err.textContent = text;
    err.style.color = 'var(--err)';
  };
  let scope = 'private';
  const scopeBox = h('div', { class: 'field' }, h('label', { text: t('libScope') }),
    scopeSelect(scope, (v) => { scope = v; scopeHint.textContent = t('scopeHint_' + v); }));
  const scopeHint = h('div', { class: 'hint', text: t('scopeHint_private') });
  scopeBox.append(scopeHint);

  // Maven
  const coord = h('input', { class: 'input mono', placeholder: 'com.google.code.gson:gson:2.13.1', spellcheck: 'false', autocomplete: 'off' });
  const repo = h('input', { class: 'input mono', placeholder: 'https://jitpack.io', spellcheck: 'false', autocomplete: 'off' });
  const search = h('a', { href: 'https://central.sonatype.com/', target: '_blank', rel: 'noopener', class: 'lib-search' }, icon('travel_explore', 'small'), t('libSearch'));
  coord.addEventListener('input', () => {
    const q = coord.value.trim().split(':').slice(0, 2).join(' ');
    search.href = 'https://central.sonatype.com/search?q=' + encodeURIComponent(q);
  });
  const mavenPane = h('div', {},
    h('div', { class: 'field' }, h('label', { text: t('libCoordinate') }), coord, h('div', { class: 'hint', text: t('libCoordHint') })),
    search,
    h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', { text: t('libRepo') }), repo, h('div', { class: 'hint', text: t('libRepoHint') })));

  // Web address
  const url = h('input', { class: 'input mono', placeholder: 'https://example.com/libs/my-library-1.0.jar', spellcheck: 'false', autocomplete: 'off' });
  const urlName = h('input', { class: 'input mono', placeholder: 'my-library-1.0.jar', spellcheck: 'false', autocomplete: 'off' });
  url.addEventListener('input', () => {
    const n = L.fileNameFromUrl(url.value.trim());
    if (n) urlName.value = n;
  });
  const urlPane = h('div', {},
    h('div', { class: 'field' }, h('label', { text: t('libUrl') }), url, h('div', { class: 'hint', text: t('libUrlHint') })),
    h('div', { class: 'field' }, h('label', { text: t('libFileName') }), urlName));

  // File from the computer
  const picked = [];
  const pickedList = h('div', { class: 'hint' });
  const fileIn = h('input', { type: 'file', accept: '.jar,.aar', multiple: true, style: { display: 'none' } });
  fileIn.addEventListener('change', () => {
    picked.splice(0, picked.length, ...fileIn.files);
    pickedList.textContent = picked.map((f) => `${f.name} (${fmtSize(f.size)})`).join(', ');
  });
  const filePane = h('div', {},
    h('button', { class: 'btn', onclick: () => fileIn.click() }, icon('upload_file'), t('libChoose')), fileIn,
    h('div', { class: 'hint', style: { marginTop: '8px' }, text: t('libFileHint') }), pickedList);

  const panes = { maven: mavenPane, url: urlPane, file: filePane };
  const tabs = h('div', { class: 'seg' });
  for (const [id, ic] of [['maven', 'deployed_code'], ['url', 'link'], ['file', 'upload_file']]) {
    const b = h('button', { class: 'seg-btn' + (id === current ? ' on' : ''), 'data-tab': id }, icon(ic, 'small'), t('libTab_' + id));
    b.addEventListener('click', () => {
      current = id;
      for (const x of tabs.children) x.classList.toggle('on', x.dataset.tab === id);
      for (const [k, p] of Object.entries(panes)) p.classList.toggle('hidden', k !== id);
      err.textContent = '';
    });
    tabs.append(b);
  }
  for (const [k, p] of Object.entries(panes)) p.classList.toggle('hidden', k !== current);

  const addBtn = h('button', { class: 'btn primary' }, icon('library_add'), t('addLibrary'));
  addBtn.addEventListener('click', async () => {
    err.textContent = '';
    if (current === 'maven') {
      const dep = parseCoordinate(coord.value);
      if (!L.validCoordinate(dep)) return fail(t('libBadCoord'));
      if (deps.includes(dep)) return fail(t('libExists', dep));
      const r = repo.value.trim();
      if (r && !L.validUrl(r)) return fail(t('libBadRepo'));
      addLibraryCommand({ kind: 'maven', dep, scope, repository: r || undefined });
      m.close();
    } else if (current === 'url') {
      const u = url.value.trim();
      const name = urlName.value.trim();
      if (!L.validUrl(u)) return fail(t('libBadUrl'));
      if (!L.validLibFile(name)) return fail(t('libBadFile'));
      if (deps.includes(name)) return fail(t('libExists', name));
      addBtn.disabled = true;
      err.style.color = '';
      err.textContent = t('libDownloading');
      const bytes = await fetchLibrary(u);
      addLibraryCommand({ kind: 'url', dep: name, url: u, bytes: bytes || undefined, scope });
      toast(bytes ? t('libDownloaded', name, fmtSize(bytes.length)) : t('libDeferred', name), { icon: bytes ? 'download_done' : 'schedule', timeout: 9000 });
      m.close();
    } else {
      if (!picked.length) return fail(t('libPickFirst'));
      const bad = picked.find((f) => !L.validLibFile(f.name));
      if (bad) return fail(t('libBadFile') + ' ' + bad.name);
      const cfg = libConfig();
      const snap = snapshot();
      const changed = new Set();
      for (const f of picked) {
        const bytes = await readFileBytes(f);
        for (const p of L.addLibrary(S.project, cfg, { kind: 'file', dep: f.name, bytes, scope })) changed.add(p);
      }
      refreshFiles([...changed]);
      toast(t('libAdded', picked.map((f) => f.name).join(', '), cfg), { icon: 'library_add', kind: 'ok', action: { label: t('undo'), run: () => restore(snap) } });
      m.close();
    }
  });
  const m = modal({
    title: t('addLibrary'), icon: 'library_add', wide: true,
    body: h('div', {}, tabs, mavenPane, urlPane, filePane, h('div', { style: { marginTop: '14px' } }, scopeBox), err),
    foot: [h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }), addBtn],
  });
  for (const i of [coord, repo, url, urlName]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') addBtn.click(); });
}

// ---------------------------------------------------------------- build options

let resolverText = null;
/** web/js/resolve_libs.py, which the build runs to find libraries on Maven. */
async function resolverScript() {
  if (resolverText === null) {
    try {
      const res = await fetch(new URL('./resolve_libs.py', import.meta.url));
      resolverText = res.ok ? await res.text() : '';
    } catch {
      resolverText = '';
    }
  }
  return resolverText;
}

/** Writes the libraries the build found on Maven into capforge.yml. */
function applyFoundLibraries(found) {
  const cfgPath = libConfig();
  if (!cfgPath || !Array.isArray(found) || !found.length) return;
  const before = S.project.files[cfgPath];
  const after = L.applyResolved(before, found);
  for (const f of found) {
    if (f.to) log(t('libFound', f.from, f.to, f.source || 'Maven'), 's');
    else log(t('libNotFound', f.from), 'e');
  }
  if (after !== before) {
    S.project.files[cfgPath] = after;
    refreshFiles([cfgPath]);
    toast(t('libsFoundToast', found.filter((f) => f.to).length), { kind: 'ok', icon: 'travel_explore', timeout: 9000 });
  }
}

function currentBuildOptions() {
  return L.buildOptions(S.settings.buildOpts || {});
}

function hasUrlDownloads() {
  if (!S.project) return false;
  const urls = L.parseUrls(S.project.files[L.URLS_FILE]);
  return Object.keys(urls).some((n) => S.project.files['deps/' + n] === undefined);
}

/** Checkboxes for the build options, with the terminal commands they stand for. */
function buildOptionsForm({ compact = false } = {}) {
  const opts = currentBuildOptions();
  const cmd = h('pre', { class: 'cmd-preview' });
  const showCmd = () => { cmd.textContent = L.buildCommands(currentBuildOptions(), { downloads: hasUrlDownloads() }).join('\n'); };
  const box = h('div', { class: 'build-opts' });
  for (const o of L.BUILD_OPTIONS) {
    const input = h('input', { type: 'checkbox', checked: opts[o.id] });
    input.addEventListener('change', () => {
      S.settings.buildOpts = { ...currentBuildOptions(), [o.id]: input.checked };
      saveSettings();
      showCmd();
      if (o.id === 'autolibs' && S.project) {
        refreshProblems();
        renderPanel();
      }
      for (const other of document.querySelectorAll(`.build-opts input[data-opt="${o.id}"]`)) if (other !== input) other.checked = input.checked;
    });
    input.dataset.opt = o.id;
    box.append(h('label', { class: 'check opt', title: t('optHint_' + o.id) }, input,
      h('span', {}, h('span', { text: t('opt_' + o.id) }), compact ? null : h('span', { class: 'hint opt-hint', text: t('optHint_' + o.id) }))));
  }
  showCmd();
  box.append(h('div', { class: 'hint', text: t('terminalSame') }), cmd);
  return box;
}

function buildOptionsDialog() {
  const m = modal({
    title: t('buildOptions'), icon: 'build_circle',
    body: h('div', {}, buildOptionsForm(), h('h3', { class: 'opts-title', text: t('afterBuild') }), afterBuildForm()),
    foot: [h('button', { class: 'btn', text: t('close'), onclick: () => m.close() }),
      h('button', { class: 'btn primary', onclick: () => { m.close(); build(); } }, icon('construction'), t('build'))],
  });
}

function section(ic, title, ...children) {
  return h('div', { class: 'panel-section' }, h('h3', {}, icon(ic, 'small'), title), ...children);
}

// ---------------------------------------------------------------- problems

const refreshProblems = debounce(() => {
  if (!S.project) {
    S.problems = [];
  } else {
    S.problems = R.checkProject(S.project, t, { autolibs: currentBuildOptions().autolibs });
  }
  renderProblems();
}, 400);

function renderProblems() {
  const box = $('#bpProblems');
  box.innerHTML = '';
  const badge = $('#problemCount');
  const built = buildProblems();
  const errors = [...built, ...S.problems].filter((p) => p.level === 'error').length;
  const total = built.length + S.problems.length;
  badge.textContent = String(total);
  badge.className = 'badge' + (errors ? ' err' : total ? ' warn' : '');
  placeBuildProblems();
  if (built.length) {
    box.append(buildProblemsHead(built));
    for (const it of built) box.append(buildProblemRow(it));
    if (S.problems.length) box.append(h('div', { class: 'prob-head' }, icon('checklist', 'small'), h('span', { class: 'grow', text: t('projectChecks') })));
  }
  if (!total) {
    box.append(h('div', { class: 'empty', text: t('noProblems') }));
    return;
  }
  for (const pr of S.problems) {
    const row = h('div', { class: 'prob ' + pr.level }, icon(pr.level === 'error' ? 'error' : pr.level === 'info' ? 'travel_explore' : 'warning'),
      h('span', { text: pr.text }), pr.path ? h('span', { class: 'where', text: pr.path }) : null);
    if (pr.path) row.addEventListener('click', () => openFile(pr.path));
    box.append(row);
  }
}

// ---------------------------------------------------------------- problems found by the build

function afterBuild() {
  return B.afterBuildOptions(S.settings.afterBuild || {});
}

/** The compiler's messages that the Problems panel shows, by the user's options. */
function buildProblems() {
  const opts = afterBuild();
  if (!opts.problems || !S.buildResult || !S.project || S.buildResult.project !== S.project.id) return [];
  return S.buildResult.items.filter((it) => it.level === 'error' || opts.warnings);
}

/** Keeps what the build said about the project, with places in the text of now. */
function setBuildResult(result) {
  clearBuildMarks();
  S.buildResult = result;
  if (result) {
    for (const it of result.items) {
      if (it.line === null) continue;
      const built = result.sent[it.path];
      const now = S.project.files[it.path];
      if (typeof built !== 'string' || typeof now !== 'string') continue;
      it.code = built.split('\n')[it.line - 1];
      it.line = B.findLine(built, now, it.line).line;
    }
    delete result.sent;
  }
  renderProblems();
}

function clearBuildMarks() {
  for (const it of (S.buildResult && S.buildResult.items) || []) unmark(it);
}

function unmark(it) {
  if (!it.mark) return;
  it.mark.doc.removeLineClass(it.mark.handle, 'wrap', 'cf-line-' + it.level);
  if (it.mark.text) it.mark.text.clear();
  it.mark = null;
}

/** Follows the lines of the problems while the user edits, and marks them in the code. */
function placeBuildProblems() {
  if (!S.buildResult) return;
  const shown = buildProblems();
  const opts = afterBuild();
  for (const it of S.buildResult.items) {
    if (it.line === null || !it.path) continue;
    if (it.mark) {
      const path = docPath(it.mark.doc);
      const n = it.mark.doc.getLineNumber(it.mark.handle);
      if (path) it.path = path;
      if (path && n !== null) it.line = n + 1;
      else unmark(it); // the line was deleted, or an undo replaced the document
    }
    if (S.project && S.project.files[it.path] === undefined) {
      const moved = B.projectPath(R.baseName(it.path), S.project.files); // an undone rename
      if (moved) it.path = moved.path;
    }
    const text = S.project && S.project.files[it.path];
    if (typeof text !== 'string' || !shown.includes(it)) {
      unmark(it);
      continue;
    }
    const code = text.split('\n')[it.line - 1];
    it.edited = code !== it.code;
    if (!it.mark) {
      const doc = docFor(it.path);
      if (it.line > doc.lineCount()) continue;
      it.mark = { doc, handle: doc.getLineHandle(it.line - 1), text: null };
    }
    const { doc, handle } = it.mark;
    const show = opts.mark && !it.edited;
    doc[show ? 'addLineClass' : 'removeLineClass'](handle, 'wrap', 'cf-line-' + it.level);
    if (!show && it.mark.text) {
      it.mark.text.clear();
      it.mark.text = null;
    } else if (show && !it.mark.text && it.col !== null) {
      const line = it.line - 1;
      it.mark.text = doc.markText({ line, ch: it.col - 1 }, { line, ch: it.col - 1 + it.len }, { className: 'cf-text-' + it.level, attributes: { title: it.text } });
    }
  }
}

function buildProblemsHead(items) {
  const r = S.buildResult;
  const errors = items.filter((p) => p.level === 'error').length;
  const parts = [t('lastBuild', fmtTime(r.time))];
  if (errors) parts.push(t('logErrors', errors));
  if (items.length > errors) parts.push(t('logWarnings', items.length - errors));
  return h('div', { class: 'prob-head' }, icon('construction', 'small'), h('span', { class: 'grow', text: parts.join(' \u00b7 ') }),
    r.log ? h('button', { class: 'icon-btn sm', title: t('saveLog'), 'aria-label': t('saveLog'), onclick: saveBuildLog }, icon('download')) : null,
    h('button', { class: 'icon-btn sm', title: t('afterBuild'), 'aria-label': t('afterBuild'), onclick: () => afterBuildDialog() }, icon('tune')),
    r.url ? h('a', { class: 'btn sm', href: r.url, target: '_blank', rel: 'noopener' }, icon('open_in_new'), t('fullLog')) : null);
}

function buildProblemRow(it) {
  const there = S.project.files[it.path] !== undefined;
  const where = it.path ? it.path + (it.line !== null ? ':' + it.line + (it.col !== null && !it.edited ? ':' + it.col : '') : '') : '';
  const row = h('div', { class: 'prob built ' + it.level + (it.edited ? ' edited' : ''), title: where },
    icon(it.level === 'error' ? 'error' : 'warning'),
    h('div', { class: 'grow' }, h('div', { class: 'msg', text: it.text }), it.detail ? h('pre', { class: 'detail', text: it.detail }) : null,
      it.edited ? h('div', { class: 'hint', text: t('editedSince') }) : null),
    it.path ? h('span', { class: 'where', text: R.baseName(it.path) + where.slice(it.path.length) }) : null);
  if (there) {
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.addEventListener('click', () => openBuildProblem(it));
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') openBuildProblem(it);
    });
  } else {
    row.classList.add('still');
  }
  return row;
}

function openBuildProblem(it) {
  placeBuildProblems();
  openFile(it.path, it.line === null ? {} : { line: it.line - 1, ch: it.edited || it.col === null ? 0 : it.col - 1, len: it.edited || it.col === null ? 0 : it.len });
}

function saveBuildLog() {
  const r = S.buildResult;
  if (r && r.log) download('build.log', new TextEncoder().encode(B.stripAnsi(r.log)));
}

/** Errors for the Problems panel when a build failed, even if it stopped before compiling. */
async function readBuildProblems(builder, result, ok) {
  const items = B.parseBuildLog(result.log, S.building.sent);
  if (ok || items.some((it) => it.level === 'error')) return items;
  const plain = (text, detail = '') => ({ level: 'error', text, detail, path: null, line: null, col: null, len: 0 });
  const job = (result.jobs || []).find((j) => j.conclusion && j.conclusion !== 'success') || (result.jobs || [])[0];
  const step = job && (job.steps || []).find((s) => s.conclusion === 'failure');
  const notes = job ? await builder.annotations(job.id) : [];
  if (notes.length) return [...notes.map((n) => plain(n)), ...items];
  return [plain(step ? t('stepFailed', step.name) : t('buildFailedShort'), B.lastLines(result.log)), ...items];
}

/** The console lines that say how to run the same build in a terminal. */
function logCompare(result, opts) {
  log(t('compareHead', result.cli || '?'), 'i');
  log('  capforge --version' + (result.cli ? '   # ' + result.cli : ''), 't');
  for (const c of L.buildCommands(opts, { downloads: hasUrlDownloads() })) log('  ' + c + (/ build\b/.test(c) ? ' 2>&1 | tee build.log' : ''), 't');
  if (result.log) {
    const line = log('');
    line.lastChild.append(h('a', { class: 'loc', text: t('saveLog'), onclick: saveBuildLog }));
  }
}

/** Checkboxes for what happens when a build ends. */
function afterBuildForm() {
  const opts = afterBuild();
  const box = h('div', { class: 'build-opts after-build' });
  for (const o of B.AFTER_BUILD_OPTIONS) {
    const input = h('input', { type: 'checkbox', checked: opts[o.id] });
    input.dataset.after = o.id;
    input.addEventListener('change', () => {
      S.settings.afterBuild = { ...afterBuild(), [o.id]: input.checked };
      saveSettings();
      renderProblems();
    });
    box.append(h('label', { class: 'check opt' }, input,
      h('span', {}, h('span', { text: t('after_' + o.id) }), h('span', { class: 'hint opt-hint', text: t('afterHint_' + o.id) }))));
  }
  return box;
}

function afterBuildDialog() {
  const m = modal({
    title: t('afterBuild'), icon: 'tune', body: afterBuildForm(),
    foot: [h('button', { class: 'btn primary', text: t('close'), onclick: () => m.close() })],
  });
}

// ---------------------------------------------------------------- search

const runSearch = debounce(() => {
  const q = $('#searchInput').value;
  const box = $('#searchResults');
  box.innerHTML = '';
  if (!S.project || q.length < 2) return;
  const ql = q.toLowerCase();
  let total = 0;
  const nameHits = Object.keys(S.project.files).filter((p) => R.baseName(p).toLowerCase().includes(ql));
  if (nameHits.length) {
    box.append(h('div', { class: 'sr-file' }, icon('draft', 'small'), t('fileNames')));
    for (const p of nameHits.slice(0, 30)) {
      const el = h('span', { class: 'sr-line', text: p });
      el.addEventListener('click', () => openFile(p));
      box.append(el);
    }
  }
  for (const [path, text] of Object.entries(S.project.files)) {
    if (typeof text !== 'string' || total > 400) continue;
    const lines = text.split('\n');
    const hits = [];
    lines.forEach((line, i) => {
      const at = line.toLowerCase().indexOf(ql);
      if (at >= 0) hits.push([i, at, line]);
    });
    if (!hits.length) continue;
    total += hits.length;
    const [ic, cls] = fileKind(path);
    box.append(h('div', { class: 'sr-file', title: path }, icon(ic, 'ficon small ' + cls), path, h('span', { class: 'badge', text: String(hits.length) })));
    for (const [i, at, line] of hits.slice(0, 50)) {
      const start = Math.max(0, at - 30);
      const el = h('span', { class: 'sr-line' });
      el.innerHTML = `<span class="ln">${i + 1}</span>${esc(line.slice(start, at))}<mark>${esc(line.slice(at, at + q.length))}</mark>${esc(line.slice(at + q.length, at + q.length + 80))}`;
      el.addEventListener('click', () => openFile(path, { line: i, ch: at, len: q.length }));
      box.append(el);
    }
  }
  if (!box.children.length) box.append(h('div', { class: 'empty', text: t('noResults') }));
}, 200);

// ---------------------------------------------------------------- console and build

function log(text, cls = '') {
  const c = $('#console');
  const time = new Date().toLocaleTimeString(lang() === 'pt' ? 'pt-BR' : 'en-US', { hour12: false });
  const line = h('div', {}, h('span', { class: 't', text: time + '  ' }), h('span', { class: cls, text }));
  c.append(line);
  c.scrollTop = c.scrollHeight;
  return line;
}

const LOC_RE = /((?:src|ios|assets|deps|res)\/[\w./$-]+?\.(?:java|kt|swift|xml|yml|pro)|capforge\.yml|rush\.yml)(?::(\d+))?(?::(\d+))?/g;

/** Build logs are shown unless the user hid them. */
function logsShown() {
  return S.settings.showLogs !== false;
}

function setLogsShown(show) {
  S.settings.showLogs = show;
  saveSettings();
  applyLogsShown();
}

function applyLogsShown() {
  const show = logsShown();
  $$('#console .build-log').forEach((b) => {
    b.classList.toggle('collapsed', !show);
    b.querySelector('.log-head').setAttribute('aria-expanded', String(show));
  });
  const btn = $('#btnToggleLog');
  if (btn) {
    btn.querySelector('.ms').textContent = show ? 'visibility' : 'visibility_off';
    btn.title = t(show ? 'hideLogs' : 'showLogs');
    btn.setAttribute('aria-pressed', String(!show));
  }
}

/** Fixes the editor can make for errors in the build log. */
function offerLogFixes(text) {
  const m = /minSdkVersion (\d+) cannot be smaller than version (\d+) declared in library \S*?\/([^/\s]+)\/AndroidManifest\.xml/.exec(text || '')
    || /minSdkVersion (\d+) cannot be smaller than version (\d+)/.exec(text || '');
  const cfgPath = libConfig();
  if (!m || !cfgPath) return;
  const need = m[2];
  log(t('fixMinSdk', m[1], need, m[3] || '?'), 'w');
  toast(t('fixMinSdkToast', need), {
    kind: 'err', icon: 'build', timeout: 30000,
    action: {
      label: t('fixMinSdkAction', need),
      run: () => {
        S.project.files[cfgPath] = R.setYamlScalar(S.project.files[cfgPath], 'min_sdk', need);
        refreshFiles([cfgPath]);
        touch();
        renderPanel();
        toast(t('fixMinSdkDone', need), { kind: 'ok' });
      },
    },
  });
}

function logBuildOutput(text) {
  const c = $('#console');
  const clean = text.replace(/\x1b\[[0-9;]*m/g, '').replace(/\n+$/, '');
  const lines = clean.split('\n');
  const body = h('div', { class: 'log-body' });
  const label = h('span', { class: 'log-label' });
  const head = h('button', { class: 'log-head', type: 'button', 'aria-expanded': String(logsShown()) },
    icon('chevron_right', 'chev'), label);
  const box = h('div', { class: 'build-log' + (logsShown() ? '' : ' collapsed') }, head, body);
  head.addEventListener('click', () => {
    box.classList.toggle('collapsed');
    head.setAttribute('aria-expanded', String(!box.classList.contains('collapsed')));
  });
  let errors = 0;
  let warnings = 0;
  for (const raw of lines) {
    const line = raw.replace(/^.*?\/home\/runner\/work\/[^/]+\/[^/]+\//, '').replace(/file:\/\/\/home\/runner\/work\/[^/]+\/[^/]+\//g, '');
    const cls = L.logLineKind(line);
    const div = h('div', { class: cls });
    let last = 0;
    LOC_RE.lastIndex = 0;
    let m;
    while ((m = LOC_RE.exec(line))) {
      const path = m[1];
      if (S.project.files[path] === undefined) continue;
      div.append(line.slice(last, m.index));
      const a = h('a', { class: 'loc', text: m[0] });
      const ln = m[2] ? Number(m[2]) - 1 : undefined;
      const ch = m[3] ? Number(m[3]) - 1 : 0;
      a.addEventListener('click', () => openFile(path, ln !== undefined ? { line: ln, ch } : {}));
      div.append(a);
      last = m.index + m[0].length;
    }
    div.append(line.slice(last));
    if (cls === 'e' && !/BUILD FAILED/i.test(line)) errors++;
    if (cls === 'w') warnings++;
    body.append(div);
  }
  const parts = [t('logLines', lines.length)];
  if (errors) parts.push(t('logErrors', errors));
  if (warnings) parts.push(t('logWarnings', warnings));
  label.textContent = t('buildLogTitle') + ' \u00b7 ' + parts.join(' \u00b7 ');
  if (errors) label.classList.add('e');
  c.append(box);
  c.scrollTop = c.scrollHeight;
}

let lastSteps = [];
function setSteps(steps) {
  lastSteps = steps;
  const box = $('#steps');
  box.innerHTML = '';
  for (const s of steps) {
    const state = s.state;
    const ic = state === 'done' ? 'check_circle' : state === 'fail' ? 'cancel' : state === 'run' ? 'progress_activity' : state === 'skip' ? 'remove_circle_outline' : 'radio_button_unchecked';
    box.append(h('span', { class: 'step ' + state }, icon(ic), s.name));
  }
}

function localSteps(current) {
  const order = ['upload', 'queued', 'running', 'download'];
  const idx = order.indexOf(current);
  return order.map((k, i) => ({ name: t('step_' + k), state: i < idx ? 'done' : i === idx ? 'run' : '' }));
}

function actionSteps(steps) {
  const shown = steps.filter((s) => !/^(Set up job|Complete job|Post )/.test(s.name));
  return shown.map((s) => ({
    name: s.name,
    state: s.status === 'completed' ? (s.conclusion === 'success' ? 'done' : s.conclusion === 'skipped' ? 'skip' : 'fail') : s.status === 'in_progress' ? 'run' : '',
  }));
}

function setBuilding(on) {
  const btn = $('#btnBuild');
  btn.disabled = on;
  btn.querySelector('.lbl').textContent = on ? t('building') : t('build');
  btn.querySelector('.ms').textContent = on ? 'progress_activity' : 'construction';
  btn.querySelector('.ms').style.animation = on ? 'spin 1.1s linear infinite' : '';
  $('#btnCancelBuild').hidden = !on;
  $('#buildProgress').classList.toggle('indeterminate', on);
}

function status(text) {
  $('#statusText').textContent = text || '';
}

function showBottom(tab) {
  const bottom = $('#bottom');
  bottom.classList.remove('collapsed');
  S.settings.bottomCollapsed = false;
  $$('.bottom-tab').forEach((b) => b.classList.toggle('active', b.dataset.bottom === tab));
  $$('.bottom-pane').forEach((p) => p.classList.add('hidden'));
  $('#bp' + tab[0].toUpperCase() + tab.slice(1)).classList.remove('hidden');
  updateToggleIcon();
}

async function build() {
  if (S.building || !S.project) {
    if (!S.project) toast(t('noProject'));
    return;
  }
  syncActive();
  scheduleSave.flush();
  if (!S.settings.token) {
    settingsDialog({ reason: t('needToken') });
    return;
  }
  refreshProblems.flush();
  const errors = S.problems.filter((p) => p.level === 'error');
  if (errors.length) {
    showBottom('problems');
    const go = await confirmBox(t('buildWithErrors', errors.length), { ok: t('buildAnyway') });
    if (!go) return;
  }
  const builder = new Builder({ token: S.settings.token, repo: S.settings.repo || 'capforge-builds' });
  const abort = new AbortController();
  S.building = { builder, abort, id: null, run: null, sent: { ...S.project.files } };
  const projectId = S.project.id;
  const started = Date.now();
  setBuilding(true);
  showBottom('console');
  $('#console').innerHTML = '';
  log(t('buildStart', S.project.name), 'i');
  setSteps(localSteps('upload'));
  status(t('step_upload'));
  let id = null;
  let result = null;
  try {
    const me = await builder.whoami();
    setUser(me);
    log(t('buildRepo', `${me.login}/${builder.repo}`), 't');
    const opts = currentBuildOptions();
    log(t('buildRuns'), 'i');
    for (const c of L.buildCommands(opts, { downloads: hasUrlDownloads() })) log('  ' + c, 't');
    const started2 = await builder.start(S.project.files, {
      options: L.optionsFile(opts),
      resolver: opts.autolibs ? await resolverScript() : '',
      cliVersion: S.settings.cliVersion || 'latest',
      onLog: (k) => log(t('stage_' + k)),
    });
    id = started2.id;
    S.building.id = id;
    log(t('buildSent', id), 't');
    let lastStage = '';
    result = await builder.wait(id, started2.sha, {
      signal: abort.signal,
      onProgress: ({ stage, run, steps }) => {
        if (run && !S.building.run) {
          S.building.run = run;
          log(t('runAt', run.html_url), 't');
        }
        if (stage !== lastStage) {
          lastStage = stage;
          log(t('stage_' + stage));
          status(t('step_' + stage));
        }
        if (steps && steps.length) setSteps([{ name: t('step_upload'), state: 'done' }, ...actionSteps(steps)]);
        else setSteps(localSteps(stage));
        const secs = Math.round((Date.now() - started) / 1000);
        status(`${t('step_' + stage)} · ${secs}s`);
      },
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    if (result.log) {
      logBuildOutput(result.log);
    }
    if (result.missing) log(t('noResult'), 'e');
    const ok = result.outcome === 'success';
    let toFix = [];
    if (S.project && S.project.id === projectId) {
      setBuildResult({
        project: projectId, time: Date.now(), url: result.run && result.run.html_url, log: result.log,
        items: await readBuildProblems(builder, result, ok), sent: S.building.sent,
      });
      toFix = buildProblems().filter((p) => p.level === 'error');
    }
    applyFoundLibraries(result.resolved);
    S.project.builds = [...(S.project.builds || []), {
      time: Date.now(), outcome: ok ? 'success' : 'failure', seconds, url: result.run && result.run.html_url,
      outputs: result.outputs.map((o) => ({ name: o.name, size: o.bytes.length })),
    }].slice(-20);
    if (ok) S.project.lastOutputs = result.outputs.map((o) => ({ name: o.name, bytes: o.bytes, time: Date.now() }));
    if (ok && opts.ios) {
      const added = [];
      for (const g of result.generated || []) {
        if (S.project.files[g.path] !== undefined) continue;
        S.project.files[g.path] = Store.decodeFile(g.path, g.bytes);
        added.push(g.path);
      }
      if (added.length) {
        S.expanded.add('ios');
        log(t('swiftAdded', added.join(', ')), 's');
        renderTree();
      }
    }
    touch();
    renderPanel();
    renderOutputs();
    const aix = result.outputs.find((o) => o.name.endsWith('.aix'));
    if (ok) {
      setSteps(lastSteps.map((s) => ({ name: s.name, state: s.state === 'fail' || s.state === 'skip' ? s.state : 'done' })));
      log(t('buildOk', seconds), 's');
      status(t('buildOkShort'));
      toast(aix ? t('aixReady', aix.name) : t('buildOkShort'), {
        kind: 'ok', timeout: 12000,
        action: aix ? { label: t('download'), run: () => download(aix.name, aix.bytes) } : null,
      });
      showBottom('outputs');
    } else {
      const said = toFix.length ? t('buildFailedProblems', toFix.length) : t('buildFailed');
      log(said, 'e');
      offerLogFixes(result.log);
      status(t('buildFailedShort'));
      const first = toFix.find((p) => p.path && S.project.files[p.path] !== undefined);
      toast(said, { kind: 'err', timeout: 9000, action: first ? { label: t('firstError'), run: () => openBuildProblem(first) } : null });
      if (toFix.length) showBottom('problems');
    }
    if (afterBuild().compare) logCompare(result, opts);
  } catch (e) {
    handleBuildError(e);
  } finally {
    if (id) await builder.cleanup(id).catch(() => {});
    S.building = null;
    setBuilding(false);
  }
}

function handleBuildError(e) {
  let msg = e.message;
  if (e.message === 'aborted') {
    log(t('buildCancelled'), 'w');
    status(t('buildCancelled'));
    setSteps([]);
    return;
  }
  if (e.message === 'noRun') msg = t('errNoRun');
  else if (e instanceof GitHubError) {
    if (e.status === 401) msg = t('errToken');
    else if ((e.status === 403 || e.status === 404) && /^github_pat_/.test(S.settings.token || '')) msg = t('errFineGrained', e.message);
    else if (e.status === 403 || e.status === 404) {
      const scopes = e.scopes || '';
      if (e.scopes !== null && (!/\brepo\b/.test(scopes) || !/\bworkflow\b/.test(scopes))) msg = t('errScopes', scopes || '-');
      else msg = t('errForbidden', e.message);
    } else msg = `GitHub ${e.status}: ${e.message}`;
  } else if (e instanceof NetworkError) {
    msg = t('errNetwork');
    log(t('errNetworkDetail', `${e.method} ${e.path}`, e.message), 't');
  } else if (e instanceof TypeError) {
    // A bug of the editor, not the network: say what it was.
    console.error(e);
    msg = t('errEditor', e.message);
  }
  log(msg, 'e');
  status(t('buildFailedShort'));
  setSteps([]);
  toast(msg, { kind: 'err', timeout: 12000 });
}

async function cancelBuild() {
  const b = S.building;
  if (!b) return;
  b.abort.abort();
  if (b.run) {
    await b.builder.api('POST', `/repos/${b.builder.slug}/actions/runs/${b.run.id}/cancel`, null, { allow: [409] }).catch(() => {});
  }
}

function renderOutputs() {
  const box = $('#bpOutputs');
  box.innerHTML = '';
  const outs = (S.project && S.project.lastOutputs) || [];
  if (!outs.length) {
    box.append(h('div', { class: 'empty', text: t('noOutputs') }));
    return;
  }
  box.append(h('div', { class: 'out-head' }, icon('schedule', 'small'), t('lastBuild', fmtTime(outs[0].time))));
  for (const o of outs) {
    const ic = o.name.endsWith('.aix') ? 'deployed_code' : o.name.endsWith('.md') ? 'description' : 'draft';
    const row = h('div', { class: 'out-row' }, icon(ic), h('div', { class: 'grow' }, h('div', { text: o.name, style: { fontWeight: 600 } }),
      h('div', { class: 'sz', text: fmtSize(o.bytes.length) })));
    if (o.name.endsWith('.md')) {
      row.append(h('button', {
        class: 'btn', onclick: () => {
          const text = new TextDecoder().decode(o.bytes);
          modal({ title: o.name, icon: 'description', wide: true, body: h('pre', { class: 'preview-path', style: { whiteSpace: 'pre-wrap' }, text }) });
        },
      }, icon('visibility'), t('view')));
    }
    row.append(h('button', { class: 'btn primary', onclick: () => download(o.name, o.bytes) }, icon('download'), t('download')));
    box.append(row);
  }
  if (outs.some((o) => o.name.endsWith('.aix'))) {
    box.append(h('div', { class: 'out-studio' }, icon('phone_android'), h('span', { class: 'grow', text: t('studioHint') }),
      h('a', { class: 'btn', href: STUDIO_URL, target: '_blank', rel: 'noopener' }, icon('open_in_new'), t('testIt'))));
  }
}

// ---------------------------------------------------------------- settings

function setUser(u) {
  S.user = u;
  const sb = $('#sbUser');
  sb.innerHTML = '';
  if (u) sb.append(h('img', { src: u.avatar, alt: '' }), h('span', { text: u.login }));
}

function settingsDialog({ reason } = {}) {
  const token = h('input', { class: 'input mono', type: 'password', value: S.settings.token || '', placeholder: 'ghp_...', autocomplete: 'off', spellcheck: 'false' });
  const show = h('button', { class: 'icon-btn', type: 'button', title: t('show'), onclick: () => { token.type = token.type === 'password' ? 'text' : 'password'; } }, icon('visibility'));
  const repo = h('input', { class: 'input mono', value: S.settings.repo || 'capforge-builds', spellcheck: 'false' });
  const ver = h('input', { class: 'input mono', value: S.settings.cliVersion || CLI_VERSION, spellcheck: 'false' });
  const suggest = h('input', { type: 'checkbox', id: 'setSuggest', checked: S.settings.autocomplete !== false });
  const userBox = h('div');
  const check = async () => {
    userBox.innerHTML = '';
    if (!token.value.trim()) return;
    userBox.append(h('div', { class: 'hint', text: t('checking') }));
    try {
      const b = new Builder({ token: token.value.trim() });
      const me = await b.whoami();
      userBox.innerHTML = '';
      const scopes = me.scopes;
      let note = t('fineGrained');
      let okScopes = true;
      if (scopes !== null && scopes !== undefined) {
        okScopes = /\brepo\b/.test(scopes) && /\bworkflow\b/.test(scopes);
        note = okScopes ? t('scopesOk') : t('scopesMissing', scopes || '-');
      }
      userBox.append(h('div', { class: 'user-card' }, h('img', { src: me.avatar, alt: '' }),
        h('div', { class: 'grow' }, h('b', { text: me.name || me.login }), h('div', { class: 'hint', text: `@${me.login} · ${note}` })),
        icon(okScopes ? 'verified' : 'warning')));
      setUser(me);
    } catch (e) {
      userBox.innerHTML = '';
      userBox.append(h('div', { class: 'notice' }, icon('error'), h('span', { text: e.status === 401 ? t('errToken') : e.message })));
    }
  };
  const save = () => {
    S.settings.token = token.value.trim();
    S.settings.repo = repo.value.trim() || 'capforge-builds';
    S.settings.cliVersion = ver.value.trim() || 'latest';
    S.settings.autocomplete = suggest.checked;
    saveSettings();
    m.close();
    toast(t('settingsSaved'), { kind: 'ok' });
  };
  const m = modal({
    title: t('settings'), icon: 'settings',
    body: h('div', {},
      reason ? h('div', { class: 'notice' }, icon('key'), h('span', { text: reason })) : null,
      h('div', { class: 'notice info' }, icon('shield_lock'), h('span', { text: t('tokenPrivacy') })),
      h('div', { class: 'field' }, h('label', { text: t('token') }),
        h('div', { style: { display: 'flex', gap: '6px' } }, token, show),
        h('div', { class: 'hint' }, t('tokenHint') + ' ', h('a', { href: TOKEN_URL, target: '_blank', rel: 'noopener', text: t('createToken') }))),
      h('details', { class: 'token-perms' }, h('summary', { text: t('tokenPerms') }),
        h('ul', {}, h('li', { text: t('tokenClassic') }), h('li', { text: t('tokenFine') }))),
      h('button', { class: 'btn', style: { marginBottom: '12px' }, onclick: check }, icon('person_check'), t('verify')),
      userBox,
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { text: t('buildRepo2') }), repo, h('div', { class: 'hint', text: t('buildRepoHint') })),
        h('div', { class: 'field' }, h('label', { text: t('cliVersion') }), ver)),
      h('label', { class: 'check', style: { margin: '4px 0 12px' } }, suggest, h('span', { text: t('suggestWhileTyping') })),
      h('button', { class: 'btn', style: { marginTop: '4px' }, onclick: () => { m.close(); buildOptionsDialog(); } }, icon('build_circle'), t('buildOptions')),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap' } },
        h('button', { class: 'btn', onclick: () => cleanLeftovers(token.value.trim(), repo.value.trim()) }, icon('cleaning_services'), t('cleanBranches')),
        S.settings.token ? h('button', {
          class: 'btn danger', onclick: () => {
            S.settings.token = '';
            saveSettings();
            setUser(null);
            m.close();
            toast(t('tokenForgotten'));
          },
        }, icon('key_off'), t('forgetToken')) : null)),
    foot: [h('button', { class: 'btn', text: t('cancel'), onclick: () => m.close() }),
      h('button', { class: 'btn primary', onclick: save }, icon('save'), t('save'))],
  });
  if (token.value) check();
}

async function cleanLeftovers(token, repo) {
  if (!token) return;
  try {
    const b = new Builder({ token, repo: repo || 'capforge-builds' });
    await b.whoami();
    const refs = await b.leftovers();
    if (!refs.length) {
      toast(t('nothingToClean'), { kind: 'ok' });
      return;
    }
    if (!(await confirmBox(t('cleanQ', refs.length, b.slug), { ok: t('delete'), danger: true }))) return;
    for (const r of refs) await b.api('DELETE', `/repos/${b.slug}/git/refs/heads/${r}`, null, { allow: [404, 422] });
    toast(t('cleaned', refs.length), { kind: 'ok' });
  } catch (e) {
    toast(e.message, { kind: 'err' });
  }
}

// ---------------------------------------------------------------- layout, theme, language

function renderAll() {
  renderTree();
  renderTabs();
  renderPanel();
  refreshProblems();
  if ($('#searchInput').value) runSearch();
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  S.settings.theme = theme;
  saveSettings();
  $('#btnTheme .ms').textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
}

function updateToggleIcon() {
  $('#btnToggleBottom .ms').textContent = $('#bottom').classList.contains('collapsed') ? 'keyboard_arrow_up' : 'keyboard_arrow_down';
}

function setupLayout() {
  if (S.settings.sideW) document.documentElement.style.setProperty('--side-w', S.settings.sideW + 'px');
  if (S.settings.bottomH) document.documentElement.style.setProperty('--bottom-h', S.settings.bottomH + 'px');
  if (S.settings.bottomCollapsed) $('#bottom').classList.add('collapsed');
  updateToggleIcon();
  // Sidebar width
  const rz = $('#sideResizer');
  rz.addEventListener('mousedown', (e) => {
    e.preventDefault();
    rz.classList.add('active');
    const move = (ev) => {
      const w = Math.max(180, Math.min(520, ev.clientX));
      document.documentElement.style.setProperty('--side-w', w + 'px');
      S.settings.sideW = w;
    };
    const up = () => {
      rz.classList.remove('active');
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      saveSettings();
      cm.refresh();
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });
  // Bottom height
  const bar = $('.bottom-bar');
  bar.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = $('#bottom').getBoundingClientRect().height;
    const move = (ev) => {
      const hgt = Math.max(90, Math.min(innerHeight - 200, startH + (startY - ev.clientY)));
      $('#bottom').classList.remove('collapsed');
      document.documentElement.style.setProperty('--bottom-h', hgt + 'px');
      S.settings.bottomH = hgt;
      S.settings.bottomCollapsed = false;
    };
    const up = () => {
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      saveSettings();
      updateToggleIcon();
      cm.refresh();
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });
  bar.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    toggleBottom();
  });
}

function toggleBottom() {
  const b = $('#bottom');
  b.classList.toggle('collapsed');
  S.settings.bottomCollapsed = b.classList.contains('collapsed');
  saveSettings();
  updateToggleIcon();
  setTimeout(() => cm.refresh(), 0);
}

// ---------------------------------------------------------------- window drag and drop

let dragDepth = 0;
function showDropOverlay() {
  if ($('.drop-overlay')) return;
  document.body.append(h('div', { class: 'drop-overlay', text: t('dropHere') }));
}
function hideDropOverlay() {
  dragDepth = 0;
  const o = $('.drop-overlay');
  if (o) o.remove();
}

function setupWindowDrop() {
  addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer.types || [])].includes('Files')) return;
    dragDepth++;
    showDropOverlay();
  });
  addEventListener('dragleave', () => {
    dragDepth--;
    if (dragDepth <= 0) hideDropOverlay();
  });
  addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer.types || [])].includes('Files')) e.preventDefault();
  });
  addEventListener('drop', async (e) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    hideDropOverlay();
    const files = [...e.dataTransfer.files];
    if (files.length === 1 && /\.zip$/i.test(files[0].name) && !(e.dataTransfer.items[0] && e.dataTransfer.items[0].webkitGetAsEntry && e.dataTransfer.items[0].webkitGetAsEntry()?.isDirectory)) {
      await importZip(files[0]);
      return;
    }
    await addDropped(e.dataTransfer, '');
  });
}

// ---------------------------------------------------------------- commands and wiring

function saveCommand() {
  syncActive();
  scheduleSave.flush();
  toast(t('saved'), { kind: 'ok', timeout: 1800 });
}

function wire() {
  $('#btnNew').addEventListener('click', () => newProjectDialog());
  $('#btnExamples').addEventListener('click', () => examplesDialog());
  $('#btnAi').addEventListener('click', () => aiDialog());
  $('#btnImport').addEventListener('click', () => $('#fileZip').click());
  $('#btnExport').addEventListener('click', () => exportZip());
  $('#btnBuild').addEventListener('click', () => build());
  $('#btnBuildOpts').addEventListener('click', () => buildOptionsDialog());
  $('#btnCancelBuild').addEventListener('click', () => cancelBuild());
  $('#btnSettings').addEventListener('click', () => settingsDialog());
  $('#btnPanel').addEventListener('click', () => {
    S.settings.panel = !S.settings.panel;
    saveSettings();
    renderPanel();
    setTimeout(() => cm.refresh(), 0);
  });
  $('#panelClose').addEventListener('click', () => {
    S.settings.panel = false;
    saveSettings();
    renderPanel();
    setTimeout(() => cm.refresh(), 0);
  });
  $('#btnTheme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#btnLang').addEventListener('click', () => {
    setLang(lang() === 'pt' ? 'en' : 'pt');
    S.settings.lang = lang();
    saveSettings();
    applyI18n();
    renderAll();
    renderOutputs();
    applyLogsShown();
    if (!S.active) showWelcome();
    setSaved('saved');
  });
  $('#btnDonate').addEventListener('click', () => window.open(DONATE_URL, '_blank', 'noopener'));
  $('#btnSidebar').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#projectSwitch').addEventListener('click', () => projectsDialog());
  $('#treeNewFile').addEventListener('click', () => S.project && newFileDialog(targetDirOf(S.selected)));
  $('#treeNewFolder').addEventListener('click', () => S.project && newFolderDialog(targetDirOf(S.selected)));
  $('#treeUpload').addEventListener('click', (e) => {
    if (!S.project) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dir = targetDirOf(S.selected);
    menu(r.left, r.bottom, [
      { icon: 'upload_file', label: t('uploadFiles'), run: () => uploadInto(dir) },
      { icon: 'drive_folder_upload', label: t('uploadFolder'), run: () => uploadFolderInto(dir) },
    ]);
  });
  $('#treeCollapse').addEventListener('click', () => {
    S.expanded.clear();
    renderTree();
  });
  $('#btnClearConsole').addEventListener('click', () => {
    $('#console').innerHTML = '';
    setSteps([]);
  });
  $('#btnToggleBottom').addEventListener('click', toggleBottom);
  $('#btnToggleLog').addEventListener('click', () => setLogsShown(!logsShown()));
  applyLogsShown();
  $$('.bottom-tab').forEach((b) => b.addEventListener('click', () => showBottom(b.dataset.bottom)));
  $$('.side-tab').forEach((b) => b.addEventListener('click', () => {
    $$('.side-tab').forEach((x) => x.classList.toggle('active', x === b));
    $('#paneFiles').classList.toggle('hidden', b.dataset.side !== 'files');
    $('#paneSearch').classList.toggle('hidden', b.dataset.side !== 'search');
    if (b.dataset.side === 'search') $('#searchInput').focus();
  }));
  $('#searchInput').addEventListener('input', runSearch);
  $('#fileZip').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importZip(f);
  });
  $('#fileAny').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    if (replaceTarget) {
      const path = replaceTarget;
      replaceTarget = null;
      S.project.files[path] = Store.decodeFile(path, await readFileBytes(files[0]));
      S.docs.delete(path);
      touch();
      showDoc(path);
      toast(t('replaced', R.baseName(path)), { kind: 'ok' });
      return;
    }
    await addFiles(files.map((f) => ({ rel: f.name, file: f })), uploadTarget);
  });
  $('#fileFolder').addEventListener('change', async (e) => {
    const files = [...e.target.files].filter((f) => !IGNORE.test(f.webkitRelativePath));
    if (files.length) await addFiles(files.map((f) => ({ rel: f.webkitRelativePath, file: f })), uploadTarget);
  });
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveCommand();
    } else if (mod && (e.key.toLowerCase() === 'b' || e.key === 'Enter')) {
      e.preventDefault();
      build();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      $('.side-tab[data-side="search"]').click();
    } else if (e.altKey && e.key.toLowerCase() === 'w' && S.active) {
      e.preventDefault();
      closeTab(S.active);
    }
  });
  addEventListener('beforeunload', () => {
    syncActive();
    scheduleSave.flush();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      syncActive();
      scheduleSave.flush();
    }
  });
}

async function start() {
  if (S.settings.lang) setLang(S.settings.lang);
  applyI18n();
  setTheme(document.documentElement.dataset.theme || 'light');
  initEditor();
  setupLayout();
  setupTreeEvents();
  setupWindowDrop();
  wire();
  setSaved('saved');
  renderOutputs();
  renderProblems();
  // Open a project from ?example=<id> or the last one used.
  const params = new URLSearchParams(location.search);
  const ex = params.get('example');
  if (ex) {
    try {
      const { files, name } = exampleFiles(ex);
      await createProject(name, files);
      history.replaceState(null, '', location.pathname);
    } catch (e) { /* unknown example */ }
  }
  if (!S.project) {
    const list = await Store.listProjects();
    const last = list.find((p) => p.id === S.settings.lastProject) || list[0];
    if (last) await openProject(last.id);
  }
  if (!S.project) {
    $('#projectName').textContent = t('noProjectShort');
    renderAll();
    showWelcome();
  }
  if (S.settings.token) {
    new Builder({ token: S.settings.token }).whoami().then(setUser).catch(() => {});
  }
  if (params.get('new') !== null && !ex) newProjectDialog();
}

start().catch((e) => {
  console.error(e);
  toast(e.message, { kind: 'err', timeout: 15000 });
});

// Exposed for tests and the demo recorder.
window.capforge = { S, openFile, build, movePathCommand, renamePackageCommand, createProject, exampleFiles, syncActive, addFiles, logBuildOutput, setBuildResult, buildProblems, parseBuildLog: B.parseBuildLog };
