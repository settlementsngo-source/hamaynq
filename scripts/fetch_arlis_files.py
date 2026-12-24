#!/usr/bin/env python3
"""
Downloads the attached tables and annexes of a legal act on arlis.am and keeps their text.

    python3 scripts/fetch_arlis_files.py 235388          # «ՀՀ 2027 թվականի պետական բյուջեի մասին» օրենք

The act's page (https://www.arlis.am/hy/acts/<id>/latest) links its files as /acts/files/<n>/<hash>
with the link text ("Աղյուսակ N 6", "Հավելված N 3"). The files come without a name or extension,
so the kind is told from the first bytes (PDF, Office Open XML, old Office), and each is turned into
text the same way as the dotation annexes. Kept in cache/arlis/<id>/: index.json and one .txt per file.
"""
import html
import json
import os
import re
import sys
import tempfile
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_subventions import get  # noqa: E402
from fetch_dotations import to_text  # noqa: E402

BASE = 'https://www.arlis.am'


def kind(data, path):
    if data[:4] == b'%PDF':
        return '.pdf'
    if data[:2] == b'PK':
        names = zipfile.ZipFile(path).namelist()
        return '.xlsx' if any(n.startswith('xl/') for n in names) else '.docx'
    if data[:8] == bytes.fromhex('D0CF11E0A1B11AE1'):
        return '.ole'
    return '.bin'


def main():
    act = sys.argv[1]
    out = f'cache/arlis/{act}'
    os.makedirs(out, exist_ok=True)
    page = get(f'{BASE}/hy/acts/{act}/latest')
    # the page writes its links in capitals: <A href="/acts/files/369846/…" target="_blank">
    links = re.findall(r'<a[^>]+href="([^"]*/acts/files/\d+/[0-9a-f]+)"[^>]*>(.*?)</a>', page, re.S | re.I)
    index = {'act': act, 'page': f'{BASE}/hy/acts/{act}/latest', 'files': []}
    seen = set()
    for href, label in links:
        url = href if href.startswith('http') else BASE + href
        if url in seen:
            continue
        seen.add(url)
        label = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', label))).strip()
        data = get(url, binary=True)
        with tempfile.TemporaryDirectory() as tmp:
            raw = os.path.join(tmp, 'f')
            with open(raw, 'wb') as f:
                f.write(data)
            ext = kind(data, raw)
            text, used = '', ext
            for e in (['.xls', '.doc'] if ext == '.ole' else [ext]):
                p = raw + e
                with open(p, 'wb') as f:
                    f.write(data)
                try:
                    text = to_text(p)
                except Exception as err:
                    print(f'  {label}: {e} not read ({err})', file=sys.stderr)
                    continue
                used = e
                if text.strip():
                    break
        name = re.sub(r'[^\w.\-]+', '_', label) or url.rsplit('/', 2)[1]
        txt = f'{out}/{name}.txt'
        with open(txt, 'w', encoding='utf-8') as f:
            f.write(text)
        low = text.lower()
        index['files'].append({'label': label, 'url': url, 'size': len(data), 'type': used, 'chars': len(text),
                               'dotation': 'դոտացի' in low, 'yeghegnadzor': 'եղեգնաձոր' in low, 'text': txt})
        print(f"{label}: {used} {len(data)} B, {len(text)} chars"
              f"{'  dotation' if 'դոտացի' in low else ''}{'  Եղեգնաձոր' if 'եղեգնաձոր' in low else ''}", flush=True)
    with open(f'{out}/index.json', 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
