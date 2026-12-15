HSM Ampero Mini Editor for Linux
================================

A free, unofficial editor for the Hotone Ampero Mini. It is not made or supported by Hotone.
Project page and download: https://hsmdesign.tech/hsm-editor/
Source: https://github.com/hsmariotti/HSM_AMPERO_MINI_EDITOR

What you need
-------------
* A 64-bit Intel/AMD system with a desktop (Ubuntu 22.04 or newer, Debian 12 or newer, Fedora,
  Arch and the like).
* WebKitGTK 4.1, GTK 3 and ALSA. Most desktops have them. If the program does not start:
    Ubuntu / Debian:  sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0 libasound2
    Fedora:           sudo dnf install webkit2gtk4.1 gtk3 alsa-lib
    Arch:             sudo pacman -S webkit2gtk-4.1 gtk3 alsa-lib
* The pedal plugged in with its USB cable. It shows up as an ALSA MIDI device; `aconnect -l`
  should list "Ampero Mini".

Install
-------
    tar xzf HSM-Ampero-Mini-Editor-linux-x86_64.tar.gz
    cd HSM-Ampero-Mini-Editor-linux-x86_64
    ./install.sh

That copies the program under ~/.local/share and adds "HSM Ampero Mini Editor" to your applications
menu. `./install.sh --remove` takes it away again. You can also just run
./hsm-ampero-mini-editor from this folder without installing.

The effect list
---------------
The editor shows effect names from Hotone's own file algorithm_50.xml. Nothing from Hotone is
included here, and Hotone makes no editor for Linux, so copy that file from a computer that has
Hotone's Ampero Editor installed:
    Windows:  C:\ProgramData\Hotone\Ampero Editor\File\algorithm_50.xml
    macOS:    /Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml
Then, in the editor, press "Choose algorithm_50.xml" (or drag the file into the window). The editor
remembers it. Or put the file in ~/.config/hsm-ampero-editor/ and it is found at every start.

If something does not work
--------------------------
* "MIDI is not available": the ALSA sequencer is not loaded. Run `sudo modprobe snd-seq` and make
  sure your user is in the audio group (`groups`).
* "No Ampero Mini found": plug the pedal in, then press Connect. `aconnect -l` must list it.
* The window stays blank (known to happen with some NVIDIA drivers): start it from a terminal with
    WEBKIT_DISABLE_DMABUF_RENDERER=1 ./hsm-ampero-mini-editor

Licence
-------
Free for non-commercial use, see LICENSE.txt. No warranty: you use it at your own risk, and a
backup of your presets before any change is a good idea (the Backup tab makes one).
