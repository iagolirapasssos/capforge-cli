// Writes every example project of the web editor to a folder, one project per
// example, so that CI can build each with `capforge build`.
// Usage: node tool/web/build_examples.mjs <output-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { EXAMPLE_IDS, exampleFiles } from '../../web/js/examples.js';
import { newProjectFiles } from '../../web/js/templates.js';

const out = process.argv[2];
if (!out) {
  console.error('Usage: node tool/web/build_examples.mjs <output-dir>');
  process.exit(64);
}

function write(dir, files) {
  for (const [path, data] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}

for (const id of EXAMPLE_IDS) {
  write(join(out, id), exampleFiles(id).files);
  console.log('example', id);
}
// The starter projects of "New project", in both languages.
write(join(out, 'starter-java'), newProjectFiles({ name: 'StarterJava', org: 'com.example', language: 'java' }).files);
write(join(out, 'starter-kotlin'), newProjectFiles({ name: 'StarterKotlin', org: 'com.example', language: 'kotlin' }).files);
console.log('starters written');
