# «Բնակավայրերի համաչափ զարգացում» ՀԿ — monitoring site (v8)

Static site: open `index.html`, or put the folder on any host. No build step.
Fonts are self-hosted in `fonts/` (Noto Sans Armenian, SIL Open Font License).

## What is new in v8: a site with pages
The one-page landing is now a site with a page for each part. The header menu leads to the pages and marks the one that is open.

| Page | What is on it |
|---|---|
| `index.html` | Home: choose your village, what each page holds, the latest council and head decisions |
| `bnakavayrer.html` | Map, settlement card, all 32 settlements, distance from the centre |
| `avagani.html` | Next council session and the sessions month by month |
| `ghekavar.html` | Head of community decisions by settlement, administrative heads |
| `gnumner.html` | 2027 budget, procurement, community property auctions |
| `subvencianer.html` | The yearly equalization dotation; subvention projects: the council's application, the Government's decision and the state's share, the procurement |
| `ahazang.html` | Report a problem, the problem register |
| `mer-masin.html` | How we work, what guides us, contact and joining |
| `404.html` | Page not found |

- Old village links and QR codes (`hamaynq.am/#getap`) still work: the home page sends them on to `bnakavayrer.html#getap`.
- Links in a settlement card carry the village: `gnumner.html?place=Գետափ`, `ghekavar.html?place=…`, `ahazang.html?place=…`, `gnumner.html?auc=…#auc` open those lists already filtered.
- `robots.txt` and `sitemap.xml` list the pages for search engines.
- Each page's JavaScript-drawn parts are pre-rendered into its HTML (`prerender_pages.py` in the build folder), so every page also reads without JavaScript.

## What was new in v7
1. **Each settlement has its own address.** The site's address + `#` + the settlement's Latin name opens its card, e.g. `…#getap`, `…#malishka` (the Armenian name works too: `…#Գետափ`). The slugs are in `data/site.json` (`settlements[].slug`). The card has «Կիսվել հղումով» (share or copy the link), «QR կոդ» and «Տպելու թերթիկ».
2. **A4 sheets for the village notice board.**
   - *Permanent sheet* — `poster.html#getap` (all 32: `poster.html#all`). No dates and no figures, so it never goes out of date: the village name, a large QR code to the village's page (which the site refreshes every day), what the page shows, and how to report a problem. Print once, laminate, hang. Reprint only if the site's address changes.
   - *Monthly summary* (optional) — `poster.html#getap:amis` (all 32: `poster.html#all:amis`): what was decided and announced for the village since the merger, its administrative head, the next council session and the same QR code.
   Print from the browser: A4, margins «None», background graphics on. Ready PDFs of both were delivered separately.
3. **Telegram notifications by village.** `scripts/update_data.py` now also writes `data/news.json` (what is new in this run, with the settlements). `scripts/notify_telegram.py` posts it: a daily digest to the community channel, with a hashtag per village (#Գետափ, #Մալիշկա…), and a village's own section to that village's channel if one is set. Set-up:
   - create a channel (and, if wanted, channels for single villages) and a bot with @BotFather; make the bot an administrator of each channel;
   - in GitHub: Settings → Secrets and variables → Actions → Secret `TELEGRAM_BOT_TOKEN` (the token; never in a file or a chat), Variable `TELEGRAM_CHANNEL` (e.g. `@yeghegnadzor_hamaynq`);
   - optional village channels in `data/site.json`: `"telegram": {"all": "@…", "villages": {"Գետափ": "@…"}}`. Once a channel is set, the site shows a Telegram link in the footer, the settlement cards and the printed sheets.
   Sent items are remembered in `data/notified.json`, so a re-run does not post twice.
4. **Moving the site.** QR codes and shared links use `site_url` in `data/site.json` (now the Claude page). On GitHub Pages (`*.github.io`) the page's own address is used automatically; for another domain, put it in `site_url` and print the sheets again.

5. **Plain words.** Every decision has one plain sentence (`plain` in `data/site.json`), chosen by the kind of decision from its official title by fixed rules in `scripts/update_data.py` (`HEAD_PLAIN`, `COUNCIL_PLAIN`); nothing is added that the title does not say, and the official title is shown under it. A new kind of decision that matches no rule shows only its official title until a rule is added. Each settlement card opens with a short line of facts built from the data: decisions and procurement notices since the merger, the administrative head, open reports. The monthly sheet and Telegram messages use the plain sentences too.

6. **«Ընտրեք Ձեր բնակավայրը».** The top of the page (right of the headline; on a phone, right under it) has the 32 villages as buttons, grouped by former community. The chosen village (or the one opened from a QR code) is remembered in the visitor's browser only (`localStorage`: `bhz-my`, and `bhz-seen-<slug>` for what was already seen); next time the page opens with that village's card selected, and items added since the last visit are marked «Նոր». Nothing is sent anywhere.

## What is new in v6
1. **Community head's decisions.** All decisions of the head of the merged community since 14.11.2026 (171 on 16.12.2026) from yeghegnadzor.am («Համայնքի ղեկավարի որոշումներ», `dt=Voroshum`). A title rarely names the place, so the updater opens each decision and reads the settlement from its text («գյուղ Գլաձոր», «Արփի բնակավայրի», «քաղաք Եղեգնաձոր»); people's names and street names are not mistaken for settlements. Grouped by subject (addresses, land and property, legalisation of unauthorised buildings, staff, permits, amendments, social). New panel, a «Ղեկավար» map layer and a section in each settlement card.
2. **Administrative heads.** For each settlement: the head re-appointed by decision (with name, date and decision), or "the acting head was released on 15.12.2026 and no new appointment has been published", or "not yet mentioned". Shown in the panel and in the settlement card.
3. **Residents' reports.** A form that composes the report (settlement, subject, address, description) and sends the resident to the municipality's own register «Գրանցել խնդիր» (text copied to the clipboard), or opens an e-mail to the municipality's official addresses, or e-request.am. The form stores nothing and sends nothing by itself. Next to it, the public list of problems registered on yeghegnadzor.am («Գրանցված խնդիրներ», `dt=R_Problems`) with status and days to resolution; it is re-read every day. Reporters' names are never copied.
4. **NGO e-mail.** settlementsngo@gmail.com is in `data/site.json` (`ngo.email`). It gets a copy of every report sent by e-mail (the resident can remove it), the «Գրեք մեզ» form now opens the visitor's mail program with a ready message to it, and it is shown in the footer.
5. **Privacy.** Private persons' names in head decision titles are replaced by «քաղաքացի» / «աշխատակից»; only officials appointed as a settlement's administrative head keep their name. Full texts stay one click away on the official site.

## Logo (v5.1)
The NGO's logo (its original picture, redrawn clean on 22.12.2026: hands, map of Armenia, eternity sign with the scales of justice) is in the header and footer (`assets/logo-header.svg`), with `favicon.ico`, `favicon.svg` and `apple-touch-icon.png` at the root. The full logo package (all versions, social images, usage rules) is delivered separately. The site's own colours are unchanged.

## What is new in v5
1. **Next council session.** The timeline opens with the next session's date and time (now 11.02.2027, 18:30, set by council decision N 5-Ա), a countdown, the source, and an "add to calendar" button (`data/sessions.ics`). The session also appears as a planned entry in the month-by-month timeline.
2. **Open announcements.** Items from yeghegnadzor.am's announcements page published after 11.11.2026 (vacancies, hearings, session notices, auctions). A notice of an extraordinary session with a date becomes an upcoming session automatically.
3. **Community property auctions.** Lots of Yeghegnadzor, Areni and Yeghegis communities on e-auctions.am (the official state auction site, "ՀՀ համայնքներ" section): status, starting and final price, bids, area, purpose, settlement. Summary by settlement, filters, a map layer, and a section in each settlement card. No auction has been announced since the merger (checked 16.12.2026); the 63 lots shown are the former communities' 2026 auctions.

## What was new in v4
1. **Settlement card.** Click any of the 32 settlements on the map, in the list under it, in the distance chart or in the timeline: the card shows population (2011 census), straight-line distance from Yeghegnadzor, the seat of the administrative head (council decision N 09-Ա), the decisions that name the settlement, procurement notices that name it, and the 2027 budget status.
2. **Distances.** Ranked chart of all 31 settlements by distance from Yeghegnadzor, with averages per former community.
3. **Timeline.** Council sessions and decisions month by month, with links to each decision, session page and video.
4. **Daily update.** `scripts/update_data.py` reads new decisions, sessions and announcements from yeghegnadzor.am, new procurement notices from gnumner.minfin.am and community auction lots from e-auctions.am, links each to the settlements named in its title, and rewrites `data/site.json` and `data/site.js`. `.github/workflows/update.yml` runs it every day at 08:17 Yerevan time and commits the changes.
5. **Procurement and budget.** Procurement notices since 11.11.2026 by buyer type and settlement; a map layer for them; the 2027 budget panel and map layer wait for the budget to be published.

## Files
- `index.html` — content; the dynamic parts are pre-rendered so the page also reads without JavaScript
- `styles.css` — design (see `DESIGN.md`)
- `script.js` — menu, settlement card, map layers, distance chart, timeline, head decisions, administrative heads, report form and register, procurement list, hero numbers
- `data/site.json` — all monitoring data (the daily job edits this file)
- `data/site.js` — the same data as `window.SITE = …`, loaded by the page (works from disk and on any host)
- `data/sessions.ics` — calendar file with the announced upcoming sessions (rewritten by the daily job)
- `scripts/update_data.py` — the daily updater (Python standard library only)
- `scripts/fetch_subventions.py`, `scripts/build_subventions.py` — the Government's subvention decisions and the community's projects (needs `pdftotext`)
- `scripts/fetch_dotations.py`, `scripts/build_dotations.py` — the yearly equalization dotation (needs `pdftotext`, `7z`, `openpyxl`, `xlrd`)
- `.github/workflows/update.yml` — the daily schedule on GitHub Actions
- `assets/logo-header.svg`, `favicon.ico`, `favicon.svg`, `apple-touch-icon.png` — the NGO logo and icons
- `share.jpg`, `DESIGN.md`, `fonts/`

## Going live with daily updates (GitHub Pages, free)
1. Create a repository in your GitHub organisation (public repositories get free Actions minutes and Pages).
2. Upload the whole folder, including the hidden `.github` folder.
3. Settings → Pages → Source: "Deploy from a branch", branch `main`, folder `/ (root)`.
4. Settings → Actions → General → Workflow permissions: "Read and write permissions".
5. Actions → "Update data" → "Run workflow" once to check it. After that it runs every morning.
No tokens or secrets are needed: both sources are public.

## yeghegnadzor.am pages: collected on a computer in Armenia
yeghegnadzor.am refuses requests from GitHub's servers, so its pages are collected on an ordinary computer and saved to `cache/yeghegnadzor.json`; that push starts "Update data", which reads the pages from the file (`PAGE_CACHE`).

**Automatic (Windows).** `tools/windows/hamaynq-collect.ps1` does once a day what `tools/collect.js` does in a browser (15-40 public pages, one at a time) and saves the file through the GitHub API. Setup, once, in PowerShell, no administrator rights:

```
irm https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/tools/windows/install.ps1 | iex
```

It asks for a fine-grained GitHub token with access to this repository only and "Contents: Read and write" ([prefilled form](https://github.com/settings/personal-access-tokens/new?name=hamaynq-collector&description=Daily+collection+of+yeghegnadzor.am+pages&target_name=settlementsngo-source&expires_in=365&contents=write); choose "Only select repositories" → `hamaynq`). Windows keeps the token encrypted for that user in `%LOCALAPPDATA%\hamaynq\token.dat`. Task Scheduler runs the task `hamaynq-daily` every day at 21:47, or as soon as the computer is on if it was off then. Log: `%LOCALAPPDATA%\hamaynq\log.txt`. Remove: `tools/windows/uninstall.ps1` the same way. The token expires after a year; run the setup again with a new one.

**By hand (any browser).** Run `tools/collect.js` on a yeghegnadzor.am page and paste the copied text into `cache/yeghegnadzor.json` on GitHub.

## Data and how it is linked to settlements
- **Settlements (32):** decision N 09-Ա (19.11.2026) and the CEC list of settlements without a polling station.
- **Population:** 2011 census (ArmStat), via citypopulation.de and Wikipedia. Per-settlement 2022 census figures were not available to us; the former Yeghegnadzor municipality had 16 304 people in 2022 against 17 624 in 2011, so 2011 figures overstate today's population. Arates, Getikvank, Kalasar and Amaghu had no permanent residents in 2011.
- **Distance:** great-circle distance between Wikipedia coordinates of each village and Yeghegnadzor. Road distance is longer.
- **Seats of administrative heads:** text of decision N 09-Ա. Mozrov hosts the seat of Gnishik's head; Mozrov, Amaghu, Arates, Getikvank, Kalasar and Sevazhayr have no seat of their own.
- **Decisions:** https://www.yeghegnadzor.am/Pages/DocFlow/Default.aspx?nt=1&dt=CouncilorDecision — a decision is linked to a settlement when its title names it ("… Ռինդ բնակավայրի …"). The community's own name ("Եղեգնաձոր համայնքի") is not counted as the town.
- **Procurement:** https://gnumner.minfin.am site search, one query per settlement name. A notice is kept when its title names Vayots Dzor or Yeghegnadzor; it is linked to a settlement when the title names it. Notices of the municipality itself ("Եղեգնաձորի համայնքապետարանի կարիքների համար") are community-wide unless a settlement is named. Buyer type: community (ՀՈԱԿ, municipality, community needs, codes starting ՎՁՄ-ԵՀ), state (ՊՈԱԿ, mostly schools) or other. Links point to the document exactly as gnumner.minfin.am links it. The site search returns the 100 latest matches per word, which is why the job keeps everything it has stored and runs daily.
- **Upcoming sessions:** decision N 5-Ա (11.11.2026) sets the first regular session for 11.02.2027, 18:30, at the municipality. New session notices are read from https://www.yeghegnadzor.am/Pages/Misc/Announces/List.aspx; the date and time are taken from the notice text.
- **Subventions:** https://www.e-gov.am/gov-decrees/ (Government decisions). `scripts/fetch_subventions.py` lists the decisions from January 2025 on (a month is listed once; `cache/egov/index.json` keeps what was checked), opens those about the budget, subventions or co-financing, reads the decision and its first annex with `pdftotext`, and keeps the text of the annexes that name Vayots Dzor, the community or one of its settlements. `scripts/build_subventions.py` reads, under "ՀՀ Վայոց ձորի մարզպետի աշխատակազմ", the rows of the Yeghegnadzor community (and of the former Areni and Yeghegis communities, or naming one of the 32 settlements) with the year's figure in thousand drams, and the participatory budgeting rows ("ՀՀ Վայոց ձորի մարզի … համայնքի …", program 12027); adds the council's decisions on subvention applications and the procurement notices that name the same settlement and the same kind of work; and writes `data/subventions.json`, which `update_data.py` puts into the site data. A Government decision new since the last run becomes a news item for Telegram. Figures are copied from the annex; none is estimated.
- **Dotation:** the yearly Government decision on the execution of the state budget (e-gov.am), whose annexes come as one archive. `scripts/fetch_dotations.py` finds the decision (December or January), unpacks the archive (7z), turns PDF, Word and Excel annexes into text and keeps the dotation annex ("Հավելված N 7. Դոտացիա") when it names the community; `scripts/build_dotations.py` reads the Vayots Dzor rows (Yeghegnadzor, and before the merger Areni and Yeghegis; thousand drams, cumulative by quarter) into `data/dotations.json`. A budget year already found is not looked for again; from November the next year's decision is awaited. Before that decision, the year's amount comes from the budget law's own annex ("ԴՈՏԱՑԻԱ-YYYY", Հավելված N 2) on arlis.am, whose tables `scripts/fetch_arlis_files.py <act id>` downloads into `cache/arlis/` (2027: act 235388, ՀՕ-482-Ն). A new year becomes a news item.
- **Auctions:** https://e-auctions.am, community filter ids 63 (Yeghegnadzor), 61 (Areni), 62 (Yeghegis); each lot page gives the starting price, the result ("Վաճառված է" with the final price), the number of bids, area, cadastral code(s) and land purpose. The settlement comes from the lot title ("գյուղ Խաչիկ", "քաղաք Եղեգնաձոր"); movable property (cars, tractors) has no settlement. Two Areni cars were offered twice (unsold first, sold later), so they appear twice.
- **Head's decisions:** https://www.yeghegnadzor.am/Pages/DocFlow/Default.aspx?nt=1&dt=Voroshum — the merged community's numbering starts at 1-Ա (14.11.2026). The settlement is read from the operative text of each decision page; 165 of 171 decisions name one. Decision 034-Ա is not on the site. The released acting heads are read from decisions 0155–0170-Ա (15.12.2026), the re-appointed heads from 0146–0152-Ա and 0160-Ա.
- **Residents' problems:** https://www.yeghegnadzor.am/Pages/DocFlow/Default.aspx?nt=1&dt=R_Problems — date, subject, status, registration and resolution dates; the settlement comes from the map point or the address. 6 problems on 16.12.2026 (the first on 23.09.2025), none since the merger; one from 21.09.2026 is still waiting. The official form for new problems: https://www.yeghegnadzor.am/Pages/DocFlow/def.aspx?nt=1&a=n&i=0&dt=r_problems&tv=-4. Contacts (address, phones, e-mails) are from the site footer.
- **Budget 2027:** not published yet (checked 16.12.2026: no draft among yeghegnadzor.am draft decisions). No amounts are shown until the official document exists.
- **Map:** community boundary, rivers and roads from OpenStreetMap (© OpenStreetMap contributors, ODbL); settlement points from Wikipedia coordinates.

## What was tested
- The updater's parsing was tested on real rows of yeghegnadzor.am (decision, session and announcement tables, head decision rows and pages, the problem register and its detail pages) and of e-auctions.am (lot cards and lot pages), and run live against gnumner.minfin.am. Its live run against yeghegnadzor.am will happen on GitHub, because this build environment cannot reach that site.
- Playwright: 1440 and 390 px, clicks on map, list, chart and timeline chips, head decision filters, the administrative heads panel and the report form; no sideways scroll; no console errors.
- Impeccable detector on every page, in the browser (v8): no findings left except one long list beside a short card on `gnumner.html`, where the card now stays in view while the list scrolls.
- v8 Playwright: every page at 1440 and 390 px, menu on the phone, old `#slug` links, the `?place=` and `?auc=` links; no sideways scroll, no console errors.

## Before going live
1. Connect the form to e-mail or Telegram (now it only says nothing was sent).
2. Add the NGO's contacts and a privacy note.
3. Set `og:image` to the full URL of `share.jpg`.
