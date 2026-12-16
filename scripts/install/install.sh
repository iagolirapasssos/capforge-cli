#!/usr/bin/env bash
set -euo pipefail

repo="iagolirapasssos/capforge-cli"

if ! command -v unzip >/dev/null; then
  echo 'err: `unzip` is required to install CapForge CLI. Please install it and try again.' >&2
  exit 1
fi

if [ -n "${CAPFORGE_HOME:-}" ]; then
  rush_home="$CAPFORGE_HOME"
elif command -v capforge >/dev/null; then
  rush_home="$(dirname "$(dirname "$(command -v capforge)")")"
else
  rush_home="${XDG_DATA_HOME:-${HOME}/.local/share}/capforge"
fi

case "$(uname -sm)" in
  "Darwin x86_64") target="x86_64-apple-darwin" ;;
  "Darwin arm64") target="arm64-apple-darwin" ;;
  "Linux x86_64") target="x86_64-linux" ;;
  *)
    echo "err: Unsupported platform: $(uname -sm)" >&2
    exit 1
    ;;
esac

version="${CAPFORGE_VERSION:-${RUSH_VERSION:-latest}}"
if [ "$version" = latest ]; then
  url="https://github.com/$repo/releases/latest/download/capforge-$target.zip"
else
  url="https://github.com/$repo/releases/download/v${version#v}/capforge-$target.zip"
fi

mkdir -p "$rush_home"
archive="$rush_home/capforge-$target.zip"
curl --fail --location --progress-bar -o "$archive" "$url"
unzip -oq "$archive" -d "$rush_home"
rm "$archive"
chmod +x "$rush_home/bin/capforge"

echo
echo "Installed CapForge CLI at $rush_home/bin/capforge"
echo "CapForge CLI now needs the App Inventor runtime and build tools (about 140 MB)."
read -r -p "Download them now? (Y/n) " reply </dev/tty || reply=y
echo

if [[ ! "$reply" =~ ^[Nn]$ ]]; then
  "$rush_home/bin/capforge" deps sync --dev-deps
  echo
  echo "Success! Installed CapForge CLI at $rush_home/bin/capforge"
else
  echo "Run \`capforge deps sync --dev-deps\` before building your first extension."
fi

case "$SHELL" in
  */zsh) shell_profile=".zshrc" ;;
  */bash) shell_profile=".bashrc" ;;
  *) shell_profile=".profile" ;;
esac

echo
echo "Add CapForge CLI to your PATH by adding this line to \$HOME/$shell_profile:"
echo "export PATH=\"\$PATH:$rush_home/bin\""
echo
echo 'Then run `capforge --help` to get started.'
