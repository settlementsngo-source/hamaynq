#!/usr/bin/env python3
"""
Collects the Government's decisions on e-gov.am that co-finance community subvention
projects, and keeps the text of the parts that concern Vayots Dzor (the Yeghegnadzor
community and its settlements).

How e-gov.am is laid out
  * /gov-decrees/calendar/YYYY/MM/[page/N/] lists the month's decisions:
        <p>27 Օգոստոսի 2026, 1274 - Ա<br> <a href="/gov-decrees/item/47124/">TITLE</a></p>
  * /gov-decrees/item/ID/ links the signed PDFs: NO.pdf (the decision) and NO.K.pdf (annexes).
  * The projects and the state's share (thousand drams) are in the annexes' tables.

What it does
  1. Lists the decisions of the given months.
  2. Opens those whose title is about the budget, subventions or co-financing.
  3. Reads the decision PDF; if it mentions subventions, reads the annexes too.
  4. Keeps the text (pdftotext -layout) of the decision and of every annex that names
     Vayots Dzor, the Yeghegnadzor community or one of its settlements; and the PDF of
     those annexes, so that every figure can be checked against the original.

Only public pages, a few requests at a time; the newest decisions are opened first. Each decision is read once: index.json
remembers what was checked, so a daily run opens only the new ones.

Usage: python3 scripts/fetch_subventions.py [FIRST_MONTH [LAST_MONTH]]   (YYYY-MM)
       default: from January 2025 (EGOV_FROM) to this month.
Needs: pdftotext (poppler-utils).
"""
import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

BASE = 'https://www.e-gov.am'
UA = 'Mozilla/5.0 (compatible; hamaynq.am data bot; +https://hamaynq.am)'
OUT = os.environ.get('EGOV_CACHE', 'cache/egov')
SITE_JSON = os.environ.get('SITE_JSON', 'data/site.json')
BUDGET_MIN = float(os.environ.get('EGOV_MINUTES', '70'))   # stop opening new decisions after this
WORKERS = 6
CHECK_VERSION = 2   # records checked by an older rule are opened again
KEEP_PDF = os.environ.get('EGOV_KEEP_PDF', '1') != '0'
MAX_FILE = 30 * 1024 * 1024

MONTHS = {m: i for i, m in enumerate(
    ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի',
     'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'], 1)}
ITEM = re.compile(
    r'<p[^>]*>\s*(\d{1,2})\s+([^\s,]+)\s+(\d{4}),\s*(\d+)\s*-\s*([^\s<]+)\s*<br\s*/?>\s*'
    r'<a[^>]+href="[^"]*/gov-decrees/item/(\d+)/?"[^>]*>(.*?)</a>', re.S)
PDF = re.compile(r'href="([^"]*/u_files/file/decrees/[^"]+?\.pdf)"', re.I)
TITLE_KEYS = ('ԲՅՈՒՋԵ', 'ՍՈՒԲՎԵՆՑ', 'ՀԱՄԱՖԻՆԱՆՍ', 'ԵՆԹԱԿԱՌՈՒՑՎԱԾՔ')

lock = threading.Lock()
started = time.time()


def get(url, binary=False, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read(MAX_FILE + 1)
            if len(data) > MAX_FILE:
                raise ValueError('file too large')
            return data if binary else data.decode('utf-8', 'replace')
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(4 * (i + 1))


def clean(s):
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s))
    return re.sub(r'\s+', ' ', s).strip()


def pdf_text(data):
    with tempfile.NamedTemporaryFile(suffix='.pdf') as f:
        f.write(data)
        f.flush()
        r = subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', f.name, '-'],
                           capture_output=True, timeout=180)
    return r.stdout.decode('utf-8', 'replace')


def place_words():
    """Words that tie an annex to our place: the marz, the community, its 32 settlements."""
    words = ['վայոց ձոր', 'եղեգնաձոր']
    try:
        with open(SITE_JSON, encoding='utf-8') as f:
            words += [s['name'].lower() for s in json.load(f)['settlements']]
    except Exception as e:
        print('settlements not read:', e, file=sys.stderr)
    return sorted(set(words))


def months(first, last):
    y, m = map(int, first.split('-'))
    ly, lm = map(int, last.split('-'))
    while (y, m) <= (ly, lm):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def list_month(y, m):
    out, page, last = [], 1, 1
    while page <= last:
        url = f'{BASE}/gov-decrees/calendar/{y}/{m:02d}/' + (f'page/{page}/' if page > 1 else '')
        h = get(url)
        nums = [int(n) for n in re.findall(rf'/gov-decrees/calendar/{y}/{m:02d}/page/(\d+)/', h)]
        last = max([last] + nums)
        found = 0
        for d, mon, yy, no, kind, item, title in ITEM.findall(h):
            mm = MONTHS.get(mon.lower())
            date = f'{yy}-{mm:02d}-{int(d):02d}' if mm else ''
            out.append({'id': int(item), 'no': f'{no}-{kind}', 'date': date,
                        'title': clean(title), 'url': f'{BASE}/gov-decrees/item/{item}/'})
            found += 1
        if not found:
            break
        page += 1
        time.sleep(0.4)
    return out


def _safe_list(y, m):
    try:
        return list_month(y, m)
    except Exception as e:
        print(f'{y}-{m:02d}: list failed: {e}', file=sys.stderr)
        return None


def wanted(title):
    t = title.replace(' ', '').upper()
    return any(k in t for k in TITLE_KEYS)


def check(dec, words):
    """Open one decision; return its record (files kept, whether it is about subventions)."""
    h = get(dec['url'])
    links = []
    for href in PDF.findall(h):
        u = href if href.startswith('http') else BASE + href
        if u not in links:
            links.append(u)
    rec = dict(dec, files=[], subvention=False, place=False, v=CHECK_VERSION, checked=dt.date.today().isoformat())
    if not links:
        rec['note'] = 'no PDF'
        return rec
    main = [u for u in links if re.search(r'/\d+\.pdf$', u)] or links[:1]
    annexes = [u for u in links if u not in main]
    text = pdf_text(get(main[0], binary=True))
    low = text.lower()
    strong = [w for w in words if w != 'վայոց ձոր']
    # The projects' table is in the first annex (the change to the budget law's subvention table);
    # the decision itself does not always use the word, so the first annex is always read.
    keep = [(main[0], text, None)]
    first_low = ''
    if annexes:
        data = get(annexes[0], binary=True)
        t = pdf_text(data)
        first_low = t.lower()
        if any(w in first_low for w in words):
            keep.append((annexes[0], t, data))
    rec['subvention'] = 'սուբվենց' in low or 'սուբվենց' in first_low
    if not rec['subvention']:
        return rec
    # the later annexes repeat the same rows for the Government's own decision; they are read
    # only when the first did not name the community or a settlement (at most 8)
    if not any(w in first_low for w in strong):
        for u in annexes[1:9]:
            try:
                data = get(u, binary=True)
            except Exception as e:
                rec.setdefault('errors', []).append(f'{u}: {e}')
                continue
            t = pdf_text(data)
            lt = t.lower()
            if any(w in lt for w in words):
                keep.append((u, t, data))
                if any(w in lt for w in strong):
                    break
    key = f"{dec['id']}"
    rec['place'] = len(keep) > 1 or any(w in low for w in words)
    if not rec['place']:
        return rec
    for u, t, data in keep:
        name = u.rsplit('/', 1)[1][:-4]
        txt = f'{OUT}/txt/{key}-{name}.txt'
        with open(txt, 'w', encoding='utf-8') as f:
            f.write(t)
        entry = {'url': u, 'text': txt}
        if data is not None and KEEP_PDF:
            pdf = f'{OUT}/pdf/{key}-{name}.pdf'
            with open(pdf, 'wb') as f:
                f.write(data)
            entry['pdf'] = pdf
        rec['files'].append(entry)
    return rec


def main():
    today = dt.date.today()
    prev = (today.replace(day=1) - dt.timedelta(days=1))
    # from 2025 on; months already listed are not listed again (index.json), so a daily run
    # lists only last month and this month and opens what is still waiting
    first = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('EGOV_FROM', '2025-01')
    last = sys.argv[2] if len(sys.argv) > 2 else f'{today.year}-{today.month:02d}'
    os.makedirs(f'{OUT}/txt', exist_ok=True)
    os.makedirs(f'{OUT}/pdf', exist_ok=True)
    idx_path = f'{OUT}/index.json'
    try:
        with open(idx_path, encoding='utf-8') as f:
            index = json.load(f)
    except FileNotFoundError:
        index = {'source': BASE + '/gov-decrees/', 'decisions': {}}
    seen = index['decisions']
    words = place_words()

    # A month older than last month is listed once: its wanted decisions are kept in the index
    # ("listed"), so that a later run only opens what is left instead of listing it again.
    done_months = set(index.setdefault('months_done', []))
    queue = index.setdefault('listed', {})
    recent = f'{prev.year}-{prev.month:02d}'
    listed = 0
    to_list = [(y, m) for y, m in months(first, last) if f'{y}-{m:02d}' not in done_months]
    with cf.ThreadPoolExecutor(4) as pool:
        lists = dict(zip(to_list, pool.map(lambda ym: _safe_list(*ym), to_list)))
    for (y, m), decs in lists.items():
        ym = f'{y}-{m:02d}'
        if decs is None:
            continue
        listed += len(decs)
        for d in decs:
            if wanted(d['title']):
                queue[str(d['id'])] = d
        if ym < recent:
            done_months.add(ym)
        print(f'{ym}: {len(decs)} decisions', flush=True)
    index['months_done'] = sorted(done_months)
    todo = sorted((d for k, d in queue.items() if (seen.get(k) or {}).get('v') != CHECK_VERSION and first <= d['date'][:7] <= last),
                  key=lambda d: d['date'], reverse=True)
    print(f'{listed} listed now, {len(todo)} to open', flush=True)

    done = 0

    def save():
        with open(idx_path, 'w', encoding='utf-8') as f:
            json.dump(index, f, ensure_ascii=False, indent=1, sort_keys=True)

    with cf.ThreadPoolExecutor(WORKERS) as pool:
        futs = {}
        for d in todo:
            futs[pool.submit(lambda d=d: None if (time.time() - started) / 60 > BUDGET_MIN
                             else check(d, words))] = d
        for fu in cf.as_completed(futs):
            d = futs[fu]
            try:
                rec = fu.result()
            except Exception as e:
                print(f"{d['no']}: {e}", file=sys.stderr)
                continue
            if rec is None:
                continue
            with lock:
                seen[str(d['id'])] = rec
                done += 1
                if rec['place']:
                    print(f"  ✓ {rec['date']} {rec['no']}: {len(rec['files'])} file(s)", flush=True)
                if done % 25 == 0:
                    save()
    index['updated'] = dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
    save()
    hits = [r for r in seen.values() if r.get('place')]
    left = len(todo) - done
    summary = (f'Opened {done} decisions, {left} left for the next run; '
               f'{len(hits)} decisions in all name Vayots Dzor or its settlements.')
    print(summary)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as f:
            f.write(summary + '\n\n' + '\n'.join(
                f"- {r['date']} N {r['no']}: {r['title'][:140]}" for r in
                sorted(hits, key=lambda r: r['date'])) + '\n')


if __name__ == '__main__':
    main()
