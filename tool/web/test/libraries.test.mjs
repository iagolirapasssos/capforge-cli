import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../../web/js/libraries.js';
import { config } from '../../../web/js/templates.js';
import { checkProject } from '../../../web/js/refactor.js';

const fresh = () => ({ files: { 'capforge.yml': config(false) } });

test('coordinates and file names', () => {
  assert.ok(L.validCoordinate('com.google.code.gson:gson:2.13.1'));
  assert.ok(L.validCoordinate('com.github.User:Repo:v1.2'));
  assert.ok(!L.validCoordinate('gson'));
  assert.ok(!L.validCoordinate('a:b'));
  assert.ok(L.validLibFile('my-lib_1.0.aar'));
  assert.ok(!L.validLibFile('../x.jar'));
  assert.equal(L.libraryKey('com.example:foo:1.0'), 'com.example:foo');
  assert.equal(L.libraryKey('foo.jar'), 'foo.jar');
  assert.equal(L.fileNameFromUrl('https://repo1.maven.org/maven2/org/a/b/1/b-1.jar'), 'b-1.jar');
  assert.equal(L.fileNameFromUrl('http://x.com/a.jar'), '');
  assert.equal(L.fileNameFromUrl('https://x.com/a.zip'), '');
});

test('a Maven library opens dependencies, repositories and libraries in the template', () => {
  const p = fresh();
  L.addLibrary(p, 'capforge.yml', { kind: 'maven', dep: 'com.google.code.gson:gson:2.13.1', scope: 'provided', repository: 'https://jitpack.io' });
  const y = p.files['capforge.yml'];
  assert.deepEqual(L.listItems(y, 'dependencies'), ['com.google.code.gson:gson:2.13.1']);
  assert.deepEqual(L.listItems(y, 'repositories'), ['https://jitpack.io']);
  assert.deepEqual(L.mapEntries(y, 'libraries'), { 'com.google.code.gson:gson': 'provided' });
  // Commented examples stay comments.
  assert.match(y, /^#- example\.jar/m);
  assert.match(y, /^dependencies:\n- com\.google/m);
  const libs = L.libraries(p, 'capforge.yml');
  assert.equal(libs[0].kind, 'maven');
  assert.equal(libs[0].scope, 'provided');
});

test('files, web addresses, scopes and removal', () => {
  const p = fresh();
  L.addLibrary(p, 'capforge.yml', { kind: 'file', dep: 'local.jar', bytes: new Uint8Array([80, 75, 3, 4]) });
  L.addLibrary(p, 'capforge.yml', { kind: 'url', dep: 'remote.aar', url: 'https://example.com/remote.aar' });
  assert.ok(p.files['deps/local.jar'] instanceof Uint8Array);
  assert.equal(L.parseUrls(p.files[L.URLS_FILE])['remote.aar'], 'https://example.com/remote.aar');
  let libs = L.libraries(p, 'capforge.yml');
  assert.deepEqual(libs.map((l) => [l.dep, l.kind, !!l.present]), [['local.jar', 'file', true], ['remote.aar', 'url', false]]);
  // A library downloaded later isn't reported missing.
  assert.ok(!checkProject(p, (k) => k).some((x) => x.text === 'pNoDep'));

  L.setScope(p, 'capforge.yml', 'local.jar', 'shared');
  assert.equal(L.mapEntries(p.files['capforge.yml'], 'libraries')['local.jar'], 'shared');
  L.setScope(p, 'capforge.yml', 'local.jar', 'private');
  assert.deepEqual(L.mapEntries(p.files['capforge.yml'], 'libraries'), {});
  assert.match(p.files['capforge.yml'], /^#libraries:/m);

  L.renameLibraryFile(p, 'capforge.yml', 'remote.aar', 'other.aar');
  assert.equal(L.parseUrls(p.files[L.URLS_FILE])['other.aar'], 'https://example.com/remote.aar');

  L.removeLibrary(p, 'capforge.yml', 'local.jar');
  L.removeLibrary(p, 'capforge.yml', 'other.aar');
  assert.equal(p.files['deps/local.jar'], undefined);
  assert.equal(p.files[L.URLS_FILE], undefined);
  assert.deepEqual(L.listItems(p.files['capforge.yml'], 'dependencies'), []);
  assert.match(p.files['capforge.yml'], /^#dependencies:/m);
});

test('Kotlin projects keep the standard library', () => {
  const p = { files: { 'capforge.yml': config(true) } };
  L.addLibrary(p, 'capforge.yml', { kind: 'maven', dep: 'com.squareup.okhttp3:okhttp:4.12.0' });
  const deps = L.listItems(p.files['capforge.yml'], 'dependencies');
  assert.equal(deps.length, 2);
  assert.match(deps[0], /kotlin-stdlib/);
  L.removeLibrary(p, 'capforge.yml', 'com.squareup.okhttp3:okhttp:4.12.0');
  assert.equal(L.listItems(p.files['capforge.yml'], 'dependencies').length, 1);
  assert.match(p.files['capforge.yml'], /^dependencies:$/m);
});

test('build options and their commands', () => {
  const o = L.buildOptions({});
  assert.equal(o.sync, true);
  assert.equal(o.optimize, false);
  assert.equal(o.autolibs, true);
  assert.deepEqual(L.buildCommands(o), ['# find on Maven the libraries capforge.yml lists without a file or version', 'capforge deps sync', 'capforge build']);
  assert.deepEqual(L.buildCommands(L.buildOptions({ autolibs: false })), ['capforge deps sync', 'capforge build']);
  const all = L.buildOptions({ force: true, clean: true, optimize: true, verbose: true, tree: true, ios: true });
  assert.deepEqual(L.buildCommands(all), [
    '# find on Maven the libraries capforge.yml lists without a file or version', 'capforge -v clean', 'capforge -v deps sync --force', 'capforge -v build --optimize', 'capforge -v deps tree', 'capforge -v ios']);
  assert.equal(L.optionsFile(L.buildOptions({ sync: false, autolibs: false })), '\n');
  assert.equal(L.optionsFile(o), 'autolibs\nsync\n');
});

test('libraries the build looks up on Maven', () => {
  const p = { files: { 'deps/mine.jar': new Uint8Array(1), 'deps/urls.txt': 'later-1.0.jar https://example.com/later-1.0.jar\n' } };
  assert.ok(L.needsLookup('gson-2.13.1.jar', p));
  assert.ok(L.needsLookup('okhttp', p));
  assert.ok(L.needsLookup('com.google.code.gson:gson', p));
  assert.ok(L.needsLookup('com.google.code.gson:gson:latest', p));
  assert.ok(!L.needsLookup('com.google.code.gson:gson:2.13.1', p));
  assert.ok(!L.needsLookup('mine.jar', p));
  assert.ok(!L.needsLookup('later-1.0.jar', p));

  const cfg = "version: '1.0'\ndependencies:\n- gson-2.13.1.jar   # JSON\n- okhttp\n- com.google.code.gson:gson:2.13.1\nlibraries:\n  gson-2.13.1.jar: provided\n";
  const out = L.applyResolved(cfg, [
    { from: 'gson-2.13.1.jar', to: 'com.google.code.gson:gson:2.13.1' },
    { from: 'okhttp', to: 'com.squareup.okhttp3:okhttp:4.12.0' },
    { from: 'nothing', to: null },
    { from: 'evil', to: 'not a coordinate' },
  ]);
  assert.deepEqual(L.listItems(out, 'dependencies'), ['com.squareup.okhttp3:okhttp:4.12.0', 'com.google.code.gson:gson:2.13.1']);
  assert.deepEqual(L.mapEntries(out, 'libraries'), { 'com.google.code.gson:gson': 'provided' });

  const probs = checkProject({ files: { 'capforge.yml': 'dependencies:\n- gson-2.13.1.jar\n- okhttp\n' } }, (k) => k, { autolibs: true });
  assert.deepEqual(probs.filter((x) => x.text.startsWith('pDep') || x.text === 'pNoDep').map((x) => x.level + ':' + x.text), ['info:pDepFromMaven', 'info:pDepFromMaven']);
  const off = checkProject({ files: { 'capforge.yml': 'dependencies:\n- gson-2.13.1.jar\n- okhttp\n' } }, (k) => k);
  assert.deepEqual(off.filter((x) => x.text.startsWith('pDep') || x.text === 'pNoDep').map((x) => x.level + ':' + x.text), ['error:pNoDep', 'error:pDepNoVersion']);
});

test('build log lines', () => {
  assert.equal(L.logLineKind('│ warn  androidx.core:core:1.15.0 is required, but App Inventor provides an older version. This may cause errors at runtime.'), 'w');
  assert.equal(L.logLineKind('src/AndroidManifest.xml Error:'), 'e');
  assert.equal(L.logLineKind('e: file:///x/src/A.kt:3:1 Unresolved reference'), 'e');
  assert.equal(L.logLineKind('│ info  Resolving 3 artifacts...'), '');
  assert.equal(L.logLineKind('└ ✓    ... (7.12s)'), 's');
});
