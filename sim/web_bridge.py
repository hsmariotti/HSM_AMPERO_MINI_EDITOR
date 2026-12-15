#!/usr/bin/env python3
"""Development only: serves web/ on this computer and lets the page talk to the simulated
pedal (open it with ?sim=1). Nothing here is part of what gets published.

    python3 -I -B web_bridge.py <firmware.bin|zip> [port] [--demo]

--demo puts a few made-up names and scenes on the simulated pedal."""
import http.server
import os
import sys
import threading

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pedal_sim  # noqa: E402

WEB = os.path.join(HERE, "..", "web")
CATALOG = "/Library/Application Support/Hotone/Ampero Editor/File/algorithm_50.xml"


def main():
    args = [a for a in sys.argv[1:] if a != "--demo"]
    if len(args) not in (1, 2):
        sys.exit(__doc__)
    port = int(args[1]) if len(args) == 2 else 8138
    say = sys.stdout
    sys.stdout = sys.stderr                     # the emulator prints
    pedal = pedal_sim.SimPedal(args[0])
    if "--demo" in sys.argv:
        pedal_sim.demo(pedal)
    lock = threading.Lock()

    class Handler(http.server.SimpleHTTPRequestHandler):
        extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm"}

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=WEB, **kwargs)

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def log_message(self, *args):
            pass

        def local(self):
            return self.headers.get("Host", "").split(":")[0] in ("127.0.0.1", "localhost")

        def answer(self, body, kind):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/algorithm_50.xml" and self.local() and os.path.exists(CATALOG):
                with open(CATALOG, "rb") as f:
                    return self.answer(f.read(), "text/xml")
            return super().do_GET()

        def do_POST(self):
            # a page from anywhere else must not drive the pedal
            origin = self.headers.get("Origin", "")
            if self.path != "/midi" or not self.local() or origin not in ("", "http://" + self.headers["Host"]):
                return self.send_error(403)
            message = bytes.fromhex(self.rfile.read(int(self.headers["Content-Length"])).decode("ascii"))
            with lock:
                frames = pedal.handle(message)
            self.answer("".join(f.hex() + "\n" for f in frames).encode(), "text/plain")

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print("ready on http://127.0.0.1:%d/?sim=1" % port, file=say, flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
