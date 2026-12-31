{
  // Mobile menu
  const btn = document.querySelector('.menu-btn');
  const menu = document.getElementById('menu');
  const label = btn ? btn.querySelector('.sr') : null;
  const setMenu = (open) => {
    if (!btn || !menu) return;
    menu.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (label) label.textContent = open ? 'Փակել ցանկը' : 'Բացել ցանկը';
    // lock the page on <html>, not <body>: a scrolling <body> unsticks the header, and its close button scrolls away
    document.documentElement.style.overflow = open ? 'hidden' : '';
  };
  if (btn) btn.addEventListener('click', () => setMenu(btn.getAttribute('aria-expanded') !== 'true'));
  if (menu) menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

  // Community switcher in the community bar: opens the list of marzes and communities
  const comm = document.querySelector('.comm');
  if (comm) {
    const cBtn = comm.querySelector('.comm-btn');
    const cPanel = comm.querySelector('.comm-panel');
    const setComm = (open) => { cBtn.setAttribute('aria-expanded', String(open)); cPanel.hidden = !open; };
    cBtn.addEventListener('click', () => setComm(cPanel.hidden));
    document.addEventListener('click', (e) => { if (!comm.contains(e.target)) setComm(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !cPanel.hidden) { setComm(false); cBtn.focus(); } });
  }
  // the current section tab stays in view in the scrolling bar on phones
  const curTab = document.querySelector('.tabs a[aria-current="page"]');
  if (curTab && curTab.parentElement.scrollWidth > curTab.parentElement.clientWidth) {
    curTab.parentElement.scrollLeft = curTab.offsetLeft - 16;
  }

  // Current section in the menu
  const links = menu ? [...menu.querySelectorAll('a[href^="#"]:not(.btn)')] : [];
  const sections = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  if ('IntersectionObserver' in window && sections.length) {
    const navObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === '#' + entry.target.id)));
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach((s) => navObserver.observe(s));
  }

  // Monuments page: show one settlement's monuments (or all); ?place=Name opens one directly
  const monSel = document.getElementById('mon-place');
  if (monSel) {
    const blocks = [...document.querySelectorAll('.mon-block')];
    const count = document.getElementById('mon-count');
    const show = (name) => {
      let n = 0;
      blocks.forEach((b) => { const on = !name || b.dataset.place === name; b.hidden = !on; if (on) n += b.querySelectorAll('.mon').length; });
      if (count) count.textContent = name ? (n ? `${name}՝ ${n} հուշարձան` : '') : `Բոլոր բնակավայրերը՝ ${n} հուշարձան`;
    };
    let q = '';
    try { q = new URLSearchParams(location.search).get('place') || ''; } catch (x) { q = ''; }
    if (q && [...monSel.options].some((o) => o.value === q)) monSel.value = q;
    show(monSel.value);
    monSel.addEventListener('change', () => {
      show(monSel.value);
      try { const u = new URL(location.href); if (monSel.value) u.searchParams.set('place', monSel.value); else u.searchParams.delete('place'); history.replaceState(null, '', u); } catch (x) { /* address unchanged */ }
    });
  }

  // Contact form: opens the visitor's own e-mail program with the message ready for the NGO.
  // Nothing is sent or stored by the page itself.
  const NGO_MAIL = (window.SITE && window.SITE.ngo && window.SITE.ngo.email) || 'settlementsngo@gmail.com';
  const form = document.getElementById('contactForm');
  const note = document.getElementById('form-note');
  if (form && note) form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const v = (n) => (form.elements[n] ? form.elements[n].value.trim() : '');
    const body = [`Անուն՝ ${v('name')}`, `Էլ. փոստ՝ ${v('email')}`, v('village') ? `Բնակավայր՝ ${v('village')}` : '', '', v('message')].filter((x, i) => x || i === 3).join('\n');
    const href = `mailto:${NGO_MAIL}?subject=${encodeURIComponent('Կայքից. ' + v('topic'))}&body=${encodeURIComponent(body)}`;
    note.innerHTML = `Բացվում է Ձեր էլ. փոստը՝ պատրաստի նամակով. ուղարկեք այն։ Եթե չբացվեց, գրեք <a href="${href}">${NGO_MAIL}</a> հասցեին։`;
    window.location.href = href;
  });

  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
}

/* ---------- Monitoring data: settlement card, distances, timeline, procurement ----------
   Everything below is drawn from data/site.js (window.SITE), which the daily job
   rewrites. If the file is missing, the pre-rendered markup stays as it is. */
{
  const D = window.SITE;
  if (D && D.settlements) {
    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t ?? '').replace(/[\uE000-\uF8FF]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const NB = ' ';
    const int = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
    const km = (x) => x.toFixed(1).replace('.', ',') + NB + 'կմ';
    const day = (iso) => String(iso).slice(0, 10).split('-').reverse().join('.');
    // a check time: "22.12.2026, 08:31" (Yerevan time, as the updater writes it), or just the day for older values
    const stamp = (iso) => (iso ? (String(iso).length > 10 ? `${day(iso)}, ${String(iso).slice(11, 16)}` : day(iso)) : '');
    const dm = (iso) => iso.slice(8, 10) + '.' + iso.slice(5, 7);
    const MONTHS = ['հունվար', 'փետրվար', 'մարտ', 'ապրիլ', 'մայիս', 'հունիս', 'հուլիս', 'օգոստոս', 'սեպտեմբեր', 'հոկտեմբեր', 'նոյեմբեր', 'դեկտեմբեր'];
    const monthName = (ym) => { const m = MONTHS[+ym.slice(5, 7) - 1]; return m[0].toUpperCase() + m.slice(1) + ' ' + ym.slice(0, 4); };
    const GROUPS = { y: 'Նախկին Եղեգնաձոր', a: 'Նախկին Արենի', e: 'Նախկին Եղեգիս' };
    const CENTRE = 'Եղեգնաձոր';
    const SEATS = D.sources && D.sources.seats;
    /* Շատին always comes first: first in every list, and its former community's group first in the picker */
    const PIN = 'Շատին';
    const S = D.settlements.slice().sort((a, b) => (b.name === PIN) - (a.name === PIN));
    const GORDER = (() => { const k = Object.keys(GROUPS), p = (D.settlements.find((s) => s.name === PIN) || {}).group; return p ? [p, ...k.filter((g) => g !== p)] : k; })();
    const pinFirst = (a, b) => (b.name === PIN) - (a.name === PIN) || a.name.localeCompare(b.name, 'hy');
    const byName = Object.fromEntries(S.map((s) => [s.name, s]));
    /* Each settlement has its own address: the page's address + #slug (e.g. #getap).
       On the site's own host the current address is used; elsewhere (inside a viewer) the published one. */
    const siteUrl = (() => {
      try {
        const own = /^https?:$/.test(location.protocol) && (location.hostname.endsWith('github.io')
          || (D.site_url && new URL(D.site_url).hostname === location.hostname));
        return own ? location.origin + location.pathname.replace(/[^/]*$/, '') : (D.site_url || '');
      } catch (x) { return D.site_url || ''; }
    })();
    /* Armenian genitive of a place name: Գետափ → Գետափի, Մալիշկա → Մալիշկայի, Արենի → Արենիի */
    const gen = (n) => (n.endsWith('ա') ? n + 'յի' : n + 'ի');
    const linkOf = (name) => siteUrl + '#' + (byName[name] ? byName[name].slug : '');
    const tgOf = (name) => {
      const t = D.telegram || {};
      const c = ((t.villages && t.villages[name]) || t.all || '').replace(/^@/, '');
      return /^[A-Za-z0-9_]{4,}$/.test(c) ? 'https://t.me/' + c : '';
    };
    const QP = new URLSearchParams(location.search);
    const decisions = D.decisions || [];
    const procurement = D.procurement || [];
    const auctions = D.auctions || [];
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    /* Sessions ahead: the planned ones and any session whose page is already on yeghegnadzor.am
       but which has not been held yet (an extraordinary session is listed before it meets). */
    const heldSession = (s) => s.date < todayIso || decisions.some((d) => d.date === s.date);
    const upcoming = (D.upcoming || []).filter((u) => u.date >= todayIso)
      .concat((D.sessions || []).filter((s) => !heldSession(s) && !(D.upcoming || []).some((u) => u.date === s.date))
        .map((s) => ({ date: s.date, type: s.type, place: '', source: 'Նիստի էջը yeghegnadzor.am-ում', url: s.url, fromPage: true })))
      .sort((a, b) => a.date.localeCompare(b.date));
    const announcements = D.announcements || [];
    const MERGER = '2026-11-11';
    const money = (n) => int(n) + NB + '֏';
    const ha = (x) => String(+x.toFixed(4)).replace('.', ',') + NB + 'հա';
    const MONTHS_GEN = ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի', 'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'];
    const aucOf = (name) => auctions.filter((a) => (a.settlements || []).includes(name));
    const lotText = (a) => a.kind === 'land'
      ? [a.area_ha ? ha(a.area_ha) : '', (a.purpose ? a.purpose + ' նշանակության ' : '') + (a.plots > 1 ? a.plots + ' հողամաս' : 'հողամաս'), a.function || ''].filter(Boolean).join(', ')
      : (a.item || 'Շարժական գույք');
    const lotStatus = (a) => a.status === 'sold'
      ? `Վաճառվել է՝ ${money(a.sold_price || a.start_price)}${a.bids > 1 ? `, ${a.bids} հայտ` : ''}`
      : (a.status === 'open' ? `Ընթացքում է. մեկնարկային գինը՝ ${money(a.start_price)}` : `Չի վաճառվել. մեկնարկային գինը՝ ${money(a.start_price)}`);
    const decOf = (name) => decisions.filter((d) => (d.settlements || []).includes(name)).sort((a, b) => b.date.localeCompare(a.date));
    const procOf = (name) => procurement.filter((p) => (p.settlements || []).includes(name));
    /* Subvention projects (subvencianer.html): each project's path from the council's application
       to the Government's decision (with the state's share) and the procurement. Figures only from
       the decisions' annexes (e-gov.am), never estimated. */
    const SVD = D.subventions || {};
    const SV = SVD.projects || [];
    const svOf = (name) => SV.filter((p) => (p.settlements || []).includes(name));
    const svAmd = (p) => (p.gov || []).reduce((t, g) => t + (g.amd || 0), 0);
    const svPos = (p) => Math.max(0, svAmd(p));
    const svStage = (p) => ((p.proc || []).length ? 3 : (p.gov || []).length ? 2 : p.council ? 1 : 0);
    const SV_STAGE = ['', 'Հայտը հաստատված է', 'Պետությունը գումար է հատկացրել', 'Գնումն ընթացքում է'];
    const head = D.head || [];
    const heads = D.admin_heads || {};
    const problems = D.problems || [];
    const headOf = (name) => head.filter((d) => (d.settlements || []).includes(name));
    const probOf = (name) => problems.filter((x) => x.settlement === name);
    /* Remembered on this device only: the visitor's own village, and what they have already seen
       in each village, so that items added since the last visit can be marked «Նոր». */
    const store = {
      get: (k) => { try { return window.localStorage.getItem(k); } catch (x) { return null; } },
      set: (k, v) => { try { window.localStorage.setItem(k, v); } catch (x) { /* storage may be off */ } }
    };
    const myVillage = () => { const n = store.get('bhz-my'); return n && byName[n] ? n : null; };
    const setMy = (name) => { if (byName[name]) store.set('bhz-my', name); };
    const freshCache = {};
    const newSet = (name) => {
      if (freshCache[name]) return freshCache[name];
      const urls = [...decOf(name), ...headOf(name), ...procOf(name), ...aucOf(name)].map((x) => x.url);
      let seen = null;
      try { seen = JSON.parse(store.get('bhz-seen-' + byName[name].slug) || 'null'); } catch (x) { seen = null; }
      freshCache[name] = new Set(Array.isArray(seen) ? urls.filter((u) => !seen.includes(u)) : []);
      store.set('bhz-seen-' + byName[name].slug, JSON.stringify(urls));
      return freshCache[name];
    };
    /* A decision shown in plain words first, with its official title under it */
    /* a note on a record (e.g. the original document contradicts itself) shows under its text */
    const noteOf = (d) => (d.note ? `<small class="d-note">${esc(d.note)}</small>` : '');
    const twoLines = (d) => (d.plain ? `${esc(d.plain)}<small class="official">${esc(d.title)}</small>` : esc(d.title)) + noteOf(d);
    const isoDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
    const days = (a, b) => Math.round((isoDate(b) - isoDate(a)) / 86400000);
    const HEAD_CATS = [['addr', 'Հասցեավորում'], ['land', 'Հող և համայնքային գույք'], ['legal', 'Ինքնակամ շինությունների օրինականացում'], ['staff', 'Կադրեր և նշանակումներ'], ['permit', 'Թույլտվություններ'], ['amend', 'Նախկին որոշումների փոփոխություն'], ['social', 'Սոցիալական հարցեր'], ['other', 'Այլ']];
    const CAT_NAME = Object.fromEntries(HEAD_CATS);
    const ranked = S.filter((s) => s.name !== CENTRE).sort((a, b) => b.km - a.km);
    const key = (g) => `<i class="key key-${g}" aria-hidden="true"></i>`;

    document.querySelectorAll('[data-updated]').forEach((el) => { if (D.updated) el.textContent = stamp(D.updated); });
    // every page: when the data were last updated, in the footer
    const foot = document.querySelector('.foot-meta');
    if (foot && D.updated && !foot.querySelector('.foot-updated')) {
      const line = document.createElement('span');
      line.className = 'foot-updated';
      line.textContent = `Տվյալները թարմացվել են՝ ${stamp(D.updated)}`;
      foot.prepend(line);
    }

    /* Map layers: which settlements are marked */
    const LAYERS = {
      dec: { has: (n) => decOf(n).length > 0, key: 'Կանաչով են այն բնակավայրերը, որոնց անունը կա ավագանու որոշման վերնագրում։' },
      head: { has: (n) => headOf(n).length > 0, key: 'Կանաչով են այն բնակավայրերը, որոնց վերաբերող համայնքի ղեկավարի որոշում կա միավորումից հետո։ Բնակավայրը գտնված է որոշման տեքստում։' },
      proc: { has: (n) => procOf(n).length > 0, key: 'Կանաչով են այն բնակավայրերը, որոնց անունով գնման հայտարարություն կա 11.11.2026-ից հետո։' },
      auc: { has: (n) => aucOf(n).length > 0, key: 'Կանաչով են այն բնակավայրերը, որտեղ համայնքային գույք է աճուրդի հանվել e-auctions.am-ում (2026 թ.)։' },
      budget: { has: () => false, key: '2027 թ. բյուջեն դեռ հրապարակված չէ. երբ հրապարակվի, այստեղ կերևան գումարներն ըստ բնակավայրերի։' }
    };
    let layer = 'dec';
    let current = CENTRE;

    const board = $('board');
    const drawBoard = () => {
      if (!board) return;
      board.innerHTML = Object.keys(GROUPS).map((g) => {
        const list = S.filter((s) => s.group === g);
        const on = list.filter((s) => LAYERS[layer].has(s.name)).length;
        return `<div class="group"><div class="group-head"><h3>${key(g)}${GROUPS[g]}</h3><p class="count"><b>${on}</b> / ${list.length}</p></div>`
          + '<ul class="tiles">' + list.map((s) => `<li><button type="button" data-name="${esc(s.name)}" class="${LAYERS[layer].has(s.name) ? 'on' : ''}" aria-pressed="${s.name === current}">${esc(s.name)}</button></li>`).join('') + '</ul></div>';
      }).join('');
    };

    const applyLayer = () => {
      document.querySelectorAll('.map .pt').forEach((pt) => pt.classList.toggle('on', LAYERS[layer].has(pt.dataset.name)));
      document.querySelectorAll('.layers button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layer === layer)));
      const k = $('map-key');
      if (k) k.textContent = LAYERS[layer].key;
      drawBoard();
    };

    /* Settlement card */
    const sett = $('sett');
    const seatText = (s) => {
      if (s.seat) return esc(s.seat);
      if (s.name === 'Մոզրով') return 'Առանձին նստավայր չի սահմանվել. Մոզրովում է Գնիշիկի վարչական ղեկավարի նստավայրը';
      return 'Առանձին վարչական ղեկավարի նստավայր չի սահմանվել';
    };
    const drawCard = (name) => {
      const s = byName[name];
      if (!s || !sett) return;
      const ds = decOf(name);
      const ps = procOf(name);
      const fresh = newSet(name);
      const nw = (url) => (fresh.has(url) ? '<em class="new">Նոր</em>' : '');
      const dist = name === CENTRE
        ? '<b>Համայնքի կենտրոն</b>'
        : `<b>${km(s.km)}</b><span>ուղիղ գծով. ճանապարհով ավելի երկար է</span>`;
      const pop = s.pop2011 === 0
        ? '<b>0</b><span>2011 թ. մարդահամարով մշտական բնակիչ չի գրանցվել</span>'
        : `<b>${int(s.pop2011)}</b><span>2011 թ. մարդահամար</span>`;
      const decHtml = ds.length
        ? '<ul class="sett-list">' + ds.map((d) => `<li><a href="${esc(d.url)}"><code>${esc(d.no)}</code><span>${nw(d.url)}${twoLines(d)}</span><time datetime="${d.date}">${dm(d.date)}</time></a></li>`).join('') + '</ul>'
        : '<p class="sett-empty">Նոր ավագանու որոշումների վերնագրերում դեռ չի նշվել։</p>';
      const procHtml = ps.length
        ? '<ul class="sett-list sett-proc">' + ps.slice(0, 3).map((p) => `<li><a href="${esc(p.url)}"><span>${nw(p.url)}${esc(p.title)}</span><time datetime="${p.date}">${dm(p.date)}</time><small>${esc(p.section_short || '')}</small></a></li>`).join('') + '</ul>'
          + (ps.length > 3 ? `<p class="sett-more"><a href="gnumner.html?place=${encodeURIComponent(name)}" data-proc-filter="${esc(name)}">Բոլոր ${ps.length} հայտարարությունները</a></p>` : '')
        : '<p class="sett-empty">11.11.2026-ից հետո բնակավայրի անունով հայտարարություն չի գտնվել։</p>';
      const svs = svOf(name);
      const svHtml = !SV.length ? '' : `<h4 class="sett-h">Սուբվենցիոն ծրագրեր <span>${svs.length}</span></h4>`
        + (svs.length
          ? '<ul class="sett-list sett-sv">' + svs.slice(0, 3).map((p) => `<li><a href="subvencianer.html?place=${encodeURIComponent(name)}#subv"><span>${esc(p.short || p.title)}<small>${esc(SV_STAGE[svStage(p)])}${svAmd(p) > 0 ? ` · ${money(svAmd(p))}` : ''}</small></span><time>${esc((p.years || [p.year]).join('–'))}</time></a></li>`).join('') + '</ul>'
            + `<p class="sett-more"><a href="subvencianer.html?place=${encodeURIComponent(name)}#subv">${svs.length > 3 ? `Բոլոր ${svs.length} ծրագրերը` : 'Մանրամասներ'}</a></p>`
          : '<p class="sett-empty">Այս բնակավայրի անունով սուբվենցիոն ծրագիր դեռ չի գտնվել։</p>');
      const hs = headOf(name);
      /* One short line of facts at the top of the card */
      const summary = (() => {
        const all = ds.length + hs.length;
        const pc = procOf(name).filter((p) => p.date >= MERGER).length;
        const vh = heads[name];
        const who = name === CENTRE ? 'Համայնքի կենտրոն'
          : vh && vh.role === 'appoint' ? `Վարչական ղեկավար՝ <b>${esc(vh.person || '')}</b>`
            : vh && vh.role === 'release' ? 'Վարչական ղեկավար՝ <b>նշանակված չէ</b>'
              : 'Վարչական ղեկավար՝ որոշում չկա';
        const open = probOf(name).filter((x) => !x.closed).sort((a, b) => a.date.localeCompare(b.date));
        const prob = !open.length ? 'Բաց ահազանգ չկա'
          : `<b>${open.length}</b> բաց ահազանգ (${days(open[0].date, todayIso)} օր)`;
        const nu = fresh.size ? `<span class="is-new"><b>${fresh.size}</b> նոր՝ նախորդ այցից հետո</span>` : '';
        return nu + [`<b>${all}</b> որոշում`, `<b>${pc}</b> գնում`, who, prob].map((x) => `<span>${x}</span>`).join('');
      })();
      const vh = heads[name];
      const vhHtml = name === CENTRE ? ''
        : `<div><dt>Վարչական ղեկավար</dt><dd>${vh && vh.role === 'appoint'
          ? `<b>${esc(vh.person || 'Նշանակված է')}</b><span>վերանշանակվել է ${day(vh.date)}, <a href="${esc(vh.url)}">${esc(vh.no)} որոշում</a></span>`
          : vh && vh.role === 'release'
            ? `<b>Նշանակման որոշում դեռ չկա</b><span>պաշտոնակատարն ազատվել է ${day(vh.date)}, <a href="${esc(vh.url)}">${esc(vh.no)} որոշում</a></span>`
            : '<span>Համայնքի ղեկավարի որոշումներում դեռ նշված չէ</span>'}</dd></div>`;
      const cats = HEAD_CATS.map(([k, t]) => [t, hs.filter((d) => d.cat === k).length]).filter(([, n]) => n);
      const headHtml = hs.length
        ? `<p class="sett-empty">${cats.map(([t, n]) => `${esc(t.toLowerCase())}՝ ${n}`).join(', ')}։</p>`
          + '<ul class="sett-list">' + hs.slice(0, 3).map((d) => `<li><a href="${esc(d.url)}"><code>${esc(d.no)}</code><span>${nw(d.url)}${twoLines(d)}</span><time datetime="${d.date}">${dm(d.date)}</time></a></li>`).join('') + '</ul>'
          + (hs.length > 3 ? `<p class="sett-more"><a href="ghekavar.html?place=${encodeURIComponent(name)}" data-ld-filter="${esc(name)}">Բոլոր ${hs.length} որոշումները</a></p>` : '')
        : '<p class="sett-empty">Միավորումից հետո այս բնակավայրի մասին ղեկավարի որոշում չի գտնվել։</p>';
      const pr = probOf(name);
      const openPr = pr.filter((x) => !x.closed);
      const probHtml = (pr.length
        ? `<p class="sett-empty">Պաշտոնական համակարգում՝ ${pr.length} ահազանգ, որից ${openPr.length} բաց${openPr.length ? `՝ ամենահինը ${days(openPr[openPr.length - 1].date, todayIso)} օր է սպասում` : ''}։</p>`
        : '<p class="sett-empty">Պաշտոնական համակարգում այս բնակավայրից ահազանգ չկա։</p>')
        + `<p class="sett-more"><a href="ahazang.html?place=${encodeURIComponent(name)}" data-rp-place="${esc(name)}">Հայտնել խնդրի մասին</a></p>`;
      const as = aucOf(name);
      const soldSum = as.filter((a) => a.status === 'sold').reduce((t, a) => t + (a.sold_price || 0), 0);
      const aucHtml = as.length
        ? `<p class="sett-empty">${as.filter((a) => a.status === 'sold').length} վաճառված՝ ${money(soldSum)}, ${as.filter((a) => a.status === 'unsold').length} չվաճառված։</p>`
          + '<ul class="sett-list sett-proc">' + as.slice(0, 3).map((a) => `<li><a href="${esc(a.url)}"><span>${nw(a.url)}${esc(lotText(a))}</span><time datetime="${a.start.slice(0, 10)}">${dm(a.start.slice(0, 10))}</time><small>${esc(lotStatus(a))}</small></a></li>`).join('') + '</ul>'
          + (as.length > 3 ? `<p class="sett-more"><a href="gnumner.html?auc=${encodeURIComponent(name)}#auc" data-auc-filter="${esc(name)}">Բոլոր ${as.length} լոտերը</a></p>` : '')
        : '<p class="sett-empty">Այս բնակավայրում համայնքային գույքի աճուրդ չի գտնվել։</p>';
      // monuments of the state list: the first five, the rest behind a button, the page with photos for more
      const mon = window.MONUMENTS ? MONUMENTS[name] : null;
      const monHtml = !window.MONUMENTS ? '' : `<h4 class="sett-h">Պատմամշակութային հուշարձաններ <span>${mon ? mon.n : 0}</span></h4>`
        + (mon && mon.items
          ? `<p class="sett-empty">${mon.rep ? `Որից ${mon.rep}-ը՝ հանրապետական նշանակության։` : 'Բոլորը՝ տեղական նշանակության։'}</p>`
            + '<ul class="sett-list sett-mon">' + mon.items.map((i, k) => `<li${k >= 5 ? ' hidden' : ''}><b>${esc(i.t)}</b>${i.s ? '<span class="rep">Հանրապետական</span>' : ''}<small>${esc([i.d, i.w, i.p ? `${i.p} միավոր` : ''].filter(Boolean).join(' · '))}</small></li>`).join('') + '</ul>'
            + (mon.items.length > 5 ? `<button type="button" class="sett-mon-more" data-mon-more aria-expanded="false">Ցույց տալ բոլոր ${mon.items.length}-ը</button>` : '')
            + `<p class="sett-more"><a href="hushardzanner.html?place=${encodeURIComponent(name)}#list">Լուսանկարներ և մանրամասներ</a></p>`
          : '<p class="sett-empty">Պետական ցուցակում այս բնակավայրի համար առանձին գրառում չկա։</p>');
      const choose = '<div class="sett-pick"><label for="sett-pick">Ընտրեք բնակավայրը</label><select id="sett-pick">'
        + GORDER.map((g) => `<optgroup label="${GROUPS[g]} համայնք">${S.filter((x) => x.group === g).sort(pinFirst)
          .map((x) => `<option value="${esc(x.name)}"${x.name === name ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')
        + '</select></div>';
      sett.innerHTML = `<div class="app-bar"><span>Բնակավայրի քարտ</span><span>${key(s.group)}${GROUPS[s.group]}</span></div>
        ${choose}
        <div class="sett-body">
          <h3 class="sett-name">${esc(name)}</h3>
          <div class="sett-actions">
            <button type="button" class="btn btn-line-dark btn-sm" data-share>Կիսվել հղումով</button>
            <a class="btn btn-dark btn-sm" href="bnakavayr/${esc(s.slug)}.html">Բնակավայրի էջը</a>
            <a class="btn btn-line-dark btn-sm" href="poster.html#${esc(s.slug)}" target="_blank" rel="noopener">Տպելու թերթիկ</a>
            ${tgOf(name) ? `<a class="btn btn-line-dark btn-sm" href="${esc(tgOf(name))}" target="_blank" rel="noopener">Ծանուցումներ Telegram-ում</a>` : ''}
          </div>
          <p class="sett-status" id="sett-status" role="status"></p>
          <p class="sett-sum" title="Միավորումից (${day(MERGER)}) ի վեր">${summary}</p>
          <dl class="facts">
            <div><dt>Բնակչություն</dt><dd>${pop}</dd></div>
            <div><dt>Հեռավորությունը Եղեգնաձորից</dt><dd>${dist}</dd></div>
            <div><dt>${name === CENTRE ? 'Համայնքի ղեկավարի և ավագանու նստավայրը' : 'Վարչական ղեկավարի նստավայրը'}</dt><dd><span class="seat">${seatText(s)}</span>${SEATS ? `<a href="${esc(SEATS)}">N 09-Ա որոշում</a>` : ''}</dd></div>
            ${vhHtml}
          </dl>
          ${monHtml}
          ${svHtml}
          <h4 class="sett-h">Ավագանու որոշումներ <span>${ds.length}</span></h4>
          ${decHtml}
          <h4 class="sett-h">Համայնքի ղեկավարի որոշումներ <span>${hs.length}</span></h4>
          ${headHtml}
          <h4 class="sett-h">Ահազանգեր <span>${pr.length}</span></h4>
          ${probHtml}
          <h4 class="sett-h">Գնումների հայտարարություններ <span>${ps.length}</span></h4>
          ${procHtml}
          <h4 class="sett-h">Աճուրդներ <span>${as.length}</span></h4>
          ${aucHtml}
          <h4 class="sett-h">2027 թ. բյուջե</h4>
          <p class="sett-wait"><i aria-hidden="true"></i>Սպասվում է. բյուջեն դեռ հրապարակված չէ</p>
        </div>`;
    };

    let showOnMap = null;                                           // set by the terrain map once it is ready
    const pick = (name, opts = {}) => {
      if (!byName[name]) return;
      if (!sett) {
        if (opts.user) location.href = 'bnakavayrer.html#' + byName[name].slug;
        return;
      }
      current = name;
      if (opts.hash && siteUrl && location.href.startsWith(siteUrl)) {
        try { history.replaceState(null, '', '#' + byName[name].slug); } catch (x) { /* a viewer may not allow it */ }
      }
      document.querySelectorAll('.map .pt').forEach((pt) => pt.setAttribute('aria-pressed', String(pt.dataset.name === name)));
      if (showOnMap) showOnMap(name);
      document.querySelectorAll('#board button[data-name], #bars button[data-name]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.name === name)));
      drawCard(name);
      if (opts.scroll && sett) {
        const top = window.innerWidth > 1060 ? document.getElementById('pilot') : sett;
        top.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };

    if (sett) sett.addEventListener('click', async (e) => {
      const more = e.target.closest('[data-mon-more]');
      if (more) {
        const open = more.getAttribute('aria-expanded') !== 'true';
        sett.querySelectorAll('.sett-mon li').forEach((li, k) => { if (k >= 5) li.hidden = !open; });
        more.setAttribute('aria-expanded', String(open));
        more.textContent = open ? 'Ցույց տալ ավելի քիչ' : `Ցույց տալ բոլոր ${sett.querySelectorAll('.sett-mon li').length}-ը`;
        return;
      }
      const status = $('sett-status');
      const url = linkOf(current);
      if (e.target.closest('[data-share]')) {
        const title = `${current}. ի՞նչ է արվում բնակավայրի համար`;
        const url = byName[current] ? `${siteUrl}bnakavayr/${byName[current].slug}.html` : linkOf(current);
        try {
          if (navigator.share) { await navigator.share({ title, url }); return; }
          await navigator.clipboard.writeText(url);
          status.textContent = 'Հղումը պատճենված է՝ ' + url;
        } catch (x) {
          if (x && x.name === 'AbortError') return;
          status.textContent = 'Պատճենեք հղումը՝ ' + url;
        }
      }
    });

    document.querySelectorAll('.map .pt').forEach((pt) => {
      pt.addEventListener('click', () => pick(pt.dataset.name, { hash: true }));
      pt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(pt.dataset.name); }
      });
    });
    /* Terrain map: MapLibre with MapTiler's Topo map (free plan; the key works only on hamaynq.am). The map's
       own place names are left out, so only our 32 names show; peaks, rivers and roads stay, in Armenian where
       the map has it. The drawn map stays underneath until the terrain map is ready, and for good if the browser
       has no WebGL or MapTiler does not answer. MapLibre is loaded here, so the other pages never download it. */
    const MAPTILER_KEY = '4zvcVkVX3r2xmuQzNDQQ';
    const MAPTILER_STYLE = `https://api.maptiler.com/maps/topo-v2/style.json?key=${MAPTILER_KEY}`;
    const svgMap = document.querySelector('.map-frame svg.map');
    const load = (tag, attrs) => new Promise((ok, no) => {
      const el = document.createElement(tag);
      Object.assign(el, attrs);
      el.onload = ok; el.onerror = no;
      document.head.appendChild(el);
    });
    const hasWebGL = () => {
      try {
        const c = document.createElement('canvas');
        return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
      } catch (x) { return false; }
    };
    // the map's labels: no place names (ours are the markers), Armenian names first where the map has them,
    // peak heights in metres written «մ», and the peaks a little lighter than our names
    const tidyStyle = (style) => {
      const NAME = ['coalesce', ['get', 'name:hy'], ['get', 'name:en'], ['get', 'name']];
      const hy = (v) => JSON.parse(JSON.stringify(v)
        .split('["get","name:en"]').join('["coalesce",["get","name:hy"],["get","name:en"]]')
        .split('"{name:en}"').join(JSON.stringify(NAME)));
      style.layers = style.layers.filter((l) => l['source-layer'] !== 'place' && !/\(US\)/.test(l.id));
      style.layers.forEach((l) => {
        if (!l.layout || !l.layout['text-field']) return;
        if (l['source-layer'] === 'mountain_peak') {
          l.layout['text-field'] = ['case', ['has', 'ele'], ['concat', NAME, '\n', ['to-string', ['get', 'ele']], ' մ'], NAME];
          l.paint = Object.assign({}, l.paint, { 'text-opacity': 0.8 });
        } else {
          l.layout['text-field'] = hy(l.layout['text-field']);
        }
      });
      return style;
    };
    const buildTerrainMap = (svg, style) => {
      const ML = window.maplibregl, G = window.HAMAYNQ_GEO;
      if (!ML || !G || !G.ring) return;
      const ring = G.ring.map(([lat, lon]) => [lon, lat]);
      if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) ring.push(ring[0]);
      const lons = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
      const west = Math.min(...lons), east = Math.max(...lons), south = Math.min(...lats), north = Math.max(...lats);
      const padX = (east - west) * 0.5, padY = (north - south) * 0.5;
      // the drawn map stays underneath while the terrain map loads
      const box = document.createElement('div');
      box.className = 'map lmap';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', svg.getAttribute('aria-label') || 'Եղեգնաձոր համայնքի քարտեզը');
      const gl = document.createElement('div');
      gl.className = 'lmap-gl';
      svg.replaceWith(box);
      box.append(svg, gl);
      let map = null, ready = false, gone = false;
      // back to the drawn map, with the chosen settlement and layer as they are now
      const giveUp = () => {
        if (gone) return;
        gone = true; ready = true;
        clearTimeout(timer);
        showOnMap = null;
        try { if (map) map.remove(); } catch (x) { /* nothing to undo */ }
        box.replaceWith(svg);
        svg.querySelectorAll('.pt').forEach((pt) => pt.setAttribute('aria-pressed', String(pt.dataset.name === current)));
        applyLayer();
      };
      const timer = setTimeout(() => { if (!ready) giveUp(); }, 15000);
      try {
        map = new ML.Map({
          container: gl, style: tidyStyle(style),
          bounds: [[west, south], [east, north]], fitBoundsOptions: { padding: 12 },
          maxBounds: [[west - padX, south - padY], [east + padX, north + padY]],
          maxZoom: 16, dragRotate: false, pitchWithRotate: false, touchPitch: false,
          cooperativeGestures: true, attributionControl: false,
          locale: {
            'CooperativeGesturesHandler.WindowsHelpText': 'Քարտեզը մեծացնելու համար սեղմած պահեք Ctrl-ը և պտտեք անիվը',
            'CooperativeGesturesHandler.MacHelpText': 'Քարտեզը մեծացնելու համար սեղմած պահեք ⌘-ը և պտտեք անիվը',
            'CooperativeGesturesHandler.MobileHelpText': 'Քարտեզը շարժելու համար օգտագործեք երկու մատ',
            'NavigationControl.ZoomIn': 'Մեծացնել', 'NavigationControl.ZoomOut': 'Փոքրացնել',
            'AttributionControl.ToggleAttribution': 'Աղբյուրներ', 'Map.Title': 'Քարտեզ',
            'ScaleControl.Meters': 'մ', 'ScaleControl.Kilometers': 'կմ',
          },
        });
      } catch (x) { giveUp(); return; }
      // if MapTiler refuses the map tiles (its free monthly limit, or the key), the drawn map comes back
      let tilesOk = 0, tilesRefused = 0;
      map.on('sourcedata', (e) => { if (e.tile && e.tile.state === 'loaded' && e.source && e.source.type !== 'geojson') tilesOk += 1; });
      map.on('error', (e) => {
        const status = e && e.error && e.error.status;
        if ([401, 403, 429].includes(status)) tilesRefused += 1;
        if (tilesRefused >= 3 && tilesOk === 0) giveUp();
      });
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.addControl(new ML.NavigationControl({ showCompass: false }), 'top-right');
      // MapTiler's logo is a condition of its free plan
      map.addControl({
        onAdd() {
          const a = document.createElement('a');
          a.className = 'maplibregl-ctrl mt-logo';
          a.href = 'https://www.maptiler.com'; a.target = '_blank'; a.rel = 'noopener';
          a.innerHTML = '<img src="https://api.maptiler.com/resources/logo.svg" alt="MapTiler" width="67" height="20">';
          return a;
        },
        onRemove() {},
      }, 'bottom-left');
      map.addControl(new ML.ScaleControl({ unit: 'metric' }), 'bottom-right');
      map.addControl(new ML.AttributionControl({ compact: true }), 'bottom-right');
      map.on('load', () => {
        if (gone) return;
        ready = true;
        clearTimeout(timer);
        map.setMinZoom(map.getZoom() - 0.5);
        // focus: everything outside the community is veiled, the boundary drawn in the site's blue
        const firstLabel = (map.getStyle().layers.find((l) => l.type === 'symbol') || {}).id;
        map.addSource('hq-veil', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]], ring.slice().reverse()] } } });
        map.addSource('hq-line', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } } });
        map.addLayer({ id: 'hq-veil', type: 'fill', source: 'hq-veil', paint: { 'fill-color': '#f3f6f9', 'fill-opacity': 0.5 } }, firstLabel);
        map.addLayer({ id: 'hq-line', type: 'line', source: 'hq-line', layout: { 'line-join': 'round' }, paint: { 'line-color': '#025b97', 'line-width': 2.5, 'line-opacity': 0.85 } });
        // the 32 settlements: same shapes, colours and names as on the drawn map; the centre last, so it sits on top
        const markers = {};
        S.slice().sort((a, b) => (a.name === CENTRE) - (b.name === CENTRE)).forEach((s) => {
          if (typeof s.lat !== 'number' || typeof s.lon !== 'number') return;
          const side = (G.side && G.side[s.name]) || 'r';
          const el = document.createElement('div');
          el.className = ['pt', 'g-' + s.group, 'side-' + side, s.name === CENTRE ? 'centre' : '', s.name === 'Շատին' ? 'bold' : '', LAYERS[layer].has(s.name) ? 'on' : ''].join(' ').trim();
          el.innerHTML = `<i aria-hidden="true"></i><span>${esc(s.name)}</span>`;
          el.dataset.name = s.name;
          el.dataset.side = side;
          el.dataset.pop = s.pop2011 || 0;
          el.setAttribute('role', 'button');
          el.tabIndex = 0;
          el.setAttribute('aria-pressed', String(s.name === current));
          el.addEventListener('click', (e) => { e.stopPropagation(); pick(s.name, { hash: true }); });
          el.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(s.name); }
          });
          markers[s.name] = new ML.Marker({ element: el, anchor: 'center' }).setLngLat([s.lon, s.lat]).addTo(map);
          el.setAttribute('aria-label', `${s.name}․ բացել բնակավայրի քարտը`);
        });
        // names that would cover another name or point go to its other side, above or below; if none of these
        // is free, the name hides until the map is zoomed in (it shows on hover). The chosen and the highlighted
        // settlements are placed first, then the larger ones.
        const SIDES = ['r', 'l', 'b', 't', 'tr', 'br', 'tl', 'bl'];
        let lastSig = '';
        const placeLabels = () => {
          const items = Object.values(markers).map((m) => {
            const el = m.getElement(), p = map.project(m.getLngLat()), span = el.querySelector('span');
            const rank = el.getAttribute('aria-pressed') === 'true' ? 0 : el.classList.contains('centre') || el.classList.contains('bold') ? 1 : el.classList.contains('on') ? 2 : 3;
            return { el, p, w: span.offsetWidth, rank, pop: +el.dataset.pop || 0 };
          });
          const sig = map.getZoom().toFixed(2) + gl.clientWidth + items.map((it) => it.rank).join('');
          if (sig === lastSig) return;
          lastSig = sig;
          items.sort((a, b) => a.rank - b.rank || b.pop - a.pop);
          const dots = items.map((it) => it.p);
          const taken = [];
          const box = (it, side) => {                               // where the name's text sits for each side (see styles.css)
            const { x, y } = it.p, w = it.w;
            switch (side) {
              case 'r': return { l: x + 12, t: y - 8, r: x + 12 + w, b: y + 8 };
              case 'l': return { l: x - 12 - w, t: y - 8, r: x - 12, b: y + 8 };
              case 'b': return { l: x - w / 2, t: y + 8, r: x + w / 2, b: y + 24 };
              case 't': return { l: x - w / 2, t: y - 24, r: x + w / 2, b: y - 8 };
              case 'tr': return { l: x + 8, t: y - 22, r: x + 8 + w, b: y - 6 };
              case 'br': return { l: x + 8, t: y + 6, r: x + 8 + w, b: y + 22 };
              case 'tl': return { l: x - 8 - w, t: y - 22, r: x - 8, b: y - 6 };
              default: return { l: x - 8 - w, t: y + 6, r: x - 8, b: y + 22 };
            }
          };
          const meets = (q, o) => q.l < o.r && o.l < q.r && q.t < o.b && o.t < q.b;
          const nearDot = (q, d, pad) => q.l < d.x + pad && d.x - pad < q.r && q.t < d.y + pad && d.y - pad < q.b;
          const free = (q, k, pad) => !taken.some((o) => meets(q, o)) && !dots.some((d, j) => j !== k && nearDot(q, d, pad));
          items.forEach((it, k) => {
            if (!it.w) return;                                        // a name the page hides (phones)
            const order = [it.el.dataset.side || 'r', ...SIDES].filter((v, i, a) => a.indexOf(v) === i);
            // first with some room around the other points, so a name is not read as the next point's; then closer
            const side = order.find((sd) => free(box(it, sd), k, 10)) || order.find((sd) => free(box(it, sd), k, 7));
            it.el.classList.remove(...SIDES.map((sd) => 'side-' + sd));
            it.el.classList.add('side-' + (side || order[0]));
            it.el.classList.toggle('lbl-off', !side);
            if (side) taken.push(box(it, side));
          });
        };
        placeLabels();
        map.on('zoomend', placeLabels);
        map.on('resize', placeLabels);
        let queued = false;
        new MutationObserver(() => {
          if (queued) return;
          queued = true;
          requestAnimationFrame(() => { queued = false; placeLabels(); });
        }).observe(gl, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-pressed'] });
        showOnMap = (name) => {
          const m = markers[name];
          if (!m) return;
          const p = map.project(m.getLngLat()), w = gl.clientWidth, h = gl.clientHeight;
          if (p.x < w * 0.08 || p.x > w * 0.92 || p.y < h * 0.08 || p.y > h * 0.92) map.easeTo({ center: m.getLngLat(), duration: 600 });
        };
        svg.remove();
      });
    };
    if (svgMap && window.fetch && hasWebGL()) {
      Promise.all([
        fetch(MAPTILER_STYLE).then((r) => { if (!r.ok) throw new Error('style ' + r.status); return r.json(); }),
        load('link', { rel: 'stylesheet', href: 'assets/maplibre/maplibre-gl.css?v=4.7.1' }),
        load('script', { src: 'assets/maplibre/maplibre-gl.js?v=4.7.1' }),
        load('script', { src: 'assets/map-geo.js?v=20261228' }),
      ]).then(([style]) => buildTerrainMap(svgMap, style)).catch(() => { /* the drawn map stays */ });
    }

    /* the card's own drop-down: on a phone the map's points are small and the list is far below the card */
    if (sett) sett.addEventListener('change', (e) => {
      if (e.target.id === 'sett-pick' && e.target.value) {
        pick(e.target.value, { hash: true });
        const sel = $('sett-pick');
        if (sel) sel.focus({ preventScroll: true });
      }
    });
    if (board) board.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-name]');
      if (b) pick(b.dataset.name, { scroll: window.innerWidth <= 1060, hash: true });
    });
    document.querySelectorAll('.layers button').forEach((b) => b.addEventListener('click', () => { layer = b.dataset.layer; applyLayer(); }));

    /* Distances: summary per former community and the ranked bars */
    const avg = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    const sum = $('dist-sum');
    if (sum) {
      const rows = Object.keys(GROUPS).map((g) => {
        const list = S.filter((s) => s.group === g && s.name !== CENTRE);
        const pop = S.filter((s) => s.group === g).reduce((a, s) => a + s.pop2011, 0);
        const far = list.slice().sort((a, b) => b.km - a.km)[0];
        return `<div class="stat"><h3>${key(g)}${GROUPS[g]}</h3><p class="stat-v"><b>${km(avg(list.map((s) => s.km)))}</b><span>միջին հեռավորությունը</span></p>`
          + `<p class="stat-s">Ամենահեռուն՝ ${esc(far.name)}, ${km(far.km)}։ ${S.filter((s) => s.group === g).length} բնակավայր, ${int(pop)} բնակիչ (2011)։</p></div>`;
      }).join('');
      const named = S.filter((s) => decOf(s.name).length && s.name !== CENTRE);
      const other = S.filter((s) => !decOf(s.name).length && s.name !== CENTRE);
      const fact = named.length
        ? `<p class="stat-fact">Որոշման վերնագրում նշված բնակավայրերը (առանց կենտրոնի) Եղեգնաձորից միջինում ${km(avg(named.map((s) => s.km)))} են հեռու, չնշվածները՝ ${km(avg(other.map((s) => s.km)))}։</p>`
        : '';
      sum.innerHTML = rows + fact;
    }
    const bars = $('bars');
    if (bars) {
      const max = ranked[0] ? ranked[0].km : 1;
      bars.innerHTML = ranked.map((s) => {
        const mentioned = decOf(s.name).length > 0;
        const tip = `${s.name}. ${km(s.km)}, ${s.pop2011 ? int(s.pop2011) + ' բնակիչ (2011)' : '2011-ին բնակիչ չի գրանցվել'}, ${GROUPS[s.group].toLowerCase()}`;
        return `<li><button type="button" data-name="${esc(s.name)}" aria-pressed="false" title="${esc(tip)}" aria-label="${esc(tip)}. Բացել քարտը">`
          + `<span class="bar-name">${key(s.group)}${esc(s.name)}${mentioned ? '<i class="dot" aria-hidden="true"></i>' : ''}</span>`
          + `<span class="bar-track"><i style="width:${(s.km / max * 100).toFixed(1)}%"></i></span>`
          + `<b class="bar-val">${s.km.toFixed(1).replace('.', ',')}</b></button></li>`;
      }).join('');
      bars.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-name]');
        if (b) pick(b.dataset.name, { scroll: true, user: true });
      });
    }

    /* Calendar links: Google Calendar opens in the browser with the session filled in;
       Apple Calendar, Outlook and others take the .ics file (on iPhone it opens the Calendar app) */
    const gcal = (u) => {
      const d = u.date.replace(/-/g, '');
      let dates;
      if (u.time) {
        const [h, m] = u.time.split(':').map(Number);
        const end = `${pad(Math.min(h + 2, 23))}${pad(m)}00`;
        dates = `${d}T${pad(h)}${pad(m)}00/${d}T${end}`;
      } else {
        const [y, mo, da] = u.date.split('-').map(Number);
        const t = new Date(Date.UTC(y, mo - 1, da + 1));
        dates = `${d}/${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}`;
      }
      const q = new URLSearchParams({ action: 'TEMPLATE', text: `Եղեգնաձորի ավագանու ${(u.type || 'նիստ').toLowerCase()}`, dates, ctz: 'Asia/Yerevan',
        details: `Աղբյուրը՝ ${u.source || ''} ${u.url || ''}\nhttps://hamaynq.am/avagani.html`, location: u.place || 'Եղեգնաձորի համայնքապետարան' });
      return `https://calendar.google.com/calendar/render?${q}`;
    };

    /* Next session and open announcements */
    const next = $('next');
    if (next) {
      const u = upcoming[0];
      const open = announcements.filter((a) => !a.deadline || a.deadline >= todayIso);
      let html = '';
      if (u) {
        const [yy, mm, dd] = u.date.split('-').map(Number);
        const left = Math.round((new Date(yy, mm - 1, dd) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
        html += `<div class="next-card">
          <div class="next-date" aria-hidden="true"><b>${+u.date.slice(8, 10)}</b><span>${MONTHS_GEN[+u.date.slice(5, 7) - 1]}</span><span>${u.date.slice(0, 4)}</span></div>
          <div class="next-body">
            <p class="next-label">Հաջորդ նիստը</p>
            <h3>${+u.date.slice(8, 10)} ${MONTHS_GEN[+u.date.slice(5, 7) - 1]} ${u.date.slice(0, 4)} թ.${u.time ? `, ժամը ${esc(u.time)}` : ''}</h3>
            <p>${esc(u.type)}${u.place ? `, ${esc(u.place)}` : ''}${left === 0 ? '. այսօր' : left > 0 ? `. մնաց ${left} օր` : ''}</p>
            <p class="next-src">Աղբյուրը՝ <a href="${esc(u.url)}">${esc(u.source)}</a></p>
            <p class="next-cals"><a class="btn btn-dark" href="${esc(gcal(u))}" target="_blank" rel="noopener">Ավելացնել Google օրացույցում</a><a class="btn btn-line" href="data/sessions.ics" download="eghegnadzor-avagani-nister.ics">Apple, Outlook (.ics)</a></p>
          </div>
        </div>`;
      } else {
        html += '<div class="next-card"><div class="next-body"><p class="next-label">Հաջորդ նիստը</p><h3>Դեռ հայտարարված չէ</h3></div></div>';
      }
      html += `<div class="next-side">
          <h3>Բաց հայտարարություններ</h3>
          ${open.length ? '<ul>' + open.map((a) => `<li><a href="${esc(a.url)}">${esc(a.title)}</a><span>${a.deadline ? `մինչև ${day(a.deadline)}` : day(a.date)}</span></li>`).join('') + '</ul>' : '<p>Այս պահին բաց հայտարարություն չկա։</p>'}
          <p class="next-note">Արտահերթ նիստերը կհայտնվեն այստեղ, երբ համայնքապետարանը դրանց մասին հայտարարություն հրապարակի yeghegnadzor.am-ում։</p>
        </div>`;
      next.innerHTML = html;
    }

    /* Timeline by month */
    const tl = $('tl');
    if (tl) {
      const sessions = (D.sessions || []).filter(heldSession).sort((a, b) => a.date.localeCompare(b.date));
      const months = [...new Set(sessions.map((s) => s.date.slice(0, 7)).concat(decisions.map((d) => d.date.slice(0, 7)), upcoming.map((u) => u.date.slice(0, 7))))].sort();
      const maxDec = Math.max(1, ...months.map((m) => decisions.filter((d) => d.date.startsWith(m)).length));
      tl.innerHTML = `<p class="tl-key"><span><i class="sw sw-a" aria-hidden="true"></i>Կոնկրետ բնակավայրի համար</span><span><i class="sw sw-n" aria-hidden="true"></i>Այլ որոշումներ</span></p>`
        + months.map((m) => {
          const ses = sessions.filter((s) => s.date.startsWith(m));
          const dec = decisions.filter((d) => d.date.startsWith(m));
          const spec = dec.filter((d) => (d.settlements || []).length).length;
          const w = (n) => (n / maxDec * 100).toFixed(1);
          const sesHtml = ses.map((x) => {
            const ds = dec.filter((d) => d.date === x.date);
            const items = ds.map((d) => {
              const chips = (d.settlements || []).map((n) => `<button type="button" class="chip" data-name="${esc(n)}">${esc(n)}</button>`).join('');
              return `<li><a href="${esc(d.url)}"><code>${esc(d.no)}</code><span>${twoLines(d)}</span></a>${chips ? `<span class="chips">${chips}</span>` : ''}</li>`;
            }).join('');
            const linksHtml = [x.video ? `<a href="${esc(x.video)}">Տեսագրություն</a>` : '', x.url ? `<a href="${esc(x.url)}">Նիստի էջը</a>` : ''].filter(Boolean).join('');
            return `<li class="tl-session"><time datetime="${x.date}">${dm(x.date)}</time><div><h4>Նիստ ${x.n}<span>${esc(x.type)}</span></h4>`
              + `<details${x === ses[ses.length - 1] && m === months[months.length - 1] ? ' open' : ''}><summary>${ds.length} որոշում</summary><ul class="tl-dec">${items}</ul></details></div>`
              + `<p class="tl-links">${linksHtml}</p></li>`;
          }).join('');
          const plans = upcoming.filter((u) => u.date.startsWith(m));
          const planHtml = plans.map((u) => `<li class="tl-session tl-plan"><time datetime="${u.date}">${dm(u.date)}</time><div><h4>Սպասվող նիստ<span>${esc(u.type)}${u.time ? `, ժամը ${esc(u.time)}` : ''}</span></h4><p class="tl-plan-src">${u.fromPage ? 'Նիստը հրավիրված է՝' : 'Օրը սահմանված է՝'} <a href="${esc(u.url)}">${esc(u.source)}</a></p></div><p class="tl-links"><a href="${esc(gcal(u))}" target="_blank" rel="noopener">Google օրացույց</a><a href="data/sessions.ics" download="eghegnadzor-avagani-nister.ics">.ics</a></p></li>`).join('');
          if (!ses.length && !dec.length) {
            return `<div class="tl-month tl-month-plan"><div class="tl-head"><h3>${monthName(m)}</h3><p class="tl-nums-plan">${plans.length} սպասվող նիստ</p></div><ol class="tl-sessions">${planHtml}</ol></div>`;
          }
          return `<div class="tl-month"><div class="tl-head"><h3>${monthName(m)}</h3>`
            + `<dl class="tl-nums"><div><dt>նիստ</dt><dd>${ses.length}</dd></div><div><dt>որոշում</dt><dd>${dec.length}</dd></div><div><dt>որից՝ բնակավայրի համար</dt><dd>${spec}</dd></div></dl>`
            + `<div class="tl-bar" role="img" aria-label="${dec.length} որոշում, որից ${spec}-ը՝ կոնկրետ բնակավայրի համար">`
            + (spec ? `<i class="sw-a" style="width:${w(spec)}%"></i>` : '') + (dec.length - spec ? `<i class="sw-n" style="width:${w(dec.length - spec)}%"></i>` : '') + '</div></div>'
            + `<ol class="tl-sessions">${sesHtml}${planHtml}</ol></div>`;
        }).join('');
      tl.addEventListener('click', (e) => {
        const c = e.target.closest('.chip[data-name]');
        if (c) pick(c.dataset.name, { scroll: true, user: true });
      });
    }

    /* Budget and procurement */
    const budget = $('budget');
    if (budget) {
      const b = D.budget2027 || {};
      const amend = decisions.find((d) => d.no === '17-Ն');
      const plans = procurement.filter((p) => p.buyer === 'community' && /համայնքի կարիքների համար 2026թ\. կատարվող գնումների պլան/i.test(p.title) && /փոփոխված/i.test(p.title));
      const bd = b.status === 'adopted' && b.decision;
      budget.innerHTML = `<div class="app-bar"><span>Բյուջե <b>/ 2027</b></span><span>Ստուգվել է՝ ${stamp(b.checked || D.decisions_checked)}</span></div>
        <div class="app-body">
          ${bd ? `<p class="wait-line is-ok"><i aria-hidden="true"></i>Ընդունված է</p>
          <p>Ավագանին 2027 թ. բյուջեն ընդունել է <a href="${esc(bd.url)}">N ${esc(bd.no)} որոշմամբ</a> (${day(bd.date)})։ Թվերը կավելացվեն որոշման փաստաթղթից։</p>`
          : `<p class="wait-line"><i aria-hidden="true"></i>Սպասվում է</p>
          <p>Միավորված համայնքի 2027 թ. բյուջեի մասին որոշում ավագանու որոշումների մեջ դեռ չկա։ Կայքը դա ստուգում է ամեն օր։</p>`}
          <p>2026 թ. շարունակում են գործել նախկին երեք համայնքների բյուջեները${amend ? `, որոնք փոփոխվել են <a href="${esc(amend.url)}">17-Ն որոշմամբ</a>` : ''}։</p>
          ${plans.length ? `<p>Համայնքի 2026 թ. գնումների պլանի փոփոխված տարբերակը gnumner.minfin.am-ում հրապարակվել է ${plans.length} անգամ՝ վերջինը ${day(plans[0].date)}-ին։</p>` : ''}
          <p>Բյուջեի հրապարակումից հետո ծախսերը կբաշխվեն ըստ բնակավայրերի, իսկ քարտեզի «Բյուջե 2027» շերտում կերևան գումարները։ Թվերը կվերցվեն միայն պաշտոնական փաստաթղթից։</p>
        </div>`;
    }
    /* Equalization dotation (subvencianer.html#dotacia): each year's amount for the community and,
       before the merger, for the former Areni and Yeghegis communities. From the annex of the
       Government's budget-execution decision; the next year shows as awaited until it is out. */
    const dt = $('dt');
    const DT = (D.dotations && D.dotations.years) || {};
    if (dt) {
      const ys = Object.keys(DT).sort();
      const next = String(Math.max(new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0), ...ys.map(Number)));
      const cols = [...new Set([...ys, next])].sort();
      const names = [...new Set(ys.flatMap((y) => DT[y].communities.map((c) => c.name)))]
        .sort((a, b) => (a.trim() === CENTRE ? -1 : b.trim() === CENTRE ? 1 : a.localeCompare(b, 'hy')));
      const amt = (y, n) => ((DT[y] && DT[y].communities.find((c) => c.name.trim() === n.trim())) || {}).amd;
      const dec1 = (x) => { const [i, f] = x.toFixed(1).split('.'); return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}.${f}`; };
      const mln = (v) => `${dec1(v / 1e6)} մլն ֏`;
      const thousand = (v) => `${dec1(v / 1000)} հազ. ֏`;
      const same = (a, b) => DT[a] && DT[b] && DT[a].communities.length === DT[b].communities.length;
      const growth = (y, v, pick, whole) => {
        const prev = cols[cols.indexOf(y) - 1];
        const p = prev && pick(prev);
        // after the merger a community's own row is not compared with the year before; the total is
        if (!p || !v || (!whole && !same(y, prev))) return '';
        const pc = ((v / p - 1) * 100);
        return `<small class="dt-ch" title="${prev} թ. համեմատ">${pc >= 0 ? '+' : '−'}${Math.abs(pc).toFixed(1)}%</small>`;
      };
      const cell = (y, v, pick, whole) => (DT[y] ? (v ? `<td data-y="${y} թ."><b>${mln(v)}</b><span>${thousand(v)}</span>${growth(y, v, pick, whole)}</td>` : `<td data-y="${y} թ." class="dt-wait">Միավորվել է Եղեգնաձորին</td>`)
        : `<td class="dt-wait" data-y="${y} թ.">Որոշումը դեռ չկա</td>`);
      const total = (y) => (DT[y] ? DT[y].communities.reduce((t, c) => t + c.amd, 0) : 0);
      const rows = names.map((n) => `<tr><th scope="row">${esc(n.trim())}${n.trim() === CENTRE ? '' : ' <small>նախկին համայնք</small>'}</th>${cols.map((y) => cell(y, amt(y, n), (yy) => amt(yy, n))).join('')}</tr>`).join('');
      const src = ys.map((y) => {
        const d = DT[y].decision;
        return d.kind === 'law'
          ? `${y} թ.՝ <a href="${esc(d.url)}">${esc(d.title)}</a> (${esc(d.no)}, ընդունված ${day(d.date)}), ${esc(d.annex)}`
          : `${y} թ.՝ <a href="${esc(d.url)}">N ${esc(d.no)} որոշում (${day(d.date)})</a>, «${esc(d.annex.replace(/\.xlsx?$/i, '').replace(/^\d+\.\s*/, ''))}»`;
      }).join('; ');
      const border = ys.map((y) => (DT[y].communities.find((c) => c.parts && c.parts.border) ? `${y} թ. գումարից ${mln(DT[y].communities.reduce((t, c) => t + ((c.parts && c.parts.border) || 0), 0))}-ը սահմանամերձ բնակավայրերի համար է (օրենքով՝ 5 մլն ֏ յուրաքանչյուրին)։ ` : '')).join('');
      dt.innerHTML = !ys.length ? '<p class="sv-empty">Դոտացիայի որոշումները դեռ չեն հավաքվել։</p>' : `<div class="dt-wrap"><table class="dt-table">
          <thead><tr><th scope="col">Համայնք</th>${cols.map((y) => `<th scope="col">${y} թ.</th>`).join('')}</tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><th scope="row">Միասին <small>այսօրվա Եղեգնաձոր համայնքի տարածքը</small></th>${cols.map((y) => cell(y, total(y), total, true)).join('')}</tr></tfoot>
        </table></div>
        <p class="sv-src">Միավորումից (11.11.2026) առաջ Արենին և Եղեգիսը առանձին համայնքներ էին և դոտացիա ստանում էին առանձին, իսկ 2027-ից Եղեգնաձոր համայնքը ստանում է մեկ գումար։ ${border}Գումարները՝ տարեկան, հազար դրամի տասնորդականի ճշտությամբ, ինչպես աղյուսակներում։ Աղբյուրը՝ ${src}։${D.dotations.checked ? ` Ստուգվել է՝ ${stamp(D.dotations.checked)}։` : ''}</p>`;
    }
    const sv = $('sv');
    if (sv) {
      let place = QP.get('place') || '';
      let year = '';
      const years = [...new Set(SV.flatMap((p) => p.years || [p.year]).filter(Boolean))].sort((a, b) => b - a);
      const step = (done, title, body) => `<li class="${done === true ? 'is-done' : done === 'na' ? 'is-na' : 'is-wait'}"><i aria-hidden="true"></i><div><b>${title}</b>${body}</div></li>`;
      const card = (p) => {
        const places = p.all ? (p.community && p.community !== CENTRE ? `Նախկին ${esc(p.community)} համայնք` : 'Բնակավայրը նշված չէ') : (p.settlements || []).map(esc).join(' · ');
        const amd = svAmd(p);
        const c = p.council;
        const pre = (p.gov || []).length > 0 && p.gov.every((g) => g.date < MERGER);
        const gov = (p.gov || []).map((g) => `<span class="sv-line"><a href="${esc(g.url)}">N ${esc(g.no)} որոշում, ${day(g.date)}</a>${g.amd ? `<span class="sv-sum">${g.amd < 0 ? '−' + money(-g.amd) : money(g.amd)}</span>` : ''}${g.pdf ? ` <a class="sv-pdf" href="${esc(g.pdf)}">հավելված (PDF)</a>` : ''}</span>`).join('');
        const pr = (p.proc || []).slice(0, 3).map((x) => `<span class="sv-line"><a href="${esc(x.url)}">${esc(x.section_short || 'Հայտարարություն')}, ${day(x.date)}</a>${x.what ? `<small class="sv-what">${esc(x.what)}</small>` : ''}</span>`).join('');
        return `<article class="sv-card" data-places="${esc((p.settlements || []).join('|'))}">
          <div class="sv-top"><span class="pill pill-council">${esc((p.years || [p.year]).join('–'))}</span>${p.program === 'participatory' ? '<span class="pill pill-head">Մասնակցային բյուջե</span>' : ''}<span class="sv-places">${places}</span></div>
          <h3 class="sv-title">${esc(p.short || p.title)}</h3>
          <details class="sv-official"><summary>Ինչպես է գրված ${p.gov && p.gov.length ? 'կառավարության որոշման' : 'ավագանու որոշման'} մեջ</summary><p>${esc(p.title)}</p>${p.typo_note ? `<p class="sv-typo">${esc(p.typo_note)}</p>` : ''}</details>
          ${amd > 0 ? `<p class="sv-amt"><b>${money(amd)}</b><span>պետական բյուջեից${(p.gov || []).length > 1 ? `՝ ${p.gov.length} որոշմամբ` : ''}</span></p>`
            : amd < 0 ? `<p class="sv-amt sv-amt-wait"><b>Գումարը նվազեցվել է</b><span>${money(-amd)}-ով, տե՛ս որոշումը</span></p>`
            : `<p class="sv-amt sv-amt-wait"><b>Գումար դեռ չկա</b><span>${p.gov && p.gov.length ? 'որոշման հավելվածում գումարը չի գտնվել' : 'կառավարության որոշում դեռ չի գտնվել'}</span></p>`}
          <ol class="sv-steps">
            ${c ? step(true, 'Ավագանու հավանություն', `<a href="${esc(c.url)}">N ${esc(c.no)} որոշում, ${day(c.date)}</a>`)
              : p.program === 'participatory' ? step('na', 'Բնակիչների քվեարկություն', '<span>Ծրագիրն ընտրվել է մասնակցային բյուջետավորմամբ</span>')
                : pre ? step('na', 'Ավագանու հավանություն', '<span>Մինչև միավորումը (11.11.2026) նախկին համայնքների ավագանիների որոշումները այստեղ չենք հավաքում</span>')
                  : step(false, 'Ավագանու հավանություն', '<span>Ավագանու որոշումը դեռ չի գտնվել</span>')}
            ${step(!!(p.gov || []).length, 'Կառավարության որոշում', gov || '<span>Դեռ չկա։ Ստուգվում է ամեն օր</span>')}
            ${step(!!(p.proc || []).length, 'Գնում', pr ? pr + '<small class="sv-what">Գտնվել է ըստ բնակավայրի և աշխատանքի տեսակի</small>' : '<span>11.11.2026-ից հետո հրապարակված գնումներում դեռ չի գտնվել</span>')}
          </ol>
        </article>`;
      };
      const draw = () => {
        const list = SV.filter((p) => (!place || (p.settlements || []).includes(place)) && (!year || (p.years || [p.year]).map(String).includes(year)))
          .sort((a, b) => (b.year || 0) - (a.year || 0) || svStage(b) - svStage(a) || svAmd(b) - svAmd(a));
        const places = new Set(SV.flatMap((p) => p.settlements || []));
        const govTotal = SV.reduce((t, g) => t + (g.gov || []).reduce((u, x) => u + (x.amd || 0), 0), 0);
        const opts = ['<option value="">Բոլոր բնակավայրերը</option>'].concat(S.filter((s) => places.has(s.name)).map((s) => `<option${s.name === place ? ' selected' : ''}>${esc(s.name)}</option>`)).join('');
        sv.innerHTML = `<div class="sv-kpis">
            <div><b>${SV.length}</b><span>ծրագիր</span></div>
            <div><b>${money(govTotal)}</b><span>պետական բյուջեից՝ գտնված որոշումներով</span></div>
            <div><b>${places.size}</b><span>բնակավայր</span></div>
          </div>
          ${SV.some((p) => p.program === 'participatory') ? '<p class="sv-note"><span class="pill pill-head">Մասնակցային բյուջե</span> նշանով ծրագրերն ընտրել են բնակիչները՝ քվեարկությամբ, իսկ պետությունը դրանք ֆինանսավորում է առանձին ծրագրով։</p>' : ''}
          <div class="sv-tools">
            ${years.length > 1 ? `<div class="seg" role="group" aria-label="Տարի"><button type="button" data-year="" aria-pressed="${!year}">Բոլորը</button>${years.map((y) => `<button type="button" data-year="${y}" aria-pressed="${String(y) === year}">${y}</button>`).join('')}</div>` : ''}
            <label class="sr" for="sv-place">Բնակավայր</label>
            <select id="sv-place">${opts}</select>
          </div>
          ${list.length ? `<div class="sv-grid">${list.map(card).join('')}</div>`
            : `<p class="sv-empty">${place ? `${esc(gen(place))} համար` : 'Այս ընտրությամբ'} սուբվենցիոն ծրագիր չի գտնվել։</p>`}
          <p class="sv-src">Աղբյուրները՝ <a href="https://www.e-gov.am/gov-decrees/">կառավարության որոշումներ (e-gov.am)</a>, <a href="https://www.yeghegnadzor.am/Pages/DocFlow/Default.aspx?nt=1&amp;dt=CouncilorDecision">ավագանու որոշումներ</a>, <a href="https://gnumner.minfin.am/">gnumner.minfin.am</a>։ Գումարները՝ որոշումների հավելվածներից, առանց կլորացման։${SVD.checked ? ` Ստուգվել է՝ ${stamp(SVD.checked)}։` : ''}</p>`;
      };
      sv.addEventListener('change', (ev) => {
        if (ev.target.id === 'sv-place') { place = ev.target.value; draw(); }
      });
      sv.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-year]');
        if (b) { year = b.dataset.year; draw(); }
      });
      draw();
    }
    /* A procurement has several notices (invitation, protocol, beneficial owners, contract...):
       they share a code. Plans have no code. */
    const pcode = (p) => { const c = String(p.code || '').replace(/[«»"\s]/g, ''); return c && !/լրացնել/i.test(c) ? c : ''; };
    const isPlan = (p) => p.section_short === 'Գնումների պլան';
    const MAIN_DOC = ['Բաց մրցույթ', 'Գնանշման հարցում', 'Հայտարարություն', 'ՀՈԱԿ/ՊՈԱԿ գնում'];
    const procGroups = (list) => {
      const m = new Map();
      list.forEach((p) => { const k = pcode(p) ? 'c' + pcode(p) : 'i' + p.id; if (!m.has(k)) m.set(k, []); m.get(k).push(p); });
      return [...m.values()].map((docs) => {
        const main = docs.find((p) => MAIN_DOC.includes(p.section_short)) || docs[docs.length - 1];
        return { main, docs, code: pcode(main), date: docs.map((p) => p.date).sort().pop() };
      }).sort((a, b) => b.date.localeCompare(a.date));
    };
    const commProcs = procGroups(procurement.filter((p) => p.buyer === 'community' && !isPlan(p)));
    const proc = $('proc');
    if (proc) {
      let filter = 'community';
      let place = '';
      let all = false;
      const FIRST = 12;
      const KIND = { community: 'Համայնքային', state: 'Պետական', other: 'Այլ' };
      const draw = () => {
        const list = procurement.filter((p) => (filter === 'all' || p.buyer === filter) && (!place || (p.settlements || []).includes(place)));
        const comm = procurement.filter((p) => p.buyer === 'community');
        const places = new Set(procurement.flatMap((p) => p.settlements || []));
        const opts = ['<option value="">Բոլոր բնակավայրերը</option>'].concat(S.filter((s) => places.has(s.name)).map((s) => `<option${s.name === place ? ' selected' : ''}>${esc(s.name)}</option>`)).join('');
        const groups = procGroups(list);
        const commPlans = comm.filter(isPlan).length;
        proc.innerHTML = `<div class="proc-kpis">
            <div><b>${commProcs.length}</b><span>համայնքային գնում՝ ըստ ծածկագրի</span></div>
            <div><b>${commPlans}</b><span>գնումների պլան՝ համայնքի և նրա կազմակերպությունների</span></div>
            <div><b>${places.size}</b><span>բնակավայր՝ անունով</span></div>
          </div>
          <div class="proc-tools">
            <div class="seg" role="group" aria-label="Պատվիրատու">
              ${['community', 'state', 'all'].map((k) => `<button type="button" data-kind="${k}" aria-pressed="${filter === k}">${k === 'all' ? 'Բոլորը' : KIND[k]}</button>`).join('')}
            </div>
            <label class="sr" for="proc-place">Բնակավայր</label>
            <select id="proc-place">${opts}</select>
          </div>
          ${groups.length ? '<ul class="rows proc-rows">' + groups.slice(0, all ? groups.length : FIRST).map((g) => { const p = g.main;
            const places = [...new Set(g.docs.flatMap((x) => x.settlements || []))];
            const docs = g.docs.length > 1 ? `<p class="pg-docs">${g.code ? `<span>${esc(g.code)}</span>` : ''}${g.docs.slice().sort((a, b) => a.date.localeCompare(b.date)).map((x) => `<a href="${esc(x.url)}">${esc(x.section_short || 'Հայտարարություն')}, ${dm(x.date)}</a>`).join('')}</p>` : '';
            return `<li${docs ? ' class="pg"' : ''}><a href="${esc(p.url)}"><time datetime="${g.date}">${dm(g.date)}</time><span><b>${esc(places.join(', ') || 'Ամբողջ համայնքը')}</b>${esc(p.title)}</span><code>${g.docs.length > 1 ? `${g.docs.length} փաստաթուղթ` : esc(p.section_short || '')}</code></a>${docs}</li>`; }).join('') + '</ul>'
            : '<p class="proc-empty">Այս ընտրությամբ հայտարարություն չկա։</p>'}
          ${!all && groups.length > FIRST ? `<button type="button" class="btn btn-line-dark proc-all">Ցույց տալ բոլոր ${groups.length}-ը</button>` : ''}
          <p class="proc-note">Աղբյուրը՝ gnumner.minfin.am-ի որոնում (${procurement.length} փաստաթուղթ 11.11.2026-ից)։ Նույն ծածկագրով փաստաթղթերը (հրավեր, արձանագրություն, պայմանագիր և այլն) միավորված են մեկ գնման տակ։ Հայտարարությունը կապվում է բնակավայրին, եթե նրա անունը կա վերնագրում։ Պայմանագրերի գումարները կավելացվեն կնքված պայմանագրերի հայտարարություններից։</p>`;
      };
      if (byName[QP.get('place')]) { place = QP.get('place'); filter = 'all'; all = true; }
      draw();
      proc.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-kind]');
        if (b) { filter = b.dataset.kind; all = false; draw(); }
        if (e.target.closest('.proc-all')) { all = true; draw(); }
      });
      proc.addEventListener('change', (e) => {
        if (e.target.id === 'proc-place') { place = e.target.value; all = false; draw(); }
      });
      document.addEventListener('click', (e) => {
        const a = e.target.closest('[data-proc-filter]');
        if (a) { place = a.dataset.procFilter; filter = 'all'; all = true; draw(); }
      });
    }

    /* Community property auctions (e-auctions.am) */
    const auc = $('auc');
    if (auc) {
      let afilter = 'all';
      let aplace = '';
      let aall = false;
      const sold = auctions.filter((a) => a.status === 'sold');
      const since = auctions.filter((a) => (a.published || '') >= MERGER);
      const places = [...new Set(auctions.flatMap((a) => a.settlements || []))];
      const byPlace = S.filter((x) => places.includes(x.name)).map((x) => {
        const L = aucOf(x.name);
        const so = L.filter((a) => a.status === 'sold');
        return { name: x.name, n: L.length, sold: so.length, sum: so.reduce((t, a) => t + (a.sold_price || 0), 0) };
      }).sort((a, b) => b.sum - a.sum || b.n - a.n);
      const noPlace = auctions.filter((a) => !(a.settlements || []).length);
      const multiAuc = auctions.filter((a) => (a.settlements || []).length > 1).length;
      const drawAuc = () => {
        const list = auctions.filter((a) => (afilter === 'all' || a.status === afilter) && (!aplace || (a.settlements || []).includes(aplace)));
        const shown = aall ? list : list.slice(0, 10);
        auc.innerHTML = `<div class="auc-head">
            <h3>Համայնքային գույքի աճուրդներ</h3>
            <p>${since.length ? `Միավորումից հետո հայտարարվել է ${since.length} լոտ։` : `Միավորումից հետո (${day(MERGER)}) համայնքը e-auctions.am-ում դեռ աճուրդ չի հայտարարել։ Ստորև նախկին Եղեգնաձոր և Արենի համայնքների 2026 թ. աճուրդներն են։`} Ստուգվել է՝ ${stamp(D.auctions_checked)}։</p>
          </div>
          <div class="auc-grid">
            <div class="auc-sum">
              <div class="proc-kpis">
                <div><b>${auctions.length}</b><span>լոտ</span></div>
                <div><b>${sold.length}</b><span>վաճառված</span></div>
                <div><b class="auc-total">${money(sold.reduce((t, a) => t + (a.sold_price || 0), 0))}</b><span>վաճառքից</span></div>
              </div>
              <table class="auc-table">
                <caption class="sr">Աճուրդներն ըստ բնակավայրերի</caption>
                <thead><tr><th scope="col">Բնակավայր</th><th scope="col">Լոտ</th><th scope="col">Վաճառված</th><th scope="col">Գումար</th></tr></thead>
                <tbody>${byPlace.map((r) => `<tr><th scope="row"><button type="button" class="linkish" data-auc-place="${esc(r.name)}">${esc(r.name)}</button></th><td>${r.n}</td><td>${r.sold}</td><td>${r.sum ? money(r.sum) : '—'}</td></tr>`).join('')}
                ${noPlace.length ? `<tr><th scope="row">Շարժական գույք (${esc([...new Set(noPlace.map((a) => a.community))].join(', '))})</th><td>${noPlace.length}</td><td>${noPlace.filter((a) => a.status === 'sold').length}</td><td>${money(noPlace.filter((a) => a.status === 'sold').reduce((t, a) => t + (a.sold_price || 0), 0))}</td></tr>` : ''}</tbody>
              </table>
            </div>
            <div class="auc-list">
              <div class="proc-tools">
                <div class="seg" role="group" aria-label="Արդյունք">
                  ${[['all', 'Բոլորը'], ['sold', 'Վաճառված'], ['unsold', 'Չվաճառված']].map(([k, t]) => `<button type="button" data-auc="${k}" aria-pressed="${afilter === k}">${t}</button>`).join('')}
                </div>
                <label class="sr" for="auc-place">Բնակավայր</label>
                <select id="auc-place"><option value="">Բոլոր բնակավայրերը</option>${byPlace.map((r) => `<option${r.name === aplace ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
              </div>
              <ul class="rows proc-rows">${shown.map((a) => `<li><a href="${esc(a.url)}"><time datetime="${a.start.slice(0, 10)}">${dm(a.start.slice(0, 10))}</time><span><b>${esc((a.settlements || []).join(', ') || a.community + ' համայնք')}</b>${esc(lotText(a))}</span><code class="st-${a.status}">${esc(lotStatus(a))}</code></a></li>`).join('')}</ul>
              ${!aall && list.length > 10 ? `<button type="button" class="btn btn-line-dark proc-all auc-all">Ցույց տալ բոլոր ${list.length}-ը</button>` : ''}
              <p class="proc-note">Աղբյուրը՝ e-auctions.am, «ՀՀ համայնքներ» բաժին։ Գինը և արդյունքը՝ լոտի էջից։ Բնակավայրը որոշվում է լոտի վերնագրից և կադաստրային ծածկագրից։${multiAuc ? ` ${multiAuc} լոտ վերաբերում է մի քանի բնակավայրի և աղյուսակում հաշվված է յուրաքանչյուրում։` : ''}</p>
            </div>
          </div>`;
      };
      if (byName[QP.get('auc')]) { aplace = QP.get('auc'); afilter = 'all'; aall = true; }
      drawAuc();
      auc.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-auc]');
        if (b) { afilter = b.dataset.auc; aall = false; drawAuc(); }
        const pl = e.target.closest('button[data-auc-place]');
        if (pl) { aplace = pl.dataset.aucPlace; aall = true; drawAuc(); }
        if (e.target.closest('.auc-clear')) { aplace = ''; aall = false; drawAuc(); }
      });
      auc.addEventListener('change', (e) => {
        if (e.target.id === 'auc-place') { aplace = e.target.value; aall = !!aplace; drawAuc(); const s = $('auc-place'); if (s) s.focus(); }
        if (e.target.closest('.auc-all')) { aall = true; drawAuc(); }
      });
      document.addEventListener('click', (e) => {
        const a = e.target.closest('[data-auc-filter]');
        if (a) { aplace = a.dataset.aucFilter; afilter = 'all'; aall = true; drawAuc(); }
      });
    }

    /* Community head's decisions and the settlements' administrative heads */
    const ld = $('ld');
    if (ld && head.length) {
      let cat = '';
      let place = '';
      let all = false;
      const FIRST = 12;
      const first = head.reduce((m, d) => (d.date < m ? d.date : m), head[0].date);
      const named = new Set(head.flatMap((d) => d.settlements || []));
      const counts = HEAD_CATS.map(([k, t]) => [k, t, head.filter((d) => d.cat === k).length]).filter((c) => c[2]);
      const max = Math.max(...counts.map((c) => c[2]));
      const drawLd = () => {
        const list = head.filter((d) => (!cat || d.cat === cat) && (!place || (d.settlements || []).includes(place)));
        const opts = ['<option value="">Բոլոր բնակավայրերը</option>'].concat(S.filter((x) => named.has(x.name)).map((x) => `<option${x.name === place ? ' selected' : ''}>${esc(x.name)}</option>`)).join('');
        ld.innerHTML = `<div class="app-bar"><span>Ղեկավարի որոշումներ <b>/ ըստ բնակավայրի</b></span><span>Ստուգվել է՝ ${stamp(D.head_checked || D.updated)}</span></div>
          <div class="proc-kpis ld-kpis">
            <div><b>${head.length}</b><span>որոշում ${day(first)}-ից</span></div>
            <div><b>${head.filter((d) => (d.settlements || []).length).length}</b><span>կոնկրետ բնակավայրի համար</span></div>
            <div><b>${named.size}<em>/32</em></b><span>բնակավայր՝ առնվազն մեկ որոշմամբ</span></div>
          </div>
          <div class="ld-body">
            <div class="ld-cats" role="group" aria-label="Ոլորտ">
              <button type="button" data-cat="" aria-pressed="${!cat}"><span>Բոլոր ոլորտները</span><b>${head.length}</b></button>
              ${counts.map(([k, t, n]) => `<button type="button" data-cat="${k}" aria-pressed="${cat === k}"><span>${esc(t)}</span><b>${n}</b><i style="--w:${Math.round(n / max * 100)}%"></i></button>`).join('')}
            </div>
            <div class="ld-main">
              <div class="proc-tools">
                <p class="ld-count">${list.length} որոշում${cat ? `՝ «${esc(CAT_NAME[cat])}»` : ''}${place ? `, ${esc(place)}` : ''}</p>
                <label class="sr" for="ld-place">Բնակավայր</label>
                <select id="ld-place">${opts}</select>
              </div>
              ${list.length ? '<ul class="rows proc-rows ld-rows">' + list.slice(0, all ? list.length : FIRST).map((d) => `<li><a href="${esc(d.url)}"><code>${esc(d.no)}</code><span><b>${esc((d.settlements || []).join(', ') || 'Ամբողջ համայնքը')}</b>${twoLines(d)}</span><time datetime="${d.date}">${dm(d.date)}</time></a></li>`).join('') + '</ul>'
                : '<p class="proc-empty">Այս ընտրությամբ որոշում չկա։</p>'}
              ${!all && list.length > FIRST ? `<button type="button" class="btn btn-line-dark proc-all ld-all">Ցույց տալ բոլոր ${list.length}-ը</button>` : ''}
              <p class="proc-note">Աղբյուրը՝ <a href="${esc((D.sources && D.sources.head) || '#')}">yeghegnadzor.am, համայնքի ղեկավարի որոշումներ</a>։ Բնակավայրը որոշվում է որոշման տեքստից (օր.՝ «գյուղ Շատին», «Գլաձոր բնակավայրի»)։ Մասնավոր անձանց անունները չենք ցուցադրում. ամբողջական տեքստը՝ հղումով։</p>
            </div>
          </div>`;
      };
      if (byName[QP.get('place')]) { place = QP.get('place'); cat = ''; all = true; }
      drawLd();
      ld.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-cat]');
        if (b) { cat = b.dataset.cat; all = false; drawLd(); }
        if (e.target.closest('.ld-all')) { all = true; drawLd(); }
      });
      ld.addEventListener('change', (e) => {
        if (e.target.id === 'ld-place') { place = e.target.value; all = false; drawLd(); }
      });
      document.addEventListener('click', (e) => {
        const a = e.target.closest('[data-ld-filter]');
        if (a) { place = a.dataset.ldFilter; cat = ''; all = true; drawLd(); }
      });
    }
    const vhBox = $('vh');
    if (vhBox) {
      const others = S.filter((x) => x.name !== CENTRE);
      const appointed = others.filter((x) => heads[x.name] && heads[x.name].role === 'appoint');
      const released = others.filter((x) => heads[x.name] && heads[x.name].role === 'release');
      const none = others.filter((x) => !heads[x.name]);
      const lastRelease = released.map((x) => heads[x.name].date).sort().pop();
      const nameBtn = (x) => `<button type="button" class="chip" data-name="${esc(x.name)}">${esc(x.name)}</button>`;
      vhBox.innerHTML = `<div class="vh-head"><h3>Բնակավայրերի վարչական ղեկավարները</h3>
          <p>Ըստ համայնքի ղեկավարի որոշումների՝ ${day(D.head_checked || D.updated)} դրությամբ։ Եղեգնաձոր քաղաքը համայնքի կենտրոնն է։</p></div>
        <div class="vh-cols">
          <div class="vh-col"><h4><i class="vh-dot vh-on" aria-hidden="true"></i>Նշանակված <b>${appointed.length}</b></h4>
            <ul class="vh-list">${appointed.map((x) => { const h = heads[x.name]; return `<li><button type="button" class="linkish-ink" data-name="${esc(x.name)}">${esc(x.name)}</button><span>${esc(h.person || '')}</span><a href="${esc(h.url)}">${esc(h.no)}, ${dm(h.date)}</a></li>`; }).join('')}</ul></div>
          <div class="vh-col"><h4><i class="vh-dot vh-off" aria-hidden="true"></i>Պաշտոնակատարն ազատվել է <b>${released.length}</b></h4>
            ${released.length ? `<p class="vh-note">${day(lastRelease)}-ին ազատվել են պաշտոնակատարները. նոր նշանակման որոշում դեռ չի հրապարակվել։</p>` : ''}
            <p class="chips">${released.map(nameBtn).join('')}</p></div>
          <div class="vh-col"><h4><i class="vh-dot" aria-hidden="true"></i>Որոշումներում դեռ նշված չէ <b>${none.length}</b></h4>
            <p class="chips">${none.map(nameBtn).join('')}</p></div>
        </div>`;
      vhBox.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-name]');
        if (b) pick(b.dataset.name, { scroll: true, user: true });
      });
    }

    /* Residents' reports: the form only composes text; the official register is followed here */
    const rp = $('rp');
    if (rp) {
      const since = problems.filter((x) => x.date >= MERGER);
      const open = problems.filter((x) => !x.closed).sort((a, b) => a.date.localeCompare(b.date));
      const oldest = open[0];
      const closed = problems.filter((x) => x.closed);
      rp.innerHTML = `<div class="app-bar"><span>Գրանցված խնդիրներ <b>/ yeghegnadzor.am</b></span><span>Ստուգվել է՝ ${stamp(D.problems_checked || D.updated)}</span></div>
        <div class="proc-kpis rp-kpis">
          <div><b>${since.length}</b><span>նոր ահազանգ միավորումից հետո</span></div>
          <div><b>${open.length}</b><span>բաց՝ սպասում է լուծման</span></div>
          <div><b>${oldest ? days(oldest.date, todayIso) : 0}</b><span>օր՝ ամենահին բաց ահազանգը</span></div>
        </div>
        <div class="app-body">
          <p class="rp-lead">Համայնքապետարանի պաշտոնական համակարգում գրանցված է ${problems.length} խնդիր${problems.length ? `՝ ${day(problems.reduce((m, x) => (x.date < m ? x.date : m), problems[0].date))}-ից` : ''}, որից լուծված է ${closed.length}-ը։${since.length ? '' : ' Միավորումից հետո նոր ահազանգ չի գրանցվել։'}${oldest ? ` Ամենահին բաց ահազանգը ${day(oldest.date)}-ից է (${esc(oldest.settlement || '')}, ${esc(oldest.cat.toLowerCase())})։` : ''}</p>
          <ul class="rows proc-rows rp-rows">${problems.slice().sort((a, b) => b.date.localeCompare(a.date)).map((x) => `<li><a href="${esc(x.url)}"><time datetime="${x.date}">${day(x.date)}</time><span><b>${esc(x.settlement || 'Բնակավայրը նշված չէ')}</b>${esc(x.cat)}</span><code class="${x.closed ? 'st-sold' : 'st-open'}">${x.closed ? (days(x.date, x.closed) ? `Լուծված՝ ${days(x.date, x.closed)} օրում` : 'Լուծված նույն օրը') : `Սպասում է ${days(x.date, todayIso)} օր`}</code></a></li>`).join('')}</ul>
          <p class="proc-note">Աղբյուրը՝ <a href="${esc((D.sources && D.sources.problems) || '#')}">yeghegnadzor.am, «Գրանցված խնդիրներ»</a>։ Լուծման ժամկետը հաշվվում է ներկայացման օրից մինչև համայնքապետարանի նշած լուծման օրը։ Ներկայացնողների անունները չենք հրապարակում։</p>
        </div>`;
    }
    const form = $('rp-form');
    if (form) {
      /* With data-api the report goes to the NGO's service (worker/): it gets a number and appears in the register.
         Without it the form only composes text for the municipality's own channels, as before. */
      const API = (form.dataset.api || '').replace(/\/+$/, '');
      const direct = Boolean(API);
      document.querySelectorAll('[data-mode]').forEach((el) => { el.hidden = (el.dataset.mode === 'direct') !== direct; });
      const sel = $('rp-place');
      sel.innerHTML = '<option value="">Ընտրեք</option>' + S.map((x) => `<option>${esc(x.name)}</option>`).join('');
      if (byName[QP.get('place')]) sel.value = QP.get('place');
      const desc = $('rp-desc');
      const count = $('rp-count');
      const out = $('rp-out');
      const err = $('rp-err');
      const text = $('rp-text');
      const mail = $('rp-mail');
      const copied = $('rp-copied');
      const done = $('rp-done');
      const submit = $('rp-submit');
      const MAX = direct ? 1000 : 400;
      const MAIL_TO = ((D.contacts && D.contacts.emails) || ['yeghegnadzor@gmail.com']).join(',');
      const MAIL_CC = (D.ngo && D.ngo.email) || '';
      const shownAt = Date.now();
      let info = {};
      desc.maxLength = MAX;
      count.textContent = `${desc.value.length} / ${MAX}`;
      if (direct) submit.textContent = 'Ուղարկել ահազանգը';
      desc.addEventListener('input', () => { count.textContent = `${desc.value.length} / ${MAX}`; });
      // an error shows right under the field it is about (or under the button when no field is to blame)
      const errHome = [err.parentNode, err.nextSibling];
      const placeErr = (box, el) => {
        const host = el ? (el.closest('.rp-check') || el.closest('.rp-row > div') || el) : null;
        if (host) host.after(box); else errHome[0].insertBefore(box, errHome[1]);
        if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
      };
      const fail = (msg, el) => { err.hidden = false; err.textContent = msg; placeErr(err, el); return null; };
      form.addEventListener('input', (e) => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); err.hidden = true; } });
      form.addEventListener('change', (e) => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); err.hidden = true; } });
      const compose = () => {
        const place = sel.value;
        const what = desc.value.trim();
        if (!place) return fail('Ընտրեք բնակավայրը։', sel);
        if (what.length < 10) return fail('Նկարագրեք խնդիրը մի քանի բառով (առնվազն 10 նիշ)։', desc);
        err.hidden = true;
        const addr = $('rp-addr').value.trim();
        const catName = $('rp-cat').value;
        return { place, what, addr, catName, body: `Բնակավայր՝ ${place}\n${addr ? `Հասցե՝ ${addr}\n` : ''}${catName ? `Ոլորտ՝ ${catName}\n` : ''}\n${what}` };
      };
      const showOfficial = (c) => {
        text.value = c.body.slice(0, 1200);
        mail.href = `mailto:${MAIL_TO}?${MAIL_CC ? `cc=${encodeURIComponent(MAIL_CC)}&` : ''}subject=${encodeURIComponent(`Ահազանգ. ${c.place}${c.catName ? `, ${c.catName}` : ''}`)}&body=${encodeURIComponent(c.body)}`;
        out.hidden = false;
        copied.textContent = '';
        out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      };
      const ERR = {
        place: 'Ընտրեք բնակավայրը։', text: 'Նկարագրեք խնդիրը մի քանի բառով (առնվազն 10 նիշ)։', consent: 'Նշեք համաձայնության վանդակը։',
        too_fast: 'Մի պահ սպասեք և նորից սեղմեք «Ուղարկել»։', limit: 'Այս սարքից վերջին ժամում արդեն մի քանի ահազանգ է ուղարկվել։ Փորձեք ավելի ուշ կամ գրեք settlementsngo@gmail.com հասցեին։',
        check: 'Ստուգումը չանցավ։ Թարմացրեք էջը և նորից փորձեք։',
        links: 'Խնդրում ենք ահազանգում հղումներ չգրել։ Լուսանկար կամ փաստաթուղթ ուղարկելու համար գրեք settlementsngo@gmail.com հասցեին։',
        busy: 'Ձևը հիմա ծանրաբեռնված է։ Փորձեք մեկ ժամից կամ գրեք settlementsngo@gmail.com հասցեին։',
      };
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const c = compose();
        if (!c) return;
        if (!direct) { showOfficial(c); return; }
        if (!$('rp-consent').checked) { fail(ERR.consent, $('rp-consent')); return; }
        submit.disabled = true;
        submit.textContent = 'Ուղարկվում է…';
        try {
          const res = await fetch(`${API}/api/report`, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              place: c.place, cat: c.catName || null, addr: c.addr, text: c.what, urgent: $('rp-urgent').checked,
              name: $('rp-name').value.trim(), contact: $('rp-contact').value.trim(), consent: true,
              website: $('rp-website').value, t: shownAt, elapsed: Date.now() - shownAt, turnstile: window.turnstile ? window.turnstile.getResponse() : undefined,
            }),
          });
          const r = await res.json().catch(() => ({}));
          if (!res.ok || !r.ok) throw new Error(r.error || 'server');
          done.innerHTML = `<p class="rp-step"><b>✓</b>${r.repeat ? 'Այս ահազանգն արդեն գրանցված էր' : 'Ահազանգը գրանցված է'}</p>
            <p class="rp-num">${esc(r.num || '')}</p>
            <p>Պահեք այս համարը։ Մենք ահազանգը կստուգենք և կփոխանցենք համայնքապետարանին, իսկ ընթացքը կերևա <a href="#register">ահազանգերի ցանկում</a>։</p>
            ${info.register ? `<p><a class="btn btn-line" href="#subscribe" data-sub-place="${esc(c.place)}">Ստանալ «${esc(c.place)}» բնակավայրի նորությունները Telegram-ով</a></p>` : ''}
            <p><button type="button" class="rp-link" id="rp-again">Ուղարկել ևս մեկ ահազանգ</button></p>`;
          done.hidden = false;
          out.hidden = true;
          form.querySelectorAll('textarea, input:not([type=checkbox])').forEach((x) => { if (x.id !== 'rp-text') x.value = ''; });
          $('rp-urgent').checked = false;
          count.textContent = `0 / ${MAX}`;
          done.focus();
          done.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          if (window.turnstile) window.turnstile.reset();
          loadRegister();
        } catch (x) {
          const key = String(x && x.message);
          fail(ERR[key] || 'Չհաջողվեց ուղարկել։ Ստուգեք ինտերնետը և նորից փորձեք, կամ ուղարկեք պաշտոնական ուղիով՝ ներքևի հղումով։');
        } finally {
          submit.disabled = false;
          submit.textContent = 'Ուղարկել ահազանգը';
        }
      });
      $('rp-alt').addEventListener('click', () => { const c = compose(); if (c) showOfficial(c); });
      done.addEventListener('click', (e) => {
        if (e.target.id === 'rp-again') { done.hidden = true; desc.focus(); }
        const sp = e.target.closest('[data-sub-place]');
        if (sp && $('sub-place')) $('sub-place').value = sp.dataset.subPlace;
      });
      $('rp-official').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(text.value);
          copied.textContent = 'Տեքստը պատճենված է։ Պաշտոնական ձևում տեղադրեք այն «Նկարագրություն» դաշտում։';
        } catch (x) {
          text.focus();
          text.select();
          copied.textContent = 'Պատճենեք տեքստը վերևի դաշտից (այն արդեն նշված է) և տեղադրեք պաշտոնական ձևում։';
        }
      });
      document.addEventListener('click', (e) => {
        const a = e.target.closest('[data-rp-place]');
        if (a) sel.value = a.dataset.rpPlace;
      });

      /* The register: every report sent through this page, its number and progress; no names or contacts */
      const rg = $('rg');
      let rgData = null;
      let rgPlace = byName[QP.get('place')] ? QP.get('place') : '';
      const ST_CLASS = { new: 'new', forwarded: 'work', accepted: 'work', other: 'work', answered: 'done', resolved: 'done', duplicate: 'muted' };
      const dtime = (iso) => { const d = new Date(iso); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
      const drawRegister = () => {
        const d = rgData;
        const list = d.reports.filter((r) => !rgPlace || r.place === rgPlace);
        const open = d.total - d.closed;
        rg.innerHTML = `<div class="rg-head">
            <div class="rg-kpis"><div><b>${d.total}</b><span>ահազանգ</span></div><div><b>${d.closed}</b><span>լուծված կամ պատասխանված</span></div>${d.memo_signed ? `<div><b>${d.overdue}</b><span>ժամկետանց</span></div>` : `<div><b>${open}</b><span>ընթացքում</span></div>`}</div>
            <div class="rg-filter"><label for="rg-place">Բնակավայր</label><select id="rg-place"><option value="">Բոլորը</option>${S.map((x) => `<option${x.name === rgPlace ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
          </div>
          ${list.length ? `<ol class="rg-list">${list.map((r) => {
            const due = r.overdue ? `<span class="rg-due late">Ժամկետանց՝ ${dtime(r.overdue === 'ack' ? r.ack_due : r.answer_due)}-ից</span>`
              : (r.answer_due && !['answered', 'resolved', 'duplicate'].includes(r.status) ? `<span class="rg-due">Պատասխանի ժամկետը՝ ${dtime(r.answer_due)}</span>` : '');
            return `<li class="rg-item" id="r-${esc(r.num.replace(/\D/g, ''))}">
              <div class="rg-top"><b class="rg-num">${esc(r.num)}</b><time datetime="${esc(r.created)}">${dtime(r.created)}</time><span class="rg-place">${esc(r.place)}</span>${r.cat ? `<span class="rg-cat">${esc(r.cat)}</span>` : ''}${r.urgent ? '<span class="rg-urgent">Վթարային</span>' : ''}</div>
              ${r.checked ? `<p class="rg-text">${esc(r.text)}</p>${r.addr ? `<p class="rg-addr">Հասցե՝ ${esc(r.addr)}</p>` : ''}` : '<p class="rg-text rg-wait">Տեքստը կհրապարակվի ստուգումից հետո։</p>'}
              <p class="rg-status"><span class="rg-st ${r.overdue ? 'late' : ST_CLASS[r.status] || 'new'}">${esc(r.status_label)}</span><span>${dtime(r.status_at)}</span>${due}</p>
              ${r.note ? `<p class="rg-note">${esc(r.note)}</p>` : ''}
            </li>`;
          }).join('')}</ol>` : `<p class="rg-empty">${rgPlace ? `«${esc(rgPlace)}» բնակավայրից դեռ ահազանգ չի ուղարկվել։` : 'Դեռ ահազանգ չկա։ Առաջինը կարող եք ուղարկել վերևի ձևով։'}</p>`}
          <p class="rg-foot">${d.memo_signed ? 'Համայնքապետարանի հետ հուշագրով ստացումը հաստատվում է 1 աշխատանքային օրում, պատասխանը տրվում է 10 աշխատանքային օրում (վթարայինը՝ 24 ժամում)։ ' : ''}Թարմացվել է՝ ${dtime(d.updated)}։</p>`;
        const hit = /^#(?:Ա-|%D4%B1-|r-)0*(\d+)$/i.exec(location.hash);
        if (hit) {
          const el = $(`r-${hit[1].padStart(4, '0')}`);
          if (el) { el.classList.add('rg-hit'); el.scrollIntoView({ block: 'center' }); }
        }
      };
      const loadRegister = async () => {
        if (!direct || !rg) return;
        try {
          const res = await fetch(`${API}/api/reports?limit=200`, { cache: 'no-store' });
          if (!res.ok) throw new Error(res.status);
          rgData = await res.json();
          drawRegister();
        } catch (x) {
          rg.innerHTML = '<p class="rg-empty">Ցանկը հիմա չհաջողվեց բեռնել։ Փորձեք մի փոքր ուշ։</p>';
        }
        if (window.pinHash) window.pinHash();
      };
      if (rg) {
        rg.addEventListener('change', (e) => { if (e.target.id === 'rg-place') { rgPlace = e.target.value; drawRegister(); } });
      }

      /* Subscriptions: register (name, surname, phone, e-mail, settlement), then open Telegram with a one-time code */
      const subPlace = $('sub-place');
      const subForm = $('sub-reg');
      const subErr = $('sub-err');
      const subDone = $('sub-done');
      const SUB_ERR = {
        name: 'Գրեք անունը և ազգանունը։', phone: 'Ստուգեք հեռախոսահամարը։', email: 'Ստուգեք էլ. փոստի հասցեն։', place: 'Ընտրեք բնակավայրը։',
        consent: 'Նշեք համաձայնության վանդակը։', limit: 'Այս սարքից այսօր արդեն մի քանի գրանցում է արվել։ Փորձեք վաղը։', bot_off: 'Բաժանորդագրությունը ժամանակավորապես անհասանելի է։',
        busy: 'Գրանցումը հիմա ծանրաբեռնված է։ Փորձեք մեկ ժամից։',
      };
      const subErrHome = subErr ? [subErr.parentNode, subErr.nextSibling] : [];
      const subFail = (msg, el) => {
        subErr.hidden = false;
        subErr.textContent = msg;
        const host = el ? (el.closest('.rp-check') || el.closest('.rp-row > div') || el) : null;
        if (host) host.after(subErr); else subErrHome[0].insertBefore(subErr, subErrHome[1]);
        if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
      };
      if (subForm) {
        ['input', 'change'].forEach((ev) => subForm.addEventListener(ev, (e) => { if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); subErr.hidden = true; } }));
      }
      /* the phone always starts with +374: the code can't be erased, a pasted +374… or 0XX… number is tidied */
      const subPhone = $('sub-phone');
      const PRE = '+374 ';
      if (subPhone) {
        const tidy = () => {
          const v = subPhone.value;
          const at = v.indexOf('+374');
          let rest = at < 0 ? v : v.slice(0, at) + v.slice(at + 4).replace(/^\s/, '');
          const full = rest.match(/^\s*(\+|00)?374/);
          if (full && rest.slice(full[0].length).replace(/\D/g, '').length === 8) rest = rest.slice(full[0].length);
          rest = rest.replace(/[^\d\s()-]/g, '').replace(/^\s+/, '');
          if (/^0\d{8}$/.test(rest.replace(/\D/g, ''))) rest = rest.replace(/^([\s()-]*)0/, '$1');
          const nv = PRE + rest;
          if (nv !== v) { subPhone.value = nv; subPhone.setSelectionRange(nv.length, nv.length); }
        };
        const caret = () => {
          if (document.activeElement === subPhone && subPhone.selectionEnd < PRE.length) subPhone.setSelectionRange(PRE.length, PRE.length);
        };
        if (!subPhone.value.startsWith('+374')) subPhone.value = PRE;
        subPhone.addEventListener('input', tidy);
        subPhone.addEventListener('change', tidy);
        ['focus', 'click', 'keyup'].forEach((ev) => subPhone.addEventListener(ev, () => setTimeout(caret, 0)));
      }
      if (direct && subForm) {
        subPlace.innerHTML = '<option value="*">Ամբողջ համայնքը</option>' + S.map((x) => `<option>${esc(x.name)}</option>`).join('');
        if (byName[QP.get('place')]) subPlace.value = QP.get('place');
        subForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const v = (id) => $(id).value.trim();
          if (v('sub-first').length < 2) return subFail(SUB_ERR.name, $('sub-first'));
          if (v('sub-last').length < 2) return subFail(SUB_ERR.name, $('sub-last'));
          if (v('sub-phone').replace(/^\+374/, '').replace(/\D/g, '').length < 8) return subFail(SUB_ERR.phone, $('sub-phone'));
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('sub-email'))) return subFail(SUB_ERR.email, $('sub-email'));
          if (!$('sub-consent').checked) return subFail(SUB_ERR.consent, $('sub-consent'));
          subErr.hidden = true;
          const btn = $('sub-submit');
          btn.disabled = true;
          btn.textContent = 'Ուղարկվում է…';
          try {
            const res = await fetch(`${API}/api/register`, {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ first_name: v('sub-first'), last_name: v('sub-last'), phone: v('sub-phone'), email: v('sub-email'),
                places: [subPlace.value], consent: true, email_news: !$('sub-mail-row').hidden && $('sub-mail').checked, website: $('sub-website').value }),
            });
            const r = await res.json().catch(() => ({}));
            if (!res.ok || !r.ok) throw new Error(r.error || 'server');
            const where = subPlace.value === '*' ? 'ամբողջ համայնքի' : `«${esc(subPlace.value)}» բնակավայրի`;
            const mailNote = r.mail ? `<p>Ձեր էլ. փոստին ուղարկեցինք նամակ։ Բացեք այն և սեղմեք «Հաստատել բաժանորդագրությունը», որ ստանաք ${where} նորությունները էլ. փոստով։ Եթե նամակը չեք գտնում, ստուգեք «Սպամ» թղթապանակը։</p>` : '';
            subDone.innerHTML = `<p class="rp-step"><b>✓</b>Գրանցված եք</p>${mailNote}
              <p>${r.mail ? `Եթե ցանկանում եք նորությունները ստանալ նաև Telegram-ով, սեղմեք կոճակը` : `Մնաց վերջին քայլը՝ միացնել Telegram-ը, որ ստանաք ${where} նորությունները։ Սեղմեք կոճակը`}, Telegram-ում բացված բոտի էջում սեղմեք <b>Start</b> (կամ «Սկսել»)։</p>
              ${r.link ? `<p><a class="btn btn-dark" href="${esc(r.link)}" target="_blank" rel="noopener">Բացել Telegram-ը</a></p>` : ''}
              <p class="rp-note">Կոճակը գործում է մեկ անգամ։ Եթե Telegram չունեք, նախ տեղադրեք այն հեռախոսում։</p>`;
            subDone.hidden = false;
            subForm.hidden = true;
            subDone.focus();
          } catch (x) {
            subFail(SUB_ERR[String(x && x.message)] || 'Չհաջողվեց։ Ստուգեք ինտերնետը և նորից փորձեք։');
          } finally {
            btn.disabled = false;
            btn.textContent = 'Գրանցվել';
          }
        });
      }
      if (direct) {
        fetch(`${API}/api/info`).then((r) => r.json()).then((i) => {
          info = i || {};
          if (!info.register) $('subscribe').hidden = true;
          if (info.email && $('sub-mail-row')) $('sub-mail-row').hidden = false;
          if (window.pinHash) window.pinHash();
          if (info.turnstile) {
            const box = $('rp-turnstile');
            box.className = 'cf-turnstile';
            box.dataset.sitekey = info.turnstile;
            const sc = document.createElement('script');
            sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
            sc.async = true;
            document.head.appendChild(sc);
          }
        }).catch(() => { if ($('subscribe')) $('subscribe').hidden = true; });
        loadRegister();
      }
    }

    /* Home: the latest decisions of the council and of the head, newest first */
    const latest = $('latest');
    if (latest) {
      const all = decisions.map((d) => ({ ...d, who: 'Ավագանի' })).concat((D.head || []).map((d) => ({ ...d, who: 'Ղեկավար' })))
        .sort((a, b) => b.date.localeCompare(a.date) || b.no.localeCompare(a.no, 'hy', { numeric: true }));
      if (latest.dataset.mode === 'cards') {
        /* home page: cards, the update time beside the heading */
        if ($('latest-stamp')) $('latest-stamp').textContent = `Թարմացվել է՝ ${stamp(D.updated || todayIso)}`;
        latest.innerHTML = all.slice(0, 6).map((d) => `<li><a class="dec" href="${esc(d.url)}">`
          + `<span class="dec-top"><span class="pill ${d.who === 'Ավագանի' ? 'pill-council' : 'pill-head'}">${d.who}</span><time datetime="${d.date}">${day(d.date)}</time></span>`
          + `<b class="dec-place">${esc((d.settlements || []).join(', ') || 'Ամբողջ համայնքը')}</b>`
          + `<span class="dec-text">${esc(d.plain || d.title)}</span>${noteOf(d)}<span class="dec-no">Որոշում № ${esc(d.no)}</span></a></li>`).join('');
      } else {
        latest.innerHTML = `<div class="app-bar"><span>Վերջին որոշումները <b>/ ավագանի և ղեկավար</b></span><span>Թարմացվել է՝ ${stamp(D.updated || todayIso)}</span></div>`
          + '<ul class="rows">' + all.slice(0, 6).map((d) => `<li><a href="${esc(d.url)}"><code>${esc(d.no)}</code>`
            + `<span><b>${esc((d.settlements || []).join(', ') || 'Ամբողջ համայնքը')}</b>${esc(d.plain || d.title)}${noteOf(d)}</span>`
            + `<time datetime="${d.date}">${dm(d.date)}</time></a></li>`).join('') + '</ul>'
          + '<p class="latest-more"><a href="avagani.html">Ավագանու բոլոր որոշումները</a><a href="ghekavar.html">Ղեկավարի բոլոր որոշումները</a></p>';
      }
    }

    /* Hero summary */
    const named = new Set(decisions.flatMap((d) => d.settlements || []));
    const from = (list) => { const ds = list.map((x) => x.date).filter(Boolean).sort(); return ds.length ? day(ds[0]) + '-ից' : ''; };
    const first = (D.sessions || []).filter(heldSession).map((x) => x.date).concat(decisions.map((d) => d.date)).sort();
    const vals = {
      dec: decisions.length,
      ses: (D.sessions || []).filter(heldSession).length,
      named: named.size,
      proc: commProcs.length,
      head: (D.head || []).length,
      sett: S.length,
      decFrom: from(decisions),
      headFrom: from(D.head || []),
      procFrom: from(procurement.filter((p) => p.buyer === 'community')),
      range: first.length ? `${dm(first[0])}–${day(first[first.length - 1])}` : ''
    };
    document.querySelectorAll('[data-k]').forEach((el) => {
      if (vals[el.dataset.k] === undefined) return;
      el.textContent = String(vals[el.dataset.k]);
      if (el.tagName === 'DATA') el.value = String(vals[el.dataset.k]);
    });
    const hg = $('hero-groups');
    if (hg) hg.innerHTML = Object.keys(GROUPS).map((g) => {
      const list = S.filter((x) => x.group === g);
      const on = list.filter((x) => named.has(x.name)).length;
      return `<div class="dots"><span>${GROUPS[g].replace('Նախկին ', '')}</span><b>${on}/${list.length}</b><p>${list.map((x) => `<i${named.has(x.name) ? ' class="on"' : ''}></i>`).join('')}</p></div>`;
    }).join('');
    const ht = $('hero-topics');
    if (ht) {
      const counts = {};
      decisions.forEach((d) => { counts[d.topic] = (counts[d.topic] || 0) + 1; });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const mx = top.length ? top[0][1] : 1;
      ht.innerHTML = top.map(([t, n]) => `<div class="bar"><span>${esc(t)}</span><b>${n}</b><i style="--w:${Math.round(n / mx * 100)}%"></i></div>`).join('');
    }

    /* Calendar file. On an ordinary host the link downloads data/sessions.ics.
       Inside Claude's artifact viewer links cannot download, so the file is
       built from the same data and offered through the viewer's downloads. */
    if (window.claude && typeof window.claude.use === 'function') {
      const icsText = () => {
        const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//bnakavayreri-hamachap-zargacum//sessions//HY', 'CALSCALE:GREGORIAN'];
        upcoming.forEach((u) => {
          const [h, m] = (u.time || '00:00').split(':').map(Number);
          const [y, mo, d] = u.date.split('-').map(Number);
          const t = new Date(Date.UTC(y, mo - 1, d, h - 4, m));   // Yerevan is UTC+4
          const z = `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00Z`;
          L.push('BEGIN:VEVENT', `UID:session-${u.date}@bnakavayreri-monitor`, `DTSTAMP:${z}`, `DTSTART:${z}`,
            `SUMMARY:Եղեգնաձորի ավագանու ${(u.type || 'նիստ').toLowerCase()}`, `LOCATION:${u.place || ''}`,
            `DESCRIPTION:Աղբյուր՝ ${u.source || ''} ${u.url || ''}`, 'END:VEVENT');
        });
        L.push('END:VCALENDAR');
        return L.join('\r\n') + '\r\n';
      };
      const dl = window.claude.use('downloads');
      document.addEventListener('click', async (e) => {
        const a = e.target.closest('a[href="data/sessions.ics"]');
        if (!a) return;
        e.preventDefault();
        const downloads = await dl;
        if (!downloads) { a.hidden = true; return; }
        try { await downloads.save({ filename: 'eghegnadzor-avagani-nister.ics', data: icsText() }); } catch (err) { /* declined or unavailable */ }
      });
      dl.then((downloads) => { if (!downloads) document.querySelectorAll('a[href="data/sessions.ics"]').forEach((a) => { a.hidden = true; }); });
    }

    applyLayer();
    pick(CENTRE);
    /* #getap (or #Գետափ) in the address opens that settlement's card */
    /* «Ընտրեք Ձեր բնակավայրը»: 32 buttons at the top of the page */
    const picker = $('picker');
    const drawPicker = () => {
      if (!picker) return;
      const my = myVillage();
      const fresh = my ? newSet(my).size : 0;
      if (picker.dataset.mode === 'select') {
        /* home page: one drop-down list grouped by the former communities */
        picker.innerHTML = (my ? `<p class="hh-my">Ձեր բնակավայրը՝ <b>${esc(my)}</b>${fresh ? ` <em class="new">${fresh} նոր</em>` : ''} <button type="button" class="linkish" data-pick="${esc(my)}">Բացել քարտը</button></p>` : '')
          + '<label class="hh-pick-label" for="pk-select">Ընտրեք Ձեր բնակավայրը</label><div class="hh-pick-row">'
          + '<select id="pk-select" name="village"><option value="">32 բնակավայրից մեկը…</option>'
          + GORDER.map((g) => `<optgroup label="${GROUPS[g]} համայնք">${S.filter((x) => x.group === g).sort(pinFirst)
            .map((x) => `<option value="${esc(x.name)}"${x.name === my ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')
          + '</select><button class="btn btn-dark" type="submit">Բացել</button></div>'
          + '<p class="hh-pick-note">Ընտրությունը պահվում է միայն այս սարքում։ Հաջորդ անգամ նոր որոշումները կնշվեն «Նոր»։</p>';
        return;
      }
      picker.innerHTML = (my ? `<div class="pk-my"><p>Ձեր բնակավայրը՝ <b>${esc(my)}</b>${fresh ? ` <em class="new">${fresh} նոր</em>` : ''}</p><button type="button" class="btn btn-line-dark btn-sm" data-pick="${esc(my)}">Բացել քարտը</button></div>` : '')
        + GORDER.map((g) => `<div class="pk-group"><p class="app-label">${GROUPS[g]} համայնք</p><div class="pk-btns">${S.filter((x) => x.group === g).sort(pinFirst)
          .map((x) => `<button type="button" class="pk-btn${x.name === my ? ' is-my' : ''}" data-pick="${esc(x.name)}"${x.name === my ? ' aria-current="true"' : ''}>${esc(x.name)}</button>`).join('')}</div></div>`).join('')
        + '<p class="pk-note">Ձեր ընտրությունը պահվում է միայն այս սարքում։ Հաջորդ անգամ կայքը կբացվի Ձեր բնակավայրով, և նոր որոշումները կնշվեն «Նոր»։</p>';
    };
    if (picker) picker.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      setMy(b.dataset.pick);
      pick(b.dataset.pick, { scroll: true, hash: true, user: true });
      drawPicker();
    });
    if (picker && picker.tagName === 'FORM') picker.addEventListener('submit', (e) => {
      e.preventDefault();
      const sel = picker.querySelector('select');
      if (!sel || !sel.value) { if (sel) sel.focus(); return; }
      setMy(sel.value);
      pick(sel.value, { user: true });
    });

    const fromHash = (first) => {
      let h = '';
      try { h = decodeURIComponent(location.hash.slice(1)); } catch (x) { return; }
      const s = S.find((x) => x.slug === h.toLowerCase() || x.name === h);
      if (!sett) {
        if (s) location.replace('bnakavayrer.html#' + s.slug);
        else drawPicker();
        return;
      }
      if (!s) {
        if (first && myVillage()) pick(myVillage());   // the visitor's own village, without jumping down
        drawPicker();
        return;
      }
      setMy(s.name);
      drawPicker();
      pick(s.name, { scroll: !first });
      if (first) {
        // on arrival, wait until fonts and the map have settled, then jump (no animation)
        let at = null;
        const go = () => {
          if (at !== null && Math.abs(window.scrollY - at) > 40) return;   // the visitor has already scrolled
          (window.innerWidth > 1060 ? $('pilot') : sett).scrollIntoView({ block: 'start' });
          at = window.scrollY;
        };
        if (document.readyState === 'complete') setTimeout(go, 150);
        else window.addEventListener('load', () => setTimeout(go, 150), { once: true });
        setTimeout(go, 1200);
      }
    };
    fromHash(true);
    window.addEventListener('hashchange', () => fromHash(false));
    /* Telegram channel, once it is set in data/site.json */
    const tgAll = tgOf('');
    document.querySelectorAll('[data-tg]').forEach((a) => { if (tgAll) { a.href = tgAll; a.hidden = false; } });
  }
}

/* Home: the picture behind the heading. After the page has loaded, a silent looping video replaces the
   photo (AV1 1920×1080 on computers that play it, H.264 otherwise; a 1.1 MB version on phones). It has no sound, no controls and cannot be paused from the page.
   With "reduce motion" the still photo stays; with data saver or a 2G connection the photo stays with a
   slow zoom. Depth: the picture moves slower than the page when scrolling and leans toward the pointer. */
(() => {
  const hh = document.querySelector('.hh[data-video]');
  const layer = hh && hh.querySelector('.hh-layer');
  if (!layer || !window.matchMedia) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const conn = navigator.connection || {};
  const light = !!conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '');
  const phone = window.matchMedia('(max-width: 640px)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;
  const base = phone ? 1.06 : 1.04;
  if (light) hh.classList.add('still');
  const addVideo = () => {
    if (light || layer.querySelector('video')) return;
    const v = document.createElement('video');
    v.className = 'hh-video';
    v.muted = true; v.defaultMuted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
    ['muted', 'loop', 'autoplay', 'playsinline', 'disablepictureinpicture', 'disableremoteplayback'].forEach((a) => v.setAttribute(a, ''));
    v.setAttribute('aria-hidden', 'true'); v.tabIndex = -1;
    const go = () => { const p = v.play(); if (p) p.catch(() => {}); };
    /* computers: AV1 (sharper for its size) where the browser plays it, otherwise H.264; phones: the light H.264 */
    const av1 = !phone && hh.dataset.videoAv1 && v.canPlayType('video/mp4; codecs="av01.0.08M.08"') === 'probably';
    v.src = phone && hh.dataset.videoSm ? hh.dataset.videoSm : av1 ? hh.dataset.videoAv1 : hh.dataset.video;
    v.addEventListener('loadeddata', () => v.classList.add('on'), { once: true });
    v.addEventListener('error', () => {
      if (v.src.endsWith(hh.dataset.videoAv1 || '\u0000')) { v.src = hh.dataset.video; v.load(); go(); return; }
      v.remove(); hh.classList.add('still');
    });
    layer.appendChild(v);
    go();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  };
  if (document.readyState === 'complete') addVideo(); else window.addEventListener('load', addVideo, { once: true });

  let tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
  const draw = () => {
    raf = 0;
    cx += (tx - cx) * 0.06; cy += (ty - cy) * 0.06;
    const r = hh.getBoundingClientRect();
    if (r.bottom > 0) {
      const py = Math.max(0, -r.top) * (phone ? 0.2 : 0.3);
      layer.style.transform = `translate3d(0, ${py.toFixed(1)}px, 0) rotateX(${(cy * -1).toFixed(2)}deg) rotateY(${(cx * 1.5).toFixed(2)}deg) scale(${base})`;
      if (fine) { hh.style.setProperty('--tx', `${(cx * -6).toFixed(1)}px`); hh.style.setProperty('--ty', `${(cy * -4).toFixed(1)}px`); }
    }
    if (Math.abs(tx - cx) > 0.002 || Math.abs(ty - cy) > 0.002) raf = requestAnimationFrame(draw);
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  window.addEventListener('scroll', kick, { passive: true });
  if (fine) {
    hh.addEventListener('pointermove', (e) => { const r = hh.getBoundingClientRect(); tx = (e.clientX - r.left) / r.width - 0.5; ty = (e.clientY - r.top) / r.height - 0.5; kick(); });
    hh.addEventListener('pointerleave', () => { tx = 0; ty = 0; kick(); });
  }
  kick();
})();

/* A link to a part of a page (ahazang.html#subscribe, gnumner.html#auc, mer-masin.html#join …). The browser jumps
   before the script has shown hidden sections and filled lists from the service, so the target ends up lower than
   the screen. Until the reader scrolls or taps on their own, the target is put back at the top of the screen (under
   the header). Settlement addresses (bnakavayrer.html#shatin) are handled by the map itself. */
(() => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id || (window.SITE && (SITE.settlements || []).some((x) => x.slug === id))) return;
  let own = false;
  const stop = () => { own = true; };
  ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((ev) => addEventListener(ev, stop, { once: true, passive: true }));
  const pin = () => {
    if (own) return;
    const el = document.getElementById(id);
    if (el && !el.hidden && el.getClientRects().length) el.scrollIntoView({ block: 'start' });
  };
  window.pinHash = pin;
  pin();
  addEventListener('load', pin);
  [300, 1000, 2500].forEach((t) => setTimeout(pin, t));
  setTimeout(() => { own = true; }, 8000);                      // after a few seconds the page is the reader's
})();

/* Holiday snow and a short greeting until 7 January 2027 (Yerevan time), then both switch themselves off. Light: one canvas over the page that
   lets every tap and click through, few flakes on phones, paused in a hidden tab, none for readers who ask their
   system for less motion. Remove this block after the holidays. */
(() => {
  const END = Date.UTC(2027, 0, 7, 20, 0);                       // 8 January 00:00 in Yerevan
  if (Date.now() >= END) return;
  const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* the greeting: once per visit (the first page opened), winter colours, closes itself after 6 seconds or with ✕ */
  const greet = () => {
    try { if (sessionStorage.getItem('ny2027')) return; sessionStorage.setItem('ny2027', '1'); } catch (e) { /* private mode: show it */ }
    const st = document.createElement('style');
    st.textContent = `.ny{position:fixed;left:50%;top:78px;z-index:95;width:min(92vw,600px);transform:translate(-50%,-12px);opacity:0;
      transition:opacity .5s,transform .5s;padding:22px 60px 22px 26px;border:1px solid rgba(255,255,255,.28);border-radius:16px;
      background:linear-gradient(135deg,#0c2b4b 0%,#1b4f7d 60%,#2d6a9c 100%);color:#fff;box-shadow:0 14px 40px rgba(8,30,55,.35);overflow:hidden}
      .ny.is-on{opacity:1;transform:translate(-50%,0)}
      .ny::before{content:"❄ ❅ ❆";position:absolute;right:60px;bottom:-8px;font-size:44px;letter-spacing:6px;color:rgba(255,255,255,.12);pointer-events:none}
      .ny b{display:block;font-size:24px;font-weight:600;line-height:1.3}
      .ny span{display:block;margin-top:6px;font-size:17.5px;line-height:1.45;color:#dbe9f6}
      .ny small{display:block;margin-top:10px;font-size:13.5px;color:#a9c6e2}
      .ny button{position:absolute;top:4px;right:4px;width:44px;height:44px;border:0;background:none;color:#fff;font-size:22px;line-height:1;cursor:pointer;border-radius:12px}
      .ny button:hover,.ny button:focus-visible{background:rgba(255,255,255,.14)}
      @media (max-width:560px){.ny{padding:16px 52px 16px 20px}.ny b{font-size:18px}.ny span{font-size:15px}.ny small{font-size:12.5px}.ny::before{font-size:34px;right:52px}}`;
    document.head.appendChild(st);
    const box = document.createElement('div');
    box.className = 'ny';
    box.setAttribute('role', 'status');
    box.innerHTML = '<b>❄ Շնորհավոր Ամանոր և Սուրբ Ծնունդ</b><span>Բարի և խաղաղ 2027 թվական բոլոր բնակավայրերին։</span>'
      + '<small>«Բնակավայրերի համաչափ զարգացում» ՀԿ</small><button type="button" aria-label="Փակել">×</button>';
    // under the header and the section tabs (whatever their height on this screen)
    const bars = [document.querySelector('header'), document.querySelector('.tabs')].filter(Boolean)
      .map((el) => el.getBoundingClientRect().bottom).filter((y) => y > 0 && y < innerHeight / 2);
    box.style.top = Math.round((bars.length ? Math.max(...bars) : 66) + 12) + 'px';
    document.body.appendChild(box);
    const close = () => { box.classList.remove('is-on'); setTimeout(() => box.remove(), 600); };
    box.querySelector('button').addEventListener('click', close);
    requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('is-on')));
    setTimeout(close, 6000);
  };
  const start = () => {
    greet();
    if (still) return;
    const cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:90';
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    let w = 0, h = 0, flakes = [];
    const make = (top) => {
      const star = Math.random() < 0.14;
      return { x: Math.random() * w, y: top ? Math.random() * h : -20, r: star ? 9 + Math.random() * 7 : 1.8 + Math.random() * 2.8,
               star, vy: 0.35 + Math.random() * 0.8, sway: Math.random() * 6.28, sw: 0.006 + Math.random() * 0.012, a: 0.55 + Math.random() * 0.4 };
    };
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = innerWidth; h = innerHeight;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(90, Math.max(28, w / 15)));
      while (flakes.length < n) flakes.push(make(true));
      flakes.length = n;
    };
    size();
    addEventListener('resize', size);
    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy; f.sway += f.sw; f.x += Math.sin(f.sway) * 0.45;
        if (f.y > h + 20) Object.assign(f, make(false));
        ctx.globalAlpha = f.a;
        if (f.star) {
          ctx.font = `${f.r * 1.6}px sans-serif`;
          ctx.fillStyle = '#9fc4e3';
          ctx.fillText('❄', f.x, f.y);
        } else {
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283);
          ctx.fillStyle = '#ffffff'; ctx.fill();
          ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(90, 130, 170, .45)'; ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      raf = Date.now() < END ? requestAnimationFrame(draw) : (cv.remove(), 0);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) raf = requestAnimationFrame(draw);
    });
    raf = requestAnimationFrame(draw);
  };
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
