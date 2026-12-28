"""One page per settlement: bnakavayr/<slug>.html, written from data/site.json every day.

Each page is complete without JavaScript (search engines and link previews read it as it is):
the settlement's facts, council and community head decisions, procurement, subvention projects,
auctions, the problems registered on yeghegnadzor.am and the state list of monuments.
Figures are counted from the stored records only. The sitemap gets one line per page.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://hamaynq.am/"
OUT = ROOT / "bnakavayr"
MERGER = "2026-11-11"
GROUPS = {"y": "Եղեգնաձոր", "a": "Արենի", "e": "Եղեգիս"}
NB = "\u00a0"
MAIN_DOC = ("Բաց մրցույթ", "Գնանշման հարցում", "Հայտարարություն", "ՀՈԱԿ/ՊՈԱԿ գնում")

esc = lambda s: html.escape(str(s or ""), quote=True)


def day(iso):
    return ".".join(reversed(str(iso)[:10].split("-"))) if iso else ""


def num(n, dec=0):
    s = f"{n:,.{dec}f}".replace(",", NB)
    return s


def money(n):
    return num(n) + NB + "֏"


def js_object(path, name):
    t = path.read_text(encoding="utf-8")
    return json.loads(t[t.index("=") + 1:].strip().rstrip(";"))


def pcode(p):
    c = re.sub(r"[«»\"\s]", "", p.get("code") or "")
    return "" if not c or re.search("լրացնել", c, re.I) else c


def proc_groups(items):
    groups = {}
    for p in items:
        key = ("c" + pcode(p)) if pcode(p) else ("i" + p["id"])
        groups.setdefault(key, []).append(p)
    out = []
    for docs in groups.values():
        main = next((p for p in docs if p.get("section_short") in MAIN_DOC), docs[-1])
        out.append({"main": main, "docs": docs, "code": pcode(main), "date": max(p["date"] for p in docs)})
    return sorted(out, key=lambda g: g["date"], reverse=True)


def lot_text(a):
    if a.get("kind") == "land":
        parts = [num(a["area_ha"], 4).rstrip("0").rstrip(",.") .replace(".", ",") + NB + "հա" if a.get("area_ha") else "",
                 ((a["purpose"] + " նշանակության ") if a.get("purpose") else "") + (f"{a['plots']} հողամաս" if (a.get("plots") or 1) > 1 else "հողամաս"),
                 a.get("function") or ""]
        return ", ".join(x for x in parts if x)
    return a.get("item") or "Շարժական գույք"


def lot_status(a):
    if a.get("status") == "sold":
        return f"Վաճառվել է՝ {money(a.get('sold_price') or a.get('start_price') or 0)}"
    if a.get("status") == "open":
        return f"Ընթացքում է. մեկնարկային գինը՝ {money(a.get('start_price') or 0)}"
    return f"Չի վաճառվել. մեկնարկային գինը՝ {money(a.get('start_price') or 0)}"


def rows(items):
    return '<ul class="rows proc-rows sp-rows">' + "".join(items) + "</ul>"


def section(sid, title, count, body, empty, more=""):
    head = f'<h2 id="{sid}-title">{esc(title)} <span class="sp-n">{count}</span></h2>'
    inner = body if count else f'<p class="sp-empty">{esc(empty)}</p>'
    return (f'    <section class="sp-sec" id="{sid}" aria-labelledby="{sid}-title">\n      <div class="wrap">{head}{inner}{more}</div>\n    </section>\n')


def build_page(s, data, mons, photos, head_tpl, tail_tpl, join_block):
    name, slug = s["name"], s["slug"]
    gen = s.get("gen") or (name + ("յի" if name.endswith("ա") else "ի"))
    has = lambda rec: name in (rec.get("settlements") or [])
    decs = sorted([d for d in data.get("decisions", []) if has(d)], key=lambda d: d["date"], reverse=True)
    heads = sorted([d for d in data.get("head", []) if has(d)], key=lambda d: d["date"], reverse=True)
    proc_docs = [p for p in data.get("procurement", []) if has(p)]
    n_docs = len(proc_docs)
    procs = proc_groups(proc_docs)
    subs = [p for p in (data.get("subventions") or {}).get("projects", []) if has(p)]
    lots = [a for a in data.get("auctions", []) if has(a)]
    probs = sorted([x for x in data.get("problems", []) if x.get("settlement") == name], key=lambda x: x["date"], reverse=True)
    mon = mons.get(name) or {}
    admin = (data.get("admin_heads") or {}).get(name)
    url = f"{SITE}bnakavayr/{slug}.html"

    # ---- head: title, description (with the counts), canonical, social preview, structured data
    counts = [(len(decs), "ավագանու որոշում"), (len(heads), "ղեկավարի որոշում"), (len(procs), "գնում")]
    said = ", ".join(f"{n} {t}" for n, t in counts if n)
    extra = [t for n, t in ((len(subs), "սուբվենցիոն ծրագրեր"), (len(lots), "աճուրդներ"), (len(probs), "գրանցված խնդիրներ"), (mon.get("n", 0), "հուշարձաններ")) if n]
    desc = (f"{name}, Եղեգնաձոր համայնք (Վայոց ձոր)։ "
            + (f"{day(MERGER)}-ից՝ {said}։ " if said else f"{day(MERGER)}-ից այս բնակավայրի անունով որոշում կամ գնում դեռ չկա։ ")
            + ("Նաև՝ " + ", ".join(extra) + "։" if extra else "")).strip()
    title = f"{name} — Եղեգնաձոր համայնքի բնակավայր | «Բնակավայրերի համաչափ զարգացում» ՀԿ"
    ld = {"@context": "https://schema.org", "@type": "Place", "name": name, "url": url,
          "containedInPlace": {"@type": "AdministrativeArea", "name": "Եղեգնաձոր համայնք, Վայոց ձորի մարզ, Հայաստան"}}
    if s.get("lat") and s.get("lon"):
        ld["geo"] = {"@type": "GeoCoordinates", "latitude": s["lat"], "longitude": s["lon"]}
    h = head_tpl
    h = re.sub(r"<title>.*?</title>", f"<title>{esc(title)}</title>", h, count=1, flags=re.S)
    h = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{esc(desc)}">', h, count=1)
    h = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">', h, count=1)
    h = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{url}">', h, count=1)
    h = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{esc(name + ". ի՞նչ է արվում բնակավայրի համար")}">', h, count=1)
    h = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{esc(desc)}">', h, count=1)
    h = h.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <base href="/">', 1)
    h = h.replace("</head>", '  <script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + "</script>\n</head>", 1)
    h = h.replace('<a class="skip" href="#main">', f'<a class="skip" href="/bnakavayr/{slug}.html#main">', 1)

    # ---- hero
    pop = f"{num(s['pop2011'])} (2011 թ. մարդահամար)" if s.get("pop2011") else "տվյալ չկա"
    dist = "համայնքի կենտրոնը" if not s.get("km") else f"{num(s['km'], 1).replace('.', ',')} կմ՝ Եղեգնաձոր քաղաքից"
    facts = [("Նախկին համայնք", GROUPS.get(s.get("group"), "")), ("Բնակչություն", pop), ("Հեռավորություն", dist)]
    if s.get("seat"):
        facts.append(("Վարչական ղեկավարի նստավայրը", s["seat"]))
    if admin:
        if admin.get("role") == "appoint":
            who = esc(admin.get("person") or "նշանակված է")
            facts.append(("Վարչական ղեկավար", f'{who}՝ <a href="{esc(admin["url"])}">N {esc(admin["no"])} որոշում, {day(admin["date"])}</a>'))
        elif admin.get("role") == "release":
            facts.append(("Վարչական ղեկավար", f'Ազատվել է պաշտոնից՝ <a href="{esc(admin["url"])}">N {esc(admin["no"])} որոշում, {day(admin["date"])}</a>'))
    facts_html = "".join(f"<div><dt>{esc(k)}</dt><dd>{v if '<a ' in str(v) else esc(v)}</dd></div>" for k, v in facts)
    kpis = [(len(decs), "ավագանու որոշում"), (len(heads), "ղեկավարի որոշում"), (len(procs), "գնում"),
            (len(subs), "սուբվենցիոն ծրագիր"), (len(probs), "գրանցված խնդիր")]
    kpi_html = "".join(f'<div><b>{n}</b><span>{esc(t)}</span></div>' for n, t in kpis)
    hero = f'''    <section class="sp-hero" aria-labelledby="ph-title">
      <div class="wrap">
        <p class="sp-crumb"><a href="bnakavayrer.html">Բնակավայրեր</a> <span aria-hidden="true">/</span> {esc(name)}</p>
        <h1 id="ph-title">{esc(name)}</h1>
        <p class="sp-lead">Եղեգնաձոր համայնքի բնակավայր, Վայոց ձորի մարզ։ Ինչ է որոշել և անում համայնքապետարանը {esc(gen)} համար՝ {day(MERGER)}-ից, երբ գումարվեց միավորված համայնքի ավագանու առաջին նիստը։</p>
        <dl class="sp-facts">{facts_html}</dl>
        <div class="proc-kpis sp-kpis">{kpi_html}</div>
        <p class="sp-actions"><a class="btn btn-dark" href="bnakavayrer.html#{esc(slug)}">Բացել քարտեզի վրա</a><a class="btn btn-line" href="ahazang.html?place={esc(name)}">Հայտնել խնդրի մասին</a></p>
      </div>
    </section>
'''

    # ---- lists
    def drow(d, code=True):
        note = f'<small class="d-note">{esc(d["note"])}</small>' if d.get("note") else ""
        text = (f'{esc(d["plain"])}<small class="official">{esc(d["title"])}</small>' if d.get("plain") else esc(d["title"])) + note
        return (f'<li><a href="{esc(d["url"])}"><code>{esc(d["no"])}</code><span>{text}</span>'
                f'<time datetime="{d["date"]}">{day(d["date"])}</time></a></li>')

    dec_html = rows([drow(d) for d in decs])
    head_html = rows([drow(d) for d in heads])

    def prow(g):
        p = g["main"]
        docs = ""
        if len(g["docs"]) > 1:
            links = "".join(f'<a href="{esc(x["url"])}">{esc(x.get("section_short") or "Հայտարարություն")}, {day(x["date"])}</a>'
                            for x in sorted(g["docs"], key=lambda x: x["date"]))
            docs = f'<p class="pg-docs">{"<span>" + esc(g["code"]) + "</span>" if g["code"] else ""}{links}</p>'
        tag = f'{len(g["docs"])} փաստաթուղթ' if len(g["docs"]) > 1 else esc(p.get("section_short") or "")
        cls = ' class="pg"' if docs else ''
        return (f'<li{cls}><a href="{esc(p["url"])}"><time datetime="{g["date"]}">{day(g["date"])}</time>'
                f'<span>{esc(p["title"])}</span><code>{tag}</code></a>{docs}</li>')

    proc_html = rows([prow(g) for g in procs])

    def srow(p):
        amd = sum((g.get("amd") or 0) for g in p.get("gov", []))
        years = "–".join(str(y) for y in (p.get("years") or [p.get("year")]))
        amount = f"{money(amd)} պետական բյուջեից" if amd > 0 else "Գումարը դեռ չկա"
        return (f'<li><a href="subvencianer.html?place={esc(name)}#subv"><time>{esc(years)}</time>'
                f'<span>{esc(p.get("short") or p.get("title"))}<small class="official">{esc(amount)}</small></span>'
                f'<code>{"Մասնակցային բյուջե" if p.get("program") == "participatory" else "Սուբվենցիա"}</code></a></li>')

    sub_html = rows([srow(p) for p in subs])
    lot_html = rows([f'<li><a href="{esc(a["url"])}"><time datetime="{(a.get("start") or "")[:10]}">{day(a.get("start"))}</time>'
                     f'<span>{esc(lot_text(a))}</span><code>{esc(lot_status(a))}</code></a></li>' for a in lots])
    prob_html = rows([f'<li><a href="{esc(x["url"])}"><time datetime="{x["date"]}">{day(x["date"])}</time>'
                      f'<span>{esc(x.get("cat") or "Խնդիր")}<small class="official">{esc(x.get("status") or "")}</small></span>'
                      f'<code>{"Լուծված" if x.get("closed") else "Բաց"}</code></a></li>' for x in probs])

    mon_html = ""
    mon_more = f'<p class="sp-more"><a href="hushardzanner.html?place={esc(name)}#list">Բոլոր հուշարձանները և լուսանկարները</a></p>' if mon.get("n") else ""
    if mon.get("items"):
        lead = f'<p class="sp-sub">{"Որից " + str(mon["rep"]) + "-ը՝ հանրապետական նշանակության։" if mon.get("rep") else "Բոլորը՝ տեղական նշանակության։"} Աղբյուրը՝ ՀՀ կառավարության 2003 թ. N 754-Ն որոշում։</p>'
        rep_tag = '<span class="rep">Հանրապետական</span>'
        items = "".join(f'<li><b>{esc(i["t"])}</b>{rep_tag if i.get("s") else ""}'
                        f'<small>{esc(" · ".join(x for x in (i.get("d"), i.get("w")) if x))}</small></li>' for i in mon["items"][:8])
        fig = ""
        ph = next((p for p in photos.values() if p.get("place") == name), None)
        if ph:
            fig = (f'<figure class="sp-photo"><img src="{esc(ph["src"])}" width="{ph["w"]}" height="{ph["h"]}" alt="{esc(ph.get("monument", "").title())}" loading="lazy" decoding="async">'
                   f'<figcaption>Լուս.՝ <a href="{esc(ph["page"])}">{esc(ph["author"])}</a>, <a href="{esc(ph["license_url"])}">{esc(ph["license"])}</a></figcaption></figure>')
        mon_html = f'{lead}<div class="sp-mon">{fig}<ul class="sett-list sett-mon">{items}</ul></div>'

    main = ("  <main id=\"main\">\n" + hero
            + section("decisions", "Ավագանու որոշումներ", len(decs), dec_html, f"{day(MERGER)}-ից ավագանին {gen} անունով որոշում չի ընդունել։")
            + section("head", "Համայնքի ղեկավարի որոշումներ", len(heads), head_html, f"{day(MERGER)}-ից համայնքի ղեկավարի որոշումներում {name} բնակավայրը նշված չէ։")
            + section("procurement", "Գնումներ", len(procs), proc_html, f"{day(MERGER)}-ից gnumner.minfin.am-ում {gen} անունով գնման հայտարարություն չկա։",
                      f'<p class="sp-sub">{n_docs} հայտարարություն՝ խմբավորված ըստ գնման ծածկագրի։</p>' if procs and n_docs > len(procs) else "")
            + section("subventions", "Սուբվենցիոն ծրագրեր", len(subs), sub_html, "Կառավարության որոշումներում և ավագանու հայտերում այս բնակավայրի համար սուբվենցիոն ծրագիր չի գտնվել։")
            + section("auctions", "Համայնքային գույքի աճուրդներ", len(lots), lot_html, "2026 թ. e-auctions.am-ում այս բնակավայրի համայնքային գույք աճուրդի չի հանվել։")
            + section("problems", "Գրանցված խնդիրներ", len(probs), prob_html, "yeghegnadzor.am-ի «Գրանցված խնդիրներ» բաժնում այս բնակավայրի համար խնդիր չկա։",
                      '<p class="sp-sub">Ներկայացնողների անունները չենք հրապարակում։</p>')
            + section("monuments", "Պատմամշակութային հուշարձաններ", mon.get("n", 0), mon_html, "Պետական ցուցակում այս բնակավայրի համար առանձին գրառում չկա։", mon_more)
            + f'    <section class="sp-sec sp-src"><div class="wrap"><p class="sv-src">Աղբյուրները՝ yeghegnadzor.am (ավագանու և ղեկավարի որոշումներ, գրանցված խնդիրներ), gnumner.minfin.am, e-gov.am, e-auctions.am, ՀՀ կառավարության N 754-Ն որոշում (հուշարձաններ), բնակչությունը՝ 2011 թ. մարդահամար։ Բնակավայրը որոշվում է փաստաթղթի տեքստից։ Էջը թարմացվում է ամեն օր. վերջին թարմացումը՝ {day(data.get("updated"))}։ Սխալ եք նկատել՝ գրեք <a href="mailto:info@hamaynq.am">info@hamaynq.am</a> կամ <a href="mailto:settlementsngo@gmail.com">settlementsngo@gmail.com</a> հասցեին։</p></div></section>\n'
            + join_block + "  </main>")
    return h + main + tail_tpl


def main():
    data = json.loads((ROOT / "data" / "site.json").read_text(encoding="utf-8"))
    mons = js_object(ROOT / "data" / "monuments.js", "MONUMENTS")
    photos = json.loads((ROOT / "data" / "photos.json").read_text(encoding="utf-8"))
    tpl = (ROOT / "bnakavayrer.html").read_text(encoding="utf-8")
    a, b = tpl.index('  <main id="main">'), tpl.index("  </main>") + len("  </main>")
    head_tpl, tail_tpl = tpl[:a], tpl[b:]
    idx = (ROOT / "index.html").read_text(encoding="utf-8")
    i = idx.index("    <!-- Invitation -->")
    join_block = idx[i:idx.index("  </main>", i)]
    OUT.mkdir(exist_ok=True)
    keep = set()
    for s in data["settlements"]:
        page = build_page(s, data, mons, photos, head_tpl, tail_tpl, join_block)
        path = OUT / f"{s['slug']}.html"
        keep.add(path.name)
        if not path.exists() or path.read_text(encoding="utf-8") != page:
            path.write_text(page, encoding="utf-8")
    # Settlements page: a plain list of links to every page, grouped by former community
    bn = ROOT / "bnakavayrer.html"
    t = bn.read_text(encoding="utf-8")
    groups = "".join(
        f'<div><h3>Նախկին {esc(GROUPS[k])} համայնք</h3><ul>'
        + "".join(f'<li><a href="bnakavayr/{x["slug"]}.html">{esc(x["name"])}</a></li>' for x in data["settlements"] if x.get("group") == k)
        + "</ul></div>" for k in GROUPS)
    block = (f'<!--sp-links--><section class="sp-sec sp-index" aria-labelledby="sp-index-title"><div class="wrap">'
             f'<h2 id="sp-index-title">Բնակավայրերի էջերը</h2><p class="sp-sub">Յուրաքանչյուր բնակավայր ունի իր էջը՝ որոշումներով, գնումներով, սուբվենցիոն ծրագրերով, աճուրդներով, խնդիրներով և հուշարձաններով։ Էջի հղումով կարող եք կիսվել։</p>'
             f'<div class="sp-links">{groups}</div></div></section><!--/sp-links-->\n')
    if "<!--sp-links-->" in t:
        t2 = re.sub(r"<!--sp-links-->.*?<!--/sp-links-->\n?", lambda m: block, t, count=1, flags=re.S)
    else:
        t2 = t.replace("    <!-- Invitation -->", "    " + block + "    <!-- Invitation -->", 1)
    if t2 != t:
        bn.write_text(t2, encoding="utf-8")
    for old in OUT.glob("*.html"):
        if old.name not in keep:
            old.unlink()
    # sitemap: the site's pages and one line per settlement page
    sm = ROOT / "sitemap.xml"
    t = sm.read_text(encoding="utf-8")
    t = re.sub(r"\n\s*<url><loc>https://hamaynq\.am/bnakavayr/[^<]+</loc>(?:<lastmod>[^<]*</lastmod>)?</url>", "", t)
    lines = "".join(f"  <url><loc>{SITE}bnakavayr/{s['slug']}.html</loc></url>\n" for s in data["settlements"])
    t = t.replace("</urlset>", lines + "</urlset>", 1)
    if t != sm.read_text(encoding="utf-8"):
        sm.write_text(t, encoding="utf-8")
    print(f"{len(keep)} settlement pages")


if __name__ == "__main__":
    main()
