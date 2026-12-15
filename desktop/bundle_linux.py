#!/usr/bin/env python3
"""Builds the Linux app (64-bit Intel/AMD) in Docker and packs it into a .tar.gz for download.

    python3 -I -B bundle_linux.py

Needs Docker. The program is compiled in an Ubuntu 22.04 image, so it also starts on newer systems.
Nothing from this computer goes in: the sources are copied into the container and the paths of the
build are hidden in the program.
"""
import io
import os
import subprocess
import sys
import tarfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.realpath(os.path.join(HERE, ".."))
DIST = os.path.join(ROOT, "dist")
LINUX = os.path.join(HERE, "linux")
IMAGE = "hsm-editor-linux-build"
FOLDER = "HSM-Ampero-Mini-Editor-linux-x86_64"
ARCHIVE = FOLDER + ".tar.gz"
PROGRAM = "hsm-ampero-mini-editor"

# inside the container: copy only what the program needs, build, hand the program back
BUILD = r"""
set -e
mkdir -p /work && cd /source
tar --exclude=target --exclude=gen --exclude=.DS_Store -cf - Cargo.toml Cargo.lock proto session device app web-core desktop dist/web | tar -C /work -xf -
cd /work/desktop
export CARGO_TARGET_DIR=/work/target
export RUSTFLAGS="--remap-path-prefix=/opt/cargo=/cargo --remap-path-prefix=/opt/rustup=/rustup --remap-path-prefix=/work=/source"
cargo build --release
cp /work/target/release/hsm-editor /out/hsm-editor
"""


def run(*command, **options):
    subprocess.run(command, check=True, **options)


def main():
    run(sys.executable, "-I", "-B", os.path.join(ROOT, "web", "pack.py"))
    run("docker", "build", "--platform", "linux/amd64", "-t", IMAGE, "-f", os.path.join(LINUX, "Dockerfile"), LINUX)
    out = os.path.join(DIST, "linux-build")
    os.makedirs(out, exist_ok=True)
    run("docker", "run", "--rm", "--platform", "linux/amd64",
        "-v", ROOT + ":/source:ro", "-v", out + ":/out",
        "-v", "hsm-editor-cargo-registry:/opt/cargo/registry",
        IMAGE, "sh", "-c", BUILD)
    program = os.path.join(out, "hsm-editor")
    now = time.time()

    def add(archive, path, name, mode):
        data = open(path, "rb").read()
        info = tarfile.TarInfo(FOLDER + "/" + name)
        info.size, info.mode, info.mtime = len(data), mode, now
        info.uid = info.gid = 0
        info.uname = info.gname = "root"
        archive.addfile(info, io.BytesIO(data))

    downloads = os.path.join(DIST, "downloads")
    os.makedirs(downloads, exist_ok=True)
    target = os.path.join(downloads, ARCHIVE)
    with tarfile.open(target, "w:gz", compresslevel=9) as archive:
        add(archive, program, PROGRAM, 0o755)
        add(archive, os.path.join(LINUX, "install.sh"), "install.sh", 0o755)
        add(archive, os.path.join(LINUX, PROGRAM + ".desktop"), PROGRAM + ".desktop", 0o644)
        add(archive, os.path.join(HERE, "icons", "icon.png"), PROGRAM + ".png", 0o644)
        add(archive, os.path.join(LINUX, "README.txt"), "README.txt", 0o644)
        licence = os.path.join(ROOT, "LICENSE")
        if os.path.exists(licence):
            add(archive, licence, "LICENSE.txt", 0o644)
    print("%s: %.1f MB" % (os.path.normpath(target), os.path.getsize(target) / 1e6))


if __name__ == "__main__":
    main()
