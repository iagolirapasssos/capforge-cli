# TextTools

An App Inventor 2 extension created with [CapForge CLI](https://github.com/iagolirapasssos/capforge-cli).

## Building

Run `capforge build` in this directory. The extension is written to the `out`
directory as an `.aix` file, ready to import into App Inventor.

Run `capforge build --optimize` to also optimize and obfuscate the extension's code.

You can also edit and build it in the browser, with nothing to install, in the
[CapForge web editor](https://iagolirapasssos.github.io/capforge-cli/editor.html).

## Releasing

GitHub Actions builds the extension when a push or pull request changes it. To publish
a release, push a tag named after the version in `capforge.yml`, like `v1.0.0`.
The workflow attaches the `.aix` file and its documentation to the release.

## About this example

Reverse text, count words and join words. Shows a function, a designer property and an event.
