#!/usr/bin/env python3
"""
Collects the communities' financial equalization dotation (ֆինանսական համահարթեցման դոտացիա)
from the Government's yearly decision "ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ YYYY ԹՎԱԿԱՆԻ ՊԵՏԱԿԱՆ ԲՅՈՒՋԵԻ
ԿԱՏԱՐՈՒՄՆ ԱՊԱՀՈՎՈՂ ՄԻՋՈՑԱՌՈՒՄՆԵՐԻ ՄԱՍԻՆ" (adopted each December for the next year), and from
later decisions that change it.

On e-gov.am that decision's annexes are not separate PDFs but one archive ("Հավելվածներ",
ardir.rar). This script lists the December and January decisions, opens the archive, turns every
annex into text (PDF, Word, Excel), and keeps the annexes that speak of the dotation and name
the Yeghegnadzor community (or the former Areni and Yeghegis communities).

Kept in cache/dotation/: index.json (what was checked, every file of each archive) and the text
of the matching annexes. Each decision is opened once.

Usage: python3 scripts/fetch_dotations.py [YEAR ...]   (budget years; default: this year, and from
       November the next, unless their decision is already in the index)
Needs: pdftotext, 7zz or 7z or unrar, catdoc (for .doc); openpyxl and xlrd (pip) for Excel.
"""
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_subventions import BASE, get, list_month, pdf_text  # noqa: E402

OUT = os.environ.get('DOT_CACHE', 'cache/dotation')
TITLE = re.compile(r'(\d{4})\s*ԹՎԱԿԱՆԻ\s+ՊԵՏԱԿԱՆ\s+ԲՅՈՒՋԵԻ\s+ԿԱՏԱՐՈՒՄՆ\s+ԱՊԱՀՈՎՈՂ\s+ՄԻՋՈՑԱՌՈՒՄՆԵՐԻ')
LINK = re.compile(r'href="([^"]*/u_files/file/decrees/[^"]+?\.(?:pdf|rar|zip|7z|docx?|xlsx?))"', re.I)
NAMES = ('եղեգնաձոր', 'արենի', 'եղեգիս')


def run(cmd, cwd=None):
    return subprocess.run(cmd, cwd=cwd, capture_output=True, timeout=300)


def unpack(archive, into):
    for cmd in (['7zz', 'x', '-y', f'-o{into}', archive], ['7z', 'x', '-y', f'-o{into}', archive],
                ['unrar', 'x', '-o+', archive, into + '/']):
        if shutil.which(cmd[0]):
            r = run(cmd)
            if r.returncode == 0:
                return cmd[0]
    if zipfile.is_zipfile(archive):
        zipfile.ZipFile(archive).extractall(into)
        return 'zip'
    raise RuntimeError('archive could not be opened')


def to_text(path):
    low = path.lower()
    if low.endswith('.pdf'):
        with open(path, 'rb') as f:
            return pdf_text(f.read())
    if low.endswith('.xlsx'):
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        out = []
        for ws in wb.worksheets:
            out.append(f'### {ws.title}')
            for row in ws.iter_rows(values_only=True):
                cells = ['' if v is None else str(v) for v in row]
                if any(c.strip() for c in cells):
                    out.append('\t'.join(cells).rstrip())
        return '\n'.join(out)
    if low.endswith('.xls'):
        import xlrd
        wb = xlrd.open_workbook(path)
        out = []
        for ws in wb.sheets():
            out.append(f'### {ws.name}')
            for i in range(ws.nrows):
                cells = [str(v) for v in ws.row_values(i)]
                if any(c.strip() for c in cells):
                    out.append('\t'.join(cells).rstrip())
        return '\n'.join(out)
    if low.endswith('.docx'):
        with zipfile.ZipFile(path) as z:
            xml = z.read('word/document.xml').decode('utf-8', 'replace')
        xml = re.sub(r'</w:p>', '\n', xml)
        xml = re.sub(r'</w:tc>', '\t', xml)
        return re.sub(r'<[^>]+>', '', xml)
    if low.endswith('.doc') and shutil.which('catdoc'):
        return run(['catdoc', '-d', 'utf-8', path]).stdout.decode('utf-8', 'replace')
    return ''


def decisions(years):
    """Budget-execution decisions for the given budget years (December before, January of)."""
    found = []
    months = sorted({(y - 1, 12) for y in years} | {(y, 1) for y in years})
    for y, m in months:
        try:
            for d in list_month(y, m):
                t = TITLE.search(d['title'].replace('\u00a0', ' '))
                if t and int(t.group(1)) in years and d['no'].endswith('Ն'):
                    d['budget_year'] = int(t.group(1))
                    found.append(d)
        except Exception as e:
            print(f'{y}-{m:02d}: {e}', file=sys.stderr)
    return found


def check(dec):
    h = get(dec['url'])
    links = []
    for href in LINK.findall(h):
        u = href if href.startswith('http') else BASE + href
        if u not in links:
            links.append(u)
    rec = dict(dec, files=[], kept=[], checked=dt.date.today().isoformat())
    work = tempfile.mkdtemp()
    try:
        for u in links:
            name = u.rsplit('/', 1)[1]
            path = os.path.join(work, name)
            with open(path, 'wb') as f:
                f.write(get(u, binary=True))
            items = [path]
            if re.search(r'\.(rar|zip|7z)$', name, re.I):
                into = os.path.join(work, name + '.d')
                os.makedirs(into)
                rec['unpacked_with'] = unpack(path, into)
                items = [os.path.join(dp, fn) for dp, _, fns in os.walk(into) for fn in fns]
            for p in sorted(items):
                rel = os.path.relpath(p, work)
                try:
                    text = to_text(p)
                    err = None
                except Exception as e:
                    text, err = '', str(e)[:200]
                low = text.lower()
                hit = 'դոտացի' in low and any(n in low for n in NAMES)
                rec['files'].append({'name': rel, 'size': os.path.getsize(p), 'chars': len(text),
                                     'dotation': 'դոտացի' in low, 'ours': any(n in low for n in NAMES),
                                     **({'error': err} if err else {})})
                if hit:
                    safe = re.sub(r'[^\w.\-]+', '_', rel)
                    out = f"{OUT}/txt/{dec['id']}-{safe}.txt"
                    with open(out, 'w', encoding='utf-8') as f:
                        f.write(text)
                    rec['kept'].append({'name': rel, 'text': out, 'from': u})
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return rec


def main():
    today = dt.date.today()
    os.makedirs(f'{OUT}/txt', exist_ok=True)
    path = f'{OUT}/index.json'
    try:
        with open(path, encoding='utf-8') as f:
            index = json.load(f)
    except FileNotFoundError:
        index = {'source': BASE + '/gov-decrees/', 'decisions': {}}
    # a budget year whose decision is already here is not looked for again; from November on
    # the next year's decision is awaited
    have = {r['budget_year'] for r in index['decisions'].values() if r.get('kept')}
    years = [int(a) for a in sys.argv[1:]] or \
        [y for y in ([today.year] + ([today.year + 1] if today.month >= 11 else [])) if y not in have]
    if not years:
        print('Nothing to look for.')
    for d in (decisions(years) if years else []):
        old = index['decisions'].get(str(d['id']))
        # opened once; one whose annexes held no dotation table is looked at again for a month,
        # in case the annexes are put up later than the decision
        if old and (old.get('kept') or old['checked'] >= str(dt.date.fromisoformat(d['date']) + dt.timedelta(days=30))):
            continue
        try:
            rec = check(d)
        except Exception as e:
            print(f"{d['no']}: {e}", file=sys.stderr)
            continue
        index['decisions'][str(d['id'])] = rec
        print(f"{d['date']} N {d['no']} ({d['budget_year']}): {len(rec['files'])} files, "
              f"{len(rec['kept'])} kept", flush=True)
        for f in rec['files']:
            print(f"   {f['name']}  {f['size']} B  {f['chars']} chars"
                  f"{'  dotation' if f['dotation'] else ''}{'  ours' if f['ours'] else ''}"
                  f"{'  ERROR ' + f['error'] if f.get('error') else ''}", flush=True)
    index['updated'] = dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
