#!/usr/bin/env python3
"""English and Russian pages of hamaynq.am: en/index.html, en/about.html, ru/index.html, ru/about.html.

The detailed data (decisions, procurement, allocations) stay in Armenian, the language of the original documents;
these pages explain the project and show today's main figures, and link into the Armenian sections.
Run daily after update_data.py: the figures and the "updated" date come from data/site.json.
"""
import html
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://hamaynq.am/"
CSS_V = "20261230"
MERGER = "2026-11-11"
MAIN_DOC = ("Բաց մրցույթ", "Գնանշման հարցում", "Հայտարարություն", "ՀՈԱԿ/ՊՈԱԿ գնում")
esc = lambda s: html.escape(str(s), quote=True)


def day(iso):
    return f"{iso[8:10]}.{iso[5:7]}.{iso[0:4]}" if iso else ""


def pcode(p):
    c = re.sub(r'[«»"\s]', "", str(p.get("code") or ""))
    return c if c and "լրացնել" not in c.lower() else ""


def proc_groups(items):
    groups = {}
    for p in items:
        key = ("c" + pcode(p)) if pcode(p) else ("i" + p["id"])
        groups.setdefault(key, []).append(p)
    return list(groups.values())


def first_day(items):
    ds = sorted(x["date"] for x in items if x.get("date"))
    return ds[0] if ds else ""


def plural(n, forms):
    """English: (one, many). Russian: (one, few, many), e.g. 221 решение, 32 пункта, 25 решений."""
    if len(forms) == 2:
        return forms[0] if n == 1 else forms[1]
    if n % 10 == 1 and n % 100 != 11:
        return forms[0]
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return forms[1]
    return forms[2]


def figures(d):
    comm = [p for p in d.get("procurement", []) if p.get("buyer") == "community" and p.get("section_short") != "Գնումների պլան"]
    return {
        "sett": len(d.get("settlements", [])),
        "dec": len(d.get("decisions", [])), "dec_from": first_day(d.get("decisions", [])),
        "head": len(d.get("head", [])), "head_from": first_day(d.get("head", [])),
        "proc": len(proc_groups(comm)), "proc_from": first_day([p for p in d.get("procurement", []) if p.get("buyer") == "community"]),
        "updated": (d.get("updated") or "")[:10],
    }


def tab_icons():
    """The section icons, taken from the Armenian home page tabs, so both versions look the same."""
    t = (ROOT / "index.html").read_text(encoding="utf-8")
    nav = t[t.find('class="tabs"'):]
    nav = nav[:nav.find("</nav>")]
    return {m.group(1): m.group(2) for m in re.finditer(r'<a href="([a-z-]+\.html)"[^>]*>(<svg.*?</svg>)', nav, re.S)}


ARROW = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
MAIL = "settlementsngo@gmail.com"
INFO_MAIL = "info@hamaynq.am"
FB_PAGE = "https://www.facebook.com/profile.php?id=61597987727647"   # the NGO's Facebook Page      # the NGO's mailbox on its own domain (Zoho)

# ---------------------------------------------------------------- texts
T = {
 "en": {
  "locale": "en_US", "ngo": "Proportional Development of Settlements NGO",
  "brand1": "PROPORTIONAL", "brand2": "DEVELOPMENT OF SETTLEMENTS", "brand3": "NGO",
  "claim": "Public watch of community administrations in Armenia's regions",
  "skip": "Skip to content", "lang_label": "Language", "home": "home page",
  "about_nav": "About us", "hy_site": "Full site in Armenian", "home_link": "Home",
  "home_title": "Yeghegnadzor community, settlement by settlement",
  "home_desc": "An independent public watch of what the Yeghegnadzor community administration (Vayots Dzor, Armenia) decides and does for each of its 32 settlements, with links to the original documents.",
  "tag": "Pilot community: Yeghegnadzor, Armenia",
  "h1": "The community administration’s work, settlement by settlement",
  "lead": "We independently follow what the Yeghegnadzor community administration decides and does for each of its 32 settlements. Every decision comes with a plain-language summary and a link to the original document.",
  "note": "The detailed data (decisions, procurement, budget allocations) are published in Armenian, the language of the original documents.",
  "stats_label": "In figures",
  "st_sett": ("settlement in one community", "settlements in one community"), "st_sett_s": "Vayots Dzor province",
  "st_dec": ("council decision", "council decisions"), "st_head": ("decision of the community head", "decisions of the community head"),
  "st_proc": ("community procurement (by procurement code)", "community procurements (by procurement code)"),
  "since": "since {}", "src_line": "Sources: {}. Updated {}. Photo: Shativank monastery (Shatin).",
  "cov_title": "What the site covers", "cov_intro": "Every document is linked to a specific settlement. The sections are in Armenian.",
  "cards": [
   ("bnakavayrer.html", "Settlements", "A map of the community and a page for each of the 32 settlements: decisions, procurement, budget projects, problems and monuments."),
   ("avagani.html", "Community council", "Council sessions and decisions month by month, with session videos and the date of the next session."),
   ("ghekavar.html", "Head of the community", "Decisions of the head of the community, by topic and by settlement."),
   ("gnumner.html", "Procurement and auctions", "Public procurement notices of the community and auctions of community property."),
   ("subvencianer.html", "State budget allocations", "Projects co-funded from the state budget (subventions), the annual dotation and national subsidy programmes."),
   ("ahazang.html", "Problem reports", "Residents report a problem; it is passed to the community administration and published without personal data, and the response time is tracked."),
   ("hushardzanner.html", "Monuments", "Historical and cultural monuments of each settlement from the state list, with photos."),
  ],
  "in_hy": "in Armenian",
  "why_title": "Why Yeghegnadzor",
  "why": ["Yeghegnadzor community in Vayots Dzor province was formed by merging the Yeghegnadzor, Areni and Yeghegis communities and now has 32 settlements. We follow its work from 11 November 2026, the day of the first session of the merged council.",
          "The question we ask is simple: does every settlement, not only the community centre, get attention? The answer has to be visible to residents, settlement by settlement."],
  "how_title": "From data to fact in three steps",
  "steps": [("Collection", "Council decisions, budgets, development programmes, subvention applications and procurement."),
            ("Matching", "Every document is linked to a settlement, and what was planned is compared with contracts and reports."),
            ("Publication", "A monthly summary, open data and the community administration’s reply next to each observation.")],
  "news_title": "Stay informed",
  "news": "Residents can subscribe to the news of their settlement by e-mail and Telegram, and report a problem online (in Armenian).",
  "news_btn": "Subscribe (in Armenian)", "report_btn": "Report a problem (in Armenian)",
  "about_title": "About us",
  "about_desc": "Who we are, how we work and what guides us: the Proportional Development of Settlements NGO and its public watch of the Yeghegnadzor community, Armenia.",
  "about_lead": "The Proportional Development of Settlements NGO independently follows what the community administration decides and does for each settlement of the community. The first pilot community is Yeghegnadzor, with 32 settlements. Here is how we work, what guides us and how you can join.",
  "f_title": "Founders",
  "f_intro": "The NGO was founded by Gegham Smbatyan and Gevorg Smbatyan. Both have about 7 years of work experience in the public and private sectors, in accounting, financial control and public administration. In 2014–2016 they served in the same unit of the Armed Forces of Armenia. Today both are PhD candidates preparing to defend their dissertations.",
  "founder": "Founder", "work": "Work experience", "edu": "Education", "certs": "Certificates", "certs_note": "Holds a number of certificates, including:",
  "diss": "Author of more than ten scientific articles. Preparing to defend a dissertation on “{}”.",
  "gegham": {"name": "Gegham Smbatyan",
   "lead": "Specialist in public-sector accounting and financial control. Holds public-sector accountant, internal auditor and procurement coordinator qualifications. In the certified accountant qualification process, he has passed the tax legislation exam.",
   "work": ["Since 2022: Chief Specialist, Ministry of Education, Science, Culture and Sport of Armenia; reviews and analyses financial statements and prepares analytical reports",
            "2021–2022: Accountant at a community non-commercial organization, including procurement coordinator duties",
            "2020–2022: Director of a private company", "2019–2022: Accountant at a private company",
            "2014–2016: Military service in the Armed Forces of Armenia, artillery gun commander"],
   "edu": ["Public Administration Academy of Armenia: PhD candidate", "Public Administration Academy of Armenia: Master’s in Public Administration", "Bachelor’s degree in Economics"],
   "certs": ["Public-sector accountant certificate", "Internal audit certificate"],
   "diss": "Assessing the impact of public administration and local self-government in the Republic of Armenia in the context of the development of multi-settlement communities"},
  "gevorg": {"name": "Gevorg Smbatyan",
   "lead": "Financial specialist, data and business analyst, auditor, project manager. Uses artificial intelligence to build digital solutions that make government and community data accessible and easy to understand.",
   "work": ["Since 2025: Head of Educational Programmes, Polyglot Academy LLC",
            "Since 2023: State Supervision Service of the Republic of Armenia; financial control, risk assessment and analysis",
            "Since 2022: Director, Proportional Development of Settlements NGO",
            "2022–2023: Business analyst; process analysis and risk assessment",
            "2017–2023: Chief accountant, economist and training manager at private companies",
            "2014–2016: Military service in the Armed Forces of Armenia, artillery gun commander"],
   "edu": ["2022–2026: Public Administration Academy of Armenia, PhD candidate in Economics", "2020–2022: Public Administration Academy of Armenia, Master’s in Public Administration", "Bachelor’s degree in Economics and Management"],
   "certs": ["2023: IT Project Management (Armenian Code Academy)", "2021: Data Analytics (Business Support Center)"],
   "diss": "Problems of improving management efficiency in the ministries of the Republic of Armenia"},
  "know_title": "What we bring to the site",
  "know": [("Procurement", "Procurement coordinator qualification and hands-on experience, including in a community organization."),
           ("Budget and allocations", "Analysis of financial statements, internal audit, financial control and risk assessment."),
           ("From inside the community", "Hands-on knowledge of a community organization’s finances and procurement."),
           ("Digital system", "Data analysis and IT project management: the data are collected and checked automatically every day.")],
  "pr_title": "What guides us",
  "principles": [("Independence", "No political or administrative direction. We assess the work, not the people."),
                 ("Evidence", "Every observation links to its source, and facts are kept apart from assessments."),
                 ("Equal attention", "All 32 settlements, not only the community centre."),
                 ("Right of reply", "The community administration’s explanation is published next to the observation.")],
  "src_title": "Sources",
  "src_intro": "The data come mostly from official public sources; the exception is population figures and the map (the last card). Decisions, procurement and amounts link to the original so that anyone can check them. The data are updated every day, in the morning and in the evening.",
  "sources": [("https://www.yeghegnadzor.am/", "yeghegnadzor.am", "Official site of Yeghegnadzor community", "Council sessions and decisions, decisions of the community head, announcements and registered problems. Updated every evening."),
              ("https://gnumner.minfin.am/", "gnumner.minfin.am", "Official public procurement site", "The community’s procurement notices. Updated every morning."),
              ("https://e-auctions.am/", "e-auctions.am", "Electronic auctions site", "Auctions of community property. Updated every morning."),
              ("https://www.e-gov.am/gov-decrees/", "e-gov.am", "Decisions of the Government of Armenia", "Approval and amounts of subvention projects and the quarterly distribution of the dotation. Updated every morning."),
              ("https://www.arlis.am/", "arlis.am", "Legal information system of Armenia", "The state budget law (annual dotation and subsidies) and the state list of monuments."),
              ("", "Population and map", "Unofficial sources", "Population: 2011 census data (Statistical Committee of Armenia) via citypopulation.de and Wikipedia. Settlement coordinates from Wikipedia; base map © OpenStreetMap contributors (ODbL).")],
  "tr_title": "Transparency",
  "trust": [("Independence and conflicts of interest", ["The NGO’s founders work in state bodies. The NGO’s work is not connected with their positions: the site uses only public data and no official information from their work.",
                                                       "If an observation concerns the workplace of one of the founders, this will be noted next to it."]),
            ("Corrections", ["The data are collected automatically every day from official sites, and an error may be in the original or in our processing, for example when matching a settlement.",
                             f"If you notice an error, write to <a href=\"mailto:{MAIL}\">{MAIL}</a>, naming the page and what is wrong. We will check it against the original document and correct it if the error is confirmed. An error in the original is left as written, with a note."]),
            ("Privacy", ["<b>Problem reports.</b> Giving a name and contact is optional. Only the NGO sees them; they are not published and are deleted 12 months after the report is closed. The site publishes only the report number, date, settlement, topic, address and text; the community administration receives the report without your personal data.",
                         "<b>News.</b> Your name, surname, phone and e-mail are kept only to send you news, are not published and are deleted when you unsubscribe (by writing /stop to the Telegram bot).",
                         f"We do not pass personal data to third parties. To see or delete your data, write to <a href=\"mailto:{MAIL}\">{MAIL}</a>."])],
  "join_title": "Join the community watch",
  "join_intro": "Every settlement needs one person who knows what is happening on the ground.",
  "roles": [("Volunteer in your settlement", "Photos and short observations, once a month."),
            ("Journalist or researcher", "Data and sources for your work."),
            ("Community representative", "Explanations and cooperation."),
            ("Partner or donor", "Support for extending the watch to other communities.")],
  "write": "Write to us", "write_note": "We read every message and reply in Armenian, English or Russian.",
  "foot_motto": "The hands stand for care, the map for Armenia, the eternity sign for our identity, and the scales for fairness and accountability.",
  "data_by": "Data:", "contact": "Contact:",
 },
 "ru": {
  "locale": "ru_RU", "ngo": "ОО «Пропорциональное развитие населённых пунктов»",
  "brand1": "ПРОПОРЦИОНАЛЬНОЕ", "brand2": "РАЗВИТИЕ НАСЕЛЁННЫХ ПУНКТОВ", "brand3": "ОО",
  "claim": "Общественное наблюдение за работой общин в регионах Армении",
  "skip": "Перейти к содержанию", "lang_label": "Язык", "home": "главная страница",
  "about_nav": "О нас", "hy_site": "Полный сайт на армянском", "home_link": "Главная",
  "home_title": "Община Ехегнадзор: работа по каждому населённому пункту",
  "home_desc": "Независимое общественное наблюдение: что решает и делает администрация общины Ехегнадзор (Вайоц Дзор, Армения) для каждого из 32 населённых пунктов, со ссылками на оригиналы документов.",
  "tag": "Пилотная община: Ехегнадзор, Армения",
  "h1": "Работа администрации общины по каждому населённому пункту",
  "lead": "Мы независимо следим за тем, что администрация общины Ехегнадзор решает и делает для каждого из 32 населённых пунктов. Каждое решение — простым языком и со ссылкой на оригинал документа.",
  "note": "Подробные данные (решения, закупки, бюджетные средства) публикуются на армянском — на языке оригинальных документов.",
  "stats_label": "В цифрах",
  "st_sett": ("населённый пункт в одной общине", "населённых пункта в одной общине", "населённых пунктов в одной общине"), "st_sett_s": "Вайоцдзорская область",
  "st_dec": ("решение совета старейшин", "решения совета старейшин", "решений совета старейшин"),
  "st_head": ("решение главы общины", "решения главы общины", "решений главы общины"),
  "st_proc": ("закупка общины (по коду закупки)", "закупки общины (по коду закупки)", "закупок общины (по коду закупки)"),
  "since": "с {}", "src_line": "Источники: {}. Обновлено {}. На фото: монастырь Шативанк (Шатин).",
  "cov_title": "Что есть на сайте", "cov_intro": "Каждый документ привязан к конкретному населённому пункту. Разделы — на армянском.",
  "cards": [
   ("bnakavayrer.html", "Населённые пункты", "Карта общины и страница каждого из 32 населённых пунктов: решения, закупки, бюджетные проекты, проблемы и памятники."),
   ("avagani.html", "Совет старейшин", "Заседания и решения совета по месяцам, видеозаписи и дата следующего заседания."),
   ("ghekavar.html", "Глава общины", "Решения главы общины по темам и по населённым пунктам."),
   ("gnumner.html", "Закупки и аукционы", "Объявления о государственных закупках общины и аукционы общинного имущества."),
   ("subvencianer.html", "Средства госбюджета", "Проекты, софинансируемые из госбюджета (субвенции), ежегодная дотация и национальные программы субсидий."),
   ("ahazang.html", "Сообщения о проблемах", "Жители сообщают о проблеме; она передаётся администрации общины и публикуется без персональных данных, а срок ответа отслеживается."),
   ("hushardzanner.html", "Памятники", "Памятники истории и культуры каждого населённого пункта из государственного списка, с фотографиями."),
  ],
  "in_hy": "на армянском",
  "why_title": "Почему Ехегнадзор",
  "why": ["Община Ехегнадзор Вайоцдзорской области образована объединением общин Ехегнадзор, Арени и Ехегис и сейчас включает 32 населённых пункта. Мы следим за её работой с 11 ноября 2026 года — дня первого заседания совета объединённой общины.",
          "Наш вопрос прост: получает ли внимание каждый населённый пункт, а не только центр общины? Ответ должен быть виден жителям — по каждому населённому пункту."],
  "how_title": "От данных к факту — в три шага",
  "steps": [("Сбор", "Решения совета, бюджеты, программы развития, заявки на субвенции и закупки."),
            ("Сопоставление", "Каждый документ привязывается к населённому пункту, а запланированное сравнивается с договорами и отчётами."),
            ("Публикация", "Ежемесячная сводка, открытые данные и ответ администрации общины рядом с каждым наблюдением.")],
  "news_title": "Будьте в курсе",
  "news": "Жители могут подписаться на новости своего населённого пункта по e-mail и в Telegram и сообщить о проблеме на сайте (на армянском).",
  "news_btn": "Подписаться (на армянском)", "report_btn": "Сообщить о проблеме (на армянском)",
  "about_title": "О нас",
  "about_desc": "Кто мы, как работаем и чем руководствуемся: ОО «Пропорциональное развитие населённых пунктов» и общественное наблюдение за общиной Ехегнадзор, Армения.",
  "about_lead": "ОО «Пропорциональное развитие населённых пунктов» независимо следит за тем, что администрация общины решает и делает для каждого её населённого пункта. Первая пилотная община — Ехегнадзор, 32 населённых пункта. Здесь — как мы работаем, чем руководствуемся и как к нам присоединиться.",
  "f_title": "Основатели",
  "f_intro": "Организацию основали Гегам Смбатян и Геворг Смбатян. У обоих около 7 лет опыта работы в государственном и частном секторах — в бухгалтерском учёте, финансовом контроле и государственном управлении. В 2014–2016 годах они служили в одной воинской части Вооружённых сил Армении. Сегодня оба — аспиранты и готовятся к защите диссертаций.",
  "founder": "Основатель", "work": "Опыт работы", "edu": "Образование", "certs": "Сертификаты", "certs_note": "Имеет ряд сертификатов, в том числе:",
  "diss": "Автор более десяти научных статей. Готовится к защите диссертации на тему «{}».",
  "gegham": {"name": "Гегам Смбатян",
   "lead": "Специалист по бухгалтерскому учёту и финансовому контролю в государственном секторе. Имеет квалификации бухгалтера государственного сектора, внутреннего аудитора и координатора закупок. В процессе квалификации эксперта-бухгалтера сдал экзамен по налоговому законодательству.",
   "work": ["С 2022: главный специалист Министерства образования, науки, культуры и спорта РА; изучает и анализирует финансовую отчётность, готовит аналитические справки",
            "2021–2022: бухгалтер общинной некоммерческой организации, в том числе координатор закупок",
            "2020–2022: директор частной компании", "2019–2022: бухгалтер частной компании",
            "2014–2016: служба в Вооружённых силах РА, командир орудия"],
   "edu": ["Академия государственного управления РА: аспирант", "Академия государственного управления РА: магистр государственного управления", "Бакалавр экономики"],
   "certs": ["Сертификат бухгалтера государственного сектора", "Сертификат внутреннего аудита"],
   "diss": "Оценка влияния государственного управления и местного самоуправления Республики Армения в контексте развития многопоселенческих общин"},
  "gevorg": {"name": "Геворг Смбатян",
   "lead": "Финансист, аналитик данных и бизнес-аналитик, аудитор, руководитель проектов. С помощью искусственного интеллекта создаёт цифровые решения, которые делают государственные и общинные данные доступными и понятными.",
   "work": ["С 2025: руководитель образовательных программ ООО «Полиглот Академия»",
            "С 2023: Государственная контрольная служба РА; финансовый контроль, оценка и анализ рисков",
            "С 2022: директор ОО «Пропорциональное развитие населённых пунктов»",
            "2022–2023: бизнес-аналитик; анализ процессов и оценка рисков",
            "2017–2023: главный бухгалтер, экономист и менеджер по обучению в частных компаниях",
            "2014–2016: служба в Вооружённых силах РА, командир орудия"],
   "edu": ["2022–2026: Академия государственного управления РА, аспирант по экономике", "2020–2022: Академия государственного управления РА, магистр государственного управления", "Бакалавр экономики и управления"],
   "certs": ["2023: управление IT-проектами (Armenian Code Academy)", "2021: анализ данных (Business Support Center)"],
   "diss": "Проблемы повышения эффективности управления в министерствах Республики Армения"},
  "know_title": "Какие знания мы применяем на сайте",
  "know": [("Закупки", "Квалификация координатора закупок и практический опыт, в том числе в общинной организации."),
           ("Бюджет и средства", "Анализ финансовой отчётности, внутренний аудит, финансовый контроль и оценка рисков."),
           ("Изнутри общины", "Практическое знание финансов и закупок общинной организации."),
           ("Цифровая система", "Анализ данных и управление IT-проектами: данные собираются и проверяются автоматически каждый день.")],
  "pr_title": "Чем мы руководствуемся",
  "principles": [("Независимость", "Никакого политического или административного влияния. Мы оцениваем работу, а не людей."),
                 ("Доказательность", "Каждое наблюдение ссылается на источник, а факт отделён от оценки."),
                 ("Равное внимание", "Все 32 населённых пункта, а не только центр общины."),
                 ("Право на ответ", "Разъяснение администрации общины публикуется рядом с наблюдением.")],
  "src_title": "Источники",
  "src_intro": "Данные сайта взяты в основном из официальных публичных источников; исключение — численность населения и карта (последняя карточка). У решений, закупок и сумм есть ссылка на оригинал, чтобы каждый мог проверить. Данные обновляются каждый день — утром и вечером.",
  "sources": [("https://www.yeghegnadzor.am/", "yeghegnadzor.am", "Официальный сайт общины Ехегнадзор", "Заседания и решения совета, решения главы общины, объявления и зарегистрированные проблемы. Обновляется каждый вечер."),
              ("https://gnumner.minfin.am/", "gnumner.minfin.am", "Официальный сайт госзакупок", "Объявления о закупках общины. Обновляется каждое утро."),
              ("https://e-auctions.am/", "e-auctions.am", "Сайт электронных аукционов", "Аукционы общинного имущества. Обновляется каждое утро."),
              ("https://www.e-gov.am/gov-decrees/", "e-gov.am", "Решения Правительства РА", "Утверждение и суммы субвенционных проектов и поквартальное распределение дотации. Обновляется каждое утро."),
              ("https://www.arlis.am/", "arlis.am", "Правовая информационная система РА", "Закон о госбюджете (ежегодная дотация и субсидии) и государственный список памятников."),
              ("", "Население и карта", "Неофициальные источники", "Население: данные переписи 2011 года (Статистический комитет РА) через citypopulation.de и Википедию. Координаты — из Википедии, основа карты © участники OpenStreetMap (ODbL).")],
  "tr_title": "Прозрачность",
  "trust": [("Независимость и конфликт интересов", ["Основатели организации работают в государственных органах. Работа организации не связана с их должностями: на сайте используются только публичные данные и никакой служебной информации.",
                                                    "Если наблюдение касается места работы одного из основателей, это будет отмечено рядом с ним."]),
            ("Исправление ошибок", ["Данные каждый день автоматически собираются с официальных сайтов, и ошибка может быть как в оригинале, так и в нашей обработке — например, при определении населённого пункта.",
                                    f"Если вы заметили ошибку, напишите на <a href=\"mailto:{MAIL}\">{MAIL}</a>, указав страницу и что именно неверно. Мы проверим по оригиналу документа и исправим, если ошибка подтвердится. Ошибку оригинала оставляем как есть и отмечаем."]),
            ("Конфиденциальность", ["<b>Сообщения о проблемах.</b> Указывать имя и контакт не обязательно. Их видит только организация; они не публикуются и удаляются через 12 месяцев после закрытия сообщения. На сайте публикуются только номер, дата, населённый пункт, тема, адрес и текст, а администрации общины сообщение передаётся без ваших персональных данных.",
                                    "<b>Новости.</b> Ваши имя, фамилия, телефон и e-mail хранятся только для рассылки новостей, не публикуются и удаляются при отказе от подписки (команда /stop боту в Telegram).",
                                    f"Мы не передаём персональные данные третьим лицам. Чтобы посмотреть или удалить свои данные, напишите на <a href=\"mailto:{MAIL}\">{MAIL}</a>."])],
  "join_title": "Присоединяйтесь к наблюдению",
  "join_intro": "В каждом населённом пункте нужен один человек, который знает, что происходит на месте.",
  "roles": [("Волонтёр в своём населённом пункте", "Фотографии и короткие наблюдения раз в месяц."),
            ("Журналист или исследователь", "Данные и источники для ваших материалов."),
            ("Представитель общины", "Разъяснения и сотрудничество."),
            ("Партнёр или донор", "Поддержка расширения наблюдения на другие общины.")],
  "write": "Написать нам", "write_note": "Мы читаем каждое письмо и отвечаем на армянском, русском или английском.",
  "foot_motto": "Руки — это забота, карта — Армения, знак вечности — наша идентичность, а весы — справедливость и подотчётность.",
  "data_by": "Данные:", "contact": "Контакты:",
 },
}
HY = {"index.html": "", "about.html": "mer-masin.html"}       # the Armenian page each one corresponds to


def head(lang, page, title, desc):
    t = T[lang]
    path = f"{lang}/" + ("" if page == "index.html" else page)
    alt = "".join(f'\n  <link rel="alternate" hreflang="{l}" href="{SITE}{l}/{"" if page == "index.html" else page}">' for l in T)
    font = ('<link rel="preload" href="fonts/noto-sans-cyrillic-wght-normal.woff2" as="font" type="font/woff2" crossorigin>' if lang == "ru"
            else '<link rel="preload" href="fonts/noto-sans-armenian-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>')
    hero = ('\n  <link rel="preload" as="image" type="image/avif" imagesrcset="assets/photos/shativank-hero-640.avif 640w, assets/photos/shativank-hero-800.avif 800w, assets/photos/shativank-hero-1179.avif 1179w" imagesizes="100vw">'
            if page == "index.html" else "")
    video = '\n  <script src="hero.js?v=20261228" defer></script>' if page == "index.html" else ""
    return f"""<!doctype html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <base href="/">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(title)} — {esc(t["ngo"])}</title>
  <meta name="description" content="{esc(desc)}">
  <link rel="canonical" href="{SITE}{path}">
  <link rel="alternate" hreflang="hy" href="{SITE}{HY[page]}">{alt}
  <link rel="alternate" hreflang="x-default" href="{SITE}{HY[page]}">
  <meta name="theme-color" content="#ffffff">{hero}{video}
  <meta property="og:type" content="website">
  <meta property="og:locale" content="{t["locale"]}">
  <meta property="og:site_name" content="{esc(t["ngo"])}">
  <meta property="og:url" content="{SITE}{path}">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(desc)}">
  <meta property="og:image" content="{SITE}share.jpg">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="favicon.ico" sizes="any">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="apple-touch-icon.png">
  {font}
  <link rel="stylesheet" href="styles.css?v={CSS_V}">
</head>
<body class="i18n">
  <a class="skip" href="{path}#main">{esc(t["skip"])}</a>
"""


def header(lang, page):
    t = T[lang]
    langs = [("hy", "ՀԱՅ", HY[page]), ("en", "EN", "en/" + ("" if page == "index.html" else page)), ("ru", "RU", "ru/" + ("" if page == "index.html" else page))]
    sw = "".join(f'<a href="{href}" hreflang="{l}" lang="{l}"' + (' aria-current="page"' if l == lang else "") + f'>{name}</a>' for l, name, href in langs)
    return f"""
  <header class="nav" id="top">
    <div class="wrap nav-row">
      <a class="brand i18n-brand" href="{lang}/" aria-label="{esc(t["ngo"])}, {esc(t["home"])}">
        <img src="assets/logo-emblem.svg" width="53" height="44" alt="">
        <span class="i18n-word"><b>{t["brand1"]}</b><small>{t["brand2"]}</small></span><span class="i18n-ngo">{t["brand3"]}</span>
      </a>
      <p class="nav-claim">{esc(t["claim"])}</p>
      <nav class="lang-sw" aria-label="{esc(t["lang_label"])}">{sw}</nav>
      <a class="btn btn-line btn-sm i18n-about" href="{lang}/about.html"{' aria-current="page"' if page == "about.html" else ""}>{esc(t["about_nav"])}</a>
    </div>
  </header>
"""


def footer(lang, page):
    t = T[lang]
    return f"""
  <footer class="foot closing">
    <div class="wrap foot-row">
      <a class="brand i18n-brand" href="{lang}/" aria-label="{esc(t["ngo"])}, {esc(t["home"])}">
        <img src="assets/logo-emblem.svg" width="53" height="44" alt="">
        <span class="i18n-word"><b>{t["brand1"]}</b><small>{t["brand2"]}</small></span><span class="i18n-ngo">{t["brand3"]}</span>
      </a>
      <p class="foot-motto">{esc(t["foot_motto"])}</p>
      <nav class="foot-links" aria-label="{esc(t["lang_label"])}">
        <a href="{lang}/">{esc(t["home_link"])}</a><a href="{lang}/about.html">{esc(t["about_nav"])}</a><a href="./" hreflang="hy" lang="hy">Հայերեն</a><a href="{'ru' if lang == 'en' else 'en'}/{'' if page == 'index.html' else page}">{'Русский' if lang == 'en' else 'English'}</a>
      </nav>
    </div>
    <div class="wrap foot-meta">
      <span>© 2026 {esc(t["ngo"])}</span>
      <span>{t["data_by"]} <a href="https://www.yeghegnadzor.am/">yeghegnadzor.am</a>, <a href="https://gnumner.minfin.am/">gnumner.minfin.am</a>, <a href="https://e-auctions.am/">e-auctions.am</a>, <a href="https://www.e-gov.am/gov-decrees/">e-gov.am</a>, <a href="https://www.arlis.am/">arlis.am</a></span>
      <span>{t["contact"]} <a href="mailto:{INFO_MAIL}">{INFO_MAIL}</a>, <a href="mailto:{MAIL}">{MAIL}</a>, <a href="{FB_PAGE}" target="_blank" rel="noopener">Facebook</a></span>
    </div>
  </footer>
</body>
</html>
"""


def index_page(lang, f, icons):
    t = T[lang]
    since = lambda iso: esc(t["since"].format(day(iso))) if iso else ""
    cards = "".join(
        f'<li><a class="card" href="{href}" hreflang="hy"><span class="card-ic">{icons.get(href, "")}</span><span class="card-body"><h3>{esc(h)}</h3><p>{esc(p)} <span class="i18n-hy">({esc(t["in_hy"])})</span></p></span><span class="card-go">{ARROW}</span></a></li>'
        for href, h, p in t["cards"])
    steps = "".join(f'<li><div><h3>{esc(h)}</h3><p>{esc(p)}</p></div><span class="num">/0.{i}</span></li>' for i, (h, p) in enumerate(t["steps"], 1))
    srcs = '<a href="https://www.yeghegnadzor.am/">yeghegnadzor.am</a>, <a href="https://gnumner.minfin.am/">gnumner.minfin.am</a>'
    return head(lang, "index.html", t["home_title"], t["home_desc"]) + header(lang, "index.html") + f"""
  <main id="main" class="home">
    <section class="hh" aria-labelledby="hh-title" data-video="assets/video/shatin-calm-1080.mp4" data-video-sm="assets/video/shatin-calm-540.mp4" data-video-av1="assets/video/shatin-calm-av1.mp4">
      <div class="hh-media" aria-hidden="true"><div class="hh-layer"><picture><source type="image/avif" srcset="assets/photos/shativank-hero-640.avif 640w, assets/photos/shativank-hero-800.avif 800w, assets/photos/shativank-hero-1179.avif 1179w" sizes="100vw"><img class="hh-img" src="assets/photos/shativank-hero.jpg" srcset="assets/photos/shativank-hero-800.jpg 800w, assets/photos/shativank-hero.jpg 1179w" sizes="100vw" width="1179" height="867" alt="" fetchpriority="high"></picture></div></div>
      <div class="wrap hh-in">
        <p class="hh-tag"><i aria-hidden="true"></i>{esc(t["tag"])}</p>
        <h1 id="hh-title">{esc(t["h1"])}</h1>
        <p class="hh-lead">{esc(t["lead"])}</p>
        <p class="i18n-actions"><a class="btn btn-dark" href="{lang}/about.html">{esc(t["about_nav"])}</a><a class="btn btn-ghost" href="./" hreflang="hy">{esc(t["hy_site"])}</a></p>
        <p class="i18n-note">{esc(t["note"])}</p>
      </div>
    </section>

    <section class="stats-band" aria-label="{esc(t["stats_label"])}">
      <div class="wrap">
        <ul class="stats">
          <li><b>{f["sett"]}</b><span>{esc(plural(f["sett"], t["st_sett"]))}</span><small>{esc(t["st_sett_s"])}</small></li>
          <li><b>{f["dec"]}</b><span>{esc(plural(f["dec"], t["st_dec"]))}</span><small>{since(f["dec_from"])}</small></li>
          <li><b>{f["head"]}</b><span>{esc(plural(f["head"], t["st_head"]))}</span><small>{since(f["head_from"])}</small></li>
          <li><b>{f["proc"]}</b><span>{esc(plural(f["proc"], t["st_proc"]))}</span><small>{since(f["proc_from"])}</small></li>
        </ul>
        <p class="stats-src">{t["src_line"].format(srcs, day(f["updated"]))}</p>
      </div>
    </section>

    <section class="sec" aria-labelledby="cov-title">
      <div class="wrap">
        <div class="sec-head"><div><h2 id="cov-title">{esc(t["cov_title"])}</h2><p class="intro">{esc(t["cov_intro"])}</p></div></div>
        <ul class="cards">{cards}</ul>
      </div>
    </section>

    <section class="band band-soft" aria-labelledby="why-title">
      <div class="wrap i18n-two">
        <div><h2 id="why-title">{esc(t["why_title"])}</h2>{"".join(f'<p class="intro">{esc(p)}</p>' for p in t["why"])}</div>
        <div><h2>{esc(t["how_title"])}</h2><ol class="index index-tight">{steps}</ol></div>
      </div>
    </section>

    <section class="band" aria-labelledby="news-title">
      <div class="wrap">
        <h2 id="news-title">{esc(t["news_title"])}</h2>
        <p class="intro">{esc(t["news"])}</p>
        <p class="i18n-actions"><a class="btn btn-dark" href="ahazang.html#subscribe" hreflang="hy">{esc(t["news_btn"])}</a><a class="btn btn-line" href="ahazang.html" hreflang="hy">{esc(t["report_btn"])}</a><a class="btn btn-line" href="mailto:{MAIL}">{MAIL}</a></p>
      </div>
    </section>
  </main>
""" + footer(lang, "index.html")


def founder_card(t, key, img, linkedin, facebook):
    p = t[key]
    li = lambda xs: "".join(f"\n                <li>{esc(x)}</li>" for x in xs)
    return f"""          <article class="fd-card">
            <img class="fd-img" src="assets/team/{img}-640.jpg" srcset="assets/team/{img}-400.jpg 400w, assets/team/{img}-640.jpg 640w" sizes="(max-width: 560px) 280px, 220px" width="640" height="800" alt="{esc(p["name"])}" loading="lazy" decoding="async">
            <div class="fd-body">
              <p class="fd-role">{esc(t["founder"])}</p>
              <h3>{esc(p["name"])}</h3>
              <p class="fd-lead">{esc(p["lead"])}</p>
              <p class="fd-sub">{esc(t["work"])}</p>
              <ul class="fd-list">{li(p["work"])}
              </ul>
              <p class="fd-sub">{esc(t["edu"])}</p>
              <ul class="fd-list">{li(p["edu"])}
              </ul>
              <p class="fd-sub">{esc(t["certs"])}</p>
              <p class="fd-note">{esc(t["certs_note"])}</p>
              <ul class="fd-list">{li(p["certs"])}
              </ul>
              <p class="fd-diss">{esc(t["diss"].format(p["diss"]))}</p>
              <p class="fd-links">
                <a class="fd-link" href="https://www.linkedin.com/in/{linkedin}/" target="_blank" rel="noopener">LinkedIn</a>
                <a class="fd-link" href="{facebook}" target="_blank" rel="noopener">Facebook</a>
              </p>
            </div>
          </article>"""


def about_page(lang):
    t = T[lang]
    know = "".join(f"<li><b>{esc(h)}</b><span>{esc(p)}</span></li>" for h, p in t["know"])
    prin = "".join(f'<li><div><h3>{esc(h)}</h3><p>{esc(p)}</p></div><span class="num">/0.{i}</span></li>' for i, (h, p) in enumerate(t["principles"], 1))
    steps = "".join(f'<li><div><h3>{esc(h)}</h3><p>{esc(p)}</p></div><span class="num">/0.{i}</span></li>' for i, (h, p) in enumerate(t["steps"], 1))
    src = "".join((f'<li><a class="src-n" href="{u}">{esc(n)}</a>' if u else f'<li><span class="src-n">{esc(n)}</span>') + f'<span class="src-t">{esc(k)}</span><p>{esc(p)}</p></li>' for u, n, k, p in t["sources"])
    trust = "".join(f'\n          <article><h3>{esc(h)}</h3>' + "".join(f"<p>{p}</p>" for p in ps) + "</article>" for h, ps in t["trust"])
    roles = "".join(f'<li><div><h3>{esc(h)}</h3><p>{esc(p)}</p></div><span class="num">/0.{i}</span></li>' for i, (h, p) in enumerate(t["roles"], 1))
    return head(lang, "about.html", t["about_title"], t["about_desc"]) + header(lang, "about.html") + f"""
  <main id="main">
    <section class="band i18n-top" aria-labelledby="about-title">
      <div class="wrap">
        <h1 id="about-title">{esc(t["about_title"])}</h1>
        <p class="intro i18n-lead">{esc(t["about_lead"])}</p>
      </div>
    </section>

    <section class="band" id="founders" aria-labelledby="founders-title">
      <div class="wrap">
        <h2 id="founders-title">{esc(t["f_title"])}</h2>
        <p class="intro">{esc(t["f_intro"])}</p>
        <div class="fd">
{founder_card(t, "gegham", "gegham", "gegham-smbatyan", "https://www.facebook.com/gegam.smbatyan")}
{founder_card(t, "gevorg", "gevorg", "gevorg-smbatyan", "https://www.facebook.com/gevorg.smbatyan/")}
        </div>
        <h3 class="fd-know-title">{esc(t["know_title"])}</h3>
        <ul class="fd-know">{know}</ul>
      </div>
    </section>

    <section class="band band-soft" aria-labelledby="how-title">
      <div class="wrap i18n-two">
        <div><h2 id="how-title">{esc(t["how_title"])}</h2><ol class="index index-tight">{steps}</ol></div>
        <div><h2>{esc(t["pr_title"])}</h2><ol class="index index-tight">{prin}</ol></div>
      </div>
    </section>

    <section class="band" id="sources" aria-labelledby="sources-title">
      <div class="wrap">
        <h2 id="sources-title">{esc(t["src_title"])}</h2>
        <p class="intro">{esc(t["src_intro"])}</p>
        <ul class="src">{src}</ul>
      </div>
    </section>

    <section class="band band-soft" id="trust" aria-labelledby="trust-title">
      <div class="wrap">
        <h2 id="trust-title">{esc(t["tr_title"])}</h2>
        <div class="trust">{trust}
        </div>
      </div>
    </section>

    <section class="band" id="join" aria-labelledby="join-title">
      <div class="wrap i18n-two">
        <div><h2 id="join-title">{esc(t["join_title"])}</h2><p class="intro">{esc(t["join_intro"])}</p><ol class="index index-tight">{roles}</ol></div>
        <div class="i18n-write"><h3>{esc(t["write"])}</h3><p>{esc(t["write_note"])}</p><a class="btn btn-dark" href="mailto:{MAIL}">{MAIL}</a></div>
      </div>
    </section>
  </main>
""" + footer(lang, "about.html")


def main():
    d = json.loads((ROOT / "data" / "site.json").read_text(encoding="utf-8"))
    f = figures(d)
    icons = tab_icons()
    pages = []
    for lang in T:
        out = ROOT / lang
        out.mkdir(exist_ok=True)
        for name, text in (("index.html", index_page(lang, f, icons)), ("about.html", about_page(lang))):
            p = out / name
            if not p.exists() or p.read_text(encoding="utf-8") != text:
                p.write_text(text, encoding="utf-8")
            pages.append(f"{lang}/" + ("" if name == "index.html" else name))
    sm = ROOT / "sitemap.xml"
    if sm.exists():
        t = sm.read_text(encoding="utf-8")
        add = "".join(f"  <url><loc>{SITE}{p}</loc></url>\n" for p in pages if f"<loc>{SITE}{p}</loc>" not in t)
        if add:
            sm.write_text(t.replace("</urlset>", add + "</urlset>"), encoding="utf-8")
    print("i18n pages:", ", ".join(pages), "| figures:", f)


if __name__ == "__main__":
    main()
