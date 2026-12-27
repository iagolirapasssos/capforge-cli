// The logs in logs/ are what CapForge CLI printed on GitHub Actions for the projects of
// broken_projects.mjs. CI also builds those projects again and reads the new logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../../../web/js/build-log.js';
import { brokenProjects } from '../broken_projects.mjs';

const projects = brokenProjects();
const read = (name) => B.parseBuildLog(readFileSync(new URL(`logs/${name}.log`, import.meta.url), 'utf8'), projects[name].files);
const errorsOf = (list) => list.filter((e) => e.level === 'error');

test('javac: message, file, line, column and details', () => {
  const [e, ...rest] = errorsOf(read('java-symbol'));
  assert.equal(rest.length, 0);
  assert.equal(e.text, 'cannot find symbol');
  assert.equal(e.detail, 'symbol:   variable missingValue\nlocation: class Counter');
  assert.equal(e.path, 'src/com/capforge/counter/Counter.java');
  const code = projects['java-symbol'].files[e.path].split('\n')[e.line - 1];
  assert.equal(code.slice(e.col - 1, e.col - 1 + e.len), 'missingValue');
});

test('javac: code that mentions an error is not another error', () => {
  const list = errorsOf(read('java-two-errors'));
  assert.deepEqual(list.map((e) => e.text), ['incompatible types: String cannot be converted to int', 'cannot find symbol']);
  assert.equal(list[1].line, list[0].line + 1);
  assert.ok(!list[1].detail.includes('throw new'));
});

test('Kotlin, blocks, manifest and libraries', () => {
  const kt = errorsOf(read('kotlin-symbol'));
  assert.equal(kt.length, 1);
  assert.equal(kt[0].text, "unresolved reference 'missingValue'.");
  assert.equal(kt[0].len, 'missingValue'.length);
  assert.equal(errorsOf(read('block-rule'))[0].text, "Cannot convert Java type 'java.lang.Thread' to YAIL type.");
  const xml = errorsOf(read('manifest-xml'));
  assert.equal(xml.length, 1, 'the message comes twice in the log');
  assert.deepEqual([xml[0].path, xml[0].line, xml[0].col, xml[0].detail], ['src/AndroidManifest.xml', 14, 3, '']);
  const lib = errorsOf(read('missing-library'));
  assert.equal(lib.length, 1);
  assert.match(lib[0].detail, /missing-library:9\.9\.9: POM not found/);
});

test('capforge.yml, colors, other machines and lines without a frame', () => {
  const files = { 'capforge.yml': 'version: 1\nmin_sdk: twenty\n', 'src/a/B.kt': 'package a\n', 'src/AndroidManifest.xml': '<manifest>\n' };
  const log = [
    '\x1b[90m│ \x1b[0m\x1b[31merror \x1b[0mline 2, column 10 of capforge.yml: Not a number.',
    '  ╷', '2 │ min_sdk: twenty', '  │          ^^^^^^', '  ╵',
    '└ ×    ... (0.00s)',
    '┌ Initializing build',
    '│ error line 2, column 10 of capforge.yml: Not a number.',
    'e: file:///home/runner/work/x/x/src/a/B.kt:1:3 Unresolved reference',
    '│ error /home/runner/work/x/x/.capforge/build/kapt/a/B.java:40: bad block',
    '│ warn  src/a/B.kt:1:1: unused',
    '│ error /home/runner/work/x/x/src/AndroidManifest.xml:1:1-10 Error:',
    '│       \tminSdkVersion 7 cannot be smaller',
    'error: could not download https://example.com/a.jar',
    '• BUILD FAILED (took 1.84s)',
  ].join('\n');
  const list = B.parseBuildLog(log, files);
  assert.deepEqual(list.map((e) => [e.level, e.path, e.line, e.col, e.text]), [
    ['error', 'capforge.yml', 2, 10, 'Not a number.'],
    ['error', 'src/a/B.kt', 1, 3, 'Unresolved reference'],
    ['error', 'src/a/B.kt', null, null, 'bad block'],
    ['warn', 'src/a/B.kt', 1, 1, 'unused'],
    ['error', 'src/AndroidManifest.xml', 1, 1, 'Error:'],
    ['error', null, null, null, 'could not download https://example.com/a.jar'],
  ]);
  assert.equal(list[0].detail, '');
  assert.equal(list[4].detail, 'minSdkVersion 7 cannot be smaller');
});

test('a build that worked has no errors', () => {
  assert.deepEqual(B.parseBuildLog('┌ Compiling sources\n│ info  Picked 2 source files\n└ ✓    ... (7.12s)\n\n• BUILD SUCCESSFUL (took 9s)', {}), []);
  assert.deepEqual(B.parseBuildLog('', {}), []);
});

test('lines after edits', () => {
  assert.deepEqual(B.findLine('a\nb\nc', 'x\na\nb\nc', 2), { line: 3, edited: false });
  assert.deepEqual(B.findLine('a\nb\nc', 'a\nB\nc', 2), { line: 2, edited: true });
  assert.deepEqual(B.findLine('a\nb\nc', 'a', 3), { line: 1, edited: true });
});

test('options and the end of the log', () => {
  assert.deepEqual(B.afterBuildOptions(), { problems: true, mark: true, warnings: false, compare: false });
  assert.equal(B.afterBuildOptions({ problems: false }).problems, false);
  assert.equal(B.lastLines('a\n\nb\n• BUILD FAILED (took 1s)\n', 1), 'b');
});
