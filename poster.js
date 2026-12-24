/* A4 sheet for a settlement's notice board: what was decided and done for it since the
   merger, who to contact, how to report a problem, and a QR code to the settlement's page.
   poster.html#getap shows one settlement, poster.html#all all 32 (one per page). */
{
  const D = window.SITE;
  const root = document.getElementById('sheets');
  const pickEl = document.getElementById('pick');
  if (D && D.settlements && root) {
    const S = (D.settlements).slice().sort((a, b) => (b.name === 'Շատին') - (a.name === 'Շատին'));   // Շատին first
    const NB = ' ';
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const int = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
    const day = (iso) => iso.split('-').reverse().join('.');
    const km = (x) => x.toFixed(1).replace('.', ',') + NB + 'կմ';
    const MONTHS = ['Հունվար', 'Փետրվար', 'Մարտ', 'Ապրիլ', 'Մայիս', 'Հունիս', 'Հուլիս', 'Օգոստոս', 'Սեպտեմբեր', 'Հոկտեմբեր', 'Նոյեմբեր', 'Դեկտեմբեր'];
    const GROUPS = { y: 'Նախկին Եղեգնաձոր համայնք', a: 'Նախկին Արենի համայնք', e: 'Նախկին Եղեգիս համայնք' };
    const CENTRE = 'Եղեգնաձոր';
    const MERGER = '2026-11-11';
    const updated = (D.updated || MERGER).slice(0, 10);   // the day only: it is compared with dates below
    const has = (list, name) => (list || []).includes(name);
    const council = (name) => (D.decisions || []).filter((d) => has(d.settlements, name));
    const head = (name) => (D.head || []).filter((d) => has(d.settlements, name));
    const proc = (name) => (D.procurement || []).filter((p) => has(p.settlements, name) && p.date >= MERGER);
    const auc = (name) => (D.auctions || []).filter((a) => has(a.settlements, name));
    const contacts = D.contacts || {};
    const phone = (contacts.phones || ['+374 281 22020'])[0];
    const ngoMail = (D.ngo && D.ngo.email) || 'settlementsngo@gmail.com';

    const base = (() => {
      try {
        const own = /^https?:$/.test(location.protocol) && (location.hostname.endsWith('github.io')
          || (D.site_url && new URL(D.site_url).hostname === location.hostname));
        return own ? location.origin + location.pathname.replace(/poster\.html$/, '') : (D.site_url || '');
      } catch (x) { return D.site_url || ''; }
    })();
    /* Armenian genitive of a place name: Գետափ → Գետափի, Մալիշկա → Մալիշկայի, Արենի → Արենիի */
    const gen = (n) => (n.endsWith('ա') ? n + 'յի' : n + 'ի');
    const linkOf = (s) => base + '#' + s.slug;
    const shortLink = (s) => linkOf(s).replace(/^https?:\/\//, '');
    const tgOf = (name) => {
      const t = D.telegram || {};
      const c = ((t.villages && t.villages[name]) || t.all || '').replace(/^@/, '');
      return /^[A-Za-z0-9_]{4,}$/.test(c) ? 't.me/' + c : '';
    };
    const qr = (text) => {
      if (typeof window.qrcode !== 'function') return '';
      const q = window.qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true, title: 'QR կոդ' });
    };

    const headLine = (s) => {
      if (s.name === CENTRE) return 'Եղեգնաձոր քաղաքը համայնքի կենտրոնն է՝ համայնքի ղեկավարի և ավագանու նստավայրը։';
      const h = (D.admin_heads || {})[s.name];
      if (h && h.role === 'appoint') return `Վարչական ղեկավար՝ <b>${esc(h.person || '')}</b>, վերանշանակվել է ${day(h.date)} (որոշում ${esc(h.no)})։`;
      if (h && h.role === 'release') return `Վարչական ղեկավարի պաշտոնակատարն ազատվել է ${day(h.date)} (որոշում ${esc(h.no)}). ${day(updated)} դրությամբ նոր նշանակման որոշում չի հրապարակվել։`;
      return 'Վարչական ղեկավարի մասին համայնքի ղեկավարի որոշում դեռ չի հրապարակվել։';
    };

    const sheet = (s) => {
      const c = council(s.name);
      const h = head(s.name);
      const p = proc(s.name);
      const a = auc(s.name);
      const items = [
        ...c.map((d) => ({ date: d.date, kind: 'Ավագանու որոշում', no: d.no, title: d.plain || d.title })),
        ...h.map((d) => ({ date: d.date, kind: 'Ղեկավարի որոշում', no: d.no, title: d.plain || d.title })),
        ...p.map((d) => ({ date: d.date, kind: 'Գնման հայտարարություն', no: '', title: d.title }))
      ].sort((x, y) => y.date.localeCompare(x.date));
      const shown = items.slice(0, 7);
      const next = (D.upcoming || []).filter((u) => u.date >= updated).sort((x, y) => x.date.localeCompare(y.date))[0];
      const ym = updated.slice(0, 7);
      const tg = tgOf(s.name);
      const pop = s.pop2011 ? `${int(s.pop2011)} բնակիչ (2011 թ. մարդահամար)` : '2011 թ. մարդահամարով մշտական բնակիչ չի գրանցվել';
      const where = s.name === CENTRE ? 'համայնքի կենտրոն' : `${km(s.km)} Եղեգնաձորից (ուղիղ գծով)`;
      return `<article class="sheet" aria-label="${esc(s.name)}">
        <header class="sh-top">
          <img class="sh-logo" src="assets/logo-header.svg" alt="«Բնակավայրերի համաչափ զարգացում» ՀԿ" width="234" height="44">
          <p class="sh-month">${MONTHS[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}<br><span>Թերթիկ բնակավայրի ցուցատախտակի համար</span></p>
        </header>
        <p class="sh-kicker">Եղեգնաձոր համայնք · ${esc(GROUPS[s.group] || '')}</p>
        <h1 class="sh-name">${esc(s.name)}</h1>
        <p class="sh-lead">Ի՞նչ է որոշվել և արվել Ձեր բնակավայրի համար ${day(MERGER)}-ից՝ համայնքների միավորումից, մինչև ${day(updated)}</p>
        <p class="sh-facts">${pop} · ${where}</p>
        <ul class="sh-nums">
          <li><b>${c.length}</b><span>ավագանու որոշում</span></li>
          <li><b>${h.length}</b><span>համայնքի ղեկավարի որոշում</span></li>
          <li><b>${p.length}</b><span>գնման հայտարարություն</span></li>
          <li><b>${a.length}</b><span>աճուրդի լոտ (2026 թ.)</span></li>
        </ul>
        <p class="sh-head">${headLine(s)}</p>
        <section class="sh-list">
          <h2>Վերջին որոշումներն ու հայտարարությունները</h2>
          ${shown.length ? `<ol>${shown.map((x) => `<li><time datetime="${x.date}">${day(x.date)}</time><span class="sh-kind">${esc(x.kind)}${x.no ? ' ' + esc(x.no) : ''}</span><span class="sh-title">${esc(x.title)}</span></li>`).join('')}</ol>`
            + `<p class="sh-more" data-total="${items.length}"></p>`
            : '<p class="sh-empty">Այս ժամանակահատվածում Ձեր բնակավայրի անունով որոշում կամ գնման հայտարարություն չի գտնվել։ Եթե բնակավայրին ուշադրություն է պետք, հայտնեք համայնքապետարանին կամ մեզ։</p>'}
        </section>
        <div class="sh-cols">
          <section class="sh-box">
            <h2>Բնակավայրում խնդիր կա՞</h2>
            <ol class="sh-steps">
              <li>Գրանցեք համայնքապետարանի կայքում՝ <b>yeghegnadzor.am</b> → «Հայտնել խնդրի մասին»։ Գրանցված խնդիրը երևում է հրապարակային ցանկում։</li>
              <li>Զանգահարեք համայնքապետարան՝ <b>${esc(phone)}</b></li>
              <li>Կամ գրեք մեզ՝ <b>${esc(ngoMail)}</b></li>
            </ol>
            ${next ? `<p class="sh-next"><b>Ավագանու հաջորդ նիստը՝</b> ${day(next.date)}${next.time ? ', ժ. ' + esc(next.time) : ''}, ${esc(next.place || '')}</p>` : ''}
          </section>
          <section class="sh-qr">
            <div class="sh-qr-img">${qr(linkOf(s))}</div>
            <p><b>Սկանավորեք հեռախոսով</b>՝ ${esc(s.gen || gen(s.name))} էջը. բոլոր որոշումները, գնումները և ահազանգի ձևը։</p>
            <p class="sh-url">${esc(shortLink(s))}</p>
            ${tg ? `<p class="sh-tg">Ծանուցումներ Telegram-ում՝ <b>${esc(tg)}</b></p>` : ''}
          </section>
        </div>
        <footer class="sh-foot">Տվյալները պաշտոնական աղբյուրներից են՝ yeghegnadzor.am, gnumner.minfin.am, e-auctions.am։ Թարմացված՝ ${day(updated)}։ «Բնակավայրերի համաչափ զարգացում» ՀԿ · ${esc(ngoMail)}</footer>
      </article>`;
    };


    /* The permanent sheet: no dates and no figures, so it never goes out of date.
       The QR code opens the settlement's page, which the site refreshes every day. */
    const permSheet = (s) => {
      const tg = tgOf(s.name);
      return `<article class="sheet perm" aria-label="${esc(s.name)}">
        <header class="sh-top">
          <img class="sh-logo" src="assets/logo-header.svg" alt="«Բնակավայրերի համաչափ զարգացում» ՀԿ" width="234" height="44">
          <p class="sh-month">Եղեգնաձոր համայնք<br><span>${esc(GROUPS[s.group] || '')}</span></p>
        </header>
        <h1 class="pm-name">${esc(s.name)}</h1>
        <p class="pm-lead">Ի՞նչ է որոշվում և արվում Ձեր բնակավայրի համար</p>
        <div class="pm-qr">${qr(linkOf(s))}</div>
        <p class="pm-scan"><b>Սկանավորեք հեռախոսի տեսախցիկով</b></p>
        <p class="pm-fresh">Էջը թարմանում է ամեն օր՝ համայնքապետարանի պաշտոնական տվյալներով</p>
        <p class="pm-url">${esc(shortLink(s))}</p>
        <div class="pm-cols">
          <section>
            <h2>Էջում կգտնեք</h2>
            <ul>
              <li>ավագանու և համայնքի ղեկավարի որոշումները Ձեր բնակավայրի մասին</li>
              <li>գնումներն ու համայնքային գույքի աճուրդները</li>
              <li>վարչական ղեկավարին և ավագանու հաջորդ նիստը</li>
              <li>ահազանգ ուղարկելու ձևը</li>
            </ul>
          </section>
          <section>
            <h2>Բնակավայրում խնդիր կա՞</h2>
            <ul>
              <li>Գրանցեք՝ <b>yeghegnadzor.am</b> → «Հայտնել խնդրի մասին»</li>
              <li>Զանգահարեք համայնքապետարան՝ <b>${esc(phone)}</b></li>
              <li>Գրեք մեզ՝ <b>${esc(ngoMail)}</b></li>
              ${tg ? `<li>Նորությունները Telegram-ում՝ <b>${esc(tg)}</b></li>` : ''}
            </ul>
          </section>
        </div>
        <footer class="sh-foot">«Բնակավայրերի համաչափ զարգացում» ՀԿ · անկախ դիտարկում · ${esc(ngoMail)}</footer>
      </article>`;
    };

    /* Keep only the items that fit on the page, and say how many more are on the settlement's page */
    const fit = () => {
      root.querySelectorAll('.sh-list').forEach((box) => {
        const ol = box.querySelector('ol');
        const more = box.querySelector('.sh-more');
        if (!ol || !more) return;
        const total = +more.dataset.total;
        const note = () => {
          const left = total - ol.children.length;
          more.textContent = left > 0 ? `Եվս ${left}-ը՝ բնակավայրի էջում (սկանավորեք QR կոդը)։` : '';
        };
        note();
        while (ol.children.length > 1 && box.scrollHeight > box.clientHeight + 1) {
          ol.lastElementChild.remove();
          note();
        }
      });
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { draw(); });
    window.addEventListener('beforeprint', () => draw());

    /* Address: #getap is the permanent sheet, #getap:amis the monthly summary; #all and #all:amis print all 32 */
    const kindEl = document.getElementById('kind');
    pickEl.innerHTML = '<option value="all">Բոլոր 32 բնակավայրերը</option>' + S.map((s) => `<option value="${esc(s.slug)}">${esc(s.name)}</option>`).join('');
    const draw = () => {
      let h = '';
      try { h = decodeURIComponent(location.hash.slice(1)); } catch (x) { h = ''; }
      const [place, kind] = h.split(':');
      const monthly = kind === 'amis';
      const one = S.find((s) => s.slug === (place || '').toLowerCase() || s.name === place);
      const list = one ? [one] : (place === 'all' ? S : [S.find((s) => s.name === CENTRE) || S[0]]);
      pickEl.value = one ? one.slug : (place === 'all' ? 'all' : list[0].slug);
      if (kindEl) kindEl.value = monthly ? 'amis' : '';
      root.innerHTML = list.map(monthly ? sheet : permSheet).join('');
      if (monthly) fit();
      document.title = (list.length === 1 ? list[0].name + '. ' : '') + (monthly ? 'Ամսական ամփոփում' : 'Թերթիկ ցուցատախտակի համար');
    };
    const go = () => { location.hash = pickEl.value + (kindEl && kindEl.value ? ':' + kindEl.value : ''); };
    pickEl.addEventListener('change', go);
    if (kindEl) kindEl.addEventListener('change', go);
    window.addEventListener('hashchange', draw);
    document.getElementById('print').addEventListener('click', () => window.print());
    draw();
  }
}
