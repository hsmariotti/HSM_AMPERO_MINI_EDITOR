#!/usr/bin/env python3
"""Builds the Mac app (this Mac's processor) into dist/ and zips it for download.

    python3 -I -B bundle_mac.py
"""
import os
import plistlib
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
DIST = os.path.join(ROOT, "dist")
NAME = "HSM Ampero Mini Editor"
ZIP = "HSM-Ampero-Mini-Editor-mac-apple-silicon.zip"


def run(*command, **options):
    subprocess.run(command, check=True, **options)


def main():
    run(sys.executable, "-I", "-B", os.path.join(ROOT, "web", "pack.py"))
    # the page is embedded at compile time: make sure it is compiled again
    os.utime(os.path.join(HERE, "tauri.conf.json"))
    # a program keeps the paths of the code it was built from (panic messages): hide this computer's
    home = os.path.expanduser("~")
    remap = [(os.path.join(home, ".cargo"), "/cargo"), (os.path.join(home, ".rustup"), "/rustup"), (os.path.realpath(ROOT), "/source")]
    flags = " ".join(f"--remap-path-prefix={old}={new}" for old, new in remap)
    env = dict(os.environ, RUSTFLAGS=(os.environ.get("RUSTFLAGS", "") + " " + flags).strip())
    run("cargo", "build", "--release", cwd=HERE, env=env)
    app = os.path.join(DIST, NAME + ".app")
    if os.path.isdir(app):
        shutil.rmtree(app)
    contents = os.path.join(app, "Contents")
    os.makedirs(os.path.join(contents, "MacOS"))
    os.makedirs(os.path.join(contents, "Resources"))
    shutil.copy2(os.path.join(HERE, "target", "release", "hsm-editor"), os.path.join(contents, "MacOS", "hsm-editor"))
    shutil.copy2(os.path.join(HERE, "icons", "icon.icns"), os.path.join(contents, "Resources", "icon.icns"))
    with open(os.path.join(contents, "Info.plist"), "wb") as f:
        plistlib.dump({
            "CFBundleName": NAME, "CFBundleDisplayName": NAME, "CFBundleExecutable": "hsm-editor",
            "CFBundleIdentifier": "tech.hsmdesign.ampero-mini-editor", "CFBundlePackageType": "APPL",
            "CFBundleShortVersionString": "0.1.0", "CFBundleVersion": "0.1.0", "CFBundleIconFile": "icon",
            "LSMinimumSystemVersion": "11.0", "NSHighResolutionCapable": True,
        }, f)
    # signed for no one in particular: enough to run, not enough to skip Gatekeeper's question
    run("codesign", "--force", "--sign", "-", app)
    run("codesign", "--verify", "--strict", app)
    downloads = os.path.join(DIST, "downloads")
    os.makedirs(downloads, exist_ok=True)
    target = os.path.join(downloads, ZIP)
    if os.path.exists(target):
        os.remove(target)
    run("ditto", "-c", "-k", "--norsrc", "--keepParent", app, target)
    print("%s: %.1f MB" % (os.path.normpath(target), os.path.getsize(target) / 1e6))


if __name__ == "__main__":
    main()
