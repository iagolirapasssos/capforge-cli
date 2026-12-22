// AI mode: the editor writes a prompt that any AI chat can answer (ChatGPT, Claude,
// Gemini, DeepSeek...), and turns the JSON the AI sends back into a project. Nothing is
// sent anywhere by the editor: the user copies the prompt and pastes the answer.

import { SKILL_MD, AGENTS_MD, CLI_VERSION } from './templates-data.js';
import { config, manifest, newProjectFiles, pascalCase, packageFor } from './templates.js';
import * as R from './refactor.js';
import { CLASSES } from './completion-data.js';

/** The import line of every App Inventor class the editor knows, checked against App Inventor's sources. */
function importsText() {
  return Object.values(CLASSES).map((c) => c.fqn).filter((f) => f && f.startsWith('com.google.appinventor.'))
    .sort().map((f) => `import ${f};`).join('\n');
}

const SOURCE_RE = /\.(java|kt)$/;
const TEXT_RE = /\.(java|kt|swift|xml|yml|yaml|md|txt|json|pro|plist|properties|csv|html|js|css)$/i;

function guideText() {
  return SKILL_MD.replace(/^---[\s\S]*?---\n+/, '').replaceAll('{version}', CLI_VERSION).trim();
}

function rulesText() {
  const i = AGENTS_MD.indexOf('## Rules');
  const end = AGENTS_MD.indexOf('## Project notes');
  return AGENTS_MD.slice(i, end > i ? end : undefined).trim();
}

/**
 * The prompt to paste into an AI chat.
 * @param {{request: string, name?: string, org?: string, language?: 'java'|'kotlin', ios?: boolean, guide?: boolean}} o
 */
export function buildPrompt({ request, name = '', org = '', language = 'java', ios = true, guide = true }) {
  const kotlin = language === 'kotlin';
  const cls = name.trim() ? pascalCase(name) : '';
  const pkg = cls && org.trim() ? packageFor(org, cls) : '';
  const ext = kotlin ? 'kt' : 'java';
  const exCls = cls || 'Counter';
  const exPkg = pkg || (org.trim() ? packageFor(org, exCls) : 'com.example.counter');
  const exDir = 'src/' + exPkg.split('.').join('/');
  const files = [
    `    "capforge.yml": "...",`,
    `    "src/AndroidManifest.xml": "...",`,
    `    "${exDir}/${exCls}.${ext}": "...",`,
  ];
  if (ios) files.push(`    "ios/${exCls}.swift": "...",`);
  files.push(`    "README.md": "..."`);

  const parts = [];
  parts.push(`You are an expert in MIT App Inventor extensions. Write a complete, working extension project for CapForge CLI ${CLI_VERSION}, which builds it into an .aix file. The project must build with no errors on the first try.`);
  parts.push(`## What the extension must do\n\n${String(request || '').trim() || '(describe the extension here)'}`);
  const project = [
    `- Class name: ${cls || 'choose a short PascalCase name for the extension'}`,
    `- Java package: ${pkg || (org.trim() ? `${packageFor(org, 'Name')} (the organization ${org.trim()} plus the class name in lower case)` : 'choose one, such as com.example.<name in lower case>')}`,
    `- Language: ${kotlin ? 'Kotlin' : 'Java'}`,
    `- iOS: ${ios ? `also write the Swift side in ios/<ClassName>.swift, with the same blocks and the same behavior, as the iOS section below explains. List a usage text in ios/Info.plist for every protected iOS feature it uses.` : 'no iOS side.'}`,
  ];
  parts.push(`## Project\n\n${project.join('\n')}`);
  parts.push(`## Answer format

Reply with ONE JSON object and nothing else: no explanation before or after it. You may put it in a \`\`\`json block. It has this shape:

\`\`\`json
{
  "name": "${exCls}",
  "package": "${exPkg}",
  "language": "${language}",
  "description": "One sentence about what the extension does.",
  "files": {
${files.join('\n')}
  }
}
\`\`\`

Rules for the JSON:

- "files" maps each file's path to its full text. Escape quotes as \\" and line breaks as \\n, so the JSON is valid.
- "capforge.yml" and "src/AndroidManifest.xml" are required, and so is at least one ${kotlin ? 'Kotlin' : 'Java'} source.
- Paths are relative to the project, with forward slashes. Sources go in src/ under their package's folders: ${exDir}/. Dropdown enums go in a folder named helpers inside it.
- Write every file completely: no "...", no placeholders, no "rest of the code here".
- Don't send binary files. The editor adds the icon, assets/icon.png. Files the extension ships go in assets/ as text and are listed under assets: in capforge.yml.
- capforge.yml: keep the keys of the template below. List every library the code uses under dependencies: as group:artifact:version, with versions that really exist on Maven Central or Google's Maven repository.${kotlin ? ' Kotlin projects list org.jetbrains.kotlin:kotlin-stdlib and set kotlin.compiler_version.' : ''}
- src/AndroidManifest.xml: package="${exPkg}", and every permission, feature, service, receiver or provider the code needs.

## Imports

Use exactly these packages for App Inventor's classes. A wrong package fails the build with "cannot find symbol" (for example, PropertyCategory is in annotations, not in common):

\`\`\`java
${importsText()}
\`\`\`

In Kotlin, write the same imports without the semicolons.

## Choosing library versions

App Inventor apps ship their own old AndroidX, and those versions always win: appcompat 1.0.0, core 1.9.0, fragment 1.0.0, lifecycle 2.0.0, annotation 1.0.0. A library compiled against newer AndroidX builds, but can crash at runtime. So for every library:

1. Look up its versions and pick the newest one whose own dependencies need no newer AndroidX than the list above. When the newest version needs more, choose an older version that doesn't, and say so in README.md.
2. Check the minSdk in the library's AndroidManifest.xml. Set min_sdk in capforge.yml to at least the highest minSdk of all the libraries, or the build fails with "minSdkVersion cannot be smaller than version N declared in library".
3. Prefer plain Java libraries and Android's own APIs over AndroidX or Jetpack ones. Never use Jetpack Compose.
4. List in README.md each library, the version you chose, its minSdk and why, so the user can check it.`);
  parts.push(`## Templates\n\ncapforge.yml:\n\n\`\`\`yaml\n${config(kotlin).trim()}\n\`\`\`\n\nsrc/AndroidManifest.xml:\n\n\`\`\`xml\n${manifest(exPkg).trim()}\n\`\`\``);
  parts.push(guide ? `## How to write the extension\n\n${guideText()}` : `## How to write the extension\n\n${rulesText()}`);
  parts.push('Now reply with the JSON object only.');
  return parts.join('\n\n') + '\n';
}

// ---------------------------------------------------------------- reading the answer

export class AiReplyError extends Error {}

/** The JSON object in an AI's answer: inside a ```json block, or between the outer braces. */
export function extractJson(text) {
  const s = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!s) throw new AiReplyError('empty');
  const candidates = [];
  const fence = /```(?:json|JSON)?\s*\n([\s\S]*?)\n?```/g;
  let m;
  while ((m = fence.exec(s))) candidates.push(m[1]);
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(s.slice(first, last + 1));
  let error = null;
  for (const c of candidates) {
    for (const attempt of [c, c.replace(/,\s*([}\]])/g, '$1')]) {
      try {
        const v = JSON.parse(attempt);
        if (v && typeof v === 'object') return v;
      } catch (e) {
        error = e;
      }
    }
  }
  throw new AiReplyError(error ? 'json:' + error.message : 'nojson');
}

function cleanPath(p) {
  let path = String(p || '').trim().replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  path = path.replace(/\/{2,}/g, '/');
  if (!path || path.split('/').some((x) => x === '..' || x === '.')) return null;
  return path;
}

/**
 * Turns an AI's answer into project files.
 * @returns {{ name: string, pkg: string, language: string, description: string, files: Record<string, string|Uint8Array>, warnings: string[] }}
 * Throws AiReplyError with a key: empty, nojson, json:<message>, nofiles, missing:<paths>, nosource.
 */
export function parseAiReply(text, { language: wantLanguage = '' } = {}) {
  const data = extractJson(text);
  let entries = [];
  const raw = data.files ?? data.project?.files;
  if (Array.isArray(raw)) entries = raw.map((f) => [f && (f.path ?? f.name), f && (f.content ?? f.text ?? f.contents)]);
  else if (raw && typeof raw === 'object') entries = Object.entries(raw);
  if (!entries.length) throw new AiReplyError('nofiles');

  const warnings = [];
  let files = {};
  for (const [p, content] of entries) {
    const path = cleanPath(p);
    if (!path) {
      warnings.push(`skip:${p}`);
      continue;
    }
    if (path.split('/').pop().startsWith('.')) continue;
    if (typeof content !== 'string') {
      warnings.push(`skip:${path}`);
      continue;
    }
    if (!TEXT_RE.test(path) || path.startsWith('.github/') || path.startsWith('out/') || path.startsWith('.capforge/')) {
      warnings.push(`skip:${path}`);
      continue;
    }
    files[path] = content.replace(/\r\n/g, '\n');
  }

  // Answers that wrap everything in a folder named after the project.
  const roots = new Set(Object.keys(files).map((p) => p.split('/')[0]));
  if (roots.size === 1 && !files['capforge.yml'] && Object.keys(files).every((p) => p.includes('/'))) {
    const [root] = roots;
    files = Object.fromEntries(Object.entries(files).map(([p, v]) => [p.slice(root.length + 1), v]));
  }
  // Names the AI may use for the two required files.
  for (const alt of ['capforge.yaml', 'rush.yml', 'rush.yaml']) {
    if (files[alt] !== undefined && files['capforge.yml'] === undefined) {
      files['capforge.yml'] = files[alt];
      delete files[alt];
    }
  }
  for (const alt of ['AndroidManifest.xml', 'src/main/AndroidManifest.xml', 'manifest/AndroidManifest.xml']) {
    if (files[alt] !== undefined && files['src/AndroidManifest.xml'] === undefined) {
      files['src/AndroidManifest.xml'] = files[alt];
      delete files[alt];
    }
  }
  const missing = ['capforge.yml', 'src/AndroidManifest.xml'].filter((p) => files[p] === undefined);
  if (missing.length) throw new AiReplyError('missing:' + missing.join(', '));

  // Sources go where their package says.
  const sources = Object.keys(files).filter((p) => SOURCE_RE.test(p));
  if (!sources.length) throw new AiReplyError('nosource');
  const moved = {};
  for (const path of sources) {
    const pkg = R.declaredPackage(files[path]);
    if (!pkg || !R.validPackage(pkg)) continue;
    const to = R.dirOfPackage(pkg) + R.baseName(path);
    if (to !== path && files[to] === undefined && !moved[to]) {
      moved[to] = files[path];
      delete files[path];
      warnings.push(`moved:${path}:${to}`);
    }
  }
  Object.assign(files, moved);

  // The extension class, its package and its name.
  const project = { files };
  const classes = R.extensionClasses(project);
  const main = R.mainPackage(project) || String(data.package || '').trim();
  const name = pascalCase(data.name || (classes[0] && classes[0].name) || 'MyExtension');
  const pkg = R.validPackage(main) ? main : packageFor('com.example', name);
  if (!classes.length) warnings.push('noextension');
  if (R.manifestPackage(project) !== pkg) R.setManifestPackage(project, pkg);
  const language = sources.some((p) => p.endsWith('.kt')) ? 'kotlin' : (wantLanguage || 'java');

  // What every project has that the AI doesn't write: icon, ProGuard rules, agent files...
  const base = newProjectFiles({ name, org: pkg, language }).files;
  for (const [p, v] of Object.entries(base)) {
    if (p.startsWith('src/') && SOURCE_RE.test(p)) continue;
    if (p.startsWith('ios/')) continue;
    if (files[p] === undefined) files[p] = v;
  }
  return { name, pkg, language, description: String(data.description || '').trim(), files, warnings };
}
