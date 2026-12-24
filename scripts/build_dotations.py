#!/usr/bin/env python3
"""
Builds data/dotations.json: the yearly financial equalization dotation of the Yeghegnadzor
community (and, before the merger of 11.11.2026, of the Areni and Yeghegis communities).

Sources: cache/dotation/ (scripts/fetch_dotations.py), the annex "Դոտացիա" of the Government's
budget-execution decision; for a year without that decision yet, the budget law's own annex
"ԴՈՏԱՑԻԱ-YYYY" from cache/arlis/ (scripts/fetch_arlis_files.py). Its table, in thousand drams, cumulative by quarter:
    ՀՀ ՎԱՅՈՑ ՁՈՐԻ ՄԱՐԶ
    1   Արենի        132226.21   264452.42   396678.63   528904.84
    ...
        ԸՆԴԱՄԵՆԸ     655533.10  ...
The figures are Excel values with long decimals; they are kept to the tenth of a thousand
(100 drams), as the annex shows them. Nothing is estimated.
Usage: python3 scripts/build_dotations.py
"""
import datetime as dt
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get('DOT_CACHE', ROOT / 'cache' / 'dotation'))
OUT = ROOT / 'data' / 'dotations.json'
OURS = ('Եղեգնաձոր', 'Արենի', 'Եղեգիս')
MARZ = re.compile(r'^\s*ՀՀ\s+ՎԱՅՈՑ\s+ՁՈՐԻ\s+ՄԱՐԶ\s*$')


def amd(v):
    """thousand drams (a float from the spreadsheet) -> drams, to 100 drams"""
    return int(round(float(v) * 10)) * 100


def table(text):
    lines = text.splitlines()
    total = next((ln.split('\t') for ln in lines if '\tԸՆԴԱՄԵՆԸ\t' in ln), None)
    rows, marz = [], None
    for i, ln in enumerate(lines):
        if not MARZ.match(ln):
            continue
        for row in lines[i + 1:]:
            cells = [c.strip() for c in row.split('\t')]
            if len(cells) < 6:
                break
            if cells[1] == 'ԸՆԴԱՄԵՆԸ':
                marz = {'year': amd(cells[-1]), 'count': len(rows)}
                break
            rows.append({'name': cells[1], 'quarters': [amd(c) for c in cells[2:6]]})
        break
    return rows, marz, (amd(total[-1]) if total else None)


ARLIS = Path(os.environ.get('ARLIS_CACHE', ROOT / 'cache' / 'arlis'))
LAWS = {  # the budget laws whose annexes are in cache/arlis/<act>/
    '235388': {'title': '«Հայաստանի Հանրապետության 2027 թվականի պետական բյուջեի մասին» օրենք',
               'no': 'ՀՕ-482-Ն', 'date': '2026-12-10'},   # adopted 10.12.2026, signed 21.12.2026
}


def law_rows(text):
    """Vayots Dzor rows of the law's dotation annex: total, then its parts (thousand drams):
    calculated («բ» part), communities up to 3500 residents and border settlements («ա» part)."""
    lines = text.splitlines()
    out = []
    for i, ln in enumerate(lines):
        if not MARZ.match(ln):
            continue
        for row in lines[i + 1:]:
            c = [x.strip() for x in row.split('\t')]
            if len(c) < 6 or c[1] == 'ԸՆԴԱՄԵՆԸ':
                break
            if c[1] in OURS:
                out.append({'name': c[1], 'amd': amd(c[2]),
                            'parts': {'calculated': amd(c[3]), 'small': amd(c[4]), 'border': amd(c[5])}})
        break
    return out


def law_total(text):
    for ln in text.splitlines():
        c = [x.strip() for x in ln.split('\t')]
        if len(c) > 2 and c[1] == 'ԸՆԴԱՄԵՆԸ':
            return amd(c[2])
    return None


def main():
    index = json.loads((CACHE / 'index.json').read_text(encoding='utf-8'))
    years = {}
    for rec in sorted(index['decisions'].values(), key=lambda r: r['date']):
        for k in rec.get('kept', []):
            path = CACHE / 'txt' / Path(k['text']).name
            rows, marz, national = table(path.read_text(encoding='utf-8'))
            ours = [r for r in rows if r['name'] in OURS]
            if not ours:
                continue
            y = rec['budget_year']
            years[str(y)] = {
                'decision': {'no': rec['no'], 'date': rec['date'], 'url': rec['url'], 'annex': k['name'].split('/')[-1],
                             'archive': k['from']},
                'communities': [{'name': r['name'], 'amd': r['quarters'][-1], 'quarters': r['quarters']} for r in ours],
                'marz': marz, 'national': national}
    # The budget law itself (arlis.am, scripts/fetch_arlis_files.py) has each community's yearly
    # amount in its annex "ԴՈՏԱՑԻԱ-YYYY" (Հավելված N 2), before the Government's decision splits it
    # by quarter. It is used for a year that has no decision yet.
    for law in sorted(ARLIS.glob('*/index.json')):
        idx = json.loads(law.read_text(encoding='utf-8'))
        for f in idx['files']:
            path = law.parent / Path(f['text']).name
            if not f.get('dotation') or not path.exists():
                continue
            text = path.read_text(encoding='utf-8')
            m = re.search(r'ԴՈՏԱՑԻԱ-(\d{4})', text)
            if not m or m.group(1) in years:
                continue
            ours = law_rows(text)
            if ours:
                y = m.group(1)
                meta = LAWS.get(idx['act'], {})
                years[y] = {'decision': {'kind': 'law', 'no': meta.get('no', ''), 'date': meta.get('date', ''),
                                         'title': meta.get('title', ''), 'url': idx['page'], 'annex': f['label'],
                                         'file': f['url']},
                            'communities': ours, 'marz': None, 'national': law_total(text)}
    yerevan = dt.timezone(dt.timedelta(hours=4))
    when = dt.datetime.fromisoformat(index['updated']) if index.get('updated') else dt.datetime.now(dt.timezone.utc)
    out = {'checked': when.astimezone(yerevan).isoformat(timespec='minutes'),
           'source': 'https://www.e-gov.am/gov-decrees/', 'years': years}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    for y, v in sorted(years.items()):
        print(y, v['decision']['no'], ', '.join(f"{c['name']} {c['amd']:,}" for c in v['communities']),
              '| marz', v['marz'], '| national', v['national'])


if __name__ == '__main__':
    main()
