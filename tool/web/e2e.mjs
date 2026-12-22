// Drives the web editor in Chromium and checks the main flows.
// Usage: node tool/web/e2e.mjs <base-url> <output-dir>
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exampleFiles } from '../../web/js/examples.js';

const base = process.argv[2] || 'http://localhost:8123';
const out = process.argv[3] || 'e2e-out';
mkdirSync(out, { recursive: true });

const errors = [];
let failures = 0;
const check = (cond, msg) => {
  console.log((cond ? 'ok   ' : 'FAIL ') + msg);
  if (!cond) {
    failures++;
    // On GitHub Actions this becomes an annotation on the run.
    if (process.env.GITHUB_ACTIONS) console.log('::error title=Editor check failed::' + msg.replace(/\n/g, ' '));
  }
};
const crash = (e) => {
  if (process.env.GITHUB_ACTIONS) console.log('::error title=Editor test stopped::' + String(e && e.stack || e).split('\n').slice(0, 4).join(' | '));
  console.error(e);
  process.exit(1);
};
process.on('uncaughtException', crash);
process.on('unhandledRejection', crash);

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, acceptDownloads: true, locale: 'en-US' });
const page = await context.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));
// The editor must not reach anything but its CDNs and GitHub's API.
await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"Bad credentials"}' }));

const shot = (name) => page.screenshot({ path: join(out, name + '.png') });
const files = () => page.evaluate(() => Object.keys(window.capforge.S.project.files).sort());
const text = (p) => page.evaluate((p) => window.capforge.S.project.files[p], p);

// Landing page
await page.goto(base + '/index.html');
await page.waitForLoadState('networkidle');
check(await page.locator('h1:visible').count() === 1, 'landing shows one title');
await shot('01-landing');
await page.click('#theme');
await shot('02-landing-dark');
await page.click('#theme');

// Editor, empty
await page.goto(base + '/editor.html');
await page.waitForSelector('#welcome:not(.hidden)');
check(await page.locator('.card-btn').count() >= 4, 'welcome screen has the start cards');
await shot('03-welcome');

// Examples
await page.click('#btnExamples');
await page.waitForSelector('.modal .card-btn');
check(await page.locator('.modal .card-btn').count() === 12, 'twelve examples');
await shot('04-examples');
await page.locator('.modal .card-btn', { hasText: 'Counter' }).first().click();
await page.waitForSelector('.tab.active');
check((await page.textContent('.tab.active')).includes('Counter.java'), 'example opens its extension class');
check((await files()).includes('src/com/capforge/counter/helpers/CountDirection.java'), 'example has its helper');
await page.waitForTimeout(600);
check((await page.textContent('#problemCount')) === '0', 'example has no problems');
await shot('05-example-open');

// Edit the package line: the whole package moves.
await page.locator('#editorHost .CodeMirror-code .CodeMirror-line').first().click();
await page.keyboard.press('Control+Home');
await page.keyboard.press('End');
for (let i = 0; i < 'counter;'.length; i++) await page.keyboard.press('Backspace');
await page.keyboard.type('tally;', { delay: 40 });
await page.click('#tree'); // leaving the editor applies the change
await page.waitForTimeout(500);
let f = await files();
check(f.includes('src/com/capforge/tally/Counter.java'), 'package line edit moved the class');
check(f.includes('src/com/capforge/tally/helpers/CountDirection.java'), 'subpackage moved too');
check(!f.some((p) => p.startsWith('src/com/capforge/counter/')), 'old folder is gone');
check((await text('src/AndroidManifest.xml')).includes('package="com.capforge.tally"'), 'manifest package updated');
check((await text('src/com/capforge/tally/Counter.java')).includes('import com.capforge.tally.helpers.CountDirection;'), 'import updated');
await shot('06-package-moved');

// Undo from the toast
const undo = page.locator('.toast button', { hasText: 'Undo' });
check(await undo.count() > 0, 'undo offered');
await undo.first().click();
await page.waitForTimeout(300);
check((await files()).includes('src/com/capforge/counter/Counter.java'), 'undo restores the old package');
check((await text('src/com/capforge/counter/Counter.java')).includes('package com.capforge.counter;'), 'undo restores the package line');
await page.click('#tree');
await page.waitForTimeout(1600);
check((await files()).includes('src/com/capforge/counter/Counter.java'), 'undo stays undone');

// Rename a folder from the tree context menu.
await page.locator('#tree .node[data-path="src/com/capforge/counter"]').click({ button: 'right' });
await page.locator('.menu button', { hasText: 'Rename package' }).click();
await page.fill('.modal input', 'org.school.counter');
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
f = await files();
check(f.includes('src/org/school/counter/Counter.java'), 'rename package from the menu');
check((await text('src/org/school/counter/Counter.java')).startsWith('package org.school.counter;') ||
  (await text('src/org/school/counter/Counter.java')).includes('\npackage org.school.counter;'), 'package line rewritten');

// Rename the class file: the class, constructor and Swift twin follow.
await page.locator('#tree .node[data-path="src/org/school/counter/Counter.java"]').click({ button: 'right' });
await page.locator('.menu button', { hasText: 'Rename' }).first().click();
await page.fill('.modal input', 'Tally.java');
await page.keyboard.press('Enter');
await page.waitForTimeout(400);
f = await files();
check(f.includes('src/org/school/counter/Tally.java'), 'file renamed');
check((await text('src/org/school/counter/Tally.java')).includes('public class Tally'), 'class renamed');
check(f.includes('ios/Tally.swift'), 'Swift class renamed');

// New file in a package gets a package line.
await page.locator('#tree .node[data-path="src/org/school/counter"]').click({ button: 'right' });
await page.locator('.menu button', { hasText: 'New file' }).click();
await page.fill('.modal input', 'util/Strings.java');
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
check((await text('src/org/school/counter/util/Strings.java') || '').includes('package org.school.counter.util;'), 'new Java file has its package');

// Drag a file to another package folder.
await page.dragAndDrop('#tree .node[data-path="src/org/school/counter/util/Strings.java"]', '#tree .node[data-path="src/org/school/counter/helpers"]');
await page.waitForTimeout(400);
check((await text('src/org/school/counter/helpers/Strings.java') || '').includes('package org.school.counter.helpers;'), 'drag and drop moves the file and its package');

// New project dialog, like the user's Teste project
await page.click('#btnNew');
await page.fill('.modal input >> nth=0', 'Teste');
await page.fill('.modal input >> nth=1', 'com.iagolirapassos');
await shot('07-new-project');
await page.locator('.modal .btn.primary').click();
await page.waitForTimeout(500);
f = await files();
for (const p of ['capforge.yml', 'assets/icon.png', 'ios/Teste.swift', 'src/AndroidManifest.xml', 'src/com/iagolirapassos/teste/Teste.java', 'src/proguard-rules.pro', 'AGENTS.md', 'CLAUDE.md', 'README.md']) {
  check(f.includes(p), 'new project has ' + p);
}
await shot('08-new-project-open');

// External libraries: Maven (pasted as a Gradle line), a file in deps/, scopes and removal.
const cfg = () => text('capforge.yml');
await page.locator('.panel-section', { hasText: 'Libraries' }).locator('button', { hasText: 'Add library' }).click();
await page.waitForSelector('.modal .seg');
await page.fill('.modal input >> nth=0', "implementation 'com.squareup.okio:okio:3.9.0'");
await page.fill('.modal input >> nth=1', 'https://jitpack.io');
await shot('08b-add-library');
await page.locator('.modal-foot .btn.primary').click();
await page.waitForTimeout(300);
check((await cfg()).includes('\ndependencies:\n- com.squareup.okio:okio:3.9.0'), 'a Maven library joins dependencies:');
check((await cfg()).includes('\nrepositories:\n- https://jitpack.io'), 'its repository joins repositories:');
check(await page.locator('.lib-item').count() === 1, 'the panel lists the library');
await page.locator('.lib-item select').first().selectOption('provided');
await page.waitForTimeout(200);
check((await cfg()).includes('\nlibraries:\n  com.squareup.okio:okio: provided'), 'the scope goes under libraries:');
await page.evaluate(() => window.capforge.addFiles([{ rel: 'local-lib.jar', file: new File([new Uint8Array([80, 75, 3, 4])], 'local-lib.jar') }], 'deps'));
await page.waitForTimeout(300);
check((await cfg()).includes('- local-lib.jar'), 'a JAR added to deps/ is linked on its own');
check(await page.locator('.lib-item').count() === 2, 'the panel lists both libraries');
await shot('08c-libraries');
await page.locator('.lib-item', { hasText: 'okio' }).locator('button').click();
await page.locator('.modal .btn.danger').click();
await page.waitForTimeout(300);
check(!(await cfg()).includes('okio'), 'removing a library takes it out of capforge.yml');
check((await page.textContent('#problemCount')) === '0', 'libraries leave no problems');

// Build options, with the same commands as the terminal.
await page.click('#btnBuildOpts');
await page.waitForSelector('.modal .build-opts');
check((await page.textContent('.modal .cmd-preview')).includes('capforge deps sync\ncapforge build'), 'build syncs dependencies by default');
await page.locator('.modal .build-opts input[data-opt="optimize"]').check();
await page.locator('.modal .build-opts input[data-opt="tree"]').check();
check((await page.textContent('.modal .cmd-preview')).includes('capforge build --optimize\ncapforge deps tree'), 'options change the commands');
await shot('08d-build-options');
await page.keyboard.press('Escape');
check(await page.evaluate(() => window.capforge.S.settings.buildOpts.optimize === true), 'build options are saved');
await page.locator('.panel-section input[data-opt="optimize"]').uncheck();
await page.locator('.panel-section input[data-opt="tree"]').uncheck();

// Search
await page.click('.side-tab[data-side="search"]');
await page.fill('#searchInput', 'SimpleFunction');
await page.waitForTimeout(400);
check(await page.locator('.sr-line').count() > 0, 'search finds code');
await page.click('.side-tab[data-side="files"]');

// Code completion while typing, with imports added by itself.
await page.evaluate(() => {
  const p = Object.keys(window.capforge.S.project.files).find((f) => f.startsWith('src/') && f.endsWith('.java'));
  window.capforge.openFile(p);
});
await page.waitForTimeout(300);
const cmValue = () => page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue());
const beforeCompletion = await cmValue();
await page.evaluate(() => {
  const ed = document.querySelector('.CodeMirror').CodeMirror;
  const line = ed.getValue().split('\n').findIndex((l) => l.includes('super(container.$form())'));
  ed.focus();
  ed.setCursor({ line, ch: ed.getLine(line).length });
});
await page.keyboard.press('Enter');
await page.keyboard.type('this.Sum', { delay: 40 });
await page.waitForSelector('.CodeMirror-hints', { timeout: 3000 }).catch(() => {});
check((await page.locator('.CodeMirror-hints').textContent().catch(() => '')).includes('SumAll'), 'typing suggests the extension\'s own blocks');
await page.keyboard.press('Enter');
check((await cmValue()).includes('this.SumAll(listOfInts)'), 'picking a block writes the call with its argument');
await page.keyboard.press('End');
await page.keyboard.type(';', { delay: 20 });
await page.keyboard.press('Enter');
await page.keyboard.type('Object o = new JSONO', { delay: 40 });
await page.waitForSelector('.CodeMirror-hints', { timeout: 3000 }).catch(() => {});
await shot('08e-completion');
await page.keyboard.press('Enter');
await page.keyboard.type('jsonText', { delay: 20 });
await page.keyboard.press('Escape');
const completed = await cmValue();
check(completed.includes('new JSONObject(jsonText)'), 'a class comes with its constructor arguments');
check(/^import org\.json\.JSONObject;$/m.test(completed), 'its import is added');
await page.evaluate((v) => document.querySelector('.CodeMirror').CodeMirror.setValue(v), beforeCompletion);

// Build logs can be hidden and shown again.
await page.evaluate(() => window.capforge.logBuildOutput('BUILD SUCCESSFUL\nwarning: unused\nerror: missing'));
check(await page.locator('#console .build-log:not(.collapsed)').count() === 1, 'build log is shown');
await page.$eval('#btnToggleLog', (b) => b.click());
check(await page.locator('#console .build-log.collapsed').count() === 1, 'the button hides build logs');
check(await page.evaluate(() => window.capforge.S.settings.showLogs === false), 'hiding logs is saved');
await page.$eval('#btnToggleLog', (b) => b.click());
check(await page.locator('#console .build-log:not(.collapsed)').count() === 1, 'the button shows them again');

// Export
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
const zipPath = join(out, await dl.suggestedFilename());
await dl.saveAs(zipPath);
check(zipPath.endsWith('Teste.zip'), 'export downloads Teste.zip');

// Import it back.
await page.setInputFiles('#fileZip', zipPath);
await page.waitForTimeout(800);
check((await page.textContent('#projectName')) === 'Teste', 'import opens the project');

// Build without a token asks for one; a bad token is reported.
await page.click('#btnBuild');
await page.waitForSelector('.modal');
check((await page.textContent('.modal')).includes('token'), 'build asks for a token');
await page.fill('.modal input[type=password]', 'ghp_invalid');
await page.locator('.modal button', { hasText: 'Check' }).click();
await page.waitForTimeout(500);
check((await page.textContent('.modal')).includes('refused'), 'a bad token is reported');
await shot('09-settings');
await page.keyboard.press('Escape');

// Dark theme and Portuguese
await page.click('#btnTheme');
await page.click('#btnLang');
await page.waitForTimeout(200);
check((await page.textContent('#btnBuild')).includes('Compilar'), 'Portuguese labels');
await shot('10-dark-pt');

// Projects persist after a reload.
await page.reload();
await page.waitForSelector('.tab.active');
check((await page.evaluate(() => window.capforge.S.project.name)) === 'Teste', 'last project reopens after reload');

// AI mode: a prompt to copy, and a project from the JSON an AI answers.
await page.click('#btnAi');
await page.locator('.ai-mode textarea').first().fill('Shows a random quote');
const aiPrompt = await page.locator('[data-test="ai-prompt"]').inputValue();
check(aiPrompt.includes('Shows a random quote') && aiPrompt.includes('"capforge.yml"') && aiPrompt.includes('"src/AndroidManifest.xml"'), 'AI mode writes the prompt');
await page.fill('[data-test="ai-reply"]', 'Sorry, I cannot help with that.');
await page.click('[data-test="ai-create"]');
check(((await page.textContent('.ai-err')) || '').length > 0, 'AI mode explains an answer without JSON');
const quotes = {};
for (const [path, v] of Object.entries(exampleFiles('quotes').files)) if (typeof v === 'string' && !path.startsWith('.')) quotes[path] = v;
await page.fill('[data-test="ai-reply"]', 'Here you go:\n```json\n' + JSON.stringify({ name: 'Quotes', package: 'com.capforge.quotes', files: quotes }, null, 2) + '\n```');
await shot('11-ai-mode');
await page.click('[data-test="ai-create"]');
await page.waitForFunction(() => window.capforge.S.project && window.capforge.S.project.name === 'Quotes');
const aiFiles = await files();
check(aiFiles.includes('capforge.yml') && aiFiles.includes('src/AndroidManifest.xml') && aiFiles.includes('src/com/capforge/quotes/Quotes.java'), 'AI mode creates the project from the JSON');
check(aiFiles.includes('assets/icon.png'), 'AI mode adds the icon');

const real = errors.filter((e) => !/401|Bad credentials|Failed to load resource/.test(e));
check(real.length === 0, 'no errors in the console' + (real.length ? ': ' + real.join(' | ') : ''));
writeFileSync(join(out, 'console.txt'), errors.join('\n'));
await browser.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
