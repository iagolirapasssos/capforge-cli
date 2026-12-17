import { test } from 'node:test';
import { ok, equal, deepEqual } from 'node:assert/strict';
import { complete, expandSnippet, importEdit, matchScore, chainBefore, blankOut } from '../../../web/js/completion.js';
import { exampleFiles, exampleList } from '../../../web/js/examples.js';

const counter = exampleFiles('counter').files;
const JAVA = 'src/com/capforge/counter/Counter.java';

/** Puts `code` on a new line inside the constructor and completes at its end. */
function inCtor(code, files = counter, path = JAVA) {
  const text = files[path].replace('super(container.$form());', 'super(container.$form());\n        ' + code);
  const offset = text.indexOf(code) + code.length;
  return complete({ path, text, offset, files, explicit: true });
}
const labels = (r) => (r ? r.items.map((i) => i.label) : []);

test('matching prefers prefixes, then camel humps, then letters in order', () => {
  ok(matchScore('get', 'getPackageName') > matchScore('gpn', 'getPackageName'));
  ok(matchScore('gpn', 'getPackageName') > 0);
  ok(matchScore('PN', 'getPackageName') > 0);
  equal(matchScore('xyz', 'getPackageName'), 0);
  ok(matchScore('', 'anything') > 0);
});

test('comments and strings are blanked without moving offsets', () => {
  const s = 'a // x.y\n"b.c" /* d */ e';
  const b = blankOut(s);
  equal(b.length, s.length);
  ok(!b.includes('x.y') && !b.includes('b.c') && b.includes('e'));
});

test('chains before a dot are split into calls and names', () => {
  const t = 'form.$context().getPackageName()';
  deepEqual(chainBefore(t, t.length).map((s) => s.name), ['form', '$context', 'getPackageName']);
});

test('members follow return types through a chain', () => {
  ok(labels(inCtor('form.$context().getP')).includes('getPackageName'));
  ok(labels(inCtor('String s = "x";\n        s.toU')).includes('toUpperCase'));
  ok(labels(inCtor('java.util.List<String> names = null;\n        names.')).includes('size'));
  ok(labels(inCtor('Math.')).includes('sqrt'), 'static members of a class');
  ok(!labels(inCtor('Math.')).includes('toString'), 'no instance members on a class');
});

test('the extension\'s own blocks, fields and events are known', () => {
  const r = labels(inCtor('this.'));
  for (const n of ['count', 'Reset', 'Milestone', 'form']) ok(r.includes(n), n);
  deepEqual(labels(inCtor('EventDispatcher.dispatchEvent(this, "')), ['Milestone']);
  deepEqual(labels(inCtor('CountDirection.')).slice(0, 2).sort(), ['Down', 'Up']);
});

test('class bodies get block snippets and annotations get their arguments', () => {
  const text = counter[JAVA].replace(/(super\(container\.\$form\(\)\);\n\s*\})/, '$1\n\n    Simp');
  const r = complete({ path: JAVA, text, offset: text.indexOf('    Simp') + 8, files: counter });
  const fn = r.items.find((i) => i.label === 'SimpleFunction' && i.snippet);
  ok(fn && fn.text.includes('@SimpleFunction'), 'SimpleFunction snippet');
  const t2 = counter[JAVA].replace(/(super\(container\.\$form\(\)\);\n\s*\})/, '$1\n\n    @DesignerProperty(editorType = ');
  ok(labels(complete({ path: JAVA, text: t2, offset: t2.indexOf('editorType = ') + 13, files: counter })).includes('PropertyTypeConstants.PROPERTY_TYPE_STRING'));
});

test('new classes come with their import', () => {
  const r = inCtor('new JSONO');
  const it = r.items.find((i) => i.label === 'JSONObject');
  deepEqual(it.imports, ['org.json.JSONObject']);
  ok(it.text.startsWith('JSONObject('));
  const e = importEdit(counter[JAVA], 'org.json.JSONObject', 'java');
  const after = counter[JAVA].slice(0, e.at) + e.insert + counter[JAVA].slice(e.at);
  ok(/^import org\.json\.JSONObject;$/m.test(after));
  ok(after.indexOf('import org.json.JSONObject;') > after.indexOf('package '));
});

test('import lines complete full names', () => {
  const text = counter[JAVA].replace(/^import .*$/m, '$&\nimport org.json.JSONA');
  const r = complete({ path: JAVA, text, offset: text.indexOf('JSONA') + 5, files: counter });
  equal(r.items[0].label, 'org.json.JSONArray');
});

test('Swift knows the component, its events and AIComponentKit helpers', () => {
  const path = 'ios/Counter.swift';
  const at = (code) => {
    const text = counter[path].replace('func Reset() {', 'func Reset() {\n    ' + code);
    return complete({ path, text, offset: text.indexOf(code) + code.length, files: counter, explicit: true });
  };
  ok(labels(at('self.')).includes('Milestone'));
  ok(labels(at('_form?.disp')).includes('dispatchErrorOccurredEvent'));
  deepEqual(labels(at('EventDispatcher.dispatchEvent(of: self, called: "')), ['Milestone']);
  ok(labels(at('let name = "x"\n    name.up')).includes('uppercased'));
  ok(!labels(at('let name = "x"\n    name.up')).includes('toUpperCase'), 'no Java methods in Swift');
});

test('capforge.yml, the manifest and Info.plist get their own suggestions', () => {
  const y = 'version: 1\ndependencies:\n- com.google.code.gson:gson:2.13.1\nlibraries:\n  com.google.code.gson:gson: pr';
  deepEqual(labels(complete({ path: 'capforge.yml', text: y, offset: y.length, files: {} })), ['private', 'provided']);
  const y2 = 'version: 1\nrep';
  equal(labels(complete({ path: 'capforge.yml', text: y2, offset: y2.length, files: {} }))[0], 'repositories');
  const m = '<manifest>\n  <uses-permission android:name="android.permission.CAM"/>\n</manifest>';
  equal(labels(complete({ path: 'src/AndroidManifest.xml', text: m, offset: m.indexOf('CAM') + 3, files: {} }))[0], 'android.permission.CAMERA');
  const m2 = '<manifest>\n  <app';
  ok(labels(complete({ path: 'src/AndroidManifest.xml', text: m2, offset: m2.length, files: {} })).includes('application'));
  const p = '<dict>\n  <key>NSCam';
  equal(labels(complete({ path: 'ios/Info.plist', text: p, offset: p.length, files: {} }))[0], 'NSCameraUsageDescription');
});

test('nothing is suggested inside comments', () => {
  equal(inCtor('// form.'), null);
});

test('snippets expand with tab stops and mirrors', () => {
  const e = expandSnippet('void ${1:Name}() {\n    fire("${1}");${0}\n}', '  ');
  equal(e.text, 'void Name() {\n      fire("Name");\n  }');
  equal(e.stops[0].n, 1);
  equal(e.stops[0].ranges.length, 2);
  equal(e.stops.at(-1).n, 0);
});

test('every example file completes without throwing', () => {
  for (const { id } of exampleList()) {
    const { files } = exampleFiles(id);
    for (const [path, text] of Object.entries(files)) {
      if (typeof text !== 'string') continue;
      for (let off = 0; off < text.length; off += 97) complete({ path, text, offset: off, files, explicit: true });
    }
  }
});
