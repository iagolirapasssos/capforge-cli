import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, parseAiReply, extractJson, AiReplyError } from '../../../web/js/ai.js';
import { exampleFiles } from '../../../web/js/examples.js';

test('the prompt asks for the JSON with capforge.yml and the manifest', () => {
  const p = buildPrompt({ request: 'Vibrate the phone in patterns', name: 'pattern vibrator', org: 'io.github.aril', language: 'java', ios: true });
  assert.match(p, /Vibrate the phone in patterns/);
  assert.match(p, /Class name: PatternVibrator/);
  assert.match(p, /Java package: io\.github\.aril\.patternvibrator/);
  assert.match(p, /"capforge\.yml": "\.\.\."/);
  assert.match(p, /"src\/AndroidManifest\.xml": "\.\.\."/);
  assert.match(p, /"src\/io\/github\/aril\/patternvibrator\/PatternVibrator\.java"/);
  assert.match(p, /"ios\/PatternVibrator\.swift"/);
  assert.match(p, /## How to write the extension/);
  assert.match(p, /@SimpleFunction/);
  assert.match(p, /## Choosing library versions/);
  assert.match(p, /import com\.google\.appinventor\.components\.annotations\.PropertyCategory;/);
  assert.match(p, /import com\.google\.appinventor\.components\.runtime\.util\.OnInitializeListener;/);
  assert.match(p, /highest minSdk of all the libraries/);
  const short = buildPrompt({ request: 'x', language: 'kotlin', ios: false, guide: false });
  assert.ok(short.length < p.length / 2, 'the short prompt is short');
  assert.match(short, /kotlin-stdlib/);
  assert.doesNotMatch(short, /ios\/.*\.swift"/);
});

test('reading an answer: fences, folders and files out of place', () => {
  const ex = exampleFiles('counter').files;
  const files = {};
  for (const [p, v] of Object.entries(ex)) if (typeof v === 'string' && !p.startsWith('.') && !p.startsWith('AGENTS') && !p.startsWith('CLAUDE')) files['Counter/' + p] = v;
  // A source in the wrong folder, and the manifest at the root.
  files['Counter/Counter.java'] = files['Counter/src/com/capforge/counter/Counter.java'];
  delete files['Counter/src/com/capforge/counter/Counter.java'];
  files['Counter/AndroidManifest.xml'] = files['Counter/src/AndroidManifest.xml'];
  delete files['Counter/src/AndroidManifest.xml'];
  const answer = 'Here it is:\n```json\n' + JSON.stringify({ name: 'Counter', package: 'com.capforge.counter', files }, null, 2) + '\n```\nEnjoy!';
  const r = parseAiReply(answer);
  assert.equal(r.name, 'Counter');
  assert.equal(r.pkg, 'com.capforge.counter');
  assert.ok(r.files['capforge.yml']);
  assert.ok(r.files['src/AndroidManifest.xml']);
  assert.ok(r.files['src/com/capforge/counter/Counter.java']);
  assert.ok(!r.files['Counter.java']);
  assert.ok(r.files['assets/icon.png'] instanceof Uint8Array, 'the icon is added');
  assert.ok(r.files['src/proguard-rules.pro'] !== undefined);
  assert.ok(r.warnings.some((w) => w.startsWith('moved:Counter.java')));
});

test('answers that are not a project', () => {
  const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof AiReplyError); return e.message; } return 'ok'; };
  assert.equal(code(() => parseAiReply('')), 'empty');
  assert.equal(code(() => parseAiReply('Sorry, I cannot help.')), 'nojson');
  assert.match(code(() => parseAiReply('{"files": {"capforge.yml": "a"')), /^nojson|^json:/);
  assert.equal(code(() => parseAiReply('{"files": {}}')), 'nofiles');
  assert.equal(code(() => parseAiReply('{"files": {"capforge.yml": "version: 1"}}')), 'missing:src/AndroidManifest.xml');
  assert.equal(code(() => parseAiReply('{"files": {"capforge.yml": "v", "src/AndroidManifest.xml": "<manifest/>"}}')), 'nosource');
  // Trailing commas and a list of files are fine; paths that leave the project are not.
  const r = parseAiReply('{"files": [{"path": "capforge.yml", "content": "version: 1"}, {"path": "src/AndroidManifest.xml", "content": "<manifest package=\\"a.b\\"/>"}, {"path": "src/a/b/X.java", "content": "package a.b;\\n@Extension public class X {}"}, {"path": "../evil.txt", "content": "x"},]}');
  assert.equal(r.pkg, 'a.b');
  assert.ok(!Object.keys(r.files).some((p) => p.includes('evil')));
  assert.deepEqual(extractJson('noise {"a": 1} noise'), { a: 1 });
});
