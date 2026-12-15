#!/usr/bin/env python3
"""Downloads what the editor's screens show and this repository does not carry by default:
the photos listed in photos.py (Wikimedia Commons) and the two typefaces (Google Fonts, SIL
Open Font License). Writes assets/gear/, assets/fonts/ and credits.js.

Needs ImageMagick (`magick`) to shrink the photos and drop their metadata."""
import html
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from photos import PHOTOS  # noqa: E402

AGENT = "AmperoMiniEditor/0.1 (asset fetch)"
BROWSER = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"


def get(url, agent=AGENT):
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": agent}), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 4:
                raise
            time.sleep(10 * (attempt + 1))          # asked to slow down


def plain(value):
    return " ".join(html.unescape(re.sub(r"<[^>]*>", "", value or "")).split())


def photos():
    out = os.path.join(HERE, "assets", "gear")
    os.makedirs(out, exist_ok=True)
    titles = {"File:" + f: key for key, (f, _, _) in PHOTOS.items()}
    query = urllib.parse.urlencode({"action": "query", "format": "json", "titles": "|".join(titles),
                                    "prop": "imageinfo", "iiprop": "url|mime|extmetadata", "iiurlwidth": 500})
    answer = json.loads(get("https://commons.wikimedia.org/w/api.php?" + query))["query"]
    asked = {n["to"]: n["from"] for n in answer.get("normalized", [])}
    credits, raw = {}, tempfile.mkdtemp(prefix="gear-download-")
    for page in answer["pages"].values():
        key = titles[asked.get(page["title"], page["title"])]
        info = page["imageinfo"][0]
        meta = {k: plain(v.get("value")) if isinstance(v.get("value"), str) else "" for k, v in info["extmetadata"].items()}
        licence = meta.get("LicenseShortName", "")
        if not (licence.startswith("CC") or licence == "Public domain"):
            sys.exit("%s is not under a free licence any more: %r" % (page["title"], licence))
        target = os.path.join(out, key + ".jpg")
        if not os.path.exists(target):
            if not info["mime"].startswith("image/"):
                sys.exit("not an image: " + page["title"])
            data = get(info.get("thumburl") or info["url"])
            kind = "png" if data[:4] == b"\x89PNG" else "jpg" if data[:2] == b"\xff\xd8" else None
            if kind is None:
                sys.exit("unexpected file for " + page["title"])
            source = os.path.join(raw, key + "." + kind)
            with open(source, "wb") as f:
                f.write(data)
            subprocess.run(["magick", kind + ":" + source, "-auto-orient", "-resize", "500x500>", "-strip",
                            "-quality", "82", "jpg:" + target], check=True)
            time.sleep(1.5)
        credits[key] = {"file": "assets/gear/%s.jpg" % key, "title": page["title"][5:],
                        "artist": meta.get("Artist") or PHOTOS[key][1], "licence": licence,
                        "licenceUrl": meta.get("LicenseUrl", ""), "page": info["descriptionurl"]}
        print(key, licence, os.path.getsize(target))
    missing = set(PHOTOS) - set(credits)
    if missing:
        sys.exit("no answer for: " + ", ".join(sorted(missing)))
    with open(os.path.join(HERE, "credits.js"), "w", encoding="utf-8") as f:
        f.write("// Written by fetch_assets.py. Photos from Wikimedia Commons, shrunk to 500 px.\n"
                "window.PHOTOS = " + json.dumps(credits, ensure_ascii=False, indent=1, sort_keys=True) + ";\n")
    print(len(credits), "photos")


# the headings' font, added by hand from https://www.1001fonts.com/edo-font.html (edo.ttf)
EDO = """@font-face {
  font-family: 'Edo';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url(edo.ttf) format('truetype');
  /* only what the face draws: it leaves + ( ) / and other signs blank */
  unicode-range: U+0020-0021, U+0027, U+002D-002E, U+0030-0039, U+003F, U+0041-005A, U+0061-007A;
}
"""


def fonts():
    out = os.path.join(HERE, "assets", "fonts")
    os.makedirs(out, exist_ok=True)
    css = get("https://fonts.googleapis.com/css2?family=Noto+Sans:wght@400..800&display=swap", BROWSER).decode()
    kept, done = [], {}
    for subset, block in re.findall(r"/\* ([\w-]+) \*/\s*(@font-face \{.*?\})", css, re.S):
        if subset not in ("latin", "latin-ext"):
            continue
        family = re.search(r"font-family: '([^']+)'", block).group(1)
        url = re.search(r"url\((https://fonts\.gstatic\.com/[^)]+\.woff2)\)", block).group(1)
        if url not in done:
            weight = re.search(r"font-weight: (\d+)", block).group(1)
            name = "%s-%s-%s.woff2" % (family.lower().replace(" ", ""), weight, subset)
            data = get(url)
            if data[:4] != b"wOF2":
                sys.exit("unexpected font file for " + family)
            with open(os.path.join(out, name), "wb") as f:
                f.write(data)
            done[url] = name
            print(name, len(data))
        kept.append(block.replace(url, done[url]))
    with open(os.path.join(out, "fonts.css"), "w", encoding="utf-8") as f:
        f.write("/* Noto Sans, SIL Open Font License 1.1: https://openfontlicense.org\n"
                "   Edo by Vic Fieger, 1001Fonts Free For Commercial Use License: edo-licence.txt */\n"
                + "\n".join(kept) + "\n" + EDO)


if __name__ == "__main__":
    fonts()
    photos()
