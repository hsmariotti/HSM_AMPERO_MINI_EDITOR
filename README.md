# HSM Ampero Mini Editor

A free, unofficial editor for the **Hotone Ampero Mini**, in your browser or as an app on your computer.
It works with Hotone's official V2.2 firmware and with [HSM STUDIO](https://github.com/hsmariotti/HSM_AMPERO_MINI_FIRMWARE),
and Hotone's own Ampero Editor keeps working: **open one at a time**.

**[Project page and downloads: hsmdesign.tech/hsm-editor](https://hsmdesign.tech/hsm-editor/)** ·
[Use it in your browser](https://hsmdesign.tech/hsm-editor/app/) ·
[HSM STUDIO firmware](https://github.com/hsmariotti/HSM_AMPERO_MINI_FIRMWARE)

![The editor, connected to a simulated pedal](images/editor-presets.webp)

*Screenshots are of the program running against a simulated pedal with made-up presets.*

## What it does

* **Presets:** the nine blocks of a preset (FX1, FX2, AMP, NR, CAB, EQ, FX3, DLY, RVB) in one view. Click a block to edit it,
  switch it on and off, drag blocks to change their order, type exact values. The pedal answers at once.
* **A drawing for every model:** each amp, cabinet, pedal, equaliser, delay and reverb has its own face (vector art, no brand logos),
  with the gear it is based on named in words. Photos of real gear are free-licence pictures from Wikimedia Commons.
* **Cabinet with a microphone you drag,** position faders, microphone types.
* **CTRL / EXP** window: the three CTRL switches, Quick Access parameters and the expression pedal targets.
* **Save and copy:** save a preset to its own place or to another one.
* **Backup and import** of all 99 user presets in one text file of yours, with their scenes on HSM STUDIO v1.1.
* **HSM STUDIO v1.1:** the BASE scene and three more of every preset (create, name, colour, copy, clear, edit), and every setting of
  the firmware: EXP/FS mode including LATCH, SCENE SWITCH, FS2 HOLD, LED colours and looks, global tap tempo, global EQ, screen theme.

|  |  |
|---|---|
| ![CAB](images/editor-cab-mic.webp) | ![Scenes](images/editor-scenes.webp) |
| ![Global](images/editor-global.webp) | ![Amp](images/editor-amp-gold.webp) |

## Use it

* **In the browser:** <https://hsmdesign.tech/hsm-editor/app/>. Chrome, Edge, Firefox or Opera (they have Web MIDI; Safari does not).
  Allow MIDI access when the browser asks.
* **As an app:** the macOS (Apple Silicon) and Linux (64-bit Intel/AMD) apps are on the [project page](https://hsmdesign.tech/hsm-editor/).
  A Windows build is planned; the code is the same, see *Build it yourself*.
* **You need Hotone's Ampero Editor installed once.** The names of the effects come from one of its own files, `algorithm_50.xml`,
  which is read on your computer and never uploaded. The app finds it by itself; in the browser, drop a copy of that file on the editor
  once and the browser remembers it. **Nothing from Hotone is part of this repository.**

| Firmware on the pedal | Presets, edits, backup and import | Scenes and the HSM STUDIO settings |
|---|---|---|
| Hotone official V2.2 | yes | no |
| HSM STUDIO v1.0 | yes (importing clears the scenes of the imported positions) | no |
| HSM STUDIO v1.1 | yes (scenes travel with a backup) | yes |

HSM STUDIO v1.1 is v1.0 plus the USB commands this editor uses for scenes and settings (see
[the firmware's TECHNICAL.md](https://github.com/hsmariotti/HSM_AMPERO_MINI_FIRMWARE/blob/main/TECHNICAL.md)). The official firmware ignores them.

Backups are plain text, one `.hsmbackup` file at a time, and an existing file is never overwritten. The app puts them in
`Documents/HSM Ampero Backups`; the browser asks where to save.

## Status

* Tested against a **simulated pedal** (the firmware's own MIDI code running in an emulator): the whole session, every screen.
* Tested by the author on a **real Ampero Mini with HSM STUDIO v1.1**, and everything worked: reading presets, live edits, saving a preset to
  another place, the CTRL/EXP window, the CAB and AMP views, and importing and restoring presets with their scenes, including all 99 presets at once.
  The Linux app has so far only been run in a test environment (a container with a virtual screen), not on a Linux desktop with a pedal.
* Not done: the **IRs & NAM** tab (switched off: use Hotone's editor for IRs and Sound Clone captures), the factory global settings
  (input, outputs, brightness, USB), a Windows build.

**It writes to your pedal. Make a backup first, and use it at your own risk.**

## Build it yourself

You need [Rust](https://rustup.rs) (with `rustup target add wasm32-unknown-unknown` for the browser version), Python 3 and Node.

```bash
sh web/build.sh                       # compiles the core to web/core.wasm
python3 -m http.server 8000 -d web    # then open http://localhost:8000
```

The headings use the Edo typeface, which cannot be redistributed: see [CREDITS.md](CREDITS.md). Without `web/assets/fonts/edo.ttf` they use Noto Sans.

```bash
python3 -I -B desktop/bundle_mac.py   # the macOS app and its zip, in dist/ (desktop/ is a Tauri app: elsewhere, run cargo build --release inside it)
python3 -I -B desktop/bundle_linux.py # the Linux app (64-bit Intel/AMD) and its .tar.gz, built in Docker (Ubuntu 22.04), in dist/
python3 -I -B site/make_plugin.py     # the WordPress plugin of the project page, in dist/
```

### Developing without a pedal

`sim/` is a simulated pedal: it runs the MIDI handlers of a firmware image in the Thumb-2 emulator of the
[firmware repository](https://github.com/hsmariotti/HSM_AMPERO_MINI_FIRMWARE) (`tools/emulator`; keep the two repositories side by side, or set
`AMPERO_EMULATOR`). **You supply the firmware file** (Hotone's official `.bin` or `.zip`, or an HSM STUDIO build): none is included here.

```bash
python3 -I -B sim/web_bridge.py path/to/firmware.zip 8138 --demo
# then open http://localhost:8138/?sim=1&view=presets
```

### Tests

```bash
cargo test                      # the protocol, the session and the simulated pedal's transport
node web/check_art.js           # every model has a drawing and no two are alike (reads algorithm_50.xml if installed)
node web/check_lettering.js     # no drawing needs a font: every text in them is a shape (needs web/glyphs.js, see below)
```

#### The lettering of the drawings

The names on the amps and pedals are written in fonts that only some computers have. So that the drawings look the same
everywhere and no font has to be loaded for them, the lettering is turned into shapes: `web/bake/bake.js` (macOS only) writes every
text of the drawings with the system's text engine and keeps the outline of each letter in `web/glyphs.js`; `art.js` draws those
outlines. `web/glyphs.js` holds letter shapes of fonts that belong to others, so it is **not in this repository**
(see [CREDITS.md](CREDITS.md)); without it the drawings write the same words as ordinary text, in whatever fonts the computer has.
To make it again on a Mac: `node web/bake/bake.js` (Node and the Xcode command line tools).

With a firmware file the tests also run the whole session on the simulated pedal:

```bash
AMPERO_SIM_FIRMWARE=path/to/firmware.bin cargo test --release -- --include-ignored
```

## What is where

| Folder | What it is |
|---|---|
| `proto/` | the USB protocol and the backup format, no dependencies |
| `device/` | talking to the pedal (USB MIDI, or simulated); `examples/read_only.rs` reads without changing anything. The other examples are diagnostics and some can write: read their headers first |
| `session/` | the editor's logic, shared by every screen |
| `web/` | the screen (HTML, CSS, JavaScript), the drawings of the 209 models (`art.js`, `designs.js`, `gear.js`; `bake/` makes their lettering into shapes) |
| `web-core/` | the protocol compiled to WebAssembly for the browser |
| `desktop/` | the app (Tauri): the same screen, with the MIDI in Rust |
| `site/` | the WordPress plugin of the project page: serves the editor at `/hsm-editor/app/` and styles the page |
| `app/` | an earlier window, in egui |
| `sim/` | the simulated pedal |

## Licence

Free for non-commercial use: see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md). Photographs and typefaces keep their own licences:
[CREDITS.md](CREDITS.md). Hotone and Ampero are trademarks of their owner; this project is not affiliated with, endorsed by or supported by Hotone.
