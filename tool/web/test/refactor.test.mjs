import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import * as R from '../../../web/js/refactor.js';
import { exampleFiles } from '../../../web/js/examples.js';

const assert = (c, m) => ok(c, m);

test('the editor keeps packages, folders and classes in step', () => {
  function proj(id) { return { files: exampleFiles(id).files, dirs: [] }; }

  // 1. Rename package via folder rename
  let p = proj('counter');
  let s = R.movePath(p, 'src/com/capforge/counter', 'src/com/acme/contador', true);
  assert(p.files['src/com/acme/contador/Counter.java']?.includes('package com.acme.contador;'), 'folder rename moves + package line');
  assert(p.files['src/com/acme/contador/helpers/CountDirection.java']?.includes('package com.acme.contador.helpers;'), 'subpackage follows');
  assert(p.files['src/com/acme/contador/Counter.java'].includes('import com.acme.contador.helpers.CountDirection;'), 'import updated');
  assert(R.manifestPackage(p) === 'com.acme.contador', 'manifest follows');
  assert(!Object.keys(p.files).some(k => k.startsWith('src/com/capforge')), 'old dir gone');

  // 2. Edit package line of main class -> whole package moves
  p = proj('counter');
  let f = 'src/com/capforge/counter/Counter.java';
  p.files[f] = p.files[f].replace('package com.capforge.counter;', 'package br.edu.teste;');
  let r = R.syncSourceWithText(p, f);
  assert(r && r.whole && r.path === 'src/br/edu/teste/Counter.java', 'package line edit moves whole package ' + JSON.stringify(r && r.path));
  assert(p.files['src/br/edu/teste/helpers/CountDirection.java']?.includes('package br.edu.teste.helpers;'), 'helper moved with it');
  assert(p.files['src/br/edu/teste/Counter.java'].includes('import br.edu.teste.helpers.CountDirection;'), 'import fixed');
  assert(R.manifestPackage(p) === 'br.edu.teste', 'manifest updated');

  // 3. Edit package of helper only -> single file move + import fix
  p = proj('counter');
  f = 'src/com/capforge/counter/helpers/CountDirection.java';
  p.files[f] = p.files[f].replace('package com.capforge.counter.helpers;', 'package com.capforge.counter.options;');
  r = R.syncSourceWithText(p, f);
  assert(r && r.path === 'src/com/capforge/counter/options/CountDirection.java', 'helper move');
  assert(p.files['src/com/capforge/counter/Counter.java'].includes('import com.capforge.counter.options.CountDirection;'), 'importer updated');
  assert(R.manifestPackage(p) === 'com.capforge.counter', 'manifest unchanged');

  // 4. Rename class via file rename
  p = proj('texttools');
  R.movePath(p, 'src/com/capforge/texttools/TextTools.java', 'src/com/capforge/texttools/Textos.java', false);
  const t = p.files['src/com/capforge/texttools/Textos.java'];
  assert(t.includes('public class Textos') && t.includes('public Textos(ComponentContainer'), 'class + constructor renamed');
  assert(p.files['ios/Textos.swift']?.includes('class Textos'), 'swift twin renamed');

  // 5. Edit class name in text -> file renamed
  p = proj('mathplus');
  f = 'src/com/capforge/mathplus/MathPlus.java';
  p.files[f] = p.files[f].replace('public class MathPlus', 'public class Matematica');
  r = R.syncSourceWithText(p, f);
  assert(r && r.path === 'src/com/capforge/mathplus/Matematica.java', 'file follows class');
  assert(p.files[r.path].includes('public Matematica(ComponentContainer'), 'constructor follows');

  // 6. Manifest edit -> package rename
  p = proj('texttools');
  const old = R.manifestPackage(p);
  R.setManifestPackage(p, 'org.escola.textos');
  r = R.syncManifestPackage(p, old);
  assert(r && p.files['src/org/escola/textos/TextTools.java']?.includes('package org.escola.textos;'), 'manifest edit moves sources');

  // 7. Move a java file by dragging to another folder
  p = proj('counter');
  R.movePath(p, 'src/com/capforge/counter/helpers/CountDirection.java', 'src/com/capforge/counter/CountDirection.java', false);
  assert(p.files['src/com/capforge/counter/CountDirection.java'].includes('package com.capforge.counter;'), 'drag move fixes package');
  assert(p.files['src/com/capforge/counter/Counter.java'].includes('import com.capforge.counter.CountDirection;'), 'drag move fixes import');

  // 8. Kotlin package line
  p = proj('greeter');
  f = 'src/com/capforge/greeter/Greeter.kt';
  p.files[f] = p.files[f].replace('package com.capforge.greeter', 'package com.capforge.saudacao');
  r = R.syncSourceWithText(p, f);
  assert(r && r.path === 'src/com/capforge/saudacao/Greeter.kt' && R.manifestPackage(p) === 'com.capforge.saudacao', 'kotlin package');

  // 9. checks
  p = proj('quotes');
  let probs = R.checkProject(p, (k, ...a) => k + ':' + a.join(','));
  assert(probs.length === 0, 'no problems ' + JSON.stringify(probs));
  delete p.files['assets/quotes.txt'];
  probs = R.checkProject(p, (k, ...a) => k + ':' + a.join(','));
  assert(probs.some(x => x.text.startsWith('pNoAsset')), 'missing asset detected');
  // 10. intermediate invalid package: no move
  p = proj('counter'); f = 'src/com/capforge/counter/Counter.java';
  p.files[f] = p.files[f].replace('package com.capforge.counter;', 'package com.capforge.;');
  assert(R.syncSourceWithText(p, f) === null, 'invalid package ignored');

});
