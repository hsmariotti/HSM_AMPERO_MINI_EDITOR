#!/usr/bin/env python3
"""Builds dist/hsm-ampero-editor.zip, the WordPress plugin that serves the editor at
/hsm-editor/app/ and styles the page at /hsm-editor/. Run web/build.sh first; run desktop/bundle_mac.py and desktop/bundle_linux.py to include the apps."""
import json
import os
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
NAME = "hsm-ampero-editor"
DIST = os.path.join(ROOT, "dist")
MAC = "HSM-Ampero-Mini-Editor-mac-apple-silicon.zip"
LINUX = "HSM-Ampero-Mini-Editor-linux-x86_64.tar.gz"


def main():
    subprocess.run([sys.executable, "-I", "-B", os.path.join(ROOT, "web", "pack.py")], check=True)
    php = os.path.join(HERE, "plugin", NAME, NAME + ".php")
    licence = os.path.join(ROOT, "LICENSE")
    target = os.path.join(DIST, NAME + ".zip")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(php, NAME + "/" + NAME + ".php")
        if os.path.exists(licence):
            archive.write(licence, NAME + "/LICENSE.txt")
        # the text of the page at /hsm-editor/ (it is loaded into the page editor, not served) and its files
        archive.write(os.path.join(HERE, "plugin", NAME, "content.html"), NAME + "/content.html")
        assets = os.path.join(HERE, "plugin", NAME, "assets")
        for file in sorted(os.listdir(assets)):
            if not file.startswith("."):
                archive.write(os.path.join(assets, file), NAME + "/assets/" + file)
        for folder, _, files in os.walk(os.path.join(DIST, "web")):
            for file in sorted(files):
                path = os.path.join(folder, file)
                archive.write(path, NAME + "/app/" + os.path.relpath(path, os.path.join(DIST, "web")))
        latest = {"mac": None, "windows": None, "linux": None}
        mac = os.path.join(DIST, "downloads", MAC)
        if os.path.exists(mac):
            latest["mac"] = {"name": MAC, "about": "Apple Silicon, %.0f MB" % (os.path.getsize(mac) / 1e6),
                             "firstStart": "First start on macOS: open the app once, then allow it in "
                                           "System Settings, Privacy & Security."}
            archive.write(mac, NAME + "/app/downloads/" + MAC)
        linux = os.path.join(DIST, "downloads", LINUX)
        if os.path.exists(linux):
            latest["linux"] = {"name": LINUX, "about": "64-bit Intel/AMD, %.0f MB" % (os.path.getsize(linux) / 1e6)}
            archive.write(linux, NAME + "/app/downloads/" + LINUX)
        if any(latest.values()):
            archive.writestr(NAME + "/app/downloads/latest.json", json.dumps(latest, indent=1))
        names = archive.namelist()
    forbidden = [n for n in names if n.lower().endswith((".xml", ".hsmbackup", ".bin", ".env"))]
    if forbidden:
        os.remove(target)
        sys.exit("must not be published: " + ", ".join(forbidden))
    print("%s: %d files, %.1f MB" % (os.path.normpath(target), len(names), os.path.getsize(target) / 1e6))


if __name__ == "__main__":
    main()
