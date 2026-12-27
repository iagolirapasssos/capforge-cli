// Projects with one mistake each, to check that the web editor finds the compiler's
// errors in a real build log. CI builds each of them, keeps the log and compares what
// web/js/build-log.js reads from it with `expect`.
// Usage: node tool/web/broken_projects.mjs <output-dir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exampleFiles } from '../../web/js/examples.js';

const JAVA = 'src/com/capforge/counter/Counter.java';
const KOTLIN = 'src/com/capforge/greeter/Greeter.kt';

/** The 1-based line of the first line of `text` that has `part`. */
const lineOf = (text, part) => text.split('\n').findIndex((l) => l.includes(part)) + 1;

/** Adds code before the last closing brace of a class. */
const addMember = (text, code) => text.replace(/\n}\s*$/, `\n\n${code}\n}\n`);

function edit(example, path, change, expect) {
  const files = { ...exampleFiles(example).files };
  files[path] = change(files[path]);
  return { files, expect: expect(files) };
}

export function brokenProjects() {
  return {
    'java-symbol': edit('counter', JAVA,
      (s) => addMember(s, '    @SimpleFunction(description = "Broken on purpose.")\n    public int Broken() {\n        return missingValue;\n    }'),
      (f) => [{ path: JAVA, line: lineOf(f[JAVA], 'missingValue'), text: 'cannot find symbol' }]),
    'java-syntax': edit('counter', JAVA,
      (s) => addMember(s, '    @SimpleFunction(description = "Broken on purpose.")\n    public int Broken() {\n        int a = 1\n        return a;\n    }'),
      (f) => [{ path: JAVA, line: lineOf(f[JAVA], 'int a = 1'), text: "';' expected" }]),
    'java-two-errors': edit('counter', JAVA,
      (s) => addMember(s, '    @SimpleFunction(description = "Broken on purpose.")\n    public String Broken() {\n        int a = "text";\n        throw new MissingError("an error in the code");\n    }'),
      (f) => [
        { path: JAVA, line: lineOf(f[JAVA], 'int a = "text"'), text: 'incompatible types' },
        { path: JAVA, line: lineOf(f[JAVA], 'new MissingError'), text: 'cannot find symbol' },
      ]),
    'kotlin-symbol': edit('greeter', KOTLIN,
      (s) => addMember(s, '    @SimpleFunction(description = "Broken on purpose.")\n    fun Broken(): Int {\n        return missingValue\n    }'),
      (f) => [{ path: KOTLIN, line: lineOf(f[KOTLIN], 'missingValue'), text: 'nresolved reference' }]),
    'block-rule': edit('counter', JAVA,
      (s) => addMember(s, '    @SimpleFunction(description = "Broken on purpose.")\n    public Thread Broken() {\n        return null;\n    }'),
      (f) => [{ path: JAVA, line: lineOf(f[JAVA], 'public Thread Broken'), text: 'Cannot convert Java type' }]),
    'manifest-xml': edit('counter', 'src/AndroidManifest.xml',
      (s) => s.replace('</manifest>', '<application>\n</manifest>'),
      () => [{ path: 'src/AndroidManifest.xml' }]),
    'config-yaml': edit('counter', 'capforge.yml',
      (s) => s.replace('min_sdk: 21', 'min_sdk: twenty'),
      () => [{ path: 'capforge.yml' }]),
    'missing-library': edit('counter', 'capforge.yml',
      (s) => s.replace(/\n*$/, '\ndependencies:\n- com.example.nothing:missing-library:9.9.9\n'),
      () => [{ text: 'missing-library' }]),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = process.argv[2];
  if (!out) {
    console.error('Usage: node tool/web/broken_projects.mjs <output-dir>');
    process.exit(64);
  }
  for (const [name, { files }] of Object.entries(brokenProjects())) {
    for (const [path, data] of Object.entries(files)) {
      const file = join(out, name, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, data);
    }
    console.log(name);
  }
}
