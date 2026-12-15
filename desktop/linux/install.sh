#!/bin/sh
# Installs the HSM Ampero Mini Editor for the current user (no root needed) or removes it again.
#   ./install.sh            install
#   ./install.sh --remove   remove
set -e
here=$(cd "$(dirname "$0")" && pwd)
share="${XDG_DATA_HOME:-$HOME/.local/share}"
dest="$share/hsm-ampero-mini-editor"
entry="$share/applications/hsm-ampero-mini-editor.desktop"
icon="$share/icons/hicolor/512x512/apps/hsm-ampero-mini-editor.png"

if [ "$1" = "--remove" ]; then
  rm -rf "$dest"
  rm -f "$entry" "$icon"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$share/applications" >/dev/null 2>&1 || true
  echo "HSM Ampero Mini Editor removed."
  exit 0
fi

mkdir -p "$dest" "$share/applications" "$share/icons/hicolor/512x512/apps"
cp "$here/hsm-ampero-mini-editor" "$dest/hsm-ampero-mini-editor"
chmod +x "$dest/hsm-ampero-mini-editor"
cp "$here/hsm-ampero-mini-editor.png" "$icon"
sed "s|@EXEC@|$dest/hsm-ampero-mini-editor|" "$here/hsm-ampero-mini-editor.desktop" > "$entry"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$share/applications" >/dev/null 2>&1 || true
echo "Installed. Find \"HSM Ampero Mini Editor\" in your applications menu, or run:"
echo "  $dest/hsm-ampero-mini-editor"
