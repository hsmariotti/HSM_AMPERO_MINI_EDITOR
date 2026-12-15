#!/usr/bin/env python3
"""Copies exactly what a published editor needs into ../dist/web: nothing that belongs to
Hotone, no development files. The desktop app and the site page are both built from it."""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "dist", "web")
FILES = ["index.html", "style.css", "credits.js", "gear.js", "art.js", "designs.js", "core.js", "ir.js", "notes.js", "ctrlexp.js", "mics.js", "cabsim.js", "session.js", "files.js", "app.js", "core.wasm"]
# made on a Mac by bake/bake.js (the lettering of the drawings as shapes); left out of the public source, which then draws it as text
OPTIONAL = ["glyphs.js"]
FOLDERS = ["assets"]
NEVER = (".xml", ".hsmbackup", ".bin", ".zip", ".env")


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for name in FILES:
        shutil.copy2(os.path.join(HERE, name), os.path.join(OUT, name))
    for name in OPTIONAL:
        if os.path.exists(os.path.join(HERE, name)):
            shutil.copy2(os.path.join(HERE, name), os.path.join(OUT, name))
        else:
            print("note: %s is missing, the drawings will write their lettering as text" % name)
    for name in FOLDERS:
        shutil.copytree(os.path.join(HERE, name), os.path.join(OUT, name), ignore=shutil.ignore_patterns(".*"))
    count = size = 0
    for folder, _, files in os.walk(OUT):
        for name in files:
            if name.lower().endswith(NEVER):
                sys.exit("must not be published: " + os.path.join(folder, name))
            count += 1
            size += os.path.getsize(os.path.join(folder, name))
    print("%d files, %.1f MB in %s" % (count, size / 1e6, os.path.normpath(OUT)))


if __name__ == "__main__":
    main()
