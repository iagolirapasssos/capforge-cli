// Writes a project that uses every kind of library, as the web editor would send it
// to GitHub Actions, together with the editor's build step as a script. CI runs that
// script with every build option on, to check the web build end to end.
// Usage: node tool/web/web_build_project.mjs <output-dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { exampleFiles } from '../../web/js/examples.js';
import * as L from '../../web/js/libraries.js';
import { buildWorkflow } from '../../web/js/github.js';

const out = process.argv[2];
if (!out) {
  console.error('Usage: node tool/web/web_build_project.mjs <output-dir>');
  process.exit(64);
}

// The Gson example already has a Maven library. Add one by web address, which the
// build downloads, and use it.
const project = { files: exampleFiles('jsontools').files };
const lang3 = 'https://repo1.maven.org/maven2/org/apache/commons/commons-lang3/3.17.0/commons-lang3-3.17.0.jar';
L.addLibrary(project, 'capforge.yml', { kind: 'url', dep: L.fileNameFromUrl(lang3), url: lang3 });
// And one by its file name only, which deps/ lacks: the build finds it on Maven.
project.files['capforge.yml'] = L.addListItems(project.files['capforge.yml'], 'dependencies', ['commons-codec-1.17.1.jar']);
const src = 'src/com/capforge/jsontools/JsonTools.java';
let java = project.files[src];
java = java.replace('import com.google.gson.Gson;', 'import com.google.gson.Gson;\nimport org.apache.commons.codec.digest.DigestUtils;\nimport org.apache.commons.lang3.StringUtils;');
java = java.replace(/\n}\s*$/, `

    @SimpleFunction(description = "Capitalizes the first letter, with Apache Commons Lang.")
    public String Capitalize(String text) {
        return StringUtils.capitalize(text);
    }

    @SimpleFunction(description = "The SHA-256 of a text, with Apache Commons Codec.")
    public String Sha256(String text) {
        return DigestUtils.sha256Hex(text);
    }
}
`);
project.files[src] = java;

const all = L.buildOptions({ autolibs: true, sync: true, force: true, clean: true, optimize: process.env.OPTIMIZE !== '0', verbose: true, tree: true, ios: true });
project.files['.capforge-web/options'] = L.optionsFile(all);
project.files['.capforge-web/resolve_libs.py'] = readFileSync(new URL('../../web/js/resolve_libs.py', import.meta.url), 'utf8');

for (const [path, data] of Object.entries(project.files)) {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}
const step = /- name: Build extension[\s\S]*?run: \|\n([\s\S]*?)\n {6}- name: Publish result/.exec(buildWorkflow('latest'))[1];
writeFileSync(join(out, '..', 'web-build-step.sh'), step.replace(/^ {10}/gm, ''));
console.log(L.buildCommands(all, { downloads: true }).join('\n'));
