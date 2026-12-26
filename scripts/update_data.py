#!/usr/bin/env python3
"""Daily update of the site's data from yeghegnadzor.am, gnumner.minfin.am and e-auctions.am.

Reads data/site.json, adds council decisions and sessions published since the
merged council's first session (11.11.2026), links each decision to the
settlements named in its title, adds the community head's decisions (with the
settlement read from each decision's text) and the residents' problem reports
registered on yeghegnadzor.am, and writes data/site.json and data/site.js.

Run locally:  python3 scripts/update_data.py
In GitHub Actions: see .github/workflows/update.yml

yeghegnadzor.am refuses requests from GitHub's servers (403). Its pages are
therefore collected once a day in a browser in Armenia (tools/collect.js) and
committed as cache/yeghegnadzor.json; with PAGE_CACHE set to that file, pages
of yeghegnadzor.am are read from it instead of the network.
Only the Python standard library is used.
"""
import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "site.json"
JS = ROOT / "data" / "site.js"
BASE = "https://www.yeghegnadzor.am/Pages/DocFlow/Default.aspx"
START = date(2026, 11, 11)          # first session of the merged council
MAX_PAGES = 6                       # 10 rows a page; enough for a month of work

ROW = re.compile(
    r'<tr class="dfGrid[^"]*">\s*<td[^>]*><a[^>]*href="\?a=v&(?:amp;)?g=([0-9a-f-]{36})"[^>]*>([^<]+)</a>\s*</td>'
    r'<td[^>]*>(\d{2}/\d{2}/\d{4})</td><td><a[^>]*>([^<]+)</a>', re.S)
SESSION_ROW = re.compile(
    r'<tr class="dfGrid[^"]*">\s*<td[^>]*>(\d+)</td>\s*<td[^>]*>(\d{2}/\d{2}/\d{4})</td>(.*?)</tr>', re.S)


class CacheMiss(Exception):
    """A yeghegnadzor.am page that the browser collection did not include."""


CACHE_MAX_AGE_DAYS = 3
_cache = None
_cache_when = None                      # when the browser collection was made (yeghegnadzor.am pages)
YEREVAN = timezone(timedelta(hours=4))  # Armenia keeps UTC+4 all year


def stamp(when=None):
    """Date and time in Yerevan, to the minute: 2026-12-22T08:31+04:00."""
    return (when or datetime.now(timezone.utc)).astimezone(YEREVAN).isoformat(timespec="minutes")


def yeg_stamp():
    """When the yeghegnadzor.am pages were read: the collection's time, or now when they were fetched directly."""
    return stamp(_cache_when) if load_cache() is not None and _cache_when else stamp()


def page_key(url):
    """The same page whatever the scheme, 'www.' or '&amp;'."""
    u = html.unescape(url).strip()
    u = re.sub(r"^https?://", "", u)
    return re.sub(r"^www\.", "", u)


def load_cache():
    """{page key: html} from PAGE_CACHE, or None when it is not set, missing or too old."""
    global _cache, _cache_when
    if _cache is not None:
        return _cache or None
    _cache = {}
    path = os.environ.get("PAGE_CACHE")
    if not path or not Path(path).exists():
        return None
    try:
        bundle = json.loads(Path(path).read_text(encoding="utf-8"))
        when = datetime.fromisoformat(bundle["collected"].replace("Z", "+00:00"))
        age = (datetime.now(when.tzinfo) - when).days
        if age > CACHE_MAX_AGE_DAYS:
            print(f"page cache is {age} days old; not used", file=sys.stderr)
            return None
        _cache = {page_key(k): v for k, v in bundle["pages"].items()}
        _cache_when = when
        print(f"page cache: {len(_cache)} pages collected {bundle['collected']}", file=sys.stderr)
    except Exception as e:
        print(f"page cache unreadable: {e}", file=sys.stderr)
    return _cache or None


def fetch(url):
    if "yeghegnadzor.am" in url:
        cache = load_cache()
        if cache is not None:
            key = page_key(url)
            if key in cache:
                return cache[key]
            raise CacheMiss(url)
    req = urllib.request.Request(url, headers={"User-Agent": "bnakavayreri-monitor/1.0 (+https://hamaynq.am)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")


def fetch_list_page(url, page):
    """A page of a list. A later page missing from the browser collection ends the list."""
    try:
        return fetch(url)
    except CacheMiss:
        if page == 1:
            raise
        return ""


def parse_date(s):
    return datetime.strptime(s, "%d/%m/%Y").date()


# Settlement detection in a decision title.
# A former community's name ("ԱՐԵՆԻ ՀԱՄԱՅՆՔԻ", "ԵՂԵԳԻՍԻ ՀԱՄԱՅՆՔԱՊԵՏԱՐԱՆԻ") is not a settlement,
# and "ԵՂԵԳՆԱՁՈՐ" counts only when the title says "ԵՂԵԳՆԱՁՈՐ ԲՆԱԿԱՎԱՅՐ...",
# because the community's own name is in almost every title.
NOT_AFTER = re.compile(r"^\S*\s+(ՀԱՄԱՅՆՔ|ՄԻԱՎՈՐՎԱԾ)")


def settlements_in(title, names):
    t = " " + html.unescape(title).upper() + " "
    found = []
    for name in names:
        key = name.upper()
        for m in re.finditer(re.escape(key), t):
            before = t[m.start() - 1]
            if before.isalpha():           # part of another word
                continue
            rest = t[m.start():]
            if NOT_AFTER.match(rest):
                continue
            if key == "ԵՂԵԳՆԱՁՈՐ" and not re.match(r"^ԵՂԵԳՆԱՁՈՐ\s+ԲՆԱԿԱՎԱՅՐ", rest):
                continue
            found.append(name)
            break
    return found


TOPICS = [
    ("Կոնկրետ բնակավայրի համար", None),  # set when a settlement is found
    ("Կազմակերպական", r"ՕՐԱԿԱՐԳ|ԿԱՆՈՆԱԿԱՐԳ|ԵՐԴՄԱՆ|ԸՆՏՐՈՒԹՅԱՆ ԱՆՑԿԱՑՄԱՆ|ՆԻՍՏԻ ԳՈՒՄԱՐՄԱՆ"),
    ("Կառուցվածք, նշանակումներ", r"ՆՇԱՆԱԿԵԼՈՒ|ԱՇԽԱՏԱԿԱԶՄ|ՎԱՐՁԱՏՐՈՒԹՅԱՆ|ՆՍՏԱՎԱՅՐ|ՀԱՍՏԻՔԱՑՈՒՑԱԿ"),
    ("Իրավական, բյուջե, գույք", r"ԲՅՈՒՋԵ|ԴԱՏԱԽԱԶ|ԿԱՍԵՑՆԵԼՈՒ|ՍԵՓԱԿԱՆՈՒԹՅՈՒՆ|ՎԱՐՁԱԿԱԼՈՒԹՅԱՆ|ՕՏԱՐ|ԳՈՒՅՔ"),
]


def topic_of(title, has_settlement):
    if has_settlement:
        return TOPICS[0][0]
    t = title.upper()
    for name, pattern in TOPICS[1:]:
        if re.search(pattern, t):
            return name
    return "Այլ"


def sentence_case(title, names, people=True):
    """Official titles are in capitals; show them in sentence case, keeping names capitalised."""
    t = html.unescape(title).strip()
    t = re.sub(r"^ՀԱՅԱՍՏԱՆԻ ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ ՎԱՅՈՑ ՁՈՐԻ ՄԱՐԶԻ ", "", t)
    s = t.lower()
    s = s[:1].upper() + s[1:]
    for name in names + ["Եղեգնաձոր", "Արենի", "Եղեգիս", "Հայաստանի Հանրապետության", "Վայոց ձորի"]:
        s = re.sub(re.escape(name.lower()), name, s)
    # Armenian: capital "ԵՎ" is the ligature "և" (except at the start of a word, as in "Եվրոպա")
    s = re.sub(r"(?<=\w)եվ|(?<!\w)եվ(?!\w)", "և", s)
    # words inside «» are names: capitalise each word except the conjunction "և"
    s = re.sub(r"«[^»]+»", lambda m: re.sub(r"(?<!\w)(\w)", lambda w: w.group(1).upper(), m.group(0)).replace(" ԵՒ ", " և "), s)
    # personal names: a surname in -յան and the given name before it
    if people:
        s = re.sub(r"(?<!\w)(\w+) (\w+(?<!ութ)յան(?:ին|ի|ը|ց)?)(?!\w)", lambda m: m.group(1).capitalize() + " " + m.group(2).capitalize(), s)
    s = re.sub(r"(?<!\w)երևանյան խճուղ", "Երևանյան խճուղ", s)
    # document numbers and abbreviations
    s = re.sub(r"(?<!\w)n (\d+)-(\w)", lambda m: f"N {m.group(1)}-{m.group(2).upper()}", s)
    s = re.sub(r"(?<!\w)n (\d+)", r"N \1", s)
    s = re.sub(r"(\d+)-([ալն])(?![ա-ֆ])", lambda m: f"{m.group(1)}-{m.group(2).upper()}", s)
    for ab in ["ՍՊԸ", "ՓԲԸ", "ԲԲԸ", "ՀՈԱԿ", "ՊՈԱԿ", "ՀԿ", "ՀՀ", "ԱՁ"]:
        s = re.sub(r"(?<!\w)" + ab.lower() + r"(?!\w)", ab, s)
    return s


def fetch_decisions(names, known):
    new = []
    for page in range(1, MAX_PAGES + 1):
        url = f"{BASE}?nt=1&dt=CouncilorDecision" + (f"&Grd=Page${page}" if page > 1 else "")
        rows = ROW.findall(fetch_list_page(url, page))
        if not rows:
            break
        older = False
        for guid, no, d, title in rows:
            dd = parse_date(d)
            if dd < START:
                older = True
                continue
            no = no.strip()
            if no in known:
                continue
            found = settlements_in(title, names)
            new.append({
                "no": no, "date": dd.isoformat(), "session": None,
                "title": sentence_case(title, names), "topic": topic_of(title, bool(found)),
                "settlements": found, "url": f"{BASE}?a=v&g={guid}",
            })
        if older:
            break
    return new


def fetch_sessions(known_dates):
    page = fetch(f"{BASE}?nt=1&dt=Council")
    new = []
    for m in SESSION_ROW.finditer(page):
        n, d, rest = m.groups()
        dd = parse_date(d)
        if dd < START or dd.isoformat() in known_dates:
            continue
        kind = re.search(r"<td>\s*(ՀԵՐԹԱԿԱՆ|ԱՐՏԱՀԵՐԹ|ՕՐԵՆՔԻ ՈՒԺՈՎ ԳՈՒՄԱՐՎԱԾ ՆԻՍՏ)\s*</td>", rest)
        yt = re.search(r"youtube\.com/embed/([\w-]+)", rest)
        guid = re.search(r"g=([0-9a-f-]{36})", rest)
        new.append({
            "date": dd.isoformat(),
            "type": {"ՀԵՐԹԱԿԱՆ": "Հերթական նիստ", "ԱՐՏԱՀԵՐԹ": "Արտահերթ նիստ",
                     "ՕՐԵՆՔԻ ՈՒԺՈՎ ԳՈՒՄԱՐՎԱԾ ՆԻՍՏ": "Օրենքի ուժով գումարված նիստ"}.get(kind.group(1) if kind else "", "Նիստ"),
            "video": f"https://www.youtube.com/watch?v={yt.group(1)}" if yt else None,
            "url": f"{BASE}?a=v&nt=1&g={guid.group(1)}" if guid else None,
        })
    return new


# ---------- procurement: gnumner.minfin.am site search ----------
GNUMNER = "https://gnumner.minfin.am/hy/search/"
TENDER = re.compile(r'<div class="tender" data-id="([^"]+)">(.*?)<p class="tender_time">\s*\(([^)]*)\)', re.S)


def search_gnumner(term):
    body = urllib.parse.urlencode({"search": term, "submit": ""}).encode()
    req = urllib.request.Request(GNUMNER, data=body, headers={
        "User-Agent": "bnakavayreri-monitor/1.0 (+https://hamaynq.am)",
        "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read().decode("utf-8", "replace")


def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def buyer_kind(title, code=""):
    t = title.upper()
    # "պետական գնման պայմանագիր" is a generic term, so "ՊԵՏԱԿԱՆ" alone says nothing about the buyer
    if ("ՀՈԱԿ" in t or "ՀԱՄԱՅՆՔԻ ԿԱՐԻՔՆԵՐԻ" in t or "ՀԱՄԱՅՆՔԱՊԵՏԱՐԱՆ" in t
            or code.upper().replace(" ", "").startswith("ՎՁՄ-ԵՀ")):
        return "community"
    if "ՊՈԱԿ" in t:
        return "state"
    return "other"


def display_title(title, names=()):
    """Most notices are typed in capitals; show them in sentence case, keeping codes and abbreviations."""
    letters = [c for c in title if c.isalpha()]
    if not letters or sum(c.isupper() for c in letters) / len(letters) < 0.7:
        return title
    keep = {}
    def protect(m):
        k = f"\x00{len(keep)}\x00"
        keep[k] = m.group(0)
        return k
    t = re.sub(r"[\w.]*\d[\w./-]*|\b[\w]+(?:[-/][\w]+)+\b", protect, title)
    for ab in ["ՍՊԸ", "ՓԲԸ", "ԲԲԸ", "ՀՈԱԿ", "ՊՈԱԿ", "ՀԿ", "ՀՀ", "ԱՁ", "ՄԱԾ"]:
        t = re.sub(r"(?<!\w)" + ab + r"(?!\w)", protect, t)
    t = t.lower()
    t = re.sub(r"(?<=\w)եվ|(?<!\w)եվ(?!\w)", "և", t)
    t = t[:1].upper() + t[1:]
    t = re.sub(r"(«|<<)\s*(\w)", lambda m: m.group(1) + m.group(2).upper(), t)
    for name in list(names) + ["Եղեգնաձոր", "Վայոց ձոր", "Հայաստան", "Երևան"]:
        t = re.sub(r"(?<!\w)" + re.escape(name.lower()), name, t)
    for k, v in keep.items():
        v = re.sub(r"^(ՀՈԱԿ|ՊՈԱԿ|ՍՊԸ|ՓԲԸ|ԲԲԸ)\s*-\s*(\w+)$", lambda m: m.group(1) + "-" + m.group(2).lower(), v)
        v = re.sub(r"^(\d{4})Թ(-Ի)?$", lambda m: m.group(1) + "թ" + (m.group(2) or "").lower(), v)
        t = t.replace(k, v)
    return t


SECTION_SHORT = [
    ("պլան", "Գնումների պլան"), ("գնանշման հարցման", "Գնանշման հարցում"), ("աճուրդ", "Էլ. աճուրդ"),
    ("բաց մրցույթ", "Բաց մրցույթ"), ("մեկ անձից", "Մեկ անձից"), ("կնքված պայմանագր", "Կնքված պայմանագիր"),
    ("պայմանագիր կնքելու", "Պայմանագիր կնքելու մասին"), ("պայմանագրերում կատարված", "Պայմանագրի փոփոխություն"),
    ("շահերի բախման", "Շահերի բախում"), ("իրական շահառու", "Իրական շահառուներ"),
    ("հանձնաժողովի", "Հանձնաժողովի արձանագրություն"), ("պարզաբանում", "Պարզաբանում"),
    ("չկայացած", "Չկայացած ընթացակարգ"), ("փոփոխություններ", "Հրավերի փոփոխություն"),
    ("ոչ առևտրային", "ՀՈԱԿ/ՊՈԱԿ գնում"), ("առևտրային", "Ընկերության գնում"),
]


def section_short(section):
    low = section.lower()
    for k, v in SECTION_SHORT:
        if k in low:
            return v
    return "Հայտարարություն"


def fetch_procurement(names, known_ids):
    """Notices published since START whose title names Yeghegnadzor community or one of its settlements.

    The site search returns the 100 most recent matches for a word, so the daily run
    keeps everything it has already stored and only adds new notices."""
    region = re.compile(r"ՎԱՅՈՑ ՁՈՐ|ԵՂԵԳՆԱՁՈՐ")
    found = {}
    for term in ["Եղեգնաձոր"] + [n for n in names if n != "Եղեգնաձոր"]:
        try:
            page = search_gnumner(term)
        except Exception as e:
            print(f"gnumner search failed for {term}: {e}", file=sys.stderr)
            continue
        for tid, body, when in TENDER.findall(page):
            m = re.search(r"(\d{4}-\d{2}-\d{2})", when)
            if not m or date.fromisoformat(m.group(1)) < START or tid in known_ids or tid in found:
                continue
            a = re.search(r'<div class="tender_title">.*?<a href="([^"]*)"[^>]*>(.*?)</a>', body, re.S)
            if not a:
                continue
            title = text(a.group(2))
            up = title.upper()
            sec = re.search(r'<div class="search_menu">.*?<a[^>]*>(.*?)</a>', body, re.S)
            code = re.search(r'<div class="search_code">.*?<span>(.*?)</span>', body, re.S)
            code = text(code.group(1)) if code else ""
            kind = buyer_kind(title, code)
            # a settlement name alone is ambiguous (Armenia has several Արփի, Խաչիկ ...):
            # keep a notice only if it also names Vayots Dzor or Yeghegnadzor
            if not region.search(up):
                continue
            hits = [n for n in settlements_in(title, names) if n != "Եղեգնաձոր"]
            # the town itself: only an explicit "Եղեգնաձոր բնակավայր", "ք. Եղեգնաձոր" or a numbered
            # institution of the town ("Եղեգնաձորի թիվ 2 ..."); the municipality serves all 32 settlements
            if re.search(r"ԵՂԵԳՆԱՁՈՐ\s+ԲՆԱԿԱՎԱՅՐ|Ք\.\s*ԵՂԵԳՆԱՁՈՐ|ՔԱՂԱՔ\s+ԵՂԵԳՆԱՁՈՐ|ԵՂԵԳՆԱՁՈՐԻ\s+ԹԻՎ\s*\d|ԵՂԵԳՆԱՁՈՐԻ\s+ՊՈԼԻԿԼԻՆԻԿԱ", up):
                hits.insert(0, "Եղեգնաձոր")
            if not hits and not re.search(r"ԵՂԵԳՆԱՁՈՐԻ?\s+(ՀԱՄԱՅՆՔ|ՄԻԱՎՈՐՎԱԾ)|ԵՂԵԳՆԱՁՈՐԻ\s", up):
                continue
            if not hits and kind == "other":
                continue
            found[tid] = {
                "id": tid, "date": m.group(1), "title": display_title(title, names),
                "section": text(sec.group(1)) if sec else "",
                "section_short": section_short(text(sec.group(1)) if sec else ""),
                "code": code,
                "buyer": kind, "settlements": hits,
                "url": a.group(1).replace(" ", "%20"),
            }
    return sorted(found.values(), key=lambda x: x["date"], reverse=True)


# ---------- announcements on yeghegnadzor.am: session notices, auctions, hearings ----------
ANN_LIST = "https://www.yeghegnadzor.am/Pages/Misc/Announces/List.aspx"
ANN_VIEW = "https://www.yeghegnadzor.am/Pages/Misc/Announces/view.aspx?recID="
MONTHS_GEN = {"հունվարի": 1, "փետրվարի": 2, "մարտի": 3, "ապրիլի": 4, "մայիսի": 5, "հունիսի": 6, "հուլիսի": 7,
              "օգոստոսի": 8, "սեպտեմբերի": 9, "հոկտեմբերի": 10, "նոյեմբերի": 11, "դեկտեմբերի": 12}
WHEN = re.compile(r"(\d{4})\s*թ(?:վականի|\.)?\s+(" + "|".join(MONTHS_GEN) + r")\s+(\d{1,2})-?(?:ը|ին|ն)?[,\s]+ժամը[՝:\s]*(\d{1,2})[:.](\d{2})", re.I)


def find_when(txt):
    """'2027 թվականի փետրվարի 11-ը, ժամը՝ 18:30' -> ('2027-02-11', '18:30')."""
    m = WHEN.search(txt)
    if not m:
        return None, None
    y, mon, d, hh, mm = m.groups()
    return f"{int(y):04d}-{MONTHS_GEN[mon.lower()]:02d}-{int(d):02d}", f"{int(hh):02d}:{mm}"


def ann_kind(title):
    t = title.upper()
    if "ՆԻՍՏ" in t:
        return "session"
    if "ԱՃՈՒՐԴ" in t:
        return "auction"
    if "ԼՍՈՒՄ" in t or "ՔՆՆԱՐԿՈՒՄ" in t:
        return "hearing"
    if "ԹԱՓՈՒՐ" in t or "ՄՐՑՈՒՅԹ" in t:
        return "competition"
    return "other"


def fetch_announcements(names, known_ids):
    """New items on the first page of the community's announcements (the newest 15)."""
    page = fetch(ANN_LIST)
    out = []
    for chunk in page.split('class="HplFAQList"')[1:]:
        m = re.search(r'recID=(\d+)"[^>]*>(.*?)</a>', chunk, re.S)
        if not m:
            continue
        rid = m.group(1)
        title = text(re.sub(r"<span[^>]*>.*?</span>", "", m.group(2), flags=re.S))
        body = text(chunk[:6000])
        pub = re.search(r"ՀԱՅՏԱՐԱՐՎԱԾ Է\s*(\d{2}/\d{2}/\d{4})", body)
        dl = re.search(r"ՎԵՐՋՆԱԺԱՄԿԵՏ\s*(\d{2}/\d{2}/\d{4})", body)
        if not pub or parse_date(pub.group(1)) < START or rid in known_ids:
            continue
        item = {"id": rid, "date": parse_date(pub.group(1)).isoformat(),
                "deadline": parse_date(dl.group(1)).isoformat() if dl else None,
                "title": display_title(title, names), "kind": ann_kind(title),
                "settlements": settlements_in(title, names), "url": ANN_VIEW + rid}
        if item["kind"] in ("session", "auction"):
            try:
                desc = text(fetch(ANN_VIEW + rid))
                item["when"], item["time"] = find_when(desc[desc.find("ՆԿԱՐԱԳՐՈՒԹՅՈՒՆ"):] if "ՆԿԱՐԱԳՐՈՒԹՅՈՒՆ" in desc else desc)
                if item["kind"] == "auction":
                    item["settlements"] = sorted(set(item["settlements"]) | set(settlements_in(desc, names)))
            except Exception as e:
                print(f"announcement {rid}: {e}", file=sys.stderr)
        out.append(item)
    return out


# ---------- community auctions on e-auctions.am ----------
EAUCTIONS = "https://e-auctions.am"
EA_COMMUNITIES = {"63": "Եղեգնաձոր", "61": "Արենի", "62": "Եղեգիս"}   # the site's community filter ids


def num(sv):
    sv = (sv or "").replace(",", "").replace("\u00a0", "").strip()
    return int(float(sv)) if re.fullmatch(r"\d+(?:\.\d+)?", sv) else None


def lot_settlements(title, names):
    # "Արենի համայնքի Խաչիկ գյուղ": the former community's name is not the lot's place
    clean = re.sub(r"(?:Եղեգնաձոր|Արենի|Եղեգիս)\s+համայնք\w*", " ", title, flags=re.I)
    hits = settlements_in(clean, names) or settlements_in(title, names)
    if re.search(r"(ՔԱՂԱՔ|Ք\.)\s*ԵՂԵԳՆԱՁՈՐ", title.upper()) and "Եղեգնաձոր" not in hits:
        hits.insert(0, "Եղեգնաձոր")
    return hits


def parse_lot(page):
    t = text(page)
    g = lambda rx: (re.search(rx, t).group(1).strip() if re.search(rx, t) else "")
    area = g(r"Հողամասի մակերեսը \(հա\)\s*([\d.,]+)").replace(",", ".")
    try:
        area = float(area) or None
    except ValueError:
        area = None
    cads = [c.strip() for c in g(r"կադաստրային ծածկագիրը\s*([\d\-, ]+)").split(",") if c.strip()]
    sold = g(r"Վաճառված է։\s*([\d,]+)")
    return {
        "start_price": num(g(r"Մեկնարկային գին\s*([\d,]+)")),
        "sold_price": num(sold), "bids": num(g(r"Հայտերի քանակ\s*(\d+)")),
        "area_ha": area, "cadastre": cads[0] if cads else None, "plots": len(cads) or None,
        "purpose": (g(r"նպատակային նշանակությունը\s*(\S+)") or "").lower() or None,
        "function": (g(r"գործառնական նշանակությունը\s*(.+?)\s+Հողամասի մակերեսը") or "").lower() or None,
    }


def fix_lot_places(lots):
    """A lot named after two places keeps the one its cadastre code belongs to.
    The code's settlement part (e.g. 10-025 = Խաչիկ) is learned from the lots that name one place."""
    by = {}
    for l in lots:
        s = l.get("settlements") or []
        if len(s) == 1 and l.get("cadastre"):
            by.setdefault(l["cadastre"][:6], set()).add(s[0])
    for l in lots:
        s = l.get("settlements") or []
        own = by.get((l.get("cadastre") or "")[:6], set())
        if len(s) > 1 and len(own) == 1 and next(iter(own)) in s:
            l["settlements"] = [next(iter(own))]


def budget_status(data):
    """The 2027 budget card: adopted once a council decision on the 2027 budget appears; the check date
    is the day the council's decisions were last read from yeghegnadzor.am."""
    b = data.get("budget2027") or {}
    hit = next((d for d in data.get("decisions", [])
                if re.search(r"2027\s*(?:թ|ԹՎ)", d.get("title", ""), re.I) and re.search(r"բյուջե", d.get("title", ""), re.I)
                and not re.search(r"փոփոխ", d.get("title", ""), re.I)), None)
    if hit:
        b["status"] = "adopted"
        b["decision"] = {k: hit.get(k) for k in ("no", "date", "url", "title")}
    else:
        b["status"] = "waiting"
        b.pop("decision", None)
    b.pop("note", None)
    if data.get("decisions_checked"):
        b["checked"] = data["decisions_checked"]
    data["budget2027"] = b


def fetch_eauctions(names, known):
    """Lots offered by the three (former) communities. `known` maps lot id -> stored lot."""
    new, changed = [], []
    for cid, cname in EA_COMMUNITIES.items():
        for kind in ("lot", "finished-lot"):
            for pg in range(1, 30):
                url = f"{EAUCTIONS}/{kind}?seller%5B0%5D=community&communities%5B0%5D={cid}&page={pg}"
                page = fetch(url)
                cards = page.split('class="auction-item-3"')[1:]
                fresh = 0
                for card in cards:
                    m = re.search(r'href="/lot-inner/(\d+)"', card)
                    if not m:
                        continue
                    lid = m.group(1)
                    title = text((re.search(r"<h6[^>]*>(.*?)</h6>", card, re.S) or [None, ""])[1])
                    f = lambda lbl: text((re.search(lbl + r".*?<span>(.*?)</span>", card, re.S) or [None, ""])[1])
                    # a finished lot's card may carry no status word: then the lot page decides (sold price or not)
                    status = {"Վաճառված": "sold", "Չվաճառված": "unsold"}.get(f("Կարգավիճակ"), "open" if kind == "lot" else "finished")
                    old = known.get(lid)
                    if old and (old.get("status") == status or (status == "finished" and old.get("status") in ("sold", "unsold"))):
                        continue
                    fresh += 1
                    try:
                        detail = parse_lot(fetch(f"{EAUCTIONS}/lot-inner/{lid}"))
                    except Exception as e:
                        print(f"lot {lid}: {e}", file=sys.stderr)
                        detail = {}
                    if status == "finished":
                        status = "sold" if detail.get("sold_price") else "unsold"
                    low = title.lower()
                    lot = {"id": lid, "community": cname, "published": f("Հրապարակման"),
                           "start": f("մեկնարկ")[:16], "status": status,
                           "kind": "land" if "հողամաս" in low else ("vehicle" if re.search("ավտոմեքենա|տրակտոր", low) else "other"),
                           "item": None if "հողամաս" in low else display_title(title, names),
                           "settlements": lot_settlements(title, names), "url": f"{EAUCTIONS}/lot-inner/{lid}", **detail}
                    (changed if old else new).append(lot)
                if len(cards) < 6 or (fresh == 0 and kind == "finished-lot"):
                    break
    return new, changed


def write_ics(data):
    """Calendar file with the announced upcoming council sessions (times in Yerevan, UTC+4)."""
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//bnakavayreri-hamachap-zargacum//sessions//HY",
             "CALSCALE:GREGORIAN", "X-WR-CALNAME:Եղեգնաձորի ավագանու նիստեր"]
    today = date.today().isoformat()
    ahead = [{"date": x["date"], "type": x.get("type", "նիստ"), "source": "Նիստի էջը yeghegnadzor.am-ում", "url": x.get("url", "")}
             for x in data.get("sessions", []) if x.get("date", "") >= today
             and not any(u.get("date") == x["date"] for u in data.get("upcoming", []))
             and not any(d.get("date") == x["date"] for d in data.get("decisions", []))]
    for s in data.get("upcoming", []) + ahead:
        if not s.get("date"):
            continue
        if not s.get("time"):
            uid = f"session-{s['date']}@bnakavayreri-monitor"
            lines += ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{date.today():%Y%m%d}T000000Z",
                      f"DTSTART;VALUE=DATE:{s['date'].replace('-', '')}",
                      "SUMMARY:Եղեգնաձորի ավագանու " + s.get("type", "նիստ").lower(),
                      "LOCATION:" + (s.get("place") or "Եղեգնաձորի համայնքապետարան").replace(",", "\\,"),
                      "DESCRIPTION:Աղբյուր՝ " + s.get("source", "") + " " + s.get("url", ""), "END:VEVENT"]
            continue
        hh, mm = (s.get("time") or "00:00").split(":")
        utc_h = int(hh) - 4
        d = date.fromisoformat(s["date"])
        if utc_h < 0:
            from datetime import timedelta
            d -= timedelta(days=1)
            utc_h += 24
        uid = f"session-{s['date']}@bnakavayreri-monitor"
        lines += ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{date.today():%Y%m%d}T000000Z",
                  f"DTSTART:{d:%Y%m%d}T{utc_h:02d}{mm}00Z",
                  "SUMMARY:Եղեգնաձորի ավագանու " + s.get("type", "նիստ").lower(),
                  "LOCATION:" + s.get("place", "Եղեգնաձորի համայնքապետարան").replace(",", "\\,"),
                  "DESCRIPTION:Աղբյուր՝ " + s.get("source", "") + " " + s.get("url", ""), "END:VEVENT"]
    lines.append("END:VCALENDAR")

    def fold(line):
        # RFC 5545: lines longer than 75 bytes continue on the next line after a space
        out, cur = [], b""
        for ch in line:
            b = ch.encode("utf-8")
            if len(cur) + len(b) > (75 if not out else 74):
                out.append(cur.decode("utf-8"))
                cur = b""
            cur += b
        out.append(cur.decode("utf-8"))
        return "\r\n ".join(out)
    (ROOT / "data" / "sessions.ics").write_text("\r\n".join(fold(l) for l in lines) + "\r\n", encoding="utf-8")


# ---------------------------------------------------------------------------
# Community head's decisions (dt=Voroshum). The merged community's numbering
# starts again at 1-Ա on 14.11.2026. A title rarely names the settlement, so the
# decision's own page is read and the settlement is taken from its text
# ("գյուղ Գլաձոր", "Արփի բնակավայրի", "քաղաք Եղեգնաձոր").
# Private persons' names are not shown: only the officials appointed as a
# settlement's administrative head keep their name.
HEAD_START = date(2026, 11, 11)
HEAD_ROW = re.compile(
    r'<tr class="dfGrid[^"]*">\s*<td[^>]*>([^<]+)</td>\s*<td[^>]*>(\d{2}/\d{2}/\d{4})</td>\s*<td><a[^>]*'
    r'href="\?a=v&(?:amp;)?g=([0-9a-f-]{36})"[^>]*>([^<]+)</a>\s*</td>\s*<td>([^<]*)</td>', re.S)
HEAD_CATS = [
    ("staff", "Կադրեր և նշանակումներ", r"ՊԱՇՏՈՆ|ԼԻԱԶՈՐՈՒԹՅՈՒՆՆԵՐԸ ՍՏԱՆՁՆԵԼՈՒ|ՆՇԱՆԱԿԵԼՈՒ"),
    ("amend", "Նախկին որոշումների փոփոխություն", r"ՈՐՈՇՄԱՆ (?:ՄԵՋ|ԲՈՎԱՆԴԱԿՈՒԹՅԱՆ)|ՈՐՈՇՈՒՄՆ ԱՆՎԱՎԵՐ"),
    ("social", "Սոցիալական հարցեր", r"ՊԱՏՐՈՆԱԺ|ԽՆԱՄԱԿԱԼ|ՕԳՆՈՒԹՅՈՒՆ|ՕԺԱՆԴԱԿՈՒԹՅՈՒՆ"),
    ("legal", "Ինքնակամ շինությունների օրինականացում", r"ԻՆՔՆԱԿԱՄ"),
    ("permit", "Թույլտվություններ", r"ԹՈՒՅԼՏՎՈՒԹՅՈՒՆ"),
    ("land", "Հող և համայնքային գույք", r"ՀՈՂ|ՕՏԱՐ|ՎԱՐՁԱԿԱԼ|ՍԵՓԱԿԱՆՈՒԹՅԱՆ ԻՐԱՎՈՒՆՔԸ|ՆՇԱՆԱԿՈՒԹՅՈՒՆԸ|ՀԱՄԱՅՆՔԱՅԻՆ ՍԵՓԱԿԱՆՈՒԹՅՈՒՆ"),
    ("addr", "Հասցեավորում", r"ՀԱՍՑԵ|ՄԻԱՎՈՐԵԼՈՒ"),
]
HEAD_CAT_LABEL = {k: v for k, v, _ in HEAD_CATS} | {"other": "Այլ"}
UP = "Ա-Ֆ"
NOT_PATRONYMIC = r"(?!(?:ԲՆԱԿԱՎԱՅՐԻ|ՀԱՄԱՅՆՔԻ|ԳՅՈՒՂԻ|ՔԱՂԱՔԻ|ՄԱՐԶԻ|ՂԵԿԱՎԱՐԻ|ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ|ԹՎԱԿԱՆԻ) )"
PERSON = re.compile(rf"(?<![{UP}])([{UP}]+) {NOT_PATRONYMIC}([{UP}]+Ի) ([{UP}-]+?(?:ՅԱՆ|ԵԱՆ|ՈՎ|ՈՒՆԻ))(ԻՆ|Ի)?(?![{UP}])"
                    r"(?! (?:ԽՃՈՒՂԻ|ՓՈՂՈՑ|ՆՐԲԱՆՑՔ|ԹԱՂԱՄԱՍ))")
APPOINT = re.compile(r"ՎԱՐՉԱԿԱՆ ՂԵԿԱՎԱՐԻ ՊԱՇՏՈՆՈՒՄ (?:ՎԵՐԱ)?ՆՇԱՆԱԿԵԼՈՒ")


def head_category(title):
    t = html.unescape(title).upper()
    for key, _, pattern in HEAD_CATS:
        if re.search(pattern, t):
            return key
    return "other"


def mask_people(title):
    """Replace a private person's full name in a title with 'citizen' (or 'employee')."""
    t = re.sub(r"\s+", " ", html.unescape(title).strip().upper())
    if APPOINT.search(t):
        return t
    worker = "ԶԲԱՂԵՑՐԱԾ ՊԱՇՏՈՆԻՑ" in t
    return PERSON.sub(lambda m: ("ԱՇԽԱՏԱԿՑԻՆ" if worker else "ՔԱՂԱՔԱՑՈՒՆ") if m.group(4) == "ԻՆ"
                      else ("ԱՇԽԱՏԱԿՑԻ" if worker else "ՔԱՂԱՔԱՑՈՒ"), t)


def appointee(title):
    """'ԱՐԹՈՒՐ ԱԲՈՎԻ ՔԱՐԱՄՅԱՆԻՆ ... ՎԵՐԱՆՇԱՆԱԿԵԼՈՒ' -> 'Արթուր Քարամյան'."""
    m = PERSON.search(re.sub(r"\s+", " ", title.upper()))
    if not m:
        return None
    return m.group(1).capitalize() + " " + m.group(3).capitalize()


def place_in_text(text, names):
    """Settlements named in a decision's body as places (not as people or streets)."""
    t = " " + re.sub(r"\s+", " ", html.unescape(text)).upper() + " "
    letter = re.compile(rf"[{UP}ա-ֆ]")
    found = []
    for name in names:
        key = name.upper()
        for m in re.finditer(re.escape(key), t):
            i = m.start()
            if letter.match(t[i - 1]):
                continue
            rest = t[m.end():]
            suf = re.match(rf"[{UP}]*", rest).group(0)
            if len(suf) > 3 or suf.startswith("ՅԱՆ"):          # Գլաձորյան փողոց
                continue
            after = rest[len(suf):]
            pre = t[max(0, i - 12):i]
            if not re.match(r"\s+(ԳՅՈՒՂ|ԲՆԱԿԱՎԱՅՐ|ՔԱՂԱՔ|ԹԱՂԱՄԱՍ)", after):
                if re.match(r"\s+(ՀԱՄԱՅՆՔ|ՄԻԱՎՈՐՎԱԾ)", after):   # the former community
                    continue
                if re.match(rf"\s+[{UP}]+(ՅԱՆ|ԵԱՆ|ՈՎ|ՈՒՆԻ)[{UP}]{{0,3}}(\s|,|\.|$)", after):   # a person: Խաչիկ Ստեփանյան
                    continue
                if re.match(rf"\s+[{UP}]+Ի\s+[{UP}]+(ՅԱՆ|ԵԱՆ|ՈՎ)", after):
                    continue
                if re.search(r"(ՔԱՂԱՔԱՑԻ|ԺԱՌԱՆԳ|ՀԱՆԳՈՒՑՅԱԼ)\s$", pre):
                    continue
                if re.search(rf"[{UP}]{{2,}}(ՅԱՆ|ԵԱՆ|ՈՎ|ՈՒՆԻ)(Ի|ԻՆ)?\s$", t[max(0, i - 30):i]):   # surname first
                    continue
                if re.match(rf"\s+[{UP}]{{3,}}Ի(?=[\s,.;]|$)", after) and not re.match(r"\s+(ՀԱՄԱՅՆՔԻ|ՄԱՐԶԻ|ՀԱՆՐԱՊԵՏՈՒԹՅԱՆ)", after):
                    continue
                if key == "ԵՂԵԳՆԱՁՈՐ":
                    ok = re.search(r"(Ք[.․]|ՔԱՂԱՔ)\s?$", pre) or (
                        re.match(r"\s*,\s*[^,]{0,40}(ՓՈՂՈՑ|ԹԱՂԱՄԱՍ|ԽՃՈՒՂԻ|ՆՐԲԱՆՑՔ|ՓԱԿՈՒՂԻ)", after)
                        and not re.match(r"\s*,\s*\S*\s*ՀԱՄԱՅՆՔ", after))
                    if not ok:
                        continue
            found.append(name)
            break
    return found


def decision_body(page):
    """The operative text of a decision page: from 'Ո Ր Ո Շ ՈՒ Մ' to the head's signature."""
    page = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", page, flags=re.S)
    t = html.unescape(re.sub(r"<[^>]+>", " ", page))
    t = re.sub(r"\s+", " ", t)
    a = t.find("Ո Ր Ո Շ ՈՒ Մ")
    if a < 0:
        a = max(t.find("ՈՐՈՇՈՒՄ"), 0)
    b = t.find("ՀԱՄԱՅՆՔԻ ՂԵԿԱՎԱՐ՝", a)
    if b < 0:
        b = t.find("Կից փաստաթղթեր", a)
    return t[a:b if b > a else a + 4000]


def head_record(no, d, guid, title, status, body, names):
    found = place_in_text(body, names) if body else []
    cat = head_category(title)
    rec = {"no": no.replace("--", "-").strip(), "date": d, "cat": cat,
           "title": sentence_case(mask_people(title), names, people=bool(APPOINT.search(title.upper()))),
           "settlements": found, "url": f"{BASE}?a=v&g={guid}"}
    if not status.strip():
        rec["status"] = "Կարգավիճակը նշված չէ"
    up = title.upper()
    if APPOINT.search(up):
        rec["role"] = "appoint"
        rec["person"] = appointee(title)
    elif "ԶԲԱՂԵՑՐԱԾ ՊԱՇՏՈՆԻՑ" in up and re.search(r"վարչական ղեկավար", body or "", re.I):
        rec["role"] = "release"
        if found:
            acting = "պաշտոնակատար" in (body or "")
            rec["title"] = (f"{found[0]} բնակավայրի վարչական ղեկավարի {'պաշտոնակատարին' if acting else ''} "
                            f"զբաղեցրած պաշտոնից ազատելու մասին").replace("  ", " ")
    return rec


def fetch_head_decisions(names, known):
    new = []
    for page in range(1, MAX_PAGES + 4):
        url = f"{BASE}?nt=1&dt=Voroshum" + (f"&Grd=Page${page}" if page > 1 else "")
        rows = HEAD_ROW.findall(fetch_list_page(url, page))
        if not rows:
            break
        older = False
        for no, d, guid, title, status in rows:
            dd = parse_date(d)
            if dd < HEAD_START:
                older = True
                continue
            key = no.replace("--", "-").strip()
            if key in known:
                continue
            try:
                body = decision_body(fetch(f"{BASE}?a=v&g={guid}"))
            except Exception:
                body = ""
            new.append(head_record(no, dd.isoformat(), guid, title, status, body, names))
        if older:
            break
    return new


def admin_heads(head):
    """Latest appointment or release of each settlement's administrative head."""
    out = {}
    for d in sorted(head, key=lambda d: (d["date"], head_num(d["no"]))):
        if d.get("role") in ("appoint", "release"):
            for name in d["settlements"][:1]:
                out[name] = {"role": d["role"], "date": d["date"], "no": d["no"], "url": d["url"],
                             "person": d.get("person") if d["role"] == "appoint" else None}
    return out


def head_num(no):
    m = re.match(r"\d+", no)
    return int(m.group()) if m else 0


# ---------------------------------------------------------------------------
# Residents' problem reports registered in the municipality's own system
# (dt=R_Problems). Reporters' names are never copied.
PROBLEM_ROW = re.compile(
    r'<tr class="dfGrid[^"]*">\s*<td[^>]*>\s*(\d+)\s*</td>.*?<td[^>]*>\s*(\d{2}/\d{2}/\d{4})\s+(\d{1,2}:\d{2})</td>'
    r'\s*<td[^>]*>([^<]*)</td>\s*<td>(?:<img[^>]*>)?\s*([^<]*?)\s*</td>.*?href="Default\.aspx\?a=v&(?:amp;)?g=([0-9a-f-]{36})"'
    r'(?:.*?geodata=\'POINT \(([\d.]+) ([\d.]+)\)\')?', re.S)


def nearest(lat, lon, settlements, limit_km=2.5):
    import math
    best, dist = None, 1e9
    for s in settlements:
        dy = (s["lat"] - lat) * 111.0
        dx = (s["lon"] - lon) * 111.0 * math.cos(math.radians(lat))
        d = (dx * dx + dy * dy) ** 0.5
        if d < dist:
            best, dist = s["name"], d
    return best if dist <= limit_km else None


def item(page, label):
    m = re.search(r"<h3>\s*" + re.escape(label) + r"[`՝]?\s*</h3>\s*(?:<span>)?\s*([^<]*)", page)
    return html.unescape(m.group(1)).strip() if m else ""


def fetch_problems(settlements):
    names = [s["name"] for s in settlements]
    page = fetch(f"{BASE}?nt=1&dt=R_Problems")
    out = []
    for no, d, tm, cat, status, guid, lon, lat in PROBLEM_ROW.findall(page):
        rec = {"id": guid, "date": parse_date(d).isoformat(), "cat": html.unescape(cat).strip(" -") or "Այլ",
               "status": html.unescape(status).strip(), "url": f"{BASE}?a=v&g={guid}", "settlement": None}
        if lat and lon:
            rec["settlement"] = nearest(float(lat), float(lon), settlements)
        try:
            det = fetch(f"{BASE}?a=v&g={guid}")
            reg = item(det, "Գրանցման ամսաթիվ")
            res = item(det, "Լուծելու (մերժման) ամսաթիվ")
            rec["registered"] = parse_date(reg).isoformat() if re.match(r"\d{2}/\d{2}/\d{4}$", reg) else None
            rec["closed"] = parse_date(res).isoformat() if re.match(r"\d{2}/\d{2}/\d{4}$", res) else None
            if not rec["settlement"]:
                addr = item(det, "Խնդրի հասցեն").replace("Եղոգնաձոր", "Եղեգնաձոր")
                hit = place_in_text(addr, names) or [n for n in names if n in addr]
                rec["settlement"] = hit[0] if hit else None
        except Exception:
            pass
        out.append(rec)
    return out


# ---------------------------------------------------------------------------
# One plain sentence per decision, for residents. Fixed sentences chosen by the
# kind of decision (from its official title); nothing is added that the title
# does not say. A decision that matches no rule keeps only its official title.
# names whose stem changes in Armenian declension (հովիտ → հովտի, գլուխ → գլխի, թումբ → թմբի)
STEM = {"Վարդահովիտ": "Վարդահովտ", "Քարագլուխ": "Քարագլխ", "Թառաթումբ": "Թառաթմբ"}


def gen_of(name):
    """Genitive: Գետափի, Մալիշկայի, Վարդահովտի."""
    return name + "յի" if name.endswith("ա") else STEM.get(name, name) + "ի"


def loc_of(name):
    """Locative: Գետափում, Մալիշկայում, Վարդահովտում."""
    return name + "յում" if name.endswith("ա") else STEM.get(name, name) + "ում"


HEAD_PLAIN = [
    (r"ԼԻԱԶՈՐՈՒԹՅՈՒՆՆԵՐԸ ՍՏԱՆՁՆԵԼՈՒ", "Միավորված համայնքի ղեկավարը ստանձնել է իր լիազորությունները։"),
    (r"ԲԱՑՎԱԾ ՊԱՏՈՒՀԱՆՆԵՐ", "Առանց թույլտվության բացված պատուհանները ճանաչվել են օրինական։"),
    (r"ԻՆՔՆԱԿԱՄ.*(ՀԱՍՑԵ ՏՐԱՄԱԴՐ|ՎԵՐԱՀԱՍՑԵԱՎՈՐ)", "Առանց թույլտվության կառուցված շինությունը ճանաչվել է օրինական և ստացել է հասցե։"),
    (r"ԻՆՔՆԱԿԱՄ", "Առանց թույլտվության կառուցված շինությունը ճանաչվել է օրինական։"),
    (r"ՕՐԻՆԱԿԱՆ ԿԱՌՈՒՅՑՆ ՕՏԱՐԵԼՈՒ|ՕՏԱՐԵԼՈՒ", "Համայնքին պատկանող կառույցն օտարվում է, այսինքն՝ անցնում է այլ սեփականատիրոջ։"),
    (r"ՀԱՄԱՅՆՔԱՅԻՆ ՍԵՓԱԿԱՆՈՒԹՅՈՒՆ ՃԱՆԱՉԵԼՈՒ", "Քաղաքացիներին պատկանող գյուղատնտեսական հողամասերը ճանաչվել են համայնքի սեփականություն։"),
    (r"ՎԱՐՁԱԿԱԼՈՒԹՅԱՆ ՊԱՅՄԱՆԱԳԻՐ", "Համայնքի հողը վարձակալության է տրվում։"),
    (r"ԱՎԵԼ ՕԳՏԱԳՈՐԾՎՈՂ ՀՈՂ", "Քաղաքացու օգտագործած լրացուցիչ հողի նկատմամբ ճանաչվել է նրա սեփականության իրավունքը։"),
    (r"ՍԵՓԱԿԱՆՈՒԹՅԱՆ ԻՐԱՎՈՒՆՔԸ ՃԱՆԱՉԵԼՈՒ", "Տան կամ այլ շինության նկատմամբ ճանաչվել է քաղաքացու սեփականության իրավունքը։"),
    (r"ՑԱԾՐԱՐԺԵՔ.*ԲԱՐՁՐԱՐԺԵՔ|ՑԱԾՐԱՐԺԵՔԻՑ ԲԱՐՁՐԱՐԺԵՔԻ", "Գյուղատնտեսական հողի տեսակը փոխվել է՝ ցածրարժեքից բարձրարժեքի։"),
    (r"ՀՈՂԱՏԵՍՔՆ? (?:ԲԱԺԱՆԵԼՈՒ|ԱՌԱՆՁԻՆ ՄԻԱՎՈՐ)", "Գյուղատնտեսական հողի մի մասն առանձնացվել է որպես առանձին հողամաս։"),
    (r"ՀՈՂԸ ԱՌԱՆՁԻՆ ՄԻԱՎՈՐ.*ՀԱՍՑԵ", "Հողի մի մասն առանձնացվել է որպես առանձին հողամաս և ստացել է հասցե։"),
    (r"ԳՈՐԾԱՌՆԱԿԱՆ ՆՇԱՆԱԿՈՒԹՅՈՒՆԸ", "Հողի կամ շինության օգտագործման նպատակը փոխվել է։"),
    (r"ՀՈՂՀԱՏԿԱՑՄԱՆ ՀԻՄՔԵՐԸ ՎԵՐԱԿԱՆԳՆԵԼՈՒ", "Վերականգնվել են հողամասի հատկացման պաշտոնական հիմքերը։"),
    (r"ՄԻԱՎՈՐԵԼՈՒ ԵՎ ՀԱՍՑԵ", "Մի քանի գույք միավորվել է մեկում և ստացել է նոր հասցե։"),
    (r"ԱՌԱՆՁՆԱՑՎՈՂ ՀԱՏՎԱԾՆԵՐԻՆ ՀԱՍՑԵ", "Շենքի առանձին մասերին հասցեներ են տրվել։"),
    (r"ՎԵՐԱՀԱՍՑԵԱՎՈՐԵԼՈՒ", "Գույքի հասցեն փոխվել կամ ճշտվել է։"),
    (r"ՀԱՍՑԵ (?:ՏՐԱՄԱԴՐԵԼՈՒ|ՏԱԼՈՒ)", "Տանը, հողամասին կամ այլ գույքին պաշտոնական հասցե է տրվել։"),
    (r"ԱԼԿՈՀՈԼ|ԾԽԱԽՈՏ|ՈԳԵԼԻՑ", "Թույլատրվել է վաճառել ալկոհոլ և (կամ) ծխախոտ։"),
    (r"ՀԱՆՐԱՅԻՆ ՍՆՆԴԻ", "Թույլատրվել է հանրային սննդի կետի (սրճարան, ճաշարան և այլն) գործունեությունը։"),
    (r"ԱՐՏԱՔԻՆ ԳՈՎԱԶԴ", "Թույլատրվել է գովազդ տեղադրել փողոցում կամ շենքի վրա։"),
    (r"ՊԱՏՐՈՆԱԺ", "Քաղաքացու նկատմամբ սահմանվել է պատրոնաժ, այսինքն՝ նրան աջակցող անձ է նշանակվել։"),
    (r"ՈՐՈՇՄԱՆ (?:ՄԵՋ|ԲՈՎԱՆԴԱԿՈՒԹՅԱՆ)", "Փոփոխվել կամ լրացվել է ավելի վաղ ընդունված որոշում։"),
    (r"ԶԲԱՂԵՑՐԱԾ ՊԱՇՏՈՆԻՑ ԱԶԱՏԵԼՈՒ", "Աշխատակիցն ազատվել է պաշտոնից։"),
]

COUNCIL_PLAIN = [
    (r"ՕՐԱԿԱՐԳԸ ՀԱՍՏԱՏԵԼՈՒ", "Ավագանին հաստատել է նիստում քննարկվող հարցերի ցանկը (օրակարգը)։"),
    (r"ԿԱՆՈՆԱԿԱՐԳ", "Ավագանին ընդունել է իր աշխատանքի կանոնները։"),
    (r"ՂԵԿԱՎԱՐԻ ԸՆՏՐՈՒԹՅԱՆ", "Ավագանին կազմակերպել է համայնքի ղեկավարի ընտրությունը։"),
    (r"ԵՐԴՄԱՆ", "Կազմակերպվել է նոր ղեկավարի երդման արարողությունը։"),
    (r"ՆԻՍՏԻ ԳՈՒՄԱՐՄԱՆ ՕՐԸ", "Որոշվել է, թե որ օրն են անցկացվելու ավագանու հերթական նիստերը։"),
    (r"ՆՍՏԱՎԱՅՐԵՐԸ", "Որոշվել է, թե որտեղ են աշխատելու համայնքի ղեկավարը, ավագանին և բնակավայրերի վարչական ղեկավարները։"),
    (r"ԳՈՐԾՈՒՆԵՈՒԹՅՈՒՆԸ ԴԱԴԱՐԵՑՆԵԼՈՒ", "Նախկին համայնքապետարանները դադարեցրել են գործունեությունը։"),
    (r"ԱՇԽԱՏԱԿԱԶՄԸ ՀԻՄՆԱԴՐԵԼՈՒ", "Ստեղծվել է միավորված համայնքի նոր համայնքապետարանը։"),
    (r"ՎԱՐՁԱՏՐՈՒԹՅԱՆ ՉԱՓԸ", "Որոշվել է համայնքի ղեկավարի աշխատավարձը։"),
    (r"ՏԵՂԱԿԱԼԻ ՊԱՇՏՈՆՈՒՄ ՆՇԱՆԱԿԵԼՈՒ", "Նշանակվել է համայնքի ղեկավարի տեղակալ։"),
    (r"ԱՇԽԱՏՈՂՆԵՐԻ ՔԱՆԱԿԸ|ՀԱՍՏԻՔԱՑՈՒՑԱԿ", "Հաստատվել է, թե քանի աշխատող կունենա համայնքապետարանը և ինչ դրույքաչափերով։"),
    (r"ԳՈՐԾՈՂՈՒԹՅՈՒՆԸ ԿԱՍԵՑՆԵԼՈՒ", "Կասեցվել է նախկին համայնքի ավագանու որոշման գործողությունը։"),
    (r"ԲՅՈՒՋԵՆԵՐՈՒՄ ՓՈՓՈԽՈՒԹՅՈՒՆ", "Փոփոխվել են նախկին համայնքների բյուջեները։"),
    (r"ԲՅՈՒՋԵՈՒՄ ՓՈՓՈԽՈՒԹՅՈՒՆ", "Փոփոխվել է համայնքի բյուջեն։"),
    (r"ՆԱԽՆԱԿԱՆ ՀԱՄԱՁԱՅՆՈՒԹՅՈՒՆ", "Ավագանին նախնական համաձայնություն է տվել ընկերության նախատեսած գործունեությանը բնակավայրի տարածքում։"),
    (r"ԱՆՀԱՏՈՒՅՑ ՏՐԱՄԱԴՐԵԼՈՒ", "Համայնքին պատկանող տարածքն անվճար տրամադրվել է կազմակերպության օգտագործմանը։"),
    (r"ԴԱՏԱԽԱԶՈՒԹՅԱՆ", "Ավագանին քննարկել է Գլխավոր դատախազության առաջարկները։"),
    (r"ՎԵՐԱՆՎԱՆԵԼՈՒ", "Համայնքային կազմակերպությունը վերանվանվել է, և փոխվել են նրա հասցեն ու կանոնադրությունը։"),
    (r"ԿՈՅՈՒՂ.*ՍՈՒԲՎԵՆՑԻ|ՍՈՒԲՎԵՆՑԻ.*ԿՈՅՈՒՂ", "Ավագանին հավանություն է տվել կոյուղու կառուցման համար պետական համաֆինանսավորման (սուբվենցիայի) հայտին։"),
    (r"ՍՈՒԲՎԵՆՑԻ", "Ավագանին հավանություն է տվել պետական համաֆինանսավորման (սուբվենցիայի) հայտին։"),
    (r"ԱՆՎԱՆԱՓՈԽ", "Փողոցը վերանվանվել է։"),
    (r"ԲՅՈՒՋԵ", "Որոշում համայնքի բյուջեի մասին։"),
]


def plain_head(rec):
    if rec.get("role") == "appoint" and rec.get("settlements"):
        who = f"՝ {rec['person']}" if rec.get("person") else ""
        return f"{loc_of(rec['settlements'][0])} վերանշանակվել է վարչական ղեկավար{who}։"
    if rec.get("role") == "release" and rec.get("settlements"):
        return f"{gen_of(rec['settlements'][0])} վարչական ղեկավարի պաշտոնակատարն ազատվել է պաշտոնից։"
    t = rec["title"].upper()
    for pattern, text in HEAD_PLAIN:
        if re.search(pattern, t):
            return text
    return None


def plain_council(title):
    t = title.upper()
    for pattern, text in COUNCIL_PLAIN:
        if re.search(pattern, t):
            return text
    return None


def add_plain(data):
    for s in data.get("settlements", []):
        s["gen"], s["loc"] = gen_of(s["name"]), loc_of(s["name"])
    for d in data.get("head", []):
        p = plain_head(d)
        if p:
            d["plain"] = p
    for d in data.get("decisions", []):
        p = plain_council(d["title"])
        if p:
            d["plain"] = p


# ---------------------------------------------------------------------------
# What is new in this run, for notifications (scripts/notify_telegram.py).
NEWS = ROOT / "data" / "news.json"
SUBV = ROOT / "data" / "subventions.json"   # scripts/build_subventions.py
DOTS = ROOT / "data" / "dotations.json"     # scripts/build_dotations.py


def lot_title(l):
    if l.get("kind") == "land":
        area = f"{str(round(l['area_ha'], 4)).replace('.', ',')} հա " if l.get("area_ha") else ""
        return f"{area}{(l.get('purpose') or '') + ' նշանակության ' if l.get('purpose') else ''}հողամաս".strip()
    return l.get("item") or "Շարժական գույք"


def merge_subventions(data):
    """Puts data/subventions.json into the site data. A Government decision that was not on the
    site before becomes a news item (none on the first run, so that old decisions are not sent)."""
    if not SUBV.exists():
        return []
    try:
        sv = json.loads(SUBV.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"subventions.json not read: {e}", file=sys.stderr)
        return []
    before = data.get("subventions")
    seen = {(p["id"], g["no"], g["date"]) for p in (before or {}).get("projects", []) for g in p.get("gov", [])}
    data["subventions"] = sv
    if before is None:
        return []
    items = []
    for p in sv.get("projects", []):
        for g in p.get("gov", []):
            if (p["id"], g["no"], g["date"]) in seen:
                continue
            amd = f" — {g['amd']:,} դրամ".replace(",", "\u00a0") if g.get("amd") else ""
            items.append({"kind": "subvention", "label": f"Կառավարության որոշում {g['no']}", "date": g["date"],
                          "title": f"Պետական համաֆինանսավորում (սուբվենցիա)՝ {p.get('short') or p['title']}{amd}",
                          "url": g["url"], "settlements": p.get("settlements") or []})
    return items


def merge_dotations(data):
    """Puts data/dotations.json into the site data. A budget year that was not on the site before
    becomes a news item (none on the first run)."""
    if not DOTS.exists():
        return []
    try:
        dot = json.loads(DOTS.read_text(encoding="utf-8"))
    except Exception as e:
        print(f"dotations.json not read: {e}", file=sys.stderr)
        return []
    before = data.get("dotations")
    data["dotations"] = dot
    if before is None:
        return []
    items = []
    for y, v in sorted(dot.get("years", {}).items()):
        if y in before.get("years", {}):
            continue
        parts = ", ".join(f"{c['name']}՝ {c['amd']:,} դրամ".replace(",", "\u00a0") for c in v["communities"])
        d = v["decision"]
        items.append({"kind": "dotation", "label": f"Կառավարության որոշում {d['no']}", "date": d["date"],
                      "title": f"{y} թ. ֆինանսական համահարթեցման դոտացիա. {parts}", "url": d["url"], "settlements": []})
    return items


def build_news(new_dec, new_head, new_proc, new_ann, new_lots, changed_lots, old_problems, problems):
    items = []
    add = lambda kind, label, d, title, url, sett: items.append(
        {"kind": kind, "label": label, "date": d, "title": title, "url": url, "settlements": sett or []})
    for d in new_dec:
        add("council", f"Ավագանու որոշում {d['no']}", d["date"], plain_council(d["title"]) or d["title"], d["url"], d.get("settlements"))
    for d in new_head:
        add("head", f"Համայնքի ղեկավարի որոշում {d['no']}", d["date"], plain_head(d) or d["title"], d["url"], d.get("settlements"))
    for x in new_proc:
        add("proc", x.get("section_short") or "Գնման հայտարարություն", x["date"], x["title"], x["url"], x.get("settlements"))
    for a in new_ann:
        add("announcement", "Հայտարարություն", a["date"], a["title"], a["url"], a.get("settlements"))
    for l in new_lots:
        add("auction", "Նոր աճուրդ", (l.get("start") or "")[:10], f"{lot_title(l)}, մեկնարկային գինը՝ {l.get('start_price', 0):,} ֏".replace(",", " "),
            l["url"], l.get("settlements"))
    recent = (date.today() - timedelta(days=30)).isoformat()
    for l in changed_lots:
        # only fresh sales are news (older lots whose status is only now read correctly are not)
        if l.get("status") == "sold" and (l.get("start") or "")[:10] >= recent:
            add("auction", "Աճուրդի լոտը վաճառվել է", (l.get("start") or "")[:10],
                f"{lot_title(l)}, {(l.get('sold_price') or l.get('start_price') or 0):,} ֏".replace(",", " "), l["url"], l.get("settlements"))
    if problems is not None:
        before = {x["id"]: x for x in old_problems or []}
        for x in problems:
            old = before.get(x["id"])
            where = [x["settlement"]] if x.get("settlement") else []
            if not old:
                add("problem", "Նոր ահազանգ պաշտոնական համակարգում", x["date"], x["cat"], x["url"], where)
            elif x.get("closed") and not old.get("closed"):
                add("problem", "Ահազանգը լուծված է նշվել", x["closed"], x["cat"], x["url"], where)
    return {"date": date.today().isoformat(), "items": items}


def write(data):
    data["updated"] = stamp()
    DATA.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    JS.write_text("window.SITE = " + json.dumps(data, ensure_ascii=False) + ";\n", encoding="utf-8")
    write_ics(data)


def main():
    data = json.loads(DATA.read_text(encoding="utf-8"))
    names = [s["name"] for s in data["settlements"]]
    known = {d["no"] for d in data["decisions"]}
    new_dec, new_ses, new_proc = [], [], []
    # each source on its own: if one site is down, the other still updates
    try:
        new_dec = fetch_decisions(names, known)
        new_ses = fetch_sessions({s["date"] for s in data["sessions"]})
        data["decisions_checked"] = yeg_stamp()
    except Exception as e:
        print(f"yeghegnadzor.am not reachable: {e}", file=sys.stderr)
    new_ann = []
    try:
        new_ann = fetch_announcements(names, {a["id"] for a in data.get("announcements", [])})
    except Exception as e:
        print(f"announcements not reachable: {e}", file=sys.stderr)
    try:
        new_proc = fetch_procurement(names, {p["id"] for p in data.get("procurement", [])})
        data["procurement_checked"] = stamp()
    except Exception as e:
        print(f"gnumner.minfin.am not reachable: {e}", file=sys.stderr)
    new_head, problems = [], None
    try:
        new_head = fetch_head_decisions(names, {d["no"] for d in data.get("head", [])})
        data["head_checked"] = yeg_stamp()
    except Exception as e:
        print(f"head decisions not reachable: {e}", file=sys.stderr)
    try:
        problems = fetch_problems(data["settlements"])
    except Exception as e:
        print(f"problem register not reachable: {e}", file=sys.stderr)
    new_lots, changed_lots = [], []
    try:
        new_lots, changed_lots = fetch_eauctions(names, {l["id"]: l for l in data.get("auctions", [])})
        data["auctions_checked"] = stamp()
    except Exception as e:
        print(f"e-auctions.am not reachable: {e}", file=sys.stderr)
    # announcements: a session notice with a date becomes an upcoming session
    data.setdefault("announcements", [])
    for a in new_ann:
        data["announcements"].insert(0, a)
        if a["kind"] == "session" and a.get("when"):
            if not any(u["date"] == a["when"] for u in data.setdefault("upcoming", [])):
                kind = "Արտահերթ նիստ" if "ԱՐՏԱՀԵՐԹ" in a["title"].upper() else "Նիստ"
                data["upcoming"].append({"date": a["when"], "time": a.get("time"), "type": kind,
                                         "place": "Եղեգնաձորի համայնքապետարան", "source": "Հայտարարություն",
                                         "url": a["url"]})
    today = date.today().isoformat()
    data["upcoming"] = sorted([u for u in data.get("upcoming", []) if u["date"] >= today], key=lambda u: u["date"])
    # auctions: new lots first, changed ones (e.g. now sold) replace the stored record
    by_id = {l["id"]: l for l in data.get("auctions", [])}
    for l in changed_lots:
        by_id[l["id"]] = {**by_id.get(l["id"], {}), **{k: v for k, v in l.items() if v is not None}}
    for l in new_lots:
        by_id[l["id"]] = l
    data["auctions"] = sorted(by_id.values(), key=lambda l: (l.get("start") or "", l["id"]), reverse=True)
    fix_lot_places(data["auctions"])
    for s in new_ses:
        data["sessions"].append(s)
    data["sessions"].sort(key=lambda s: s["date"])
    for i, s in enumerate(data["sessions"], 1):
        s["n"] = i
    by_date = {s["date"]: s["n"] for s in data["sessions"]}
    for d in new_dec:
        d["session"] = by_date.get(d["date"])
        data["decisions"].append(d)
    data["decisions"].sort(key=lambda d: (d["date"], int(re.match(r"\d+", d["no"]).group())))
    data["procurement"] = sorted(new_proc + data.get("procurement", []), key=lambda x: x["date"], reverse=True)
    data["head"] = sorted(new_head + data.get("head", []), key=lambda d: (d["date"], head_num(d["no"])), reverse=True)
    data["admin_heads"] = admin_heads(data["head"])
    add_plain(data)
    budget_status(data)
    news = build_news(new_dec, new_head, new_proc, new_ann, new_lots, changed_lots, data.get("problems"), problems)
    news["items"] += merge_subventions(data)
    news["items"] += merge_dotations(data)
    if problems is not None:
        data["problems"] = problems
        data["problems_checked"] = yeg_stamp()
    write(data)
    NEWS.write_text(json.dumps(news, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"new decisions: {len(new_dec)}, new sessions: {len(new_ses)}, new notices: {len(new_proc)}, "
          f"new announcements: {len(new_ann)}, new lots: {len(new_lots)}, changed lots: {len(changed_lots)}, "
          f"new head decisions: {len(new_head)}, problems: {len(problems) if problems is not None else 'n/a'}")
    for d in new_dec:
        print(" ", d["no"], d["date"], d["settlements"], d["title"][:80])
    return 0


if __name__ == "__main__":
    sys.exit(main())
