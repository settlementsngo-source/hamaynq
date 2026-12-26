#!/usr/bin/env python3
"""
Builds data/subventions.json: the Yeghegnadzor community's subvention projects.

Sources
  * cache/egov/: the Government's decisions collected by scripts/fetch_subventions.py.
    In the first annex of a co-financing decision every marz governor's office has a line,
    and under it one row per project:
        ՀՀ Վայոց ձորի մարզպետի աշխատակազմ          96,349.1   96,349.1
        այդ թվում` ըստ ուղղությունների
        Եղեգնաձոր համայնքի Եղեգնաձոր, Մալիշկա, Գետափ, Գլաձոր և Վերնաշեն
                                                    42,191.9   42,191.9
        բնակավայրերի ոռոգման ցանցի վերակառուցում
    The last figure of the row is the year's change, in thousand drams (a decrease is in
    brackets). Rows of other communities of the marz are left out.
  * data/site.json: the council's decisions on subvention applications, and procurement
    notices that name the same settlement and the same kind of work.

Figures are copied from the annex, never estimated or rounded.
Usage: python3 scripts/build_subventions.py
"""
import datetime as dt
import hashlib
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get('EGOV_CACHE', ROOT / 'cache' / 'egov'))
SITE = ROOT / 'data' / 'site.json'
OUT = ROOT / 'data' / 'subventions.json'

OUR_COMMUNITIES = ('Եղեգնաձոր', 'Արենի', 'Եղեգիս')   # today's community and the two merged into it
MARZ_LINE = re.compile(r'ՀՀ\s+Վայոց\s+ձորի\s+մարզպետի\s+աշխատակազմ')
OTHER_HEAD = re.compile(r'(ՀՀ\s+\S+(?:\s+\S+)?\s+մարզպետի\s+աշխատակազմ|Երևանի\s+քաղաքապետարան|'
                        r'ՎԱՐՉԱՊԵՏԻ\s+ԱՇԽԱՏԱԿԱԶՄԻ|^\s*ՀԱՅԱՍՏԱՆԻ\s+ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ\s*$|'
                        r'^\s*\d{4,5}\s{2,}|ՀՀ\s+կառավարություն\s{2,})')
NUM = r'\(?-?\d{1,3}(?:,\d{3})*\.\d+\)?'
TAIL = re.compile(rf'\s{{2,}}((?:{NUM}|-)(?:\s+(?:{NUM}|-))*)\s*$')
COMMUNITY_START = re.compile(r'^(?:ՀՀ\s+)?([Ա-Ֆ][ա-ֆև-]+(?:\s[Ա-Ֆ][ա-ֆև-]+)?)\s+համայնք(?:ի|ում)\b')
SKIP = re.compile(r'^(այդ թվում|Ծրագրային|ծրագիրը|միջոցառ|կարգադրիչ|մարմինների|Ցուցանիշ|\(ավելաց|իսկ նվազ|'
                  r'եռամսյակ|կիսամյակ|ինն ամիս|տարի$|\(հազ\. դրամ\)|Հավելված|ՀՀ կառավարության \d{4}|'
                  r'[ա-ֆ]+ի\s+\d+-ի\s+N|Բյուջետային հատկացումների)')
KINDS = [  # a word of the project's title -> the same work in a procurement notice
    ('ոռոգ', 'ոռոգ'), ('խմելու', 'խմելու'), ('ջրագ', 'ջրագ'), ('ջրամատակար', 'ջրամատակար'),
    ('կոյուղ', 'կոյուղ'), ('ասֆալտ', 'ասֆալտ'), ('փողոց', 'փողոց'), ('ճանապարհ', 'ճանապարհ'),
    ('մանկապարտեզ', 'մանկապարտեզ'), ('գերեզման', 'գերեզման'), ('լուսավոր', 'լուսավոր'),
    ('մշակույթի', 'մշակույթի'), ('դպրոց', 'դպրոց'), ('խաղահրապարակ', 'խաղահրապարակ'),
    ('այգ', 'այգ'), ('հրապարակ', 'հրապարակ'), ('ամբուլատոր', 'ամբուլատոր'), ('աղբ', 'աղբ'),
]


def amount(tok):
    neg = tok.startswith('(') or tok.startswith('-')
    v = float(tok.strip('()-').replace(',', ''))
    return -round(v * 1000) if neg else round(v * 1000)


def rows_of_marz(text):
    """Yield (description, amounts) for every project row under the Vayots Dzor line."""
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        if not MARZ_LINE.search(lines[i]):
            i += 1
            continue
        i += 1
        cur = None
        while i < len(lines):
            ln = lines[i]
            s = ln.strip()
            if OTHER_HEAD.search(ln) and not MARZ_LINE.search(ln):
                break
            if MARZ_LINE.search(ln):       # the same office again (another program): a new block
                break
            i += 1
            if not s or s.isdigit() or SKIP.search(s):
                continue
            m = TAIL.search(ln)
            desc = (ln[:m.start()] if m else ln).strip()
            nums = m.group(1).split() if m else []
            if desc and COMMUNITY_START.match(desc):
                if cur:
                    yield cur
                cur = {'parts': [desc], 'nums': nums, 'at': 0}
            elif cur is not None:
                if nums and cur['nums']:
                    # a second line of figures: another row began without "X համայնքի" (it starts
                    # with a capital letter after this row's figures); split there
                    after = cur['parts'][cur['at'] + 1:]
                    k = next((j for j, t in enumerate(after) if t[:1].isupper()), None)
                    if k is not None:
                        head = cur['parts'][:cur['at'] + 1 + k]
                        tail = after[k:]
                        yield {'parts': head, 'nums': cur['nums']}
                        cur = {'parts': tail + ([desc] if desc else []), 'nums': nums, 'at': len(tail)}
                        continue
                    cur.setdefault('extra', []).append(nums)
                if desc:
                    cur['parts'].append(desc)
                if nums and not cur['nums']:
                    cur['nums'] = nums
                    cur['at'] = len(cur['parts']) - 1
        if cur:
            yield cur


PB_HEAD = re.compile(r'Սուբվենցիաներ՝\s+մասնակցային\s+բյուջետավորմամբ')
PB_ROW = re.compile(r'^ՀՀ\s+(\S+(?:\s\S+)?)\s+մարզի\s+')


def rows_participatory(text):
    """Rows of the participatory budgeting subventions (program 12027), executed by the ministry:
        ՀՀ Վայոց ձորի մարզի Արենի համայնքի Արփի բնակավայրում խաղահրապարակ-
                                                                          447.6
        զբոսայգու կառուցում
    Yields only the Vayots Dzor rows; the marz is in each row's first words."""
    if not PB_HEAD.search(text):
        return
    cur = None
    for ln in text.splitlines():
        s = ln.strip()
        if re.match(r'^ՀԱՅԱՍՏԱՆԻ\s+ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ\s*$', s) or 'ՎԱՐՉԱՊԵՏԻ ԱՇԽԱՏԱԿԱԶՄԻ' in s:
            break
        if not s or s.isdigit() or SKIP.search(s):
            continue
        m = TAIL.search(ln)
        desc = (ln[:m.start()] if m else ln).strip()
        nums = m.group(1).split() if m else []
        r = PB_ROW.match(desc)
        if r:
            if cur and cur['marz'] == 'Վայոց ձորի':
                yield cur
            cur = {'parts': [PB_ROW.sub('', desc, count=1)], 'nums': nums, 'marz': r.group(1), 'at': 0}
        elif cur is not None:
            if desc and not re.match(r'^(ՀՀ\s|\d{4,5}\s)', desc):
                cur['parts'].append(desc)
            if nums and not cur['nums']:
                cur['nums'] = nums
    if cur and cur['marz'] == 'Վայոց ձորի':
        yield cur


def tidy(t):
    t = re.sub(r'\s+', ' ', t).strip()
    t = re.sub(r'(?<=\S)\s+ՀՀ\s+Վայոց\s+ձորի\s+մարզի\s+', ' ', t)
    return re.sub(r'\s+([,.:;])', r'\1', t)


COMMUNITY_ANY = re.compile(r'(?:ՀՀ\s+Վայոց\s+ձորի\s+մարզի\s+)?[Ա-Ֆ][ա-ֆև-]+\s+համայնք(?:ի|ում)\b')


def settlements_in(desc, names):
    body = COMMUNITY_ANY.sub(' ', desc)       # "Եղեգիս համայնքի" names the community, not the village
    found = []
    for n in names:
        if re.search(rf'(?<![Ա-Ֆա-ֆ]){re.escape(n)}(?![ա-ֆ])', body):
            found.append(n)
    return found


LIST_START = re.compile(r'^(?:ք\.\s*)?[Ա-Ֆ][^\s,]*(?:\s*,\s*[Ա-Ֆ][^\s,]*)*(?:\s+և\s+[Ա-Ֆ][^\s,]*)?\s+'
                        r'(?:բնակավայր(?:եր)?(?:ի|ում|երում)|քաղաքի|քաղաքում)\s+')


def short_title(desc, names=()):
    """The work itself: the community and the leading list of settlements are shown apart.
    A title that names more settlements further on (several works in one row) is kept whole."""
    t = COMMUNITY_START.sub('', desc, count=1).strip()
    if t.startswith('«') and t.endswith('»') and t.count('«') == 1:
        t = t[1:-1].strip()
    rest = LIST_START.sub('', t, count=1)
    if not any(re.search(rf'(?<![Ա-Ֆա-ֆ]){re.escape(n)}(?![ա-ֆ])', rest) for n in names):
        t = rest
    t = re.sub(r'\s*/[^/]*/\s*$', '', t).strip(' ,')
    t = re.sub(r'ման$', 'ում', t)              # "կառուցման" (a council title) -> "կառուցում"
    return t[:1].upper() + t[1:] if t else desc


def pid(desc):
    key = re.sub(r'[^Ա-Ֆա-ֆ0-9]', '', desc.lower())
    return hashlib.sha1(key.encode()).hexdigest()[:10]


def from_decisions(names):
    try:
        index = json.loads((CACHE / 'index.json').read_text(encoding='utf-8'))
    except FileNotFoundError:
        return {}, None
    projects = {}
    for rec in sorted(index.get('decisions', {}).values(), key=lambda r: r['date']):
        if not rec.get('place'):
            continue
        seen_here = set()
        for f in rec.get('files', []):
            path = ROOT / f['text'] if not Path(f['text']).is_absolute() else Path(f['text'])
            if not path.exists():
                path = CACHE / 'txt' / Path(f['text']).name
            try:
                text = path.read_text(encoding='utf-8')
            except FileNotFoundError:
                continue
            rows = [(r, 'subvention') for r in rows_of_marz(text)] + \
                   [(r, 'participatory') for r in rows_participatory(text)]
            for row, program in rows:
                desc = tidy(' '.join(row['parts']))
                cm = COMMUNITY_START.match(desc)
                comm = cm.group(1) if cm else ''
                where = settlements_in(desc, names)
                if comm not in OUR_COMMUNITIES and not where:
                    continue
                if not row['nums']:
                    print(f"  no amount: {rec['no']}: {desc[:90]}", file=sys.stderr)
                    continue
                k = pid(desc)
                if (k, rec['no']) in seen_here:   # the same row repeated in another annex
                    continue
                seen_here.add((k, rec['no']))
                p = projects.setdefault(k, {
                    'id': k, 'title': desc, 'short': short_title(desc, names), 'settlements': where,
                    'all': not where, 'community': comm, 'program': program, 'year': int(rec['date'][:4]),
                    'council': None, 'gov': [], 'proc': []})
                last = row['nums'][-1]
                p['year'] = max(p['year'], int(rec['date'][:4]))
                p['gov'].append({'no': rec['no'], 'date': rec['date'], 'url': rec['url'],
                                 'pdf': f['url'], 'amd': None if last == '-' else amount(last)})
                if row.get('extra'):
                    print(f"  check: {rec['no']}: {desc[:90]} has more than one line of figures", file=sys.stderr)
    return projects, index.get('updated')


def council_projects(site, names, projects):
    """The council's decisions on subvention applications (collected since 11.11.2026)."""
    for d in site.get('decisions', []):
        t = d['title']
        if 'սուբվենց' not in t.lower():
            continue
        where = d.get('settlements') or settlements_in(t, names)
        y = re.search(r'(20\d\d)\s*թվական', t)
        kind = [k for k, _ in KINDS if k in t.lower()]
        match = None
        for p in projects.values():
            if set(where) & set(p['settlements']) and any(k in p['title'].lower() for k in kind) \
                    and (not y or int(y.group(1)) == p['year']):
                match = p
                break
        c = {'no': d['no'], 'date': d['date'], 'url': d['url']}
        if match:
            match['council'] = c
            continue
        m = re.search(r'(.+?)\s+(?:նպատակով|համար)\s+.*սուբվենց', t)
        what = m.group(1) if m else t
        what = re.sub(r'^.*?բնակավայր(?:եր)?ի\s+', '', what)
        what = re.sub(r'ման$', 'ում', what.strip())
        short = what[:1].upper() + what[1:]
        k = pid(t)
        projects[k] = {'id': k, 'title': t, 'short': short, 'settlements': where, 'all': not where,
                       'community': 'Եղեգնաձոր', 'program': 'subvention', 'year': int(y.group(1)) if y else int(d['date'][:4]),
                       'council': c, 'gov': [], 'proc': []}


def procurement(site, projects):
    """Notices that name a settlement of the project and the same kind of work, after the decision."""
    for p in projects.values():
        kinds = [w for k, w in KINDS if k in p['title'].lower()]
        if not kinds or p['all']:
            continue
        since = min([g['date'] for g in p['gov']] or [p['council']['date'] if p['council'] else '9999'])
        for x in site.get('procurement', []):
            t = x['title'].lower()
            if x['date'] < since or not set(x.get('settlements') or []) & set(p['settlements']):
                continue
            if not any(w in t for w in kinds):
                continue
            # the works themselves (or their supervision), not supplies for the same building
            if not re.search(r'աշխատանք|կառուց|նորոգ|բարեկարգ|ասֆալտ|հսկողութ|նախագծ', t) or \
                    re.search(r'սննդ|վառելիք|գրենական|կահույք|տնտեսական ապրանք', t):
                continue
            what = re.sub(r'\s+', ' ', x['title']).strip()
            p['proc'].append({'date': x['date'], 'url': x['url'], 'section_short': x.get('section_short'),
                              'what': what[:160] + ('…' if len(what) > 160 else '')})
        p['proc'].sort(key=lambda x: x['date'], reverse=True)


def main():
    site = json.loads(SITE.read_text(encoding='utf-8'))
    names = sorted((s['name'] for s in site['settlements']), key=len, reverse=True)
    projects, checked = from_decisions(names)
    council_projects(site, names, projects)
    procurement(site, projects)
    order = [s['name'] for s in site['settlements']]
    for p in projects.values():
        p['settlements'].sort(key=lambda n: order.index(n) if n in order else 99)
        p['years'] = sorted({int(g['date'][:4]) for g in p['gov']} | ({p['year']} if not p['gov'] else set()))
    # misspellings in the Government's annexes: the community field is corrected, the text stays as written
    for p in projects.values():
        if 'Եղեգեաձոր' in p.get('title', ''):
            p['typo_note'] = '«Եղեգեաձոր» գրությունը կառավարության որոշման բնօրինակից է։'
        if p.get('community') == 'Եղեգեաձոր':
            p['community'] = 'Եղեգնաձոր'
    yerevan = dt.timezone(dt.timedelta(hours=4))   # the site shows Yerevan time
    when = dt.datetime.fromisoformat(checked) if checked else dt.datetime.now(dt.timezone.utc)
    out = {'checked': when.astimezone(yerevan).isoformat(timespec='minutes'),
           'source': 'https://www.e-gov.am/gov-decrees/',
           'projects': sorted(projects.values(), key=lambda p: (-p['year'], p['short']))}
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"{len(out['projects'])} projects: " + '; '.join(
        f"{p['year']} {p['short'][:50]} ({', '.join(p['settlements']) or 'ամբողջ համայնքը'})"
        f" {sum(g['amd'] or 0 for g in p['gov'])}" for p in out['projects']))


if __name__ == '__main__':
    main()
