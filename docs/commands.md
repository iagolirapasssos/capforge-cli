# Commands

Run `capforge help <command>` for a command's options.

## capforge create

```sh
capforge create <name> [--package <package>] [--language java|kotlin] [--ide intellij|eclipse|both]
```

Creates a project in a new `<name>` directory. The extension's package is `--package`
followed by the project name, unless it already ends with it. Rush asks for missing
options in a terminal, and fails without them in scripts. See
[Getting started](getting-started.md#creating-a-project).

## capforge agents

Adds or updates the instructions AI coding agents follow in the project, and the files
for [dev containers](dev-containers.md) and GitHub Copilot's cloud agent. See
[AI agents](ai-agents.md).

## capforge build

```sh
capforge build [--optimize]
```

Builds the extension into `out`. `--optimize` (`-o`) shrinks, optimizes and obfuscates
it with R8. See [Building](building.md#optimizing).

## capforge ios

Writes the iOS code that is missing from the last build: a Swift class in `ios/` for each
component, with an `@objc` member for every block, a Swift class for each dropdown, and an
`ios/Info.plist` with a usage text to fill in for each Android permission iOS also asks
about. Run `capforge build` first. `capforge build` packs `ios/` into the AIX as
`<package>/ios/`, for CapForge Studio's iOS builds, and warns about components, blocks and
dropdowns without Swift code, names App Inventor's iOS runtime already uses, and
privacy-protected features without their usage text. See
[Writing extensions](writing-extensions.md#ios).

## capforge clean

Deletes the project's build files and caches in `.capforge`. It runs only in a CapForge CLI project
(with `capforge.yml`, `src` and `src/AndroidManifest.xml`).

## capforge deps sync

```sh
capforge deps sync [--dev-deps] [--project-deps] [--force]
```

Downloads what builds need: the App Inventor runtime and build tools (dev dependencies,
shared by all projects) and the project's dependencies. `capforge build` does this on its
own when something is missing or `capforge.yml` changed.

| Option | |
|---|---|
| `-d`, `--dev-deps` | Only the runtime and build tools |
| `-p`, `--project-deps` | Only the project's dependencies |
| `-f`, `--force` | Re-resolve everything, even if up to date |

Outside a project it syncs only the dev dependencies. It also updates the IntelliJ and
Eclipse project files with the resolved libraries.

## capforge deps tree

Prints the project's resolved dependency tree, with where each library goes and why
(`shared`, `private` or `provided`), followed by the libraries `capforge.yml` excludes. A
subtree printed earlier is marked `*`.

## capforge migrate

Converts a Rush 1 project in the current directory to Rush 2. See
[Migrating from Rush 1](migrating.md). In a Rush 2 project, moves `provided_dependencies`
to `dependencies` placed as `provided` under
[`libraries`](dependencies.md#placing-libraries), and removes the rules Rush applies
itself (`-repackageclasses`, `-keeppackagenames gnu.kawa**, gnu.expr**`) from
`src/proguard-rules.pro`, with the comments above them.

## capforge upgrade

```sh
capforge upgrade [--force] [--access-token <token>]
```

Installs the latest Rush release. `--force` reinstalls even when Rush is up to date.
`--access-token` passes a GitHub token, which is only needed if GitHub's API rate limit
is hit.

## Global options

| Option | |
|---|---|
| `-v`, `--verbose` | Prints debug logs, such as the details of a failed build |
| `-c`, `--[no-]color` | Colors the output. It's on in terminals that support it, and off when the output is redirected or `NO_COLOR` is set |
| `-V`, `--version` | Prints Rush's version |

## Environment variables

| Variable | |
|---|---|
| `RUSH_HOME` | Overrides where Rush is installed, a directory with Rush's `libs`. Defaults to the directory holding Rush's `bin` |
| `JAVA_HOME` | The JDK to use. Otherwise `java` and `javac` are taken from `PATH` |
| `M2_HOME` | The local Maven repository is `$M2_HOME/repository` instead of `~/.m2/repository` |
| `NO_COLOR` | Turns colors off |
| `RUSH_AI2_RUNTIME_ZIP` | Installs the App Inventor runtime from a local copy of its release archive instead of downloading it |
