"""Free-licence photos of the main monuments, from Wikimedia Commons.

data/photos-src.json lists, per monument card on hushardzanner.html, the Commons file to show:
  [{"key": "noravank", "place": "Ամաղու", "monument": "ՎԱՆԱԿԱՆ ՀԱՄԱԼԻՐ «ՆՈՐԱՎԱՆՔ»", "file": "<file name on Commons>"}]
For each entry the script asks the Commons API for the author and the licence (only CC BY,
CC BY-SA, CC0 and public domain are accepted), saves an 800 px copy as assets/mon/<key>.jpg
and writes data/photos.json with the credit line data (author, licence, links).
An entry with "wide": true also gets wide copies for page banners: assets/hero/<key>.jpg (1920 px)
and assets/hero/<key>-960.jpg (960 px, for phones).

It runs in GitHub Actions (.github/workflows/photos.yml) when data/photos-src.json changes.
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
UA = "hamaynq-photos/1.0 (+https://hamaynq.am; settlementsngo@gmail.com)"
API = "https://commons.wikimedia.org/w/api.php"
FREE = re.compile(r"^(CC BY(-SA)?( \d\.\d)?|CC0|Public domain)", re.I)
WIDTH = 800
WIDE = (1920, 960)


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def plain(s):
    s = re.sub(r"<[^>]+>", "", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def main():
    src = json.loads((ROOT / "data/photos-src.json").read_text(encoding="utf-8"))
    out_dir = ROOT / "assets/mon"
    out_dir.mkdir(parents=True, exist_ok=True)
    hero_dir = ROOT / "assets/hero"
    hero_dir.mkdir(parents=True, exist_ok=True)
    out_path = ROOT / "data/photos.json"
    old = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {}
    result, failed = {}, 0
    for e in src:
        key, title = e["key"], e["file"]
        q = {"action": "query", "format": "json", "prop": "imageinfo", "titles": "File:" + title,
             "iiprop": "url|size|extmetadata", "iiurlwidth": "1920" if e.get("wide") else "960",
             "iiextmetadatafilter": "Artist|LicenseShortName|LicenseUrl"}
        try:
            page = next(iter(json.loads(get(API + "?" + urllib.parse.urlencode(q)))["query"]["pages"].values()))
            ii = page["imageinfo"][0]
        except Exception as err:
            print(f"{key}: not found on Commons ({title}): {err}", file=sys.stderr)
            failed += 1
            continue
        meta = ii.get("extmetadata", {})
        lic = plain(meta.get("LicenseShortName", {}).get("value"))
        if not FREE.match(lic):
            print(f"{key}: skipped, licence is not free: {lic!r}", file=sys.stderr)
            failed += 1
            continue
        dest = out_dir / f"{key}.jpg"
        if not dest.exists() or old.get(key, {}).get("file") != title:
            img = Image.open(BytesIO(get(ii["thumburl"]))).convert("RGB")
            if img.width > WIDTH:
                img = img.resize((WIDTH, round(img.height * WIDTH / img.width)), Image.LANCZOS)
            img.save(dest, "JPEG", quality=80, progressive=True)
            time.sleep(1)   # be gentle with Commons
        w, h = Image.open(dest).size
        wide = None
        if e.get("wide"):
            big = hero_dir / f"{key}.jpg"
            if not big.exists() or old.get(key, {}).get("file") != title:
                img = Image.open(BytesIO(get(ii["thumburl"]))).convert("RGB")
                for width in WIDE:
                    copy = img if img.width <= width else img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
                    copy.save(hero_dir / (f"{key}.jpg" if width == WIDE[0] else f"{key}-{width}.jpg"), "JPEG", quality=74, progressive=True)
                time.sleep(1)
            bw, bh = Image.open(big).size
            wide = {"src": f"assets/hero/{key}.jpg", "src_sm": f"assets/hero/{key}-{WIDE[1]}.jpg", "w": bw, "h": bh}
        result[key] = {
            "place": e["place"], "monument": e["monument"], "file": title,
            "src": f"assets/mon/{key}.jpg", "w": w, "h": h,
            "author": plain(meta.get("Artist", {}).get("value")) or "անհայտ հեղինակ",
            "license": lic, "license_url": plain(meta.get("LicenseUrl", {}).get("value")),
            "page": ii["descriptionurl"],
        }
        if wide:
            result[key]["wide"] = wide
        print(f"{key}: {w}x{h}, {lic}, {result[key]['author']}")
    # photos no longer listed are removed
    for f in out_dir.glob("*.jpg"):
        if f.stem not in result and f.stem not in {e["key"] for e in src}:
            f.unlink()
    for f in hero_dir.glob("*.jpg"):
        if f.stem.split("-")[0] not in {k for k, v in result.items() if v.get("wide")}:
            f.unlink()
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(result)} photos, {failed} skipped")


if __name__ == "__main__":
    main()
