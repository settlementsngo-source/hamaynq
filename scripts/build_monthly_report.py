#!/usr/bin/env python3
"""Monthly summary of the Yeghegnadzor community: all 32 settlements at a glance.

Run by the daily "Update data" workflow with --auto. On the 1st of each month (Yerevan time) it
sums up the month before; December is summed up on 31 December, a day off, so that the year's
summary comes before the holidays. Once per month, it counts the council decisions, head
decisions and procurement notices by settlement and writes
  hashvetvutyun/YYYY-MM-card.html  the summary as one picture, 1080 px wide
  hashvetvutyun/YYYY-MM.png        that picture (made by Chrome; needs the playwright package)
  data/report.json                 what the worker needs to send it (Telegram and e-mail)
The worker first sends it to the NGO only; the NGO's tap on "send to everyone" releases it.

Period: the whole month (December: 1-30, as the summary is made on the 31st). If documents dated
after the previous summary's period but before this month have come in since (e.g. of 31 December),
the period starts the day after the previous one ended, so that nothing falls between two
summaries. The period is printed on the picture.

Every figure is counted from data/site.json; nothing is estimated. A document counts for every
settlement it names; community-wide documents (no settlement named) are in the totals only.
Manual run: python3 scripts/build_monthly_report.py --month 2026-12 [--no-png]
"""
import argparse, calendar, datetime, html, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'hashvetvutyun'
REPORT = ROOT / 'data' / 'report.json'
SITE = 'https://hamaynq.am'
FIRST = ()                             # settlements kept at the top of the summary: none, the NGO wants all of them by count, most first
BRAND = '#025b97'
MONTHS = ['հունվար', 'փետրվար', 'մարտ', 'ապրիլ', 'մայիս', 'հունիս', 'հուլիս', 'օգոստոս', 'սեպտեմբեր', 'հոկտեմբեր', 'նոյեմբեր', 'դեկտեմբեր']
OF = [m + 'ի' for m in MONTHS]          # «դեկտեմբերի»
COLS = [('council', 'Ավագանու որոշումներ'), ('head', 'Ղեկավարի որոշումներ'), ('proc', 'Գնումների հրապարակումներ')]


def today():
    return (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=4)).date()


def period_text(a, b):
    if (a.year, a.month) == (b.year, b.month):
        days = f'{a.day}' if a.day == b.day else f'{a.day}–{b.day}'
        return f'{days} {OF[a.month - 1]} {a.year} թ.'
    ya = f' {a.year}' if a.year != b.year else ''
    return f'{a.day} {OF[a.month - 1]}{ya} – {b.day} {OF[b.month - 1]} {b.year} թ.'


def figures(data, start, end):
    s, e = start.isoformat(), end.isoformat()
    inside = lambda d: bool(d) and s <= d[:10] <= e
    rows = {
        'council': [x for x in data.get('decisions', []) if inside(x.get('date'))],
        'head': [x for x in data.get('head', []) if inside(x.get('date'))],
        'proc': [x for x in data.get('procurement', []) if inside(x.get('date'))],
    }
    names = [x['name'] for x in data['settlements']]
    per = {n: {k: 0 for k, _ in COLS} for n in names}
    for k, lst in rows.items():
        for x in lst:
            for n in set(x.get('settlements') or []):
                if n in per:
                    per[n][k] += 1
    for n in per:
        per[n]['total'] = sum(per[n][k] for k, _ in COLS)
    pinned = [n for n in FIRST if n in per]
    # most documents first; on equal counts Շատին comes first (as everywhere on the site), then the site's order
    rest = sorted((n for n in names if n not in pinned), key=lambda n: (-per[n]['total'], n != 'Շատին', names.index(n)))
    order = pinned + rest
    return {
        'council': len(rows['council']), 'head': len(rows['head']), 'proc': len(rows['proc']),
        'sessions': sum(1 for x in data.get('sessions', []) if inside(x.get('date'))),
        'open_problems': sum(1 for p in data.get('problems', []) if not p.get('closed')),
        'per': per, 'order': order, 'pinned': len(pinned), 'none': [n for n in order if per[n]['total'] == 0],
    }


def card_html(f, title, period, fonts, logo):
    e = html.escape
    top = max([f['per'][n][k] for n in f['order'] for k, _ in COLS] + [1])   # one scale for the three columns
    bar_w = 170
    rows = ['<div class="row hd"><span class="nm"></span>' + ''.join(f'<span class="col"><b>{e(t)}</b></span>' for _, t in COLS)
            + '<span class="tot">Ընդամենը</span></div>']
    for i, n in enumerate(f['order']):
        p = f['per'][n]
        cells = []
        for k, _ in COLS:
            v = p[k]
            w = max(5, round(bar_w * v / top)) if v else 0
            cells.append(f'<span class="col">{f"<span class=bar style=width:{w}px></span>" if v else "<span class=zero></span>"}<span class="v">{v}</span></span>')
        cls = ' pin' if i < f['pinned'] else ''                    # the pinned rows in bold, with no line under them
        rows.append(f'<div class="row{cls}"><span class="nm">{e(n)}</span>{"".join(cells)}<span class="tot">{p["total"]}</span></div>')
    tiles = [
        (f['council'], 'ավագանու որոշում', f"{f['sessions']} նիստ" if f['sessions'] else ''),
        (f['head'], 'ղեկավարի որոշում', ''),
        (f['proc'], 'գնումների հրապարակում', ''),
        (f['open_problems'], 'բաց խնդիր', 'համայնքի կայքում գրանցված'),
    ]
    tiles_html = ''.join(f'<div class="tile"><b>{v}</b><span>{e(l)}</span>{f"<i>{e(s)}</i>" if s else ""}</div>' for v, l, s in tiles)
    none_html = (f'<p class="none"><b>Այս ժամանակահատվածում ոչ մի փաստաթուղթ չի վերաբերել՝</b> {e(", ".join(f["none"]))}։</p>' if f['none']
                 else '<p class="none"><b>Բոլոր 32 բնակավայրերը նշված են առնվազն մեկ փաստաթղթում։</b></p>')
    return f'''<!doctype html><html lang="hy"><head><meta charset="utf-8"><title>{e(title)}, ամսական ամփոփում</title>
<meta name="robots" content="noindex">
<style>
@font-face {{ font-family: "Noto Sans Armenian"; src: url("{fonts}/noto-sans-armenian-latin-wght-normal.woff2") format("woff2"); font-weight: 100 900; }}
@font-face {{ font-family: "Noto Sans Armenian"; src: url("{fonts}/noto-sans-armenian-armenian-wght-normal.woff2") format("woff2"); font-weight: 100 900; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #fff; font-family: "Noto Sans Armenian", sans-serif; color: #1e2124; }}
.card {{ width: 1080px; padding: 52px 60px 44px; }}
.head {{ display: flex; justify-content: space-between; align-items: center; }}
.head img {{ height: 54px; }}
.head span {{ font-size: 22px; color: #5b6570; font-weight: 600; }}
h1 {{ font-size: 52px; line-height: 1.1; margin: 34px 0 10px; color: {BRAND}; }}
.period {{ display: inline-block; font-size: 22px; font-weight: 600; background: #e4eff8; color: #0b3f66; border-radius: 6px; padding: 4px 12px; margin: 0 0 10px; }}
.sub {{ font-size: 22px; color: #5b6570; margin: 0 0 28px; }}
.tiles {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-bottom: 36px; }}
.tile {{ background: #f1f6fa; border-radius: 10px; padding: 18px 18px 16px; }}
.tile b {{ display: block; font-size: 46px; line-height: 1; color: {BRAND}; }}
.tile span {{ display: block; font-size: 19px; margin-top: 8px; font-weight: 600; }}
.tile i {{ display: block; font-style: normal; font-size: 15px; color: #5b6570; margin-top: 2px; }}
h2 {{ font-size: 27px; margin: 0 0 4px; }}
.note {{ font-size: 17px; color: #5b6570; margin: 0 0 16px; }}
.row {{ display: flex; align-items: center; height: 27px; }}
.row.sep {{ margin-bottom: 9px; padding-bottom: 9px; height: 36px; border-bottom: 1px solid #dfe5ea; }}
.row.pin .nm {{ font-weight: 700; }}
.nm {{ width: 170px; text-align: right; padding-right: 14px; font-size: 18px; flex: none; }}
.col {{ width: 240px; flex: none; display: flex; align-items: center; padding-left: 12px; border-left: 1px solid #e6ebef; height: 100%; }}
.tot {{ width: 70px; flex: none; text-align: right; font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }}
.row.hd {{ height: auto; align-items: flex-end; padding-bottom: 8px; }}
.row.hd .col {{ border-left: 0; font-size: 16px; line-height: 1.25; color: #3a434b; }}
.row.hd .tot {{ font-size: 16px; color: #3a434b; }}
.bar {{ height: 15px; background: {BRAND}; border-radius: 0 4px 4px 0; flex: none; }}
.zero {{ width: 6px; height: 6px; border-radius: 50%; background: #b9c3cc; flex: none; margin-left: 2px; }}
.v {{ font-size: 17px; padding-left: 10px; color: #3a434b; font-variant-numeric: tabular-nums; }}
.none {{ font-size: 19px; margin: 26px 0 0; line-height: 1.45; }}
.foot {{ margin-top: 26px; padding-top: 16px; border-top: 1px solid #dfe5ea; font-size: 15px; color: #5b6570; line-height: 1.5; }}
.foot b {{ color: #1e2124; }}
</style></head><body><div class="card">
<div class="head"><img src="{logo}" alt=""><span>hamaynq.am</span></div>
<h1>{e(title)}</h1>
<p class="period">Ժամանակահատված՝ {e(period)}</p>
<p class="sub">Եղեգնաձոր համայնքի ամսական ամփոփում · 32 բնակավայր</p>
<div class="tiles">{tiles_html}</div>
<h2>Փաստաթղթեր՝ ըստ բնակավայրերի</h2>
<p class="note">Քանի փաստաթղթում է նշված բնակավայրը</p>
{''.join(rows)}
{none_html}
<div class="foot">Մեկ փաստաթուղթը կարող է վերաբերել մի քանի բնակավայրի։ Ամբողջ համայնքին վերաբերող փաստաթղթերը ներառված են վերևի թվերում, բայց ոչ բնակավայրերի տողերում։<br>
Աղբյուրներ՝ yeghegnadzor.am, gnumner.minfin.am · <b>«Բնակավայրերի համաչափ զարգացում» ՀԿ</b></div>
</div></body></html>'''


def screenshot(card, png):
    from playwright.sync_api import sync_playwright          # pip install playwright; uses the installed Chrome
    chrome = shutil.which('google-chrome') or shutil.which('google-chrome-stable') or shutil.which('chromium')
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome, args=['--no-sandbox']) if chrome else p.chromium.launch()
        page = b.new_page(viewport={'width': 1080, 'height': 1000}, device_scale_factor=1)
        page.goto(card.resolve().as_uri())
        page.wait_for_timeout(1200)                            # fonts
        page.locator('.card').screenshot(path=str(png))
        b.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--auto', action='store_true', help='on the 1st of the month (December: the 31st), once')
    ap.add_argument('--month', help='YYYY-MM: build this month now (a manual run)')
    ap.add_argument('--no-png', action='store_true')
    a = ap.parse_args()
    t = today()
    prev = json.loads(REPORT.read_text(encoding='utf-8')) if REPORT.exists() else {}
    data = json.loads((ROOT / 'data' / 'site.json').read_text(encoding='utf-8'))
    day = datetime.timedelta(days=1)
    if a.month:
        y, m = map(int, a.month.split('-'))
        start = datetime.date(y, m, 1)
        end = min(t - day, datetime.date(y, m, calendar.monthrange(y, m)[1]))
    elif a.auto:
        if t.month == 12 and t.day == 31:                     # December: on the 31st, a day off
            y, m = t.year, 12
        elif t.day == 1:                                      # any other month: on the 1st of the next one
            y, m = (t - day).year, (t - day).month
        else:
            print('Not a summary day (the 1st of the month, or 31 December).'); return 0
        if prev.get('month') == f'{y:04d}-{m:02d}':
            print('This month\'s summary is already made.'); return 0
        start, end = datetime.date(y, m, 1), t - day
        if prev.get('end'):                                   # documents that came in after the previous summary
            after = datetime.date.fromisoformat(prev['end']) + day
            if start - datetime.timedelta(days=7) <= after < start:
                late = [x for k in ('decisions', 'head', 'procurement') for x in data.get(k, [])
                        if after.isoformat() <= (x.get('date') or '')[:10] < start.isoformat()]
                if late:
                    start = after
    else:
        ap.error('use --auto or --month')
    month = f'{y:04d}-{m:02d}'
    f = figures(data, start, end)
    title = f'{MONTHS[m - 1].capitalize()} {y}'
    period = period_text(start, end)
    OUT.mkdir(exist_ok=True)
    card = OUT / f'{month}-card.html'
    card.write_text(card_html(f, title, period, '../fonts', '../assets/logo-header.svg'), encoding='utf-8')
    png = OUT / f'{month}.png'
    if not a.no_png:
        try:
            screenshot(card, png)
        except Exception as ex:                                 # no picture, no summary: the worker sends nothing
            print('The picture could not be made:', ex, file=sys.stderr); return 1
    report = {
        'id': f'{month}.{datetime.datetime.now(datetime.timezone.utc).strftime("%d%H%M")}',
        'month': month, 'title': title, 'period': period, 'start': start.isoformat(), 'end': end.isoformat(),
        'image': f'{SITE}/hashvetvutyun/{month}.png',
        'council': f['council'], 'sessions': f['sessions'], 'head': f['head'], 'proc': f['proc'],
        'open_problems': f['open_problems'], 'none': f['none'],
        'per': {n: f['per'][n] for n in f['order']},
    }
    if not a.no_png:
        REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'per'}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
