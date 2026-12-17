// Connects completion.js to CodeMirror 5: the suggestion list, snippets with
// tab stops and mirrors, automatic imports, and suggestions while typing.

import { complete, expandSnippet, importEdit } from './completion.js';

const KIND_ICONS = {
  method: 'function', block: 'extension', event: 'bolt', property: 'tune', field: 'data_object', variable: 'variable_insert',
  constant: 'pin', class: 'deployed_code', interface: 'interests', enum: 'list', annotation: 'alternate_email', constructor: 'construction',
  snippet: 'code_blocks', keyword: 'key', key: 'key', value: 'label', tag: 'code', attribute: 'tag', file: 'description',
};

/**
 * @param cm CodeMirror instance
 * @param env.path () => path of the open file
 * @param env.files () => the project's files (path -> text)
 * @param env.enabled () => whether suggestions show while typing
 */
export function setupCompletion(cm, env) {
  let session = null; // the active snippet: { stops: [[marks]], index }

  function hint(editor, options) {
    const path = env.path();
    if (!path) return null;
    const text = editor.getValue();
    const offset = editor.indexFromPos(editor.getCursor());
    let res = null;
    try {
      res = complete({ path, text, offset, files: env.files(), explicit: !!options.explicit });
    } catch (e) {
      console.warn('completion', e);
    }
    if (!res) return null;
    const list = res.items.map((it) => ({
      text: it.label,
      displayText: it.label,
      item: it,
      render: (el) => render(el, it),
      hint: (ed, data) => apply(ed, data, it),
    }));
    return { list, from: editor.posFromIndex(res.from), to: editor.posFromIndex(res.to) };
  }

  function render(el, it) {
    el.classList.add('cf-hint');
    const ic = document.createElement('span');
    ic.className = 'ms cf-hint-icon k-' + it.kind;
    ic.textContent = KIND_ICONS[it.kind] || 'code';
    const label = document.createElement('span');
    label.className = 'cf-hint-label';
    label.textContent = it.label;
    el.append(ic, label);
    if (it.detail) {
      const d = document.createElement('span');
      d.className = 'cf-hint-detail';
      d.textContent = it.detail;
      el.append(d);
    }
    if (it.imports?.length) {
      const imp = document.createElement('span');
      imp.className = 'ms cf-hint-import';
      imp.textContent = 'add_link';
      imp.title = 'import ' + it.imports.join(', ');
      el.append(imp);
    }
  }

  function apply(ed, data, it) {
    endSession();
    const from = data.from;
    const to = data.to;
    const line = ed.getLine(from.line);
    const indent = line.match(/^\s*/)[0];
    ed.operation(() => {
      if (!it.snippet) {
        ed.replaceRange(it.text, from, to, 'complete');
      } else {
        const exp = expandSnippet(it.text, indent);
        const base = ed.indexFromPos(from);
        ed.replaceRange(exp.text, from, to, 'complete');
        const stops = exp.stops.map((s) => s.ranges.map((r) => ed.markText(ed.posFromIndex(base + r.from), ed.posFromIndex(base + r.to), {
          className: s.n === 0 ? 'cf-stop-end' : 'cf-stop', inclusiveLeft: true, inclusiveRight: true, clearWhenEmpty: false,
        })));
        if (stops.length) {
          session = { stops, index: -1 };
          next(ed, 1);
          if (stops.length === 1 && exp.stops[0].n === 0) endSession();
        }
      }
      addImports(ed, it.imports || []);
    });
  }

  function addImports(ed, fqns) {
    const path = env.path() || '';
    const lang = path.endsWith('.kt') ? 'kotlin' : 'java';
    for (const fqn of fqns) {
      const text = ed.getValue();
      if (new RegExp(`^import\\s+${fqn.replace(/\./g, '\\.')}\\s*;?\\s*$`, 'm').test(text)) continue;
      const e = importEdit(text, fqn, lang);
      ed.replaceRange(e.insert, ed.posFromIndex(e.at), undefined, '+import');
    }
  }

  function next(ed, dir) {
    if (!session) return false;
    const i = session.index + dir;
    if (i < 0) return true;
    if (i >= session.stops.length) {
      endSession();
      return false;
    }
    session.index = i;
    const r = session.stops[i][0].find();
    if (!r) {
      endSession();
      return false;
    }
    ed.setSelection(r.from, r.to);
    // The final stop just places the cursor.
    if (i === session.stops.length - 1) endSession();
    return true;
  }

  function endSession() {
    if (!session) return;
    for (const group of session.stops) for (const m of group) m.clear();
    session = null;
  }

  // Mirrors follow what is typed in the first copy.
  cm.on('changes', (ed, changes) => {
    if (!session || changes.every((c) => c.origin === 'mirror')) return;
    const group = session.stops[session.index];
    if (!group || group.length < 2) return;
    const main = group[0].find();
    if (!main) return;
    const value = ed.getRange(main.from, main.to);
    ed.operation(() => {
      for (const m of group.slice(1)) {
        const r = m.find();
        if (r && ed.getRange(r.from, r.to) !== value) ed.replaceRange(value, r.from, r.to, 'mirror');
      }
    });
  });
  // Leaving the snippet ends it.
  cm.on('cursorActivity', (ed) => {
    if (!session) return;
    const cur = ed.getCursor();
    const inside = session.stops.some((g) => g.some((m) => {
      const r = m.find();
      return r && CodeMirrorCmp(r.from, cur) <= 0 && CodeMirrorCmp(cur, r.to) <= 0;
    }));
    if (!inside) endSession();
  });
  cm.on('swapDoc', () => endSession());

  // Suggestions while typing.
  cm.on('inputRead', (ed, change) => {
    if (!env.enabled() || ed.state.completionActive || change.origin !== '+input') return;
    const ch = change.text[change.text.length - 1].slice(-1);
    if (!/[\w.@<"$:\-]/.test(ch)) return;
    ed.showHint({ hint, completeSingle: false, explicit: false, closeCharacters: /[\s()[\]{};>,]/ });
  });

  return {
    showHint(explicit = true) {
      cm.showHint({ hint, completeSingle: false, explicit, closeCharacters: /[\s()[\]{};>,]/ });
    },
    /** Tab: next snippet stop. Returns false when there is no snippet. */
    tab: () => next(cm, 1),
    shiftTab: () => (session ? next(cm, -1) : false),
    escape: () => {
      if (!session) return false;
      endSession();
      return true;
    },
    get active() {
      return !!session;
    },
  };
}

function CodeMirrorCmp(a, b) {
  return a.line - b.line || a.ch - b.ch;
}
