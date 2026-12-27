# CapForge CLI

**CapForge CLI** builds MIT App Inventor extensions for **Android and iOS**. It is the
extension compiler of [CapForge Studio](https://github.com/iagolirapasssos/capforge-studio).

CapForge CLI is a fork of [Rush](https://github.com/shreyashsaitwal/rush-cli), by Shreyash
Saitwal and its contributors. Rush builds the Android side; CapForge CLI adds iOS. Like
Rush, it is free software under the [GNU GPL v3](LICENSE).

[![Open the web editor](https://img.shields.io/badge/Open%20the%20web%20editor-f26b1d?style=for-the-badge)](https://iagolirapasssos.github.io/capforge-cli/editor.html)
[![Test in CapForge Studio](https://img.shields.io/badge/Test%20in%20CapForge%20Studio-5b6cff?style=for-the-badge)](https://iagolirapasssos.github.io/capforge-studio/)
[![Donate](https://img.shields.io/badge/Donate-e0457b?style=for-the-badge)](https://buy.stripe.com/14A8wO2Efb9teHd2JK04802)

## iOS

Put the iOS side of the extension in the `ios` directory, as Swift files. Each component
needs a Swift class with the same name, with an `@objc` member for every block:

```swift
@objc public class MyExtension: NonvisibleComponent {
  @objc public override init(_ container: ComponentContainer) {
    super.init(container)
  }

  @objc public func SumAll(_ listOfInts: YailList) -> Int32 { ... }
}
```

* `capforge build` packs `ios/*.swift` into the AIX as `<package>/ios/`, where CapForge
  Studio finds them when it builds an iOS app. It warns about components and blocks that
  have no Swift code; those work on Android only.
* `capforge ios` writes a Swift class for each component that has none, with every block
  of the last build, ready to fill in.
* `capforge create` starts new projects with both sides.

App Inventor and Kodular ignore the `ios` directory, so the AIX still works there on
Android.

## Features

* Kotlin and Java support, with Java 17 language features (records, switch expressions,
  text blocks…) desugared automatically
* Newer Java APIs such as `java.time` work on older Android versions when `min_sdk` is 24
  or higher, using Google's backport library, trimmed to what the extension uses
* Maven dependency management, resolved from Maven Central and Google's Maven repository
* **Private libraries:** every library is renamed into the extension, AARs with their
  resources and manifests, so extensions don't clash with each other or with App
  Inventor's and Kodular's libraries; `shared` opts out
* **AARs with resources:** App Inventor compiles their layouts, drawables and styles and
  generates their `R` classes
* `AndroidManifest.xml` support, merged with the manifests of AAR dependencies
* Builds against the latest App Inventor release (currently **v206**)
* R8 shrinks the extension and its libraries in every build, and optionally optimizes and
  obfuscates them
* Markdown documentation of every block and dropdown, generated with each build
* Android resources (layouts, drawables, strings…) shipped with the extension
* Ready for AI coding agents: new projects include instructions that teach them to write,
  build and check extensions
* Build in GitHub Codespaces or a dev container, with nothing to install

See the [roadmap](ROADMAP.md) for everything that's supported and planned.

## Start in your browser

The [CapForge web editor](https://iagolirapasssos.github.io/capforge-cli/) writes and
builds extensions with nothing to install and no server:

* **The whole project tree:** create, rename, move and delete files and folders, and drop
  in JARs, AARs and assets from your computer.
* **Packages that follow you:** edit a `package` line, rename a folder or the manifest
  package, and the folders, imports, class names and `AndroidManifest.xml` are updated.
* **Java, Kotlin and Swift**, with 12 example extensions to start from.
* **Code completion that knows extensions:** block, property and event snippets,
  App Inventor, Android and Java members through call chains, the project's own classes
  and events, Swift for iOS, `capforge.yml`, `AndroidManifest.xml` and `ios/Info.plist`,
  with imports added for you.
* **Create with AI:** describe the extension and the editor writes a complete prompt for any
  AI chat (ChatGPT, Claude, Gemini, DeepSeek...). Paste back the JSON it answers, and the
  editor creates the project from it, with `capforge.yml`, `AndroidManifest.xml`, the code
  and the iOS side. The editor itself sends nothing to any AI.
* **Libraries found on Maven:** list `gson-2.13.1.jar`, `okhttp` or
  `com.squareup.okhttp3:okhttp` in `capforge.yml` with no file in `deps/`, and the build
  finds it on Maven Central or Google's Maven repository, downloads it with what it needs,
  and writes its full coordinate back into `capforge.yml`.
* **Compiler errors in the Problems panel:** when a build fails, the exact message from
  javac, Kotlin or CapForge is listed with its file, line and column, and the line is
  marked in the code. Under *Build options > After the build* you can turn this off,
  include warnings, or show how to repeat the same build in a terminal.
* **Builds with CapForge CLI on GitHub Actions in your own account.** The editor commits
  the project to a private `capforge-builds` repository with a GitHub token that stays in
  your browser, follows the build, brings the `.aix` back and deletes the build branches.

Open it at <https://iagolirapasssos.github.io/capforge-cli/editor.html>. Its source is in
[`web`](web).

## Test your extensions in CapForge Studio

[CapForge Studio](https://iagolirapasssos.github.io/capforge-studio/) is an app editor
based on MIT App Inventor, with a modern design. Import the AIX you built and try its
blocks in a real app, on Android and iOS. It has an extension editor too. Source:
[capforge-studio](https://github.com/iagolirapasssos/capforge-studio).

## Installation

CapForge CLI requires JDK 17 or newer.

### Linux and macOS

```sh
curl -fsSL https://raw.githubusercontent.com/iagolirapasssos/capforge-cli/main/scripts/install/install.sh | bash
```

Then add the `bin` directory the installer prints to your `PATH`.

### Windows

In PowerShell, run:

```ps1
iwr https://raw.githubusercontent.com/iagolirapasssos/capforge-cli/main/scripts/install/install.ps1 -useb | iex
```

The installer adds CapForge CLI to your `PATH`; open a new terminal afterwards.

## Quick start

```sh
capforge create my_extension --package com.example --language kotlin --ide intellij
cd my_extension
capforge build
```

The extension (AIX) is generated in the `out` directory. Continue with
[getting started](docs/getting-started.md).

## Documentation

The [documentation](docs/README.md) covers writing extensions, dependencies, resources,
building, GitHub Actions and migrating from Rush 1, with a reference of `capforge.yml` (projects made with Rush keep working with their `rush.yml`), the
commands and common errors.

## Building CapForge CLI

```sh
dart pub get
dart run build_runner build
dart compile exe bin/capforge.dart -o build/capforge

cd jvm && ./gradlew build :processor:shadowJar :relocator:shadowJar
```

`tool/test.sh` does all of this, prepares a CapForge home in `build/test-home` and runs the
tests against the built binary.

The App Inventor runtime bundle is built with `ai2/build-runtime.sh <ai2-tag>`, or by the
*App Inventor runtime* workflow, which publishes it as a release asset.

## License

CapForge CLI is licensed under the GNU General Public License v3.0, like Rush, which it is
based on. See [LICENSE](LICENSE). The App Inventor runtime it downloads is published by the
Rush project and is under App Inventor's own license.

## Support

CapForge CLI and the web editor are free. If they help you, you can
[support the project with a donation](https://buy.stripe.com/14A8wO2Efb9teHd2JK04802).
