#!/usr/bin/env python3
"""A simulated Ampero Mini that speaks the USB MIDI protocol.

It runs the real MIDI handlers of a firmware image in the project's Thumb-2 emulator, with
the flash kept in memory and the outgoing MIDI captured. Nothing here touches a real pedal.

Line protocol on stdin/stdout (one MIDI message per line, in hex):

    > f021257f4d502d321100020900f7       a message from the editor
    < f021257f...f7                      zero or more messages from the pedal
    < ok                                 the message has been handled

Usage:  pedal_sim.py FIRMWARE.bin|.zip [--log]
"""
import os
import sys
import tempfile
import zipfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
# The firmware repository's emulator (tools/emulator): set AMPERO_EMULATOR, or keep the two repositories side by side.
EMULATOR = os.environ.get("AMPERO_EMULATOR") or next(
    (p for p in (os.path.join(HERE, "..", "..", name, "tools", "emulator") for name in ("HSM_AMPERO_MINI_FIRMWARE", "HSM_AMPERO_MINI"))
     if os.path.isdir(p)),
    os.path.join(HERE, "..", "..", "HSM_AMPERO_MINI_FIRMWARE", "tools", "emulator"))
sys.path.insert(0, EMULATOR)

DISPATCH = 0x1EDB0          # one MIDI message from the computer: CC, Program Change or SysEx
MIDI_TO_HOST = 0x1D8D4      # MIDI_DrivesToHost(data, length)
FLASH_WRITE = 0x0D680
# Talking to the audio processor: the simulator has none, so these report success.
DSP_TRANSFER, DSP_READ = 0x267C8, 0x2319C       # both return 0 when it worked
DSP_PRESET = 0x213A8                            # sends a whole preset
DSP_PARAM = (0x2480, 0x2364, 0x23F0, 0x24A3C)   # return 1 when it worked (last: reply check)
DSP_RESTART = 0x232C0                           # reboots the processor when it stops answering
ASK_ORDER = 0x24
MESSAGE, DATA = 0x82700000, 0x82700100


def firmware_path(given):
    if not zipfile.is_zipfile(given):
        return given
    with zipfile.ZipFile(given) as z:
        names = [n for n in z.namelist() if n.lower().endswith(".bin")]
        if len(names) != 1:
            sys.exit("expected exactly one .bin inside " + given)
        out = os.path.join(tempfile.mkdtemp(prefix="ampero-sim-"), "firmware.bin")
        with open(out, "wb") as f:
            f.write(z.read(names[0]))
    return out


class SimPedal:
    def __init__(self, path):
        from scr import Machine
        self.m = Machine(firmware_path(path))
        c = self.c = self.m.c
        self.out, self.writes = [], []
        # set by the boot code, which the simulator does not run: English texts
        c.wr(0x20005E14, 9, 1)
        c.wr(0x200089B6, 0, 2)

        def to_host(c):
            data, length = c.r[0], c.r[1]
            self.out.append(bytes(c.rd(data + i, 1) for i in range(length)))
            c.r[0] = 0

        def flash_write(c):
            data, address, size = c.r[0], c.r[1], c.r[2]
            self.writes.append((address, size))
            for i in range(size):
                self.m.flash[address + i] = c.rd(data + i, 1)
            c.r[0] = 0

        def zero(c):
            c.r[0] = 0

        def one(c):
            c.r[0] = 1

        c.stubs[MIDI_TO_HOST] = to_host
        asked = [None]

        def transfer(c):
            # F0 21 25 00 "MP-d", 0x11 = a request, then what is asked
            asked[0] = c.rd(c.r[0] + 9, 1) if c.rd(c.r[0] + 8, 1) == 0x11 else None
            c.r[0] = 0

        def read(c):
            # The block order, asked for when the computer reads the preset in use. What the
            # real processor answers has not been seen: this answers the blocks backwards,
            # so that nothing can come to rely on it.
            if asked[0] == ASK_ORDER:
                for k in range(9):
                    for i, nibble in enumerate((8 - k, 0, 0, 0)):
                        c.wr(c.r[0] + 0x11 + 4 * k + i, nibble, 1)
            c.r[0] = 0

        c.stubs[DSP_TRANSFER] = transfer
        c.stubs[DSP_READ] = read
        for address in (DSP_PRESET, DSP_RESTART):
            c.stubs[address] = zero
        for address in DSP_PARAM:
            c.stubs[address] = one
        c.stubs[FLASH_WRITE] = flash_write

    def handle(self, message):
        """Feed one MIDI message to the firmware; returns the SysEx frames it sends back."""
        trace = os.environ.get("AMPERO_SIM_TRACE")
        if trace:
            with open(trace, "a") as f:
                f.write(bytes(message).hex() + "\n")
        self.out = []
        for i, value in enumerate(message):
            self.c.wr(DATA + i, value, 1)
        self.c.wr(MESSAGE, DATA, 4)
        # the firmware stores a 16 bit length: whatever is above it is left over
        self.c.wr(MESSAGE + 4, 0xA5A50000 | len(message), 4)
        self.c.call(DISPATCH, MESSAGE, sp=0x2002F000, limit=60000000)
        return self.out


DEMO_NAMES = ("MS800", "HSM CLEAN", "BRIT CRUNCH", "LEAD SOLO", "AMBIENT", "FUZZ WALL",
              "FUNK COMP", "SLAPBACK", "SHIMMER", "METAL", "BLUES", "JAZZ BOX")


def demo(pedal):
    """Made-up presets for screenshots, written with the pedal's own commands."""
    def send(command, address, data):
        pedal.handle(bytes.fromhex("f021257f4d502d32") + bytes([command])
                     + address.to_bytes(4, "big") + bytes(data) + b"\xf7")

    for patch in reversed(range(len(DEMO_NAMES))):
        pedal.handle(bytes([0xB0, 0, 1]))
        pedal.handle(bytes([0xC0, patch]))
        # (block, model): FX2 drive, AMP, CAB, DLY, RVB
        for block, model in ((1, patch % 4), (2, 195 if patch == 0 else (96, 2, 48, 97)[patch % 4]),
                             (4, 144 if patch == 0 else patch % 3),
                             (7, patch % 3), (8, patch % 3)):
            send(0x12, 0x10000001 | (block + 1) << 16, [model // 128, model % 128])
        for block in (1, 2, 4, 7, 8):
            pedal.handle(bytes([0xB0, 48 + block, 127 if (patch + block) % 5 else 0]))
        send(0x12, 0x10000000, [1, patch] + list(DEMO_NAMES[patch].encode().ljust(16, b"\0")))
        send(0x12, 0x00020607, [1, patch])
    pedal.handle(bytes([0xC0, 0]))
    # made-up names in the pedal's IR and clone slots
    # the records the pedal loads for "Sound Clone N", then those of the user IRs
    for base, size, files in ((0x660000, 0x2020, ("TS Boost", "", "", "", "", "Plexi Crunch", "AC Top Boost")),
                              (0x6E0000, 0x1020, ("V30 SM57", "Greenback Room"))):
        for slot, name in enumerate(files):
            for i, byte in enumerate(name.encode().ljust(32, b"\0") if name else b""):
                pedal.m.flash[base + slot * size + i] = byte
    # HSM STUDIO 1.1: two scenes on the first preset (other firmware ignores these)
    for action in ([0, 1, 0], [1, 0, 1], [1, 1, 7], [0, 0, 0]):
        send(0x51, 0x48534D11, action)
    send(0x12, 0x00020607, [1, 0])


def main():
    args = [a for a in sys.argv[1:] if a != "--log"]
    if len(args) != 1:
        sys.exit(__doc__)
    real_out = sys.stdout
    sys.stdout = sys.stderr                 # the emulator prints; keep our channel clean
    pedal = SimPedal(args[0])
    if os.environ.get("AMPERO_SIM_DEMO"):
        demo(pedal)
    print("ready", file=real_out, flush=True)
    for line in sys.stdin:
        line = line.strip().replace(" ", "")
        if not line:
            continue
        try:
            for frame in pedal.handle(bytes.fromhex(line)):
                print(frame.hex(), file=real_out, flush=True)
            print("ok", file=real_out, flush=True)
        except Exception as e:             # report and stay alive
            print("error %s: %s" % (type(e).__name__, str(e)[:300]), file=real_out, flush=True)


if __name__ == "__main__":
    main()
