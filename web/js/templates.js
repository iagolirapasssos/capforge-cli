// The files of a new extension project, the same ones `capforge create` writes.
// Keep in step with lib/src/commands/create/templates/*.dart.

import { CLI_VERSION, ICON_BASE64, SKILL_PATH, SKILL_MD, AGENTS_MD } from './templates-data.js';

export const DEFAULT_KOTLIN = '2.4.20';

function words(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

export function pascalCase(name) {
  return words(name).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('') || 'MyExtension';
}

export function camelCase(name) {
  const p = pascalCase(name);
  return p[0].toLowerCase() + p.slice(1);
}

/** The package `capforge create` uses: the organization plus the extension name. */
export function packageFor(org, name) {
  const camel = camelCase(name).toLowerCase();
  const o = String(org || 'com.example').trim().replace(/^\.+|\.+$/g, '');
  if (o.split('.').pop().toLowerCase() === camel) return o;
  return `${o.toLowerCase()}.${camel}`;
}

export function config(kotlin) {
  return `# This is the version name of your extension. You should update it everytime you
# publish a new version of your extension.
version: '1.0.0'

# The minimum Android SDK level your extension supports. Minimum SDK defined in
# AndroidManifest.xml is ignored, you should always define it here.
min_sdk: 21

${!kotlin ? '' : `
# Kotlin specific configuration.
kotlin:
  compiler_version: '${DEFAULT_KOTLIN}'
`}
# External libraries your extension depends on. These can be local JARs / AARs
# stored in the "deps" directory or coordinates of remote Maven artifacts in
# <groupId>:<artifactId>:<version> format. AARs ship with their resources
# (layouts, drawables, etc.), renamed into the extension unless placed as shared.
${kotlin ? 'dependencies:' : '#dependencies:'}
${kotlin ? `- org.jetbrains.kotlin:kotlin-stdlib:${DEFAULT_KOTLIN}\n` : ''}#- example.jar                 # Local JAR or AAR file stored in "deps" directory
#- com.example:foo-bar:1.2.3   # Coordinate of some remote Maven artifact

# Dependencies are resolved from Maven Central and Google's Maven repository. If
# the library you want to use is not available in these repositories, you can
# add additional repositories by specifying their URLs here.
#repositories:
#- https://jitpack.io

# Assets that your extension needs. Every asset file must be stored in the assets
# directory as well as declared here. Assets can be of any type.
#assets:
#- data.json

# Homepage of your extension. This may be the announcement thread on community
# forums or a link to your GitHub repository.
#homepage: https://github.com/example/my-extension

# Path to the license file of your extension. This should be a path to a local
# file or link to something hosted online.
#license: LICENSE.txt

# Where a library from dependencies goes: private (the default, renamed into
# the extension), shared (shipped unchanged as an AAR), provided (compiled
# against, not shipped) or exclude (never resolved). Keys are
# <groupId>:<artifactId>, or file names in the "deps" directory.
#libraries:
#  com.example:foo-bar: provided
`;
}

export const PROGUARD = `# Prevents extension classes (annotated with \`@Extension\`) from being removed, renamed or repackaged.
-keep @com.google.appinventor.components.annotations.Extension public class * {
  public *;
}

# Prevents helper classes from being removed, renamed or repackaged
-keepnames class * implements com.google.appinventor.components.common.OptionList {
  *;
}

# App Inventor ships an old androidx.annotation. Libraries built against newer
# versions reference annotations it lacks, which are only needed to compile.
-dontwarn androidx.annotation.**
`;

export function manifest(pkg) {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${pkg}">

    <application>
        <!-- You can use any manifest tag that goes inside the <application> tag -->
        <!-- <service android:name="com.example.MyService"> ... </service> -->
    </application>

    <!-- Other than <application> level tags, you can use <uses-permission>, <uses-feature> & <queries> tags -->
    <!-- <uses-permission android:name="android.permission.SEND_SMS"/> -->
    <!-- <queries> ... </queries> -->

</manifest>
`;
}

export function readme(name) {
  return `# ${name}

An App Inventor 2 extension created with [CapForge CLI](https://github.com/iagolirapasssos/capforge-cli).

## Building

Run \`capforge build\` in this directory. The extension is written to the \`out\`
directory as an \`.aix\` file, ready to import into App Inventor.

Run \`capforge build --optimize\` to also optimize and obfuscate the extension's code.

You can also edit and build it in the browser, with nothing to install, in the
[CapForge web editor](https://iagolirapasssos.github.io/capforge-cli/editor.html).

## Releasing

GitHub Actions builds the extension when a push or pull request changes it. To publish
a release, push a tag named after the version in \`capforge.yml\`, like \`v1.0.0\`.
The workflow attaches the \`.aix\` file and its documentation to the release.
`;
}

export const GITIGNORE = `/out
/.capforge
/.classpath
/.idea/libraries/
`;

export const PROJECT_WORKFLOW = `name: Build

on:
  push:
    paths:
      - capforge.yml
      - src/**
      - assets/**
      - deps/**
      - res/**
  pull_request:
    paths:
      - capforge.yml
      - src/**
      - assets/**
      - deps/**
      - res/**
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v7
      - uses: iagolirapasssos/capforge-cli@v1
      - run: capforge build
      - uses: actions/upload-artifact@v7
        with:
          name: \${{ github.event.repository.name }}
          path: out/
          if-no-files-found: error
      - name: Publish release
        if: startsWith(github.ref, 'refs/tags/v')
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          version=$(yq .version capforge.yml)
          if [ "$GITHUB_REF_NAME" != "v$version" ]; then
            echo "::error::Tag $GITHUB_REF_NAME doesn't match version $version in capforge.yml"
            exit 1
          fi
          gh release create "$GITHUB_REF_NAME" out/* --generate-notes
`;

export function javaSource(name, pkg) {
  return `package ${pkg};

import com.google.appinventor.components.annotations.Extension;
import com.google.appinventor.components.annotations.SimpleFunction;
import com.google.appinventor.components.runtime.util.YailList;
import com.google.appinventor.components.runtime.ComponentContainer;
import com.google.appinventor.components.runtime.errors.YailRuntimeError;
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent;

@Extension(
        description = "Extension component for ${name}. Built with CapForge CLI.",
        icon = "icon.png"
)
public class ${name} extends AndroidNonvisibleComponent {

    public ${name}(ComponentContainer container) {
        super(container.$form());
    }

    @SimpleFunction(description = "Returns the sum of the given list of integers.")
    public int SumAll(YailList listOfInts) {
        int sum = 0;

        for (final Object o : listOfInts.toArray()) {
            try {
                sum += Integer.parseInt(o.toString());
            } catch (NumberFormatException e) {
                throw new YailRuntimeError(e.toString(), "NumberFormatException");
            }
        }

        return sum;
    }
}
`;
}

export function kotlinSource(name, pkg) {
  return `package ${pkg}

import com.google.appinventor.components.annotations.Extension
import com.google.appinventor.components.annotations.SimpleFunction
import com.google.appinventor.components.runtime.AndroidNonvisibleComponent
import com.google.appinventor.components.runtime.ComponentContainer
import com.google.appinventor.components.runtime.util.YailList

@Extension(
        description = "Extension component for ${name}. Built with CapForge CLI.",
        icon = "icon.png"
)
class ${name}(
    private val container: ComponentContainer
) : AndroidNonvisibleComponent(container.\`$form\`()) {

    @SimpleFunction(description = "Returns the sum of the given list of integers.")
    fun SumAll(listOfInts: YailList): Int {
        return listOfInts.sumOf {
            it.toString().toIntOrNull() ?: 0
        }
    }
}
`;
}

export function swiftSource(name) {
  return `import Foundation

/// iOS side of ${name}. Keep the class name and every block name the same as in
/// the Android code.
@objc public class ${name}: NonvisibleComponent {

  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  /// Returns the sum of all integers from the given list. Like the Android
  /// side, an item that isn't a whole number stops the sum with an error.
  @objc public func SumAll(_ listOfInts: YailList<AnyObject>) -> Int32 {
    var sum: Int32 = 0
    for item in listOfInts {
      let text = (item as? NSNumber)?.stringValue ?? "\\(item)"
      guard let number = Int32(text) else {
        _form?.dispatchErrorOccurredEvent(self, "SumAll", ErrorMessage.ERROR_EXTENSION_ERROR,
            1, "${name}", "\\(text) is not a whole number.")
        return 0
      }
      sum = sum &+ number
    }
    return sum
  }
}
`;
}

export function iconBytes() {
  const bin = atob(ICON_BASE64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The files of a new project as { path: string | Uint8Array }, like
 * `capforge create <name> --package <org> --language <lang>`.
 */
export function newProjectFiles({ name, org, language = 'java', agents = true }) {
  const cls = pascalCase(name);
  const pkg = packageFor(org, name);
  const kotlin = language === 'kotlin';
  const dir = 'src/' + pkg.split('.').join('/');
  const files = {
    [`${dir}/${cls}.${kotlin ? 'kt' : 'java'}`]: kotlin ? kotlinSource(cls, pkg) : javaSource(cls, pkg),
    [`ios/${cls}.swift`]: swiftSource(cls),
    'src/AndroidManifest.xml': manifest(pkg),
    'src/proguard-rules.pro': PROGUARD,
    'capforge.yml': config(kotlin),
    'README.md': readme(cls),
    '.gitignore': GITIGNORE,
    '.github/workflows/build.yml': PROJECT_WORKFLOW,
    'deps/.placeholder': "This directory stores your extension's local dependencies.",
    'assets/icon.png': iconBytes(),
  };
  if (agents) {
    files['AGENTS.md'] = AGENTS_MD;
    files['CLAUDE.md'] = '@AGENTS.md\n';
    files[SKILL_PATH] = SKILL_MD.replaceAll('{version}', CLI_VERSION);
  }
  return { files, pkg, cls };
}
