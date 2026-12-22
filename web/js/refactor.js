// Keeps packages, folders and class names in step while the user edits.
// Works on a plain object of files: { 'src/com/x/A.java': 'text' | Uint8Array }.

export const SRC = 'src/';
const SOURCE_EXT = /\.(java|kt)$/;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const JAVA_KEYWORDS = new Set(('abstract assert boolean break byte case catch char class const continue default do double ' +
  'else enum extends final finally float for goto if implements import instanceof int interface long native new ' +
  'package private protected public return short static strictfp super switch synchronized this throw throws ' +
  'transient try void volatile while true false null').split(' '));

export function isSource(path) {
  return path.startsWith(SRC) && SOURCE_EXT.test(path);
}

export function validPackage(pkg) {
  if (!pkg) return false;
  return pkg.split('.').every((p) => IDENT.test(p) && !JAVA_KEYWORDS.has(p));
}

export function validClassName(name) {
  return IDENT.test(name) && !JAVA_KEYWORDS.has(name);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The package a file's folder stands for: src/com/x/A.java -> com.x */
export function packageOfPath(path) {
  if (!path.startsWith(SRC)) return null;
  const parts = path.slice(SRC.length).split('/');
  parts.pop();
  return parts.join('.');
}

export function dirOfPackage(pkg) {
  return SRC + (pkg ? pkg.split('.').join('/') + '/' : '');
}

export function baseName(path) {
  return path.split('/').pop();
}

export function dirName(path) {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** The package declared in Java or Kotlin source, or null. */
export function declaredPackage(text) {
  const m = /^\s*package\s+([A-Za-z_][\w.]*)\s*;?\s*$/m.exec(stripLeadingComments(text));
  return m ? m[1] : null;
}

function stripLeadingComments(text) {
  // Only the comments before the package line matter; keep line structure.
  return text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/.*$/gm, '');
}

export function setDeclaredPackage(text, pkg, ext) {
  const semi = ext === 'java' ? ';' : '';
  if (/^\s*package\s+[A-Za-z_][\w.]*\s*;?[ \t]*$/m.test(text)) {
    return text.replace(/^(\s*)package\s+[A-Za-z_][\w.]*\s*;?[ \t]*$/m, (_, ws) => pkg ? `${ws}package ${pkg}${semi}` : '');
  }
  return pkg ? `package ${pkg}${semi}\n\n${text}` : text;
}

/** The public top-level class of a Java file, or the first class of a Kotlin file. */
export function declaredClass(text, ext) {
  const clean = stripLeadingComments(text);
  const re = ext === 'java'
    ? /^\s*public\s+(?:(?:abstract|final|sealed|non-sealed|strictfp)\s+)*(?:class|interface|enum|record|@interface)\s+([A-Za-z_]\w*)/m
    : /^\s*(?:(?:public|internal|open|abstract|data|sealed|final|enum|annotation)\s+)*(?:class|interface|object)\s+([A-Za-z_]\w*)/m;
  const m = re.exec(clean);
  return m ? m[1] : null;
}

/** Replaces a whole package name (and its subpackages) wherever code names it. */
function replacePackageRefs(text, oldPkg, newPkg) {
  const re = new RegExp(`(?<![\\w.$])${escapeRe(oldPkg)}(?=[.;\\s"'*<>)$]|$)`, 'gm');
  return text.replace(re, newPkg);
}

function cleanEmptyDirs(project, dir) {
  // Folders exist through their files; drop explicit empty folders under src that we emptied.
  let d = dir.replace(/\/$/, '');
  while (d && d !== 'src') {
    const prefix = d + '/';
    const used = Object.keys(project.files).some((p) => p.startsWith(prefix)) ||
      project.dirs.some((x) => x !== d && x.startsWith(prefix));
    if (used) break;
    project.dirs = project.dirs.filter((x) => x !== d);
    d = dirName(d);
  }
}

function moveFile(project, from, to) {
  if (from === to) return;
  project.files[to] = project.files[from];
  delete project.files[from];
}

/** Files whose text may name a package: sources, manifest, ProGuard rules, XML resources. */
function textFiles(project) {
  return Object.keys(project.files).filter((p) => typeof project.files[p] === 'string' &&
    (isSource(p) || /\.(xml|pro|txt|cfg)$/.test(p)));
}

/**
 * Renames a package and its subpackages: moves their folders under src/, rewrites
 * package and import lines, qualified names, the manifest and ProGuard rules.
 * Returns a summary { moved, edited }.
 */
export function renamePackage(project, oldPkg, newPkg) {
  const summary = { moved: [], edited: [] };
  if (!oldPkg || oldPkg === newPkg) return summary;
  const oldDir = dirOfPackage(oldPkg);
  const newDir = dirOfPackage(newPkg);

  for (const path of Object.keys(project.files)) {
    if (path.startsWith(oldDir)) {
      const to = newDir + path.slice(oldDir.length);
      if (project.files[to] !== undefined && to !== path) continue; // never overwrite
      moveFile(project, path, to);
      summary.moved.push([path, to]);
    }
  }
  project.dirs = project.dirs.map((d) => (d + '/').startsWith(oldDir) ? (newDir + (d + '/').slice(oldDir.length)).replace(/\/$/, '') : d);

  const movedTo = new Set(summary.moved.map((m) => m[1]));
  for (const path of textFiles(project)) {
    const before = project.files[path];
    let after = replacePackageRefs(before, oldPkg, newPkg);
    if (movedTo.has(path) && isSource(path)) {
      // The package line must match the new folder exactly.
      const want = packageOfPath(path);
      if (declaredPackage(after) !== want) after = setDeclaredPackage(after, want, path.split('.').pop());
    }
    if (after !== before) {
      project.files[path] = after;
      summary.edited.push(path);
    }
  }
  cleanEmptyDirs(project, oldDir);
  return summary;
}

/** The main package: the manifest's package attribute. */
export function manifestPackage(project) {
  const m = project.files['src/AndroidManifest.xml'];
  if (typeof m !== 'string') return null;
  const r = /<manifest\b[^>]*\bpackage\s*=\s*"([^"]*)"/.exec(m);
  return r ? r[1] : null;
}

export function setManifestPackage(project, pkg) {
  const path = 'src/AndroidManifest.xml';
  const m = project.files[path];
  if (typeof m !== 'string') return;
  project.files[path] = m.replace(/(<manifest\b[^>]*\bpackage\s*=\s*")([^"]*)(")/, `$1${pkg}$3`);
}

/** The package of the extension: the manifest's, else the package of the first @Extension class. */
export function mainPackage(project) {
  const fromManifest = manifestPackage(project);
  if (fromManifest) return fromManifest;
  const ext = extensionClasses(project)[0];
  return ext ? ext.pkg : null;
}

/** Every class annotated with @Extension: [{ path, name, pkg }]. */
export function extensionClasses(project) {
  const out = [];
  for (const path of Object.keys(project.files)) {
    const text = project.files[path];
    if (!isSource(path) || typeof text !== 'string') continue;
    if (!/@Extension\b|@DesignerComponent\b/.test(text)) continue;
    const ext = path.split('.').pop();
    out.push({ path, name: declaredClass(text, ext) || baseName(path).replace(SOURCE_EXT, ''), pkg: declaredPackage(text) || '' });
  }
  return out;
}

/**
 * Moves a file or folder. Under src/, the packages of the moved sources follow
 * their new folder. Returns { moved, edited, renamedPackage }.
 */
export function movePath(project, from, to, isDir) {
  const summary = { moved: [], edited: [] };
  if (from === to) return summary;
  if (isDir) {
    const fromPkg = from.startsWith(SRC) || from === 'src' ? packageOfPath(from + '/x') : null;
    const toPkg = to.startsWith(SRC) ? packageOfPath(to + '/x') : null;
    if (fromPkg && toPkg && validPackage(toPkg)) {
      const s = renamePackage(project, fromPkg, toPkg);
      if (manifestPackage(project) === fromPkg) setManifestPackage(project, toPkg);
      return { ...s, renamedPackage: [fromPkg, toPkg] };
    }
    const prefix = from + '/';
    for (const path of Object.keys(project.files)) {
      if (path.startsWith(prefix)) {
        const dest = to + '/' + path.slice(prefix.length);
        moveFile(project, path, dest);
        summary.moved.push([path, dest]);
      }
    }
    project.dirs = project.dirs.map((d) => d === from ? to : d.startsWith(prefix) ? to + '/' + d.slice(prefix.length) : d);
    if (!project.dirs.includes(to) && !Object.keys(project.files).some((p) => p.startsWith(to + '/'))) project.dirs.push(to);
    cleanEmptyDirs(project, from);
    return summary;
  }
  moveFile(project, from, to);
  summary.moved.push([from, to]);
  if (isSource(to) && typeof project.files[to] === 'string') {
    const ext = to.split('.').pop();
    const text = project.files[to];
    const oldPkg = declaredPackage(text) || '';
    const newPkg = packageOfPath(to);
    if (oldPkg !== newPkg) {
      project.files[to] = setDeclaredPackage(text, newPkg, ext);
      summary.edited.push(to);
      followClassPackage(project, to, oldPkg, newPkg, summary);
    }
    // Renaming the file renames its class.
    const oldName = baseName(from).replace(SOURCE_EXT, '');
    const newName = baseName(to).replace(SOURCE_EXT, '');
    if (oldName !== newName && validClassName(newName) && isSource(from)) {
      renameClass(project, to, oldName, newName, summary);
    }
  }
  cleanEmptyDirs(project, dirName(from));
  return summary;
}

/** After a class moved from oldPkg to newPkg, fixes imports of it and the manifest. */
function followClassPackage(project, path, oldPkg, newPkg, summary) {
  const ext = path.split('.').pop();
  const cls = declaredClass(project.files[path], ext) || baseName(path).replace(SOURCE_EXT, '');
  if (oldPkg) {
    const re = new RegExp(`(?<![\\w.])${escapeRe(oldPkg + '.' + cls)}\\b`, 'g');
    for (const p of textFiles(project)) {
      if (p === path) continue;
      const after = project.files[p].replace(re, (newPkg ? newPkg + '.' : '') + cls);
      if (after !== project.files[p]) {
        project.files[p] = after;
        summary.edited.push(p);
      }
    }
  }
  // The manifest follows the extension when nothing is left in its old package.
  const leftInOld = Object.keys(project.files).some((p) => isSource(p) && packageOfPath(p) === oldPkg);
  if (manifestPackage(project) === oldPkg && !leftInOld && newPkg) {
    setManifestPackage(project, newPkg);
    summary.edited.push('src/AndroidManifest.xml');
  }
}

/** Renames a class inside its file (declaration and constructors), its imports and its Swift twin. */
export function renameClass(project, path, oldName, newName, summary = { moved: [], edited: [] }) {
  // Inside its own file every use of the name is the class: declaration, constructors, `new`.
  const word = new RegExp(`(?<![\\w$])${escapeRe(oldName)}(?![\\w$])`, 'g');
  const text = project.files[path];
  if (typeof text === 'string') {
    const after = text.replace(word, newName);
    if (after !== text) {
      project.files[path] = after;
      summary.edited.push(path);
    }
  }
  const pkg = packageOfPath(path);
  const qualified = new RegExp(`(?<![\\w.])${escapeRe((pkg ? pkg + '.' : '') + oldName)}\\b`, 'g');
  for (const p of textFiles(project)) {
    if (p === path) continue;
    const after = project.files[p].replace(qualified, (pkg ? pkg + '.' : '') + newName);
    if (after !== project.files[p]) {
      project.files[p] = after;
      summary.edited.push(p);
    }
  }
  const swift = `ios/${oldName}.swift`;
  const swiftNew = `ios/${newName}.swift`;
  if (typeof project.files[swift] === 'string' && project.files[swiftNew] === undefined) {
    project.files[swiftNew] = project.files[swift]
      .replace(new RegExp(`(\\bclass\\s+)${escapeRe(oldName)}\\b`, 'g'), `$1${newName}`)
      .replace(new RegExp(`(\\bside of\\s+)${escapeRe(oldName)}\\b`, 'g'), `$1${newName}`);
    delete project.files[swift];
    summary.moved.push([swift, swiftNew]);
  }
  return summary;
}

/**
 * Called when the user edited a source file. If its package line or public class
 * no longer matches its place, moves or renames the file to match.
 * Returns { path, summary } with the file's new path, or null when nothing changed.
 */
export function syncSourceWithText(project, path) {
  if (!isSource(path)) return null;
  const text = project.files[path];
  if (typeof text !== 'string') return null;
  const ext = path.split('.').pop();
  const declared = declaredPackage(text);
  const folderPkg = packageOfPath(path);
  let target = path;
  const summary = { moved: [], edited: [] };
  let pkgChange = null;
  if (declared !== null && declared !== folderPkg && validPackage(declared)) {
    target = dirOfPackage(declared) + baseName(path);
    pkgChange = [folderPkg, declared];
  }
  let classChange = null;
  if (ext === 'java') {
    const cls = declaredClass(text, ext);
    const fileCls = baseName(path).replace(SOURCE_EXT, '');
    if (cls && cls !== fileCls && validClassName(cls)) {
      target = dirName(target) + '/' + cls + '.java';
      classChange = [fileCls, cls];
    }
  }
  if (target === path) return null;
  if (pkgChange && !classChange && pkgChange[0] && pkgChange[0] === manifestPackage(project) &&
      /@Extension\b|@DesignerComponent\b/.test(text) && validPackage(pkgChange[1])) {
    // The extension's own package changed: the whole package follows, with its subpackages.
    if (Object.keys(project.files).some((p) => p.startsWith(dirOfPackage(pkgChange[1])))) return { conflict: dirOfPackage(pkgChange[1]) };
    const s = renamePackage(project, pkgChange[0], pkgChange[1]);
    setManifestPackage(project, pkgChange[1]);
    s.edited.push('src/AndroidManifest.xml');
    return { path: target, summary: s, pkgChange, whole: true };
  }
  if (project.files[target] !== undefined) return { conflict: target };
  moveFile(project, path, target);
  summary.moved.push([path, target]);
  if (pkgChange) followClassPackage(project, target, pkgChange[0], pkgChange[1], summary);
  if (classChange) {
    // The class itself is already renamed in the text; fix the constructor, imports and Swift twin.
    renameClass(project, target, classChange[0], classChange[1], summary);
  }
  cleanEmptyDirs(project, dirName(path));
  return { path: target, summary, pkgChange, classChange };
}

/**
 * Called when the user edited the manifest. If its package changed and that old
 * package holds sources, renames the package everywhere.
 */
export function syncManifestPackage(project, oldPkg) {
  const now = manifestPackage(project);
  if (!oldPkg || !now || now === oldPkg || !validPackage(now)) return null;
  const hasSources = Object.keys(project.files).some((p) => isSource(p) && (packageOfPath(p) === oldPkg || packageOfPath(p).startsWith(oldPkg + '.')));
  if (!hasSources) return null;
  if (Object.keys(project.files).some((p) => p.startsWith(dirOfPackage(now)))) return { conflict: dirOfPackage(now) };
  const summary = renamePackage(project, oldPkg, now);
  return { summary, pkgChange: [oldPkg, now] };
}

/** Problems that would stop a build or make the extension Android-only. */
export function checkProject(project, t, { autolibs = false } = {}) {
  const problems = [];
  const files = project.files;
  const cfg = files['capforge.yml'] ?? files['rush.yml'];
  if (typeof cfg !== 'string') problems.push({ level: 'error', path: null, text: t('pNoConfig') });
  if (files['src/AndroidManifest.xml'] === undefined) problems.push({ level: 'warn', path: null, text: t('pNoManifest') });
  const exts = extensionClasses(project);
  if (!exts.length) problems.push({ level: 'error', path: null, text: t('pNoExtension') });
  for (const path of Object.keys(files)) {
    if (!isSource(path) || typeof files[path] !== 'string') continue;
    const ext = path.split('.').pop();
    const declared = declaredPackage(files[path]);
    const folder = packageOfPath(path);
    if (declared === null && folder) problems.push({ level: 'error', path, text: t('pNoPackage', folder) });
    else if (declared !== null && declared !== folder) problems.push({ level: 'error', path, text: t('pPackageMismatch', declared, folder) });
    if (ext === 'java') {
      const cls = declaredClass(files[path], ext);
      const fileCls = baseName(path).replace(SOURCE_EXT, '');
      if (cls && cls !== fileCls) problems.push({ level: 'error', path, text: t('pClassMismatch', cls, fileCls) });
    }
  }
  for (const e of exts) {
    if (files[`ios/${e.name}.swift`] === undefined) problems.push({ level: 'warn', path: e.path, text: t('pNoSwift', e.name) });
    const icon = /icon\s*=\s*"([^"]+)"/.exec(files[e.path]);
    if (icon && !/^https?:/.test(icon[1]) && files['assets/' + icon[1]] === undefined) {
      problems.push({ level: 'warn', path: e.path, text: t('pNoIcon', icon[1]) });
    }
  }
  if (typeof cfg === 'string') {
    for (const a of yamlList(cfg, 'assets')) {
      if (files['assets/' + a] === undefined) problems.push({ level: 'error', path: configPath(project), text: t('pNoAsset', a) });
    }
    const urls = files['deps/urls.txt'] || '';
    for (const d of yamlList(cfg, 'dependencies')) {
      const later = new RegExp(`^\\s*${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+https://`, 'm').test(urls);
      const missingFile = /\.(jar|aar)$/i.test(d) && !d.includes(':') && files['deps/' + d] === undefined && !later;
      const noVersion = /^[A-Za-z0-9_-]+$/.test(d) || /^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+(:(latest|\+|latest\.release))?$/i.test(d);
      if ((missingFile || noVersion) && autolibs) {
        problems.push({ level: 'info', path: configPath(project), text: t('pDepFromMaven', d) });
      } else if (missingFile) {
        problems.push({ level: 'error', path: configPath(project), text: t('pNoDep', d) });
      } else if (noVersion) {
        problems.push({ level: 'error', path: configPath(project), text: t('pDepNoVersion', d) });
      }
    }
  }
  return problems;
}

export function configPath(project) {
  if (project.files['capforge.yml'] !== undefined) return 'capforge.yml';
  if (project.files['rush.yml'] !== undefined) return 'rush.yml';
  return null;
}

/** Items of a top-level YAML list, ignoring commented lines. */
export function yamlList(text, key) {
  const lines = text.split('\n');
  const out = [];
  let inside = false;
  for (const line of lines) {
    if (new RegExp(`^${key}:\\s*$`).test(line)) { inside = true; continue; }
    if (!inside) continue;
    if (/^\s*#/.test(line) || !line.trim()) continue;
    const m = /^\s*-\s*['"]?([^'"#]+?)['"]?\s*(#.*)?$/.exec(line);
    if (m) out.push(m[1].trim());
    else if (/^\S/.test(line)) break;
  }
  return out;
}

export function yamlScalar(text, key) {
  const m = new RegExp(`^${key}:\\s*['"]?([^'"#\\n]*?)['"]?\\s*(#.*)?$`, 'm').exec(text || '');
  return m ? m[1].trim() : '';
}

export function setYamlScalar(text, key, value, quote) {
  const v = quote ? `'${value}'` : value;
  const re = new RegExp(`^${key}:.*$`, 'm');
  if (re.test(text)) return text.replace(re, `${key}: ${v}`);
  return `${key}: ${v}\n` + text;
}
