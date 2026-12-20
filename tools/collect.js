/*
 * Collects the yeghegnadzor.am pages that scripts/update_data.py needs, in a browser in Armenia.
 * yeghegnadzor.am refuses requests from GitHub's servers, so once a day this runs on a page of
 * yeghegnadzor.am, puts the pages in one JSON text (cache/yeghegnadzor.json) and shows a button
 * that copies it. The text is pasted into cache/yeghegnadzor.json on GitHub; the push starts the
 * "Update data" workflow, which reads the pages from that file (PAGE_CACHE).
 *
 * Reads only public pages, one at a time, about 15-40 requests a day.
 * Result: window.__bhz = {text, bytes, summary}; returns the summary and the button's position.
 */
(async () => {
  const SITE = 'https://www.yeghegnadzor.am';          // keys as update_data.py builds them
  const DOC = '/Pages/DocFlow/Default.aspx';
  const START = '2026-11-11';                          // the merged council's first session
  const RAW = 'https://raw.githubusercontent.com/settlementsngo-source/hamaynq/main/data/site.json';
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const iso = (d) => d.split('/').reverse().join('-');  // 21/12/2026 -> 2026-12-21
  const pages = {};
  const log = [];

  async function get(path) {
    await pause(250);
    const r = await fetch(path, { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) throw new Error(r.status + ' ' + path);
    return r.text();
  }
  const rowsOf = (h) => (h.match(/<tr class="dfGrid[\s\S]*?<\/tr>/g) || []).join('\n');
  function text(h) {
    h = h.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
    const ta = document.createElement('textarea');
    ta.innerHTML = h;
    return ta.value.replace(/\s+/g, ' ').trim();
  }

  // what the site already has, so that only new decisions' pages are opened
  let known = { council: new Set(), head: new Set(), ann: new Set() };
  try {
    const site = await (await fetch(RAW + '?t=' + Date.now(), { cache: 'no-store' })).json();
    known.council = new Set((site.decisions || []).map((d) => d.no));
    known.head = new Set((site.head || []).map((d) => d.no));
    known.ann = new Set((site.announcements || []).map((a) => String(a.id)));
  } catch (e) {
    log.push('site.json not read: ' + e.message);
  }

  // council decisions: list pages, newest first, until a page holds nothing new
  // (after a day or two without collection, the next run goes further back)
  const ROW = /<tr class="dfGrid[^"]*">\s*<td[^>]*><a[^>]*href="\?a=v&(?:amp;)?g=[0-9a-f-]{36}"[^>]*>([^<]+)<\/a>\s*<\/td><td[^>]*>(\d{2}\/\d{2}\/\d{4})<\/td>/g;
  let newCouncil = 0;
  for (let p = 1; p <= 6; p++) {
    const q = '?nt=1&dt=CouncilorDecision' + (p > 1 ? '&Grd=Page$' + p : '');
    const rows = rowsOf(await get(DOC + q));
    if (!rows) break;
    pages[SITE + DOC + q] = rows;
    let fresh = 0, older = false;
    for (const m of rows.matchAll(ROW)) {
      if (iso(m[2]) < START) { older = true; continue; }
      if (!known.council.has(m[1].trim())) fresh++;
    }
    newCouncil += fresh;
    if (older || (p >= 2 && !fresh)) break;
  }

  // sessions
  pages[SITE + DOC + '?nt=1&dt=Council'] = rowsOf(await get(DOC + '?nt=1&dt=Council'));

  // the head's decisions: list pages, and the page of each decision the site does not have yet
  const HEAD_ROW = /<tr class="dfGrid[^"]*">\s*<td[^>]*>([^<]+)<\/td>\s*<td[^>]*>(\d{2}\/\d{2}\/\d{4})<\/td>\s*<td><a[^>]*href="\?a=v&(?:amp;)?g=([0-9a-f-]{36})"/g;
  let newHead = 0;
  for (let p = 1; p <= 10; p++) {
    const q = '?nt=1&dt=Voroshum' + (p > 1 ? '&Grd=Page$' + p : '');
    const rows = rowsOf(await get(DOC + q));
    if (!rows) break;
    pages[SITE + DOC + q] = rows;
    let older = false;
    const before = newHead;
    for (const m of rows.matchAll(HEAD_ROW)) {
      const no = m[1].replace('--', '-').trim();
      if (iso(m[2]) < START) { older = true; continue; }
      if (known.head.has(no)) continue;
      const t = text(await get(DOC + '?a=v&g=' + m[3]));
      let a = t.indexOf('Ո Ր Ո Շ ՈՒ Մ');
      if (a < 0) a = Math.max(t.indexOf('ՈՐՈՇՈՒՄ'), 0);
      let b = t.indexOf('ՀԱՄԱՅՆՔԻ ՂԵԿԱՎԱՐ՝', a);
      if (b < 0) b = t.indexOf('Կից փաստաթղթեր', a);
      pages[SITE + DOC + '?a=v&g=' + m[3]] = t.slice(Math.max(a - 20, 0), b > a ? b + 40 : a + 4200);
      newHead++;
    }
    if (older || (p >= 2 && newHead === before)) break;
  }

  // announcements: the list, and the text of new session and auction notices
  const ANN_LIST = '/Pages/Misc/Announces/List.aspx';
  const annPage = (await get(ANN_LIST)).replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // update_data.py reads the first 6000 characters of each item; pictures and styles are dropped
  const chunks = annPage.split('class="HplFAQList"').slice(1, 16)
    .map((c) => c.replace(/<img[^>]*>/gi, ' ').replace(/\sstyle="[^"]*"/gi, '').slice(0, 6000));
  pages[SITE + ANN_LIST] = chunks.map((c) => '<div class="HplFAQList"' + c).join('\n');
  for (const chunk of chunks.slice(0, 8)) {
    const m = chunk.match(/recID=(\d+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!m || known.ann.has(m[1])) continue;
    if (!/ՆԻՍՏ|ԱՃՈՒՐԴ/i.test(text(m[2]).toUpperCase())) continue;
    const view = '/Pages/Misc/Announces/view.aspx?recID=' + m[1];
    pages[SITE + view] = text(await get(view));
  }

  // residents' problem register: the list as it is, and each report's details
  const probs = await get(DOC + '?nt=1&dt=R_Problems');
  pages[SITE + DOC + '?nt=1&dt=R_Problems'] = probs;
  const guids = [...new Set([...probs.matchAll(/href="Default\.aspx\?a=v&(?:amp;)?g=([0-9a-f-]{36})"/g)].map((m) => m[1]))];
  for (const g of guids.slice(0, 30)) {
    const h = await get(DOC + '?a=v&g=' + g);
    const i = h.indexOf('<h3'), j = h.lastIndexOf('</h3>');
    pages[SITE + DOC + '?a=v&g=' + g] = i < 0 ? '' : h.slice(i, j + 600);
  }

  // one page per line, so the file stays readable on GitHub
  const keys = Object.keys(pages).sort();
  const textOut = '{\n"version": 1,\n"collected": ' + JSON.stringify(new Date().toISOString()) +
    ',\n"pages": {\n' + keys.map((k) => JSON.stringify(k) + ': ' + JSON.stringify(pages[k])).join(',\n') + '\n}\n}\n';
  const bytes = new TextEncoder().encode(textOut).length;
  const summary = { pages: keys.length, bytes, newCouncilDecisions: newCouncil, newHeadDecisions: newHead, problems: guids.length, notes: log };
  window.__bhz = { text: textOut, bytes, summary };

  let btn = document.getElementById('__bhz_copy');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = '__bhz_copy';
    btn.style.cssText = 'position:fixed;top:12px;left:12px;z-index:2147483647;padding:14px 20px;font:600 16px system-ui,sans-serif;background:#0B4A87;color:#fff;border:0;border-radius:6px;cursor:pointer';
    document.body.appendChild(btn);
  }
  btn.textContent = 'Պատճենել (' + Math.round(bytes / 1024) + ' ԿԲ)';
  btn.onclick = () => navigator.clipboard.writeText(window.__bhz.text).then(
    () => { btn.textContent = 'COPIED ' + window.__bhz.bytes; },
    (e) => { btn.textContent = 'ERROR ' + e.name; });
  const r = btn.getBoundingClientRect();
  return { ...summary, button: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } };
})();
