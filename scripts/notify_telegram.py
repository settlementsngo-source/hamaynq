#!/usr/bin/env python3
"""Post what is new today (data/news.json, written by update_data.py) to Telegram.

Who receives what:
  * the community channel ("all") gets one digest: a section per settlement, each
    starting with a hashtag such as #Գետափ, so residents can tap it and see only
    their village's news;
  * a settlement's own channel, if one is set, gets just that settlement's section.

Settings, in data/site.json:
  "telegram": {"all": "@channel_name", "villages": {"Գետափ": "@getap_channel"}}
The community channel can also come from the TELEGRAM_CHANNEL variable.

The bot token is read only from the TELEGRAM_BOT_TOKEN environment variable
(a GitHub secret). It is never written to a file or printed. Without it the
script does nothing. The bot must be an administrator of each channel.

Items already sent are remembered in data/notified.json, so a re-run does not
post them twice. Standard library only.
"""
import html
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "data" / "site.json"
NEWS = ROOT / "data" / "news.json"
SENT = ROOT / "data" / "notified.json"
LIMIT = 3900            # Telegram allows 4096 characters per message
PER_PLACE = 8           # items listed per settlement before "and N more"
WHOLE = "Ամբողջ համայնքը"


def tag(name):
    return "#" + name.replace(" ", "_").replace("-", "_")


def day(iso):
    return ".".join(reversed(iso.split("-"))) if iso else ""


def section(name, items, link):
    head = f"<b>{html.escape(name)}</b> {tag(name if name != WHOLE else 'Եղեգնաձոր_համայնք')}"
    lines = [head]
    for x in items[:PER_PLACE]:
        lines.append(f"• <a href=\"{html.escape(x['url'], quote=True)}\">{html.escape(x['label'])}</a>"
                     f"{' (' + day(x['date']) + ')' if x.get('date') else ''}\n  {html.escape(x['title'])}")
    if len(items) > PER_PLACE:
        lines.append(f"…և ևս {len(items) - PER_PLACE}-ը")
    if link:
        lines.append(f"Բնակավայրի էջը՝ {html.escape(link)}" if name != WHOLE else f"Կայքը՝ {html.escape(link)}")
    return "\n".join(lines)


def chunks(parts, title):
    """Join sections into messages under Telegram's size limit."""
    out, cur = [], title
    for p in parts:
        if len(cur) + len(p) + 2 > LIMIT and cur != title:
            out.append(cur)
            cur = title + " (շարունակություն)"
        cur += "\n\n" + p[:LIMIT - len(title) - 40]
    if cur != title:
        out.append(cur)
    return out


def send(token, chat, text):
    body = urllib.parse.urlencode({"chat_id": chat, "text": text, "parse_mode": "HTML",
                                   "disable_web_page_preview": "true"}).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage", data=body)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            res = json.load(r)
    except urllib.error.HTTPError as e:      # keep the token out of any message
        try:
            res = json.load(e)
        except Exception:
            res = {"ok": False, "description": f"HTTP {e.code}"}
    except Exception as e:
        res = {"ok": False, "description": type(e).__name__}
    if not res.get("ok"):
        raise RuntimeError(f"Telegram refused the message for {chat}: {res.get('description')}")


def plan(site, news, sent):
    """Messages to send: [(chat, text)], and the keys of the items they carry."""
    tg = site.get("telegram") or {}
    all_chat = os.environ.get("TELEGRAM_CHANNEL") or tg.get("all") or ""
    villages = tg.get("villages") or {}
    base = site.get("site_url") or ""
    slug = {s["name"]: s["slug"] for s in site["settlements"]}
    order = [s["name"] for s in site["settlements"]]

    fresh = [x for x in news.get("items", []) if f"{x['kind']}|{x['url']}|{x['label']}" not in sent]
    by_place = {}
    for x in fresh:
        for name in (x.get("settlements") or [WHOLE]):
            by_place.setdefault(name, []).append(x)
    places = [n for n in order if n in by_place] + ([WHOLE] if WHOLE in by_place else [])
    link = lambda n: (base + "#" + slug[n]) if base and n in slug else base

    messages = []
    if all_chat and places:
        title = f"<b>Ինչ է նոր Եղեգնաձոր համայնքում՝ {day(news.get('date', ''))}</b>"
        for text in chunks([section(n, by_place[n], link(n)) for n in places], title):
            messages.append((all_chat, text))
    for n in places:
        if villages.get(n):
            messages.append((villages[n], section(n, by_place[n], link(n))))
    keys = [f"{x['kind']}|{x['url']}|{x['label']}" for x in fresh] if messages else []
    return messages, keys


def main():
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    if not token:
        print("TELEGRAM_BOT_TOKEN is not set: nothing sent.")
        return 0
    if not NEWS.exists():
        print("No data/news.json: nothing to send.")
        return 0
    site = json.loads(SITE.read_text(encoding="utf-8"))
    news = json.loads(NEWS.read_text(encoding="utf-8"))
    sent_list = json.loads(SENT.read_text(encoding="utf-8")).get("sent", []) if SENT.exists() else []
    messages, keys = plan(site, news, set(sent_list))
    if not messages:
        print("Nothing new to send (or no channel set in data/site.json → telegram).")
        return 0
    failed = 0
    for chat, text in messages:
        try:
            send(token, chat, text)
        except RuntimeError as e:
            failed += 1
            print(e, file=sys.stderr)
    if failed < len(messages):
        SENT.write_text(json.dumps({"sent": (sent_list + keys)[-3000:]}, ensure_ascii=False, indent=0) + "\n",
                        encoding="utf-8")
    print(f"sent {len(messages) - failed} of {len(messages)} messages, {len(keys)} items")
    return 1 if failed == len(messages) else 0


if __name__ == "__main__":
    sys.exit(main())
