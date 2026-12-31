/*
 * hamaynq.am, residents' reports ("ահազանգ") and subscriptions, a Cloudflare Worker.
 *
 *   POST /api/report      a resident sends a report from ahazang.html; it gets a number (Ա-0001),
 *                         is stored in D1 and the NGO is told at once in Telegram (and by e-mail, if set up)
 *   GET  /api/reports     the public register: no names, phones or e-mails, ever
 *   GET  /api/info        what the page needs to know (bot name, whether e-mail and deadlines are on)
 *   GET  /api/confirm, /api/unsub   links from the e-mails of the subscription (double opt-in, started by /api/register)
 *   POST /tg              Telegram webhook: status buttons for the NGO, /start sub_<place> for residents;
 *                         the NGO is told about each new subscriber (Telegram or confirmed e-mail); /subs gives the numbers,
 *                         /people the details; the NGO's chat alone sees these commands in the bot's menu
 *   GET  /setup           points the bot's webhook here; does nothing while the webhook already works
 *   cron (every 15 min)   sends residents the news of their settlement from hamaynq.am/data/news.json;
 *                         the monthly summary (data/report.json; the 1st of the month, December on the 31st), after the NGO's check;
 *                         at 10:00 Yerevan time checks that the site's data sources still update (see dataHealth)
 *                         (09:00–21:00 Yerevan time), clears old rate-limit rows, and deletes the
 *                         names and contacts of reports closed more than 12 months ago
 *
 * Bindings and settings (wrangler.toml and the dashboard):
 *   DB                   D1 database (the tables are made on first use; schema.sql has the same)
 *   TELEGRAM_BOT_TOKEN   secret: the bot's token from @BotFather (the same bot that posts to the channel)
 *   ADMIN_CHAT_IDS       the NGO's Telegram chat id(s), comma separated; send /id to the bot to see yours
 *   RESEND_API_KEY       secret, optional: e-mail through resend.com once hamaynq.am is verified there
 *   TURNSTILE_SECRET     secret, optional: Cloudflare Turnstile check on the form
 *   MEMO_SIGNED          "yes" once the memorandum with the municipality is signed: deadlines count from then on
 *   HOLIDAYS             optional, non-working days besides weekends, "MM-DD" or "YYYY-MM-DD", comma separated
 */

const PLACES = [["yeghegnadzor", "Եղեգնաձոր"], ["malishka", "Մալիշկա"], ["gladzor", "Գլաձոր"], ["getap", "Գետափ"], ["vernashen", "Վերնաշեն"], ["areni", "Արենի"], ["agarakadzor", "Ագարակաձոր"], ["aghavnadzor", "Աղավնաձոր"], ["arpi", "Արփի"], ["gnishik", "Գնիշիկ"], ["yelpin", "Ելփին"], ["khachik", "Խաչիկ"], ["chiva", "Չիվա"], ["rind", "Ռինդ"], ["mozrov", "Մոզրով"], ["amaghu", "Ամաղու"], ["shatin", "Շատին"], ["artabuynk", "Արտաբույնք"], ["horbategh", "Հորբատեղ"], ["yeghegis", "Եղեգիս"], ["hermon", "Հերմոն"], ["goghtanik", "Գողթանիկ"], ["vardahovit", "Վարդահովիտ"], ["hors", "Հորս"], ["salli", "Սալլի"], ["karaglukh", "Քարագլուխ"], ["taratumb", "Թառաթումբ"], ["aghnjadzor", "Աղնջաձոր"], ["arates", "Արատես"], ["getikvank", "Գետիկվանք"], ["kalasar", "Կալասար"], ["sevazhayr", "Սևաժայռ"]];
const SLUG = Object.fromEntries(PLACES);                         // slug -> name
const NAMES = new Set(PLACES.map((p) => p[1]));
const ALL = '*';                                                 // subscription to the whole community

const CATS = ['Աղբահանություն և սանիտարական մաքրում', 'Արտաքին լուսավորություն', 'Խմելու ջրամատակարարում և կեղտաջրերի հեռացում',
  'Տրանսպորտ և ճանապարհներ', 'Փողոցների (բակերի) մաքրում', 'Շինարարություն և բարեկարգում', 'Կրթություն', 'Առողջապահություն', 'Մշակույթ',
  'Կոմունալ ծառայություններ', 'Բնապահպանություն', 'Կենդանիներ', 'Ճանապարհային նշաններ կամ սարքեր', 'Քաղաքաշինություն և հողերի վերահսկողություն',
  'Առևտուր և ծառայություններ', 'Արտաքին ձևավորում և գովազդ', 'Այլ'];

// statuses as in the memorandum; "overdue" is never stored, it is worked out from the deadlines
const STATUS = {
  new: 'Ստացված',
  forwarded: 'Փոխանցված համայնքապետարանին',
  accepted: 'Ընդունված',
  other: 'Փոխանցված այլ մարմնի',
  answered: 'Պատասխանված',
  resolved: 'Լուծված',
  duplicate: 'Կրկնվող ահազանգ',
};
const CLOSED = new Set(['answered', 'resolved', 'duplicate']);

const LIMITS = { text: [10, 2000], addr: 150, name: 80, contact: 100, perHour: 3, perDay: 10, allPerHour: 20, regPerDay: 30, regAllPerHour: 100 };   // registrations: many phones share one carrier IP
const LINK = /https?:\/\/|www\.|\bt\.me\/|\bbit\.ly\//i;                // spam almost always carries a link; residents rarely do
const TZ_MS = 4 * 3600e3;                                        // Armenia: UTC+4, no daylight saving
const DIGEST_HOURS = [9, 21];                                    // residents get news between 09:00 and 21:00
const SENDS_PER_RUN = 40;                                        // Workers allow 50 outside requests per run

/* ---------- the tables are created on first use, so no console step is needed (same as schema.sql) ---------- */
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS reports ( id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, place TEXT NOT NULL, cat TEXT, addr TEXT, text TEXT NOT NULL, pub_text TEXT, name TEXT, contact TEXT, urgent INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'new', status_at TEXT NOT NULL, forwarded_at TEXT, ack_due TEXT, answer_due TEXT, note TEXT, public INTEGER NOT NULL DEFAULT 0 )",
  "CREATE INDEX IF NOT EXISTS reports_place ON reports (place, id)",
  "CREATE TABLE IF NOT EXISTS events ( id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL, at TEXT NOT NULL, what TEXT NOT NULL, who TEXT )",
  "CREATE TABLE IF NOT EXISTS admin_msgs ( report_id INTEGER NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL )",
  "CREATE TABLE IF NOT EXISTS hits ( ip_hash TEXT NOT NULL, at TEXT NOT NULL )",
  "CREATE INDEX IF NOT EXISTS hits_ip ON hits (ip_hash, at)",
  "CREATE TABLE IF NOT EXISTS subs ( id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, address TEXT NOT NULL, place TEXT NOT NULL, created TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0, token TEXT, UNIQUE (kind, address, place) )",
  "CREATE TABLE IF NOT EXISTS news ( url TEXT PRIMARY KEY, kind TEXT, label TEXT, date TEXT, title TEXT, places TEXT, seen TEXT, batch TEXT )",
  "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS people ( id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, places TEXT NOT NULL, token TEXT UNIQUE, chat_id TEXT, activated TEXT )",
  "CREATE INDEX IF NOT EXISTS people_chat ON people (chat_id)",
];
let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q)));
  schemaReady = true;
}

/* ---------- small helpers ---------- */
const now = () => new Date().toISOString();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
});
const escHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\uE000-\uF8FF]/g, '')
  .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const num = (id) => 'Ա-' + String(id).padStart(4, '0');
const idOf = (n) => { const m = /^\s*(?:Ա-)?0*(\d{1,7})\s*$/.exec(String(n || '')); return m ? Number(m[1]) : null; };
const local = (iso) => new Date(new Date(iso).getTime() + TZ_MS);       // a Date whose UTC fields read as Yerevan time
const dayStr = (iso) => local(iso).toISOString().slice(0, 10);

async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const secretKey = (env) => env.TELEGRAM_BOT_TOKEN || env.RESEND_API_KEY || 'hamaynq';
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- deadlines in working days (weekends and HOLIDAYS skipped) ---------- */
function isWorkday(d, env) {
  const wd = d.getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const ymd = d.toISOString().slice(0, 10);
  const hol = String(env.HOLIDAYS || '').split(',').map((x) => x.trim()).filter(Boolean);
  return !hol.includes(ymd) && !hol.includes(ymd.slice(5));
}
// end of the n-th working day after the given moment, Yerevan time, returned as UTC ISO
function addWorkdays(iso, n, env) {
  const d = local(iso);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isWorkday(d, env)) left -= 1;
  }
  d.setUTCHours(23, 59, 0, 0);
  return new Date(d.getTime() - TZ_MS).toISOString();
}
// the memorandum's proposal: acknowledgement in 1 working day, an answer in 10 working days, emergencies in 24 hours
function deadlines(forwardedAt, urgent, env) {
  return {
    ack_due: addWorkdays(forwardedAt, 1, env),
    answer_due: urgent ? new Date(new Date(forwardedAt).getTime() + 24 * 3600e3).toISOString() : addWorkdays(forwardedAt, 10, env),
  };
}
function overdue(r, env, at = now()) {
  if (env.MEMO_SIGNED !== 'yes' || CLOSED.has(r.status) || !r.forwarded_at) return null;
  if (r.answer_due && at > r.answer_due) return 'answer';
  if (r.status === 'forwarded' && r.ack_due && at > r.ack_due) return 'ack';
  return null;
}

/* ---------- CORS ---------- */
function corsHeaders(req, env) {
  const origin = req.headers.get('origin') || '';
  const allowed = [env.SITE || 'https://hamaynq.am', ...String(env.ALLOW_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean)];
  return allowed.includes(origin)
    ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400', vary: 'origin' }
    : { vary: 'origin' };
}

/* ---------- Telegram ---------- */
async function tg(env, method, body) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, description: 'no token' };
  try {
    const r = await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return await r.json();
  } catch (e) {
    console.error('telegram', method, e && e.message);
    return { ok: false };
  }
}
const admins = (env) => String(env.ADMIN_CHAT_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
const isAdmin = (env, chatId) => admins(env).includes(String(chatId));

function adminText(r, env) {
  const od = overdue(r, env);
  const lines = [
    `<b>${num(r.id)}</b> · ${escHtml(r.place)}${r.cat ? ' · ' + escHtml(r.cat) : ''}${r.urgent ? '\n<b>Վթարային / անվտանգության խնդիր</b>' : ''}`,
    r.addr ? `Հասցե՝ ${escHtml(r.addr)}` : '',
    '',
    escHtml(r.text),
    r.pub_text ? `\n<i>Հրապարակվող տեքստը՝</i> ${escHtml(r.pub_text)}` : '',
    '',
    (r.name || r.contact) ? `Կապ (չի հրապարակվում)՝ ${escHtml([r.name, r.contact].filter(Boolean).join(', '))}` : 'Կապի տվյալներ չկան',
    `Կարգավիճակ՝ <b>${STATUS[r.status]}</b>${od ? ' (ժամկետանց)' : ''} · ${r.public === 1 ? 'հրապարակված' : r.public === -1 ? 'թաքցված' : 'սպասում է ստուգման'}`,
    r.note ? `Նշում՝ ${escHtml(r.note)}` : '',
    `${env.SITE || 'https://hamaynq.am'}/ahazang.html#${encodeURIComponent(num(r.id))}`,
  ];
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}
function adminButtons(r) {
  const b = (text, data) => ({ text, callback_data: data });
  return {
    inline_keyboard: [
      r.public === 1 ? [b('Թաքցնել', `hide:${r.id}`)] : [b('Հրապարակել', `pub:${r.id}`), b('Թաքցնել (սպամ)', `hide:${r.id}`)],
      [b('Փոխանցված', `st:${r.id}:forwarded`), b('Ընդունված', `st:${r.id}:accepted`), b('Այլ մարմնի', `st:${r.id}:other`)],
      [b('Պատասխանված', `st:${r.id}:answered`), b('Լուծված', `st:${r.id}:resolved`), b('Կրկնվող', `st:${r.id}:duplicate`)],
    ],
  };
}

/* ---------- e-mail (resend.com), only when RESEND_API_KEY and MAIL_FROM are set ---------- */
const mailOn = (env) => Boolean(env.RESEND_API_KEY && env.MAIL_FROM);
const CONFIRM_PER_DAY = 30;                                       // confirmation letters a day: the rest of the quota stays for the news
const CONFIRM_PAUSE_MS = 30 * 60e3;                              // one confirmation letter per address per half hour
const MAIL_PER_DAY = 95;                                          // resend.com free plan: 100 e-mails a day
async function mailQuota(env) {                                     // counts today's e-mails (Yerevan day); false once the day's quota is used
  const key = 'mail:' + dayStr(now());
  const n = Number((await kvGet(env, key)) || 0);
  if (n >= MAIL_PER_DAY) return false;
  await kvSet(env, key, String(n + 1));
  return true;
}
async function mail(env, to, subject, text, html, headers) {
  if (!mailOn(env)) return false;
  try {
    if (!(await mailQuota(env))) { console.error('mail: daily quota used'); return false; }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text, ...(html ? { html } : {}), ...(headers ? { headers } : {}),
        ...(env.REPLY_TO ? { reply_to: env.REPLY_TO } : {}) }),
    });
    return r.ok;
  } catch (e) {
    console.error('mail', e && e.message);
    return false;
  }
}

/* ---------- reports ---------- */
async function getReport(env, id) {
  return env.DB.prepare('SELECT * FROM reports WHERE id = ?').bind(id).first();
}
function publicView(r, env) {
  const shown = r.public === 1;
  return {
    num: num(r.id), created: r.created, place: r.place, cat: r.cat || null, urgent: Boolean(r.urgent),
    text: shown ? (r.pub_text || r.text) : null, addr: shown ? r.addr || null : null,
    status: r.status, status_label: STATUS[r.status], status_at: r.status_at,
    forwarded_at: r.forwarded_at || null,
    ack_due: env.MEMO_SIGNED === 'yes' ? r.ack_due || null : null,
    answer_due: env.MEMO_SIGNED === 'yes' ? r.answer_due || null : null,
    overdue: overdue(r, env), note: shown ? r.note || null : null, checked: shown,
  };
}

async function floodAlert(env, what) {
  const last = await kvGet(env, 'flood_' + what);
  if (last && Date.now() - new Date(last).getTime() < 3600e3) return;
  await kvSet(env, 'flood_' + what, now());
  const text = what === 'report'
    ? `<b>Ահազանգերի ձևը վերջին ժամում ստացել է ${LIMITS.allPerHour} ահազանգ։</b>\n\nՆորերը մինչև ժամի ավարտը չեն ընդունվում։ Եթե սա սպամ է, թաքցրեք դրանք «Թաքցնել (սպամ)» կոճակով կամ ադմինի էջում (/admin)։`
    : `<b>Բաժանորդագրության ձևը վերջին ժամում ստացել է ${LIMITS.regAllPerHour} գրանցում։</b>\n\nՆորերը մինչև ժամի ավարտը չեն ընդունվում։ Ստուգեք ցանկը ադմինի էջում (/admin)։`;
  for (const chat of admins(env)) await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true });
}

async function createReport(req, env, ip) {
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  if (b.website) return json({ ok: true, num: null });                              // honeypot: quietly drop
  const place = clean(b.place, 40);
  const text = clean(b.text, LIMITS.text[1]);
  const cat = CATS.includes(b.cat) ? b.cat : null;
  if (!NAMES.has(place)) return json({ error: 'place' }, 400);
  if (text.length < LIMITS.text[0]) return json({ error: 'text' }, 400);
  if (!b.consent) return json({ error: 'consent' }, 400);
  // time spent on the form, measured in the browser (immune to a wrong clock); older pages send only the start time
  const spent = typeof b.elapsed === 'number' ? b.elapsed : typeof b.t === 'number' ? Date.now() - b.t : -1;
  if (spent < 3000) return json({ error: 'too_fast' }, 400);
  if (LINK.test([text, b.addr, b.name].join(' '))) return json({ error: 'links' }, 400);

  if (env.TURNSTILE_SECRET) {
    const fd = new FormData();
    fd.append('secret', env.TURNSTILE_SECRET); fd.append('response', String(b.turnstile || '')); fd.append('remoteip', ip);
    const v = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: fd }).then((r) => r.json()).catch(() => ({}));
    if (!v.success) return json({ error: 'check' }, 400);
  }

  const ipHash = (await hmac(secretKey(env), 'ip:' + ip)).slice(0, 32);
  const hour = new Date(Date.now() - 3600e3).toISOString();
  const dayAgo = new Date(Date.now() - 86400e3).toISOString();
  // the same text for the same place within a day (a second tap, a resend): the first report's number, nothing new
  const dup = await env.DB.prepare('SELECT id FROM reports WHERE place = ? AND text = ? AND created > ? ORDER BY id DESC LIMIT 1').bind(place, text, dayAgo).first();
  if (dup) return json({ ok: true, num: num(dup.id), place, bot: env.BOT_USERNAME || null, repeat: true });
  const c = await env.DB.prepare('SELECT SUM(at > ?) AS h, COUNT(*) AS d FROM hits WHERE ip_hash = ? AND at > ?').bind(hour, ipHash, dayAgo).first();
  if ((c?.h || 0) >= LIMITS.perHour || (c?.d || 0) >= LIMITS.perDay) return json({ error: 'limit' }, 429);
  const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE created > ?').bind(hour).first();
  if ((all?.n || 0) >= LIMITS.allPerHour) { await floodAlert(env, 'report'); return json({ error: 'busy' }, 429); }

  const at = now();
  const row = await env.DB.prepare(`INSERT INTO reports (created, place, cat, addr, text, name, contact, urgent, status, status_at, public)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, 0) RETURNING *`)
    .bind(at, place, cat, clean(b.addr, LIMITS.addr) || null, text, clean(b.name, LIMITS.name) || null,
      clean(b.contact, LIMITS.contact) || null, b.urgent ? 1 : 0, at).first();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO hits (ip_hash, at) VALUES (?, ?)').bind(ipHash, at),
    env.DB.prepare("INSERT INTO events (report_id, at, what, who) VALUES (?, ?, 'new', 'site')").bind(row.id, at),
  ]);

  // tell the NGO; a failed message never loses the report, it is already stored
  for (const chat of admins(env)) {
    const m = await tg(env, 'sendMessage', { chat_id: chat, text: 'Նոր ահազանգ\n' + adminText(row, env), parse_mode: 'HTML', reply_markup: adminButtons(row), disable_web_page_preview: true });
    if (m.ok) await env.DB.prepare('INSERT INTO admin_msgs (report_id, chat_id, message_id) VALUES (?, ?, ?)').bind(row.id, String(chat), m.result.message_id).run();
  }
  if (env.NGO_EMAIL) await mail(env, env.NGO_EMAIL, `Նոր ահազանգ ${num(row.id)}, ${place}`, adminText(row, env).replace(/<[^>]+>/g, ''));
  return json({ ok: true, num: num(row.id), place, bot: env.BOT_USERNAME || null });
}

async function listReports(url, env) {
  const place = url.searchParams.get('place');
  const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 300);
  const q = NAMES.has(place)
    ? env.DB.prepare('SELECT * FROM reports WHERE public >= 0 AND place = ? ORDER BY id DESC LIMIT ?').bind(place, limit)
    : env.DB.prepare('SELECT * FROM reports WHERE public >= 0 ORDER BY id DESC LIMIT ?').bind(limit);
  const { results } = await q.all();
  const totals = await env.DB.prepare(`SELECT COUNT(*) AS all_, SUM(status IN ('answered','resolved','duplicate')) AS closed FROM reports WHERE public >= 0`).first();
  const reports = results.map((r) => publicView(r, env));
  return json({
    updated: now(), memo_signed: env.MEMO_SIGNED === 'yes',
    total: totals?.all_ || 0, closed: totals?.closed || 0, overdue: reports.filter((r) => r.overdue).length,
    reports,
  }, 200, { 'cache-control': 'public, max-age=60' });
}

/* ---------- status changes from the NGO (Telegram buttons or commands) ---------- */
async function setStatus(env, id, status, who) {
  const r = await getReport(env, id);
  if (!r || !STATUS[status]) return null;
  const at = now();
  let extra = {};
  if (status === 'forwarded' && !r.forwarded_at) extra = { forwarded_at: at, ...deadlines(at, r.urgent, env) };
  const sets = ['status = ?', 'status_at = ?', ...Object.keys(extra).map((k) => `${k} = ?`)];
  await env.DB.batch([
    env.DB.prepare(`UPDATE reports SET ${sets.join(', ')} WHERE id = ?`).bind(status, at, ...Object.values(extra), id),
    env.DB.prepare('INSERT INTO events (report_id, at, what, who) VALUES (?, ?, ?, ?)').bind(id, at, status, who),
  ]);
  return getReport(env, id);
}
async function setField(env, id, field, value, who) {
  if (!['public', 'note', 'pub_text'].includes(field)) return null;
  const at = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reports SET ${field} = ? WHERE id = ?`).bind(value, id),
    env.DB.prepare('INSERT INTO events (report_id, at, what, who) VALUES (?, ?, ?, ?)').bind(id, at, `${field}=${String(value).slice(0, 60)}`, who),
  ]);
  return getReport(env, id);
}
async function refreshAdminMessages(env, r) {
  const { results } = await env.DB.prepare('SELECT chat_id, message_id FROM admin_msgs WHERE report_id = ?').bind(r.id).all();
  for (const m of results) {
    await tg(env, 'editMessageText', { chat_id: m.chat_id, message_id: m.message_id, text: adminText(r, env), parse_mode: 'HTML', reply_markup: adminButtons(r), disable_web_page_preview: true });
  }
}

/* ---------- Telegram webhook ---------- */
const REG_URL = 'https://hamaynq.am/ahazang.html#subscribe';
const HELP = 'Բարև։ Սա hamaynq.am-ի բոտն է։\n\n'
  + 'Ձեր բնակավայրի նորությունները (որոշումներ, գնումներ, աճուրդներ, ահազանգեր) ստանալու համար գրանցվեք կայքում և սեղմեք «Բացել Telegram-ը» կոճակը՝ '
  + REG_URL + '\n\n/list՝ Ձեր բաժանորդագրությունները\n/stop՝ դադարեցնել բոլորը և ջնջել Ձեր տվյալները';

/* ---------- the NGO is told in Telegram about each new subscriber; /subs gives the numbers ---------- */
async function subCounts(env) {
  const [tgN, mailN, waiting] = await Promise.all([
    env.DB.prepare("SELECT COUNT(DISTINCT address) AS n FROM subs WHERE kind = 'tg' AND confirmed = 1").first(),
    env.DB.prepare("SELECT COUNT(DISTINCT address) AS n FROM subs WHERE kind = 'email' AND confirmed = 1").first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE chat_id IS NULL').first(),
  ]);
  return { tg: tgN?.n || 0, mail: mailN?.n || 0, waiting: waiting?.n || 0 };
}
const countsText = (c) => `Բաժանորդներ հիմա՝ Telegram՝ <b>${c.tg}</b>, էլ. փոստ՝ <b>${c.mail}</b>`
  + (c.waiting ? `\nԳրանցվել, բայց Telegram-ը դեռ չեն միացրել՝ ${c.waiting}` : '');
const placesText = (places) => places.map((x) => (x === ALL ? 'ամբողջ համայնքը' : x)).join(', ');
const whenText = (iso) => { const d = local(iso).toISOString(); return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} ${d.slice(11, 16)}`; };
// the bot's menu: residents see /list and /stop; the NGO's chat also sees its own commands
const COMMANDS_VER = '2';
const USER_COMMANDS = [
  { command: 'list', description: 'Իմ բաժանորդագրությունները' },
  { command: 'stop', description: 'Դադարեցնել բաժանորդագրությունը' },
];
const ADMIN_COMMANDS = [
  { command: 'subs', description: 'Բաժանորդների թիվը՝ ըստ բնակավայրերի' },
  { command: 'people', description: 'Բաժանորդների մանրամասն ցուցակը' },
  { command: 'admin', description: 'Ադմինի էջի մուտքի հղում' },
  { command: 'health', description: 'Տվյալների աղբյուրների ստուգում' },
  { command: 'logout', description: 'Փակել ադմինի բաց էջերը' },
  ...USER_COMMANDS,
];
async function syncCommands(env, force) {
  if (!force && (await kvGet(env, 'commands_ver')) === COMMANDS_VER) return;
  const a = await tg(env, 'setMyCommands', { commands: USER_COMMANDS, scope: { type: 'default' } });
  let ok = Boolean(a.ok);
  for (const chat of admins(env)) {
    const b = await tg(env, 'setMyCommands', { commands: ADMIN_COMMANDS, scope: { type: 'chat', chat_id: Number(chat) } });
    ok = ok && Boolean(b.ok);
  }
  if (ok) await kvSet(env, 'commands_ver', COMMANDS_VER);
}
const tgLink = (chat, label) => `<a href="tg://user?id=${encodeURIComponent(chat)}">${escHtml(label)}</a>`;
async function subsText(env) {
  const c = await subCounts(env);
  const { results } = await env.DB.prepare("SELECT place, kind, COUNT(DISTINCT address) AS n FROM subs WHERE confirmed = 1 GROUP BY place, kind").all();
  const by = {};
  for (const r of results) { by[r.place] = by[r.place] || { tg: 0, email: 0 }; by[r.place][r.kind === 'tg' ? 'tg' : 'email'] += r.n; }
  const rows = Object.entries(by).sort((a, b) => (a[0] === ALL ? -1 : b[0] === ALL ? 1 : (b[1].tg + b[1].email) - (a[1].tg + a[1].email) || a[0].localeCompare(b[0], 'hy')));
  const lines = rows.map(([pl, n]) => `• ${escHtml(pl === ALL ? 'Ամբողջ համայնքը' : pl)}՝ ${[n.tg ? `Telegram ${n.tg}` : '', n.email ? `էլ. փոստ ${n.email}` : ''].filter(Boolean).join(', ')}`);
  return [countsText(c), '', lines.length ? '<b>Ըստ բնակավայրերի</b>\n' + lines.join('\n') : 'Բաժանորդ դեռ չկա։', '', 'Մանրամասն ցուցակը՝ /people (կամ /people Շատին՝ մեկ բնակավայրի համար)'].join('\n');
}
async function peopleMessages(env, filter) {
  const place = filter ? clean(filter, 40) : '';
  const [people, mails] = await Promise.all([
    env.DB.prepare('SELECT * FROM people ORDER BY id DESC').all(),
    env.DB.prepare("SELECT address, place, confirmed FROM subs WHERE kind = 'email'").all(),
  ]);
  const mailOf = {};
  for (const m of mails.results) { mailOf[m.address] = mailOf[m.address] || { places: [], confirmed: 0 }; mailOf[m.address].places.push(m.place); mailOf[m.address].confirmed = Math.max(mailOf[m.address].confirmed, m.confirmed); }
  const fits = (places) => !place || places.includes(place) || places.includes(ALL);
  const blocks = [];
  const known = new Set();
  for (const x of people.results) {
    const places = JSON.parse(x.places || '[]');
    if (x.email) known.add(x.email);
    if (!fits(places)) continue;
    const m = x.email && mailOf[x.email];
    blocks.push([
      `<b>${escHtml(x.first_name)} ${escHtml(x.last_name)}</b>${isAdmin(env, x.chat_id) ? ' (ՀԿ)' : ''}`,
      `Հեռախոս՝ ${escHtml(x.phone)}${x.email ? ` · Էլ. փոստ՝ ${escHtml(x.email)}` : ''}`,
      `Բնակավայրեր՝ ${escHtml(placesText(places))}`,
      `Գրանցվել է՝ ${whenText(x.created)}`,
      `Telegram՝ ${x.chat_id ? tgLink(x.chat_id, 'միացված ' + whenText(x.activated || x.created).slice(0, 10)) : 'դեռ չի միացրել'}`
        + ` · Էլ. փոստով՝ ${m ? (m.confirmed ? 'հաստատված' : 'չի հաստատել') : 'չի խնդրել'}`,
    ].join('\n'));
  }
  for (const [address, m] of Object.entries(mailOf)) {                    // e-mail subscriptions made without the registration form
    if (known.has(address) || !fits(m.places)) continue;
    blocks.push([`<b>${escHtml(address)}</b> (միայն էլ. փոստ)`, `Բնակավայրեր՝ ${escHtml(placesText(m.places))}`, `Էլ. փոստով՝ ${m.confirmed ? 'հաստատված' : 'չի հաստատել'}`].join('\n'));
  }
  const head = `<b>Բաժանորդներ${place ? '՝ ' + escHtml(place) + ' (և ամբողջ համայնքը)' : ''}</b>, ${blocks.length} հոգի, նորերը վերևում`;
  if (!blocks.length) return [head + '\n\nՉկան։'];
  const out = [];
  let cur = head;
  for (const b of blocks) {
    if ((cur + '\n\n' + b).length > 3900) { out.push(cur); cur = b; } else cur += '\n\n' + b;
  }
  out.push(cur);
  return out.slice(0, 10);                                                   // the admin page and the CSV have everything beyond that
}
async function tellNewSub(env, how, lines) {
  const c = await subCounts(env);
  const text = [`<b>Նոր բաժանորդ՝ ${how}</b>`, ...lines.filter(Boolean), '', countsText(c)].join('\n');
  for (const chat of admins(env)) await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true });
}

async function onTelegram(req, env) {
  const want = (await hmac(secretKey(env), 'webhook')).slice(0, 48);
  if (req.headers.get('x-telegram-bot-api-secret-token') !== want) return new Response('forbidden', { status: 403 });
  const u = await req.json().catch(() => ({}));

  if (u.callback_query) {
    const cq = u.callback_query;
    const chat = cq.message?.chat?.id;
    if (!isAdmin(env, chat)) { await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'Միայն ՀԿ-ի համար' }); return new Response('ok'); }
    const [act, idS, st] = String(cq.data || '').split(':');
    if (act === 'rep') {                                                             // "send the monthly summary to everyone"
      const was = await kvGet(env, 'report:' + idS);
      if (was === 'checking') await kvSet(env, 'report:' + idS, 'sending');
      await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: was === 'checking' ? 'Ամփոփումը կուղարկվի բոլոր բաժանորդներին' : 'Արդեն ուղարկվում է կամ ուղարկված է' });
      if (cq.message) await tg(env, 'editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
      return new Response('ok');
    }
    const id = Number(idS);
    const who = 'tg:' + (cq.from?.username || cq.from?.id || '');
    let r = null;
    if (act === 'st') r = await setStatus(env, id, st, who);
    if (act === 'pub') r = await setField(env, id, 'public', 1, who);
    if (act === 'hide') r = await setField(env, id, 'public', -1, who);
    await tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: r ? `${num(id)}՝ ${act === 'st' ? STATUS[st] : act === 'pub' ? 'հրապարակված' : 'թաքցված'}` : 'Չստացվեց' });
    if (r) await refreshAdminMessages(env, r);
    return new Response('ok');
  }

  const msg = u.message;
  if (!msg || !msg.text) return new Response('ok');
  const chat = msg.chat.id;
  const text = msg.text.trim().replace(/^(\/\w+)@\w+/, '$1');          // "/id@bot" in groups
  if (msg.chat.type !== 'private' && !text.startsWith('/')) return new Response('ok');
  const reply = (t, extra = {}) => tg(env, 'sendMessage', { chat_id: chat, text: t, disable_web_page_preview: true, ...extra });

  if (text === '/id') { await reply(`Այս զրույցի id-ն՝ ${chat}`); return new Response('ok'); }

  const start = /^\/start(?:\s+(\S+))?$/.exec(text);
  if (start) {
    const p = start[1] || '';
    const reg = /^reg_([0-9a-f]{24})$/.exec(p);
    if (reg && msg.chat.type === 'private') {
      const person = await env.DB.prepare('SELECT * FROM people WHERE token = ?').bind(reg[1]).first();
      if (!person) {
        await reply('Այս հղումն արդեն օգտագործված է կամ սխալ է։ Եթե բաժանորդագրությունը չի միացել, նորից գրանցվեք կայքում՝ ' + REG_URL);
        return new Response('ok');
      }
      const places = JSON.parse(person.places || '[]');
      const wasSubscribed = await subscribedNow(env, 'tg', String(chat));
      await env.DB.batch([
        env.DB.prepare('UPDATE people SET chat_id = ?, activated = ?, token = NULL WHERE id = ?').bind(String(chat), now(), person.id),
        ...places.map((pl) => env.DB.prepare(`INSERT INTO subs (kind, address, place, created, confirmed) VALUES ('tg', ?, ?, ?, 1)
          ON CONFLICT(kind, address, place) DO UPDATE SET confirmed = 1`).bind(String(chat), pl, now())),
      ]);
      await reply(`Շնորհակալություն, ${person.first_name}։ Բաժանորդագրությունը միացված է՝ ${places.map((x) => (x === ALL ? 'ամբողջ համայնքը' : x)).join(', ')}։ `
        + 'Եթե օրվա ընթացքում նորություն լինի, կստանաք կարճ ամփոփում (09:00–21:00)։\n\n/list՝ բաժանորդագրությունները\n/stop՝ դադարեցնել և ջնջել Ձեր տվյալները');
      await welcome(env, 'tg', String(chat), wasSubscribed, '');
      const f = msg.from || {};
      await tellNewSub(env, 'Telegram', [
        `Անուն՝ ${escHtml(person.first_name)} ${escHtml(person.last_name)}`,
        `Հեռախոս՝ ${escHtml(person.phone)}`,
        person.email ? `Էլ. փոստ՝ ${escHtml(person.email)}` : '',
        `Telegram՝ ${f.username ? '@' + escHtml(f.username) : tgLink(chat, [f.first_name, f.last_name].filter(Boolean).join(' ') || 'բացել զրույցը')}`,
        `Բնակավայրեր՝ ${escHtml(placesText(places))}`,
        `Գրանցվել է՝ ${whenText(person.created)}`,
      ]);
      return new Response('ok');
    }
    // older links (/start sub_<place>) now lead to the registration form
    const m = /^sub_([a-z]+|all)$/.exec(p);
    if (m) {
      const slug = m[1] === 'all' ? '' : (SLUG[m[1]] ? m[1] : '');
      await reply('Բաժանորդագրվելու համար նախ գրանցվեք կայքում (անուն, ազգանուն, հեռախոս, էլ. փոստ), հետո սեղմեք «Բացել Telegram-ը»՝ '
        + (slug ? `https://hamaynq.am/ahazang.html?place=${encodeURIComponent(SLUG[slug])}#subscribe` : REG_URL));
      return new Response('ok');
    }
    await reply(HELP);
    return new Response('ok');
  }
  if (text === '/list') {
    const { results } = await env.DB.prepare("SELECT place FROM subs WHERE kind = 'tg' AND address = ? AND confirmed = 1").bind(String(chat)).all();
    await reply(results.length ? 'Ձեր բաժանորդագրությունները՝\n' + results.map((x) => '• ' + (x.place === ALL ? 'Ամբողջ համայնքը' : x.place)).join('\n') + '\n\n/stop՝ դադարեցնել' : 'Բաժանորդագրություն չունեք։\n\n' + HELP);
    return new Response('ok');
  }
  if (text === '/stop') {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM subs WHERE kind = 'tg' AND address = ?").bind(String(chat)),
      env.DB.prepare('DELETE FROM people WHERE chat_id = ?').bind(String(chat)),   // personal data go with the subscription
    ]);
    await reply('Բոլոր բաժանորդագրությունները դադարեցված են, և Ձեր տվյալները ջնջված են։ Նորից միանալու համար՝ ' + REG_URL);
    return new Response('ok');
  }

  // the NGO sees the holiday welcome exactly as a new subscriber would: here in Telegram, and by e-mail to the NGO's address
  if (text === '/greeting' && isAdmin(env, chat)) {
    const rep = await welcomeReport(env);
    if (!rep) { await reply('Ամսական ամփոփումը չբացվեց։'); return new Response('ok'); }
    await sendWelcome(env, 'tg', String(chat), rep, '');
    const mailed = env.NGO_EMAIL && mailOn(env) ? await sendWelcome(env, 'email', env.NGO_EMAIL, rep, '') : false;
    await reply(`Վերևում՝ նոր բաժանորդի ողջույնը Telegram-ում։ ${mailed ? `Նամակի տարբերակն ուղարկվեց ${env.NGO_EMAIL} հասցեին։` : 'Նամակի տարբերակը չուղարկվեց։'} `
      + `Նոր բաժանորդները այն կստանան մինչև ${fmtDay(WELCOME_UNTIL)}-ը ներառյալ${welcomeOn() ? '' : ' (ժամկետն արդեն անցել է)'}։`);
    return new Response('ok');
  }

  if (text === '/subs' && isAdmin(env, chat)) {
    await reply(await subsText(env), { parse_mode: 'HTML' });
    return new Response('ok');
  }
  const ppl = /^\/people(?:\s+([\s\S]+))?$/.exec(text);
  if (ppl && isAdmin(env, chat)) {
    for (const t of await peopleMessages(env, ppl[1])) await reply(t, { parse_mode: 'HTML' });
    return new Response('ok');
  }

  if (text === '/health' && isAdmin(env, chat)) {
    const h = await dataHealth(env);
    await reply(healthText(h, 'Տվյալների ստուգում. կա խնդիր'), { parse_mode: 'HTML' });
    return new Response('ok');
  }

  if (text === '/logout' && isAdmin(env, chat)) {
    await kvSet(env, 'session_ver', String(Number(await sessionVer(env)) + 1));
    await reply('Բոլոր բաց ադմինի էջերը փակված են։ Նոր մուտքի համար գրեք /admin։');
    return new Response('ok');
  }

  // the NGO's admin page: a one-time sign-in link, valid 10 minutes, only in the NGO's chat
  if (text === '/admin') {
    if (!isAdmin(env, chat)) { await reply(HELP); return new Response('ok'); }
    const t = randomToken();
    await kvSet(env, 'login:' + t, String(Date.now() + 10 * 60e3));
    const origin = (await kvGet(env, 'origin')) || '';
    await reply(`Ադմինի էջ մուտքի հղումը (գործում է 10 րոպե, մեկ անգամ)՝\n${origin}/admin/login?t=${t}\n\nԲացեք և սեղմեք «Մուտք գործել»։ Հղումը որևէ մեկին մի ուղարկեք։\n/logout՝ փակել բոլոր բաց ադմինի էջերը`, { link_preview_options: { is_disabled: true } });
    return new Response('ok');
  }

  // NGO commands: /note Ա-0007 text, /edit Ա-0007 text, /status Ա-0007 resolved, /show Ա-0007
  if (isAdmin(env, chat)) {
    const c = /^\/(note|edit|status|show)\s+(\S+)\s*([\s\S]*)$/.exec(text);
    if (c) {
      const id = idOf(c[2]);
      const arg = c[3].trim();
      let r = null;
      if (id && c[1] === 'note') r = await setField(env, id, 'note', clean(arg, 500) || null, 'tg');
      if (id && c[1] === 'edit') r = await setField(env, id, 'pub_text', clean(arg, LIMITS.text[1]) || null, 'tg');
      if (id && c[1] === 'status') r = STATUS[arg] ? await setStatus(env, id, arg, 'tg') : null;
      if (id && c[1] === 'show') r = await getReport(env, id);
      if (r) {
        await refreshAdminMessages(env, r);
        await reply(adminText(r, env), { parse_mode: 'HTML', reply_markup: adminButtons(r) });
      } else {
        await reply('Չստացվեց։ Օրինակներ՝\n/note Ա-0007 Համայնքապետարանը պատասխանել է…\n/edit Ա-0007 հրապարակվող տեքստը\n/status Ա-0007 resolved\n/show Ա-0007\n\nԿարգավիճակներ՝ ' + Object.keys(STATUS).join(', '));
      }
      return new Response('ok');
    }
  }
  await reply(HELP);
  return new Response('ok');
}

async function setup(req, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: false, error: 'TELEGRAM_BOT_TOKEN is not set' }, 500);
  const origin = new URL(req.url).origin;
  const secret = (await hmac(secretKey(env), 'webhook')).slice(0, 48);
  // anyone can open this address, so it changes nothing while the webhook already points here and works
  const info = (await tg(env, 'getWebhookInfo', {})).result || {};
  const failing = info.last_error_date && Date.now() / 1000 - info.last_error_date < 3600;
  if (info.url === `${origin}/tg` && !failing) return json({ ok: true, webhook: info.url, changed: false });
  const last = Number((await kvGet(env, 'setup_at')) || 0);
  if (Date.now() - last < 10 * 60e3) return json({ ok: false, error: 'wait', webhook: info.url || null }, 429);
  await kvSet(env, 'setup_at', String(Date.now()));
  const me = await tg(env, 'getMe', {});
  await kvSet(env, 'origin', origin);                                              // for the unsubscribe links in e-mails
  const hook = await tg(env, 'setWebhook', { url: `${origin}/tg`, secret_token: secret, allowed_updates: ['message', 'callback_query'] });
  await syncCommands(env, true);
  return json({ ok: Boolean(hook.ok), webhook: `${origin}/tg`, changed: true, bot: me.result?.username || null, telegram: hook.description || null });
}

/* ---------- letters to residents: the formal greeting and signature, the logo below ---------- */
const NGO_NAME = '«Բնակավայրերի համաչափ զարգացում» ՀԿ';
const GREETING = 'Հարգելի՛ բնակիչ,';
const SIGN = 'Հարգանքով,';
function letterText(body, foot) {
  return `${GREETING}\n\n${body}\n\n${SIGN}\n${NGO_NAME}${foot ? '\n\n' + foot : ''}`;
}
function letterHtml(env, body, foot) {
  const site = env.SITE || 'https://hamaynq.am';
  return `<!doctype html><html lang="hy"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>hamaynq.am</title></head>
<body style="margin:0;padding:0;background:#f3f5f7">
<div style="max-width:600px;margin:0 auto;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1e2124">
<div style="background:#ffffff;border:1px solid #e1e5e9;border-radius:8px;padding:28px 24px">
<p style="margin:0 0 16px"><b>${GREETING}</b></p>
${body}
<p style="margin:28px 0 14px"><b>${SIGN}<br>${escHtml(NGO_NAME)}</b></p>
<a href="${site}"><img src="${site}/assets/logo-email.png" width="240" alt="${escHtml(NGO_NAME)}" style="display:block;border:0;width:240px;max-width:100%;height:auto"></a>
</div>
${foot ? `<p style="margin:14px 6px 0;font-size:13px;line-height:1.5;color:#5b6570">${foot}</p>` : ''}
</div>
</body></html>`;
}
const placeWords = (places) => (places.includes(ALL) ? 'Եղեգնաձոր համայնքի' : `${places.join(', ')} ${places.length > 1 ? 'բնակավայրերի' : 'բնակավայրի'}`);

/* ---------- e-mail subscriptions (double opt-in) ---------- */
// one link confirms all the settlements chosen at once; returns true when the letter has gone
async function startEmailSub(env, origin, email, places) {
  // a form filled in with someone else's address, again and again, must neither flood that inbox nor use up the day's e-mails
  const who = 'confirm_to:' + (await hmac(secretKey(env), 'mail:' + email)).slice(0, 24);
  const last = Number((await kvGet(env, who)) || 0);
  if (Date.now() - last < CONFIRM_PAUSE_MS) return false;
  const dayKey = 'confirm:' + dayStr(now());
  const sentToday = Number((await kvGet(env, dayKey)) || 0);
  if (sentToday >= CONFIRM_PER_DAY) return false;
  await kvSet(env, who, String(Date.now()));
  await kvSet(env, dayKey, String(sentToday + 1));
  const token = randomToken();
  await env.DB.batch(places.map((pl) => env.DB.prepare(`INSERT INTO subs (kind, address, place, created, confirmed, token) VALUES ('email', ?, ?, ?, 0, ?)
    ON CONFLICT(kind, address, place) DO UPDATE SET token = excluded.token`).bind(email, pl, now(), token)));
  const link = `${origin}/api/confirm?t=${token}`;
  const what = `${placeWords(places)} նորությունները hamaynq.am կայքից`;
  const text = letterText(`Դուք ցանկանում եք ստանալ ${what}։ Բաժանորդագրությունը հաստատելու համար խնդրում ենք բացել հղումը՝\n${link}\n\nԵթե Դուք չեք խնդրել այս բաժանորդագրությունը, պարզապես անտեսեք այս նամակը։`);
  const html = letterHtml(env, `<p style="margin:0 0 16px">Դուք ցանկանում եք ստանալ ${escHtml(what)}։ Բաժանորդագրությունը հաստատելու համար խնդրում ենք սեղմել ստորև նշված կոճակը։</p>
<p style="margin:0 0 18px"><a href="${escHtml(link)}" style="display:inline-block;background:#025b97;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:6px">Հաստատել բաժանորդագրությունը</a></p>
<p style="margin:0 0 16px;font-size:14px;color:#5b6570">Եթե կոճակը չի աշխատում, բացեք այս հղումը՝<br><a href="${escHtml(link)}" style="color:#025b97;word-break:break-all">${escHtml(link)}</a></p>
<p style="margin:0">Եթե Դուք չեք խնդրել այս բաժանորդագրությունը, պարզապես անտեսեք այս նամակը։</p>`);
  return mail(env, email, 'Հաստատեք բաժանորդագրությունը, hamaynq.am', text, html);
}
async function confirmOrUnsub(url, env, unsub) {
  const t = url.searchParams.get('t') || '';
  const page = (msg) => new Response(`<!doctype html><html lang="hy"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>hamaynq.am</title><body style="font:18px/1.5 system-ui,sans-serif;max-width:36em;margin:15vh auto;padding:0 20px"><p>${msg}</p><p><a href="${env.SITE || 'https://hamaynq.am'}">hamaynq.am</a></p><p><b>${SIGN}<br>${NGO_NAME}</b></p>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (!/^[0-9a-f]{36}$/.test(t)) return page('Հղումը սխալ է։');
  let r;
  if (unsub) {
    const row = await env.DB.prepare("SELECT address FROM subs WHERE kind = 'email' AND token = ?").bind(t).first();
    if (!row) return page('Հղումն այլևս չի գործում։');
    const res = await env.DB.batch([
      env.DB.prepare("DELETE FROM subs WHERE kind = 'email' AND address = ?").bind(row.address),
      env.DB.prepare('DELETE FROM people WHERE email = ? AND chat_id IS NULL').bind(row.address),   // personal data go with the subscription
    ]);
    r = res[0];
  } else {
    const fresh = await env.DB.prepare("SELECT address, place FROM subs WHERE kind = 'email' AND token = ? AND confirmed = 0").bind(t).all();
    const wasSubscribed = fresh.results.length ? await subscribedNow(env, 'email', fresh.results[0].address) : true;
    r = await env.DB.prepare("UPDATE subs SET confirmed = 1 WHERE kind = 'email' AND token = ?").bind(t).run();
    if (r.meta.changes && fresh.results.length) {
      const email = fresh.results[0].address;
      await welcome(env, 'email', email, wasSubscribed, `${url.origin}/api/unsub?t=${t}`);
      const person = await env.DB.prepare('SELECT first_name, last_name, phone FROM people WHERE email = ? ORDER BY id DESC LIMIT 1').bind(email).first();
      await tellNewSub(env, 'էլ. փոստ', [
        person ? `Անուն՝ ${escHtml(person.first_name)} ${escHtml(person.last_name)}` : '',
        person ? `Հեռախոս՝ ${escHtml(person.phone)}` : '',
        `Էլ. փոստ՝ ${escHtml(email)}`,
        `Բնակավայրեր՝ ${escHtml(placesText(fresh.results.map((x) => x.place)))}`,
      ]);
    }
  }
  if (!r.meta.changes) return page('Հղումն այլևս չի գործում։');
  return page(unsub ? 'Բաժանորդագրությունը դադարեցված է։' : 'Շնորհակալություն, բաժանորդագրությունը հաստատված է։ Նորությունները կստանաք էլ. փոստով։');
}

/* ---------- holiday welcome: a new subscriber, until 7 January 2027 (Yerevan time) inclusive, gets the New Year and
   Christmas greeting with the latest monthly summary, once per address; someone who was already subscribed gets nothing ---------- */
const WELCOME_UNTIL = '2027-01-07';
const WELCOME_HELLO = 'Շնորհակալություն, որ միացաք hamaynq.am հարթակին։ Շնորհավորում ենք Ձեզ Ամանորի և Սուրբ Ծննդյան տոների առթիվ։ Թող 2027 թվականը Ձեզ և Ձեր ընտանիքին բերի խաղաղություն, առողջություն և բարօրություն։';
const WELCOME_NEXT = 'Այսուհետ կստանաք Ձեր ընտրած բնակավայրերի նորությունները։';
const MONTH_OF = ['հունվարի', 'փետրվարի', 'մարտի', 'ապրիլի', 'մայիսի', 'հունիսի', 'հուլիսի', 'օգոստոսի', 'սեպտեմբերի', 'հոկտեմբերի', 'նոյեմբերի', 'դեկտեմբերի'];
const welcomeOn = () => dayStr(now()) <= WELCOME_UNTIL;
async function welcomeReport(env) {
  const res = await fetch(`${env.SITE || 'https://hamaynq.am'}/data/report.json`, { cf: { cacheTtl: 300 } }).catch(() => null);
  if (!res || !res.ok) return null;
  const rep = await res.json().catch(() => null);
  return rep && rep.month && rep.image && rep.period ? rep : null;
}
const welcomeIntro = (rep) => `Ներկայացնում ենք Եղեգնաձոր համայնքի ${MONTH_OF[Number(rep.month.slice(5, 7)) - 1] || rep.title.toLowerCase()} ամսական ամփոփումը (${rep.period})։`;
function welcomeCaption(rep) {
  return `<b>${GREETING}</b>\n\n${WELCOME_HELLO}\n\n${escHtml(welcomeIntro(rep))}\n\n${reportLines(rep).map((l) => '• ' + escHtml(l)).join('\n')}\n\n`
    + `${WELCOME_NEXT} Բոլոր նորությունները՝ https://hamaynq.am\n\n<b>${SIGN}\n${escHtml(NGO_NAME)}</b>`;
}
function welcomeLetter(env, rep, unsub) {
  const subject = 'Շնորհավոր Ամանոր և Սուրբ Ծնունդ, hamaynq.am';
  const text = letterText(`${WELCOME_HELLO}\n\n${welcomeIntro(rep)}\n\n${reportLines(rep).map((l) => '• ' + l).join('\n')}\n\nԱմփոփման նկարը՝ ${rep.image}\n\n${WELCOME_NEXT} Բոլոր նորությունները՝ https://hamaynq.am`,
    unsub ? `Բաժանորդագրությունը դադարեցնել՝ ${unsub}` : '');
  const html = letterHtml(env, `<p style="margin:0 0 16px">${escHtml(WELCOME_HELLO)}</p>
<p style="margin:0 0 16px">${escHtml(welcomeIntro(rep))}</p>
<p style="margin:0 0 16px"><a href="${escHtml(rep.image)}"><img src="${escHtml(rep.image)}" width="552" alt="${escHtml(rep.title)}, ամսական ամփոփում" style="display:block;width:100%;max-width:552px;height:auto;border:1px solid #e1e5e9;border-radius:6px"></a></p>
<ul style="margin:0 0 14px;padding-left:20px">${reportLines(rep).map((l) => `<li style="margin:0 0 6px">${escHtml(l)}</li>`).join('')}</ul>
<p style="margin:0">${escHtml(WELCOME_NEXT)} Բոլոր նորությունները՝ <a href="https://hamaynq.am" style="color:#025b97">hamaynq.am</a></p>`,
    unsub ? `Այս նամակը ստանում եք, քանի որ բաժանորդագրվել եք hamaynq.am կայքում։ <a href="${escHtml(unsub)}" style="color:#5b6570">Դադարեցնել բաժանորդագրությունը</a>` : '');
  return { subject, text, html };
}
async function sendWelcome(env, kind, address, rep, unsub) {      // one Telegram message or one letter
  if (kind === 'tg') {
    const caption = welcomeCaption(rep);
    if (caption.replace(/<[^>]+>/g, '').length <= 1024) return (await tg(env, 'sendPhoto', { chat_id: address, photo: rep.image, caption, parse_mode: 'HTML' })).ok;
    await tg(env, 'sendPhoto', { chat_id: address, photo: rep.image });
    return (await tg(env, 'sendMessage', { chat_id: address, text: caption, parse_mode: 'HTML', disable_web_page_preview: true })).ok;
  }
  const l = welcomeLetter(env, rep, unsub);
  return mail(env, address, l.subject, l.text, l.html, unsub ? { 'List-Unsubscribe': `<${unsub}>` } : undefined);
}
// `wasSubscribed` is checked by the caller before the new rows are confirmed
async function welcome(env, kind, address, wasSubscribed, unsub) {
  try {
    if (!welcomeOn() || wasSubscribed) return;
    const key = 'welcome:' + (await hmac(secretKey(env), kind + ':' + address)).slice(0, 24);
    if (await kvGet(env, key)) return;
    const rep = await welcomeReport(env);
    if (!rep) return;
    await kvSet(env, key, now());
    await sendWelcome(env, kind, address, rep, unsub);
  } catch (e) {
    console.error('welcome', e && e.message);
  }
}
const subscribedNow = async (env, kind, address) => Boolean(await env.DB.prepare('SELECT 1 FROM subs WHERE kind = ? AND address = ? AND confirmed = 1 LIMIT 1').bind(kind, address).first());

/* ---------- daily news for subscribers, in chunks ---------- */
async function kvGet(env, k) { const r = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first(); return r ? r.v : null; }
async function kvSet(env, k, v) { await env.DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, v).run(); }

/* ---------- daily check of the site's data: the NGO hears in Telegram when a source stops updating ----------
   The 08:17 update and the site rebuild are done by 10:00, so the check runs once a day at 10:00 Yerevan time
   (and on /health). A failed source is reported any day. "No new records" counts working days only
   (weekends and HOLIDAYS skipped): the community does not publish on non-working days. */
const HEALTH_HOUR = 10;
const fmtStamp = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}, ${iso.slice(11, 16)}` : 'երբեք');
const fmtDay = (ymd) => (ymd ? `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}` : '—');
const hoursSince = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 3600e3 : Infinity);
const newestDay = (list) => (list || []).reduce((m, x) => (x && x.date > m ? x.date : m), '');
function workdaysBetween(from, to, env) {                  // working days strictly after `from` and before `to` (YYYY-MM-DD)
  if (!from) return Infinity;
  const d = new Date(from + 'T00:00:00Z'), end = new Date(to + 'T00:00:00Z');
  let n = 0;
  for (d.setUTCDate(d.getUTCDate() + 1); d < end; d.setUTCDate(d.getUTCDate() + 1)) if (isWorkday(d, env)) n += 1;
  return n;
}
async function dataHealth(env) {
  let d;
  try {
    const r = await fetch(`${env.SITE || 'https://hamaynq.am'}/data/site.json?t=${Date.now()}`);
    if (!r.ok) return { problems: [`Կայքի տվյալների ֆայլը չբացվեց (պատասխան՝ ${r.status})։`], facts: [] };
    d = await r.json();
  } catch (e) {
    return { problems: ['Կայքի տվյալների ֆայլը չբացվեց կամ վնասված է։'], facts: [] };
  }
  const today = dayStr(now());
  const yeg = d.head_checked || d.decisions_checked;
  const head = newestDay(d.head), proc = newestDay(d.procurement);
  const problems = [];
  if (hoursSince(d.updated) > 26) problems.push(`Ամենօրյա թարմացումը չի աշխատել։ Վերջինը՝ ${fmtStamp(d.updated)}։ Ստուգեք GitHub-ի Actions բաժինը։`);
  if (hoursSince(yeg) > 30) problems.push(`yeghegnadzor.am-ի էջերը չեն հավաքվել ${fmtStamp(yeg)}-ից ի վեր։ Ստուգեք, որ համակարգիչը միացված է, և երեկոյան հավաքն աշխատում է։`);
  if (hoursSince(d.procurement_checked) > 26) problems.push(`gnumner.minfin.am-ը չի պատասխանում։ Գնումները վերջին անգամ թարմացվել են ${fmtStamp(d.procurement_checked)}-ին։`);
  if (hoursSince(d.auctions_checked) > 26) problems.push(`e-auctions.am-ը չի պատասխանում։ Աճուրդները վերջին անգամ թարմացվել են ${fmtStamp(d.auctions_checked)}-ին։`);
  const gapHead = workdaysBetween(head, today, env), gapProc = workdaysBetween(proc, today, env);
  if (hoursSince(yeg) <= 30 && gapHead >= 2) problems.push(`Համայնքի ղեկավարի նոր որոշում չկա ${gapHead} աշխատանքային օր (վերջինը՝ ${fmtDay(head)})։ Սովորաբար որոշումներ լինում են ամեն աշխատանքային օր, ուստի հնարավոր է՝ yeghegnadzor.am-ի էջը փոխվել է։`);
  if (hoursSince(d.procurement_checked) <= 26 && gapProc >= 3) problems.push(`Նոր գնման հայտարարություն չկա ${gapProc} աշխատանքային օր (վերջինը՝ ${fmtDay(proc)})։ Հնարավոր է՝ gnumner.minfin.am-ի որոնումը փոխվել է։`);
  const facts = [
    `Վերջին թարմացումը՝ ${fmtStamp(d.updated)}`,
    `yeghegnadzor.am՝ ${fmtStamp(yeg)}`,
    `gnumner.minfin.am՝ ${fmtStamp(d.procurement_checked)}`,
    `e-auctions.am՝ ${fmtStamp(d.auctions_checked)}`,
    `Ղեկավարի վերջին որոշումը՝ ${fmtDay(head)}`,
    `Վերջին գնման հայտարարությունը՝ ${fmtDay(proc)}`,
  ];
  return { problems, facts };
}
function healthText(h, title) {
  if (!h.problems.length) return '<b>Տվյալների ստուգում. ամեն ինչ կարգին է։</b>\n\n' + h.facts.map(escHtml).join('\n');
  return `<b>${escHtml(title)}</b>\n\n` + h.problems.map((p) => '• ' + escHtml(p)).join('\n\n')
    + '\n\nՄինչև խնդրի լուծումը կայքը ցույց է տալիս վերջին հաջողված թարմացման տվյալները։ Կրկին ստուգել՝ /health';
}
async function dailyHealth(env) {
  const t = local(now());
  if (t.getUTCHours() !== HEALTH_HOUR) return;
  const today = dayStr(now());
  if ((await kvGet(env, 'health_day')) === today) return;
  await kvSet(env, 'health_day', today);
  const h = await dataHealth(env);
  const wasBad = (await kvGet(env, 'health_bad')) === '1';
  let text = null;
  if (h.problems.length) text = healthText(h, 'hamaynq.am. տվյալների թարմացման խնդիր');
  else if (wasBad) text = '<b>hamaynq.am. տվյալների բոլոր աղբյուրները կրկին թարմանում են։</b>\n\n' + h.facts.map(escHtml).join('\n');
  await kvSet(env, 'health_bad', h.problems.length ? '1' : '0');
  if (text) for (const chat of admins(env)) await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true });
}

async function collectNews(env) {
  const r = await fetch(`${env.NEWS_URL || (env.SITE || 'https://hamaynq.am') + '/data/news.json'}`, { cf: { cacheTtl: 300 } }).catch(() => null);
  if (!r || !r.ok) return 1;
  const news = await r.json().catch(() => ({}));
  const items = (news.items || []).filter((x) => x && x.url && x.title);
  const stmts = items.map((x) => env.DB.prepare(`INSERT INTO news (url, kind, label, date, title, places, seen) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(url) DO NOTHING`).bind(x.url, x.kind || '', x.label || '', x.date || '', String(x.title).slice(0, 400), JSON.stringify(x.settlements || []), now()));
  if (stmts.length) await env.DB.batch(stmts);
  return 1;
}

// every news item goes out: Telegram gets as many messages as needed (a message holds at most 4096 characters),
// e-mail gets one letter with the whole list
const digestHead = (places) => (places.includes(ALL) ? 'Եղեգնաձոր համայնքի նորությունները' : `Նորություններ՝ ${places.join(', ')}`);
const whereOf = (x) => JSON.parse(x.places || '[]');
const visibleLen = (html) => html.replace(/<[^>]+>/g, '').replace(/&(?:amp|lt|gt|quot|#39);/g, '_').length;
function digestParts(items, places) {
  const lines = items.map((x) => {
    const where = whereOf(x);
    return `• <b>${escHtml(x.label)}</b>${where.length ? ' (' + escHtml(where.join(', ')) + ')' : ''}: <a href="${escHtml(x.url)}">${escHtml(x.title.slice(0, 220))}</a>`;
  });
  const groups = [];
  let cur = [], len = 0;
  for (const l of lines) {
    const n = visibleLen(l) + 1;
    if (cur.length && len + n > 3500) { groups.push(cur); cur = []; len = 0; }  // room left for the heading and the link
    cur.push(l); len += n;
  }
  if (cur.length) groups.push(cur);
  return groups.map((g, i) => `<b>${escHtml(digestHead(places))}</b>${groups.length > 1 ? ` (${i + 1}/${groups.length})` : ''}\n\n${g.join('\n')}`
    + (i === groups.length - 1 ? '\n\nԲոլորը՝ https://hamaynq.am' : ''));
}
function digestText(items, places) {                                // the plain-text part of the e-mail
  const line = (x) => { const where = whereOf(x); return `• ${x.label}${where.length ? ' (' + where.join(', ') + ')' : ''}: ${x.title.slice(0, 220)}\n  ${x.url}`; };
  return `${digestHead(places)}\n\n${items.map(line).join('\n')}\n\nԲոլորը՝ https://hamaynq.am`;
}

function digestHtml(items, places) {
  const li = (x) => {
    const where = whereOf(x);
    return `<li style="margin:0 0 10px"><b>${escHtml(x.label)}</b>${where.length ? ' (' + escHtml(where.join(', ')) + ')' : ''}՝ <a href="${escHtml(x.url)}" style="color:#025b97">${escHtml(x.title.slice(0, 220))}</a></li>`;
  };
  return `<p style="margin:0 0 14px">Ներկայացնում ենք ${escHtml(placeWords(places))} վերջին նորությունները։</p>
<ul style="margin:0 0 14px;padding-left:20px">${items.map(li).join('')}</ul>
<p style="margin:0">Բոլոր նորությունները՝ <a href="https://hamaynq.am" style="color:#025b97">hamaynq.am</a></p>`;
}

/* ---------- monthly summary (data/report.json, made on the 1st of the month; December on the 31st) ----------
   1. the NGO gets it first (Telegram, with a "send to everyone" button, and the NGO's e-mail);
   2. after the tap, every subscriber gets it once: Telegram as a picture, e-mail as a letter. */
const REPORT_FROM_HOUR = 10;                                       // after the morning update and the site rebuild
function reportLines(rep) {
  return [
    `Ավագանու որոշումներ՝ ${rep.council}${rep.sessions ? ` (${rep.sessions} նիստ)` : ''}`,
    `Ղեկավարի որոշումներ՝ ${rep.head}`,
    `Գնումների հրապարակումներ՝ ${rep.proc}`,
    `Բաց խնդիրներ՝ ${rep.open_problems}`,
  ];
}
function reportCaption(rep, forNgo) {
  const none = (rep.none || []).length ? `\n\nՈչ մի փաստաթուղթ՝ ${escHtml(rep.none.join(', '))}` : '';
  const head = forNgo ? '<i>Ստուգման համար։ Եթե ամեն ինչ ճիշտ է, սեղմեք կոճակը, և ամփոփումը կուղարկվի բոլոր բաժանորդներին։</i>\n\n' : '';
  return `${head}<b>Եղեգնաձոր համայնք. ${escHtml(rep.title.toLowerCase())}</b>\nԱմսական ամփոփում՝ ${escHtml(rep.period)}\n\n${reportLines(rep).map(escHtml).join('\n')}${none}\n\nՄանրամասները՝ https://hamaynq.am`.slice(0, 1024);
}
function reportLetter(env, rep, unsub) {
  const subject = `Եղեգնաձոր համայնքի ամսական ամփոփում՝ ${rep.title.toLowerCase()}`;
  const intro = `Ներկայացնում ենք Եղեգնաձոր համայնքի ${rep.title.toLowerCase()}-ի ամսական ամփոփումը (${rep.period})։ Ամփոփման մեջ ներառված են ավագանու և համայնքի ղեկավարի որոշումները և գնումների հրապարակումները՝ ըստ բնակավայրերի։`;
  const none = (rep.none || []).length ? `Այս ժամանակահատվածում ոչ մի փաստաթուղթ չի վերաբերել՝ ${rep.none.join(', ')}։` : '';
  const text = letterText(`${intro}\n\n${reportLines(rep).join('\n')}${none ? '\n\n' + none : ''}\n\nԱմփոփման նկարը՝ ${rep.image}\nԲոլոր նորությունները՝ https://hamaynq.am`,
    unsub ? `Բաժանորդագրությունը դադարեցնել՝ ${unsub}` : '');
  const html = letterHtml(env, `<p style="margin:0 0 16px">${escHtml(intro)}</p>
<p style="margin:0 0 16px"><a href="${escHtml(rep.image)}"><img src="${escHtml(rep.image)}" width="552" alt="${escHtml(rep.title)}, ամսական ամփոփում" style="display:block;width:100%;max-width:552px;height:auto;border:1px solid #e1e5e9;border-radius:6px"></a></p>
<ul style="margin:0 0 14px;padding-left:20px">${reportLines(rep).map((l) => `<li style="margin:0 0 6px">${escHtml(l)}</li>`).join('')}</ul>
${none ? `<p style="margin:0 0 14px">${escHtml(none)}</p>` : ''}<p style="margin:0">Բոլոր նորությունները՝ <a href="https://hamaynq.am" style="color:#025b97">hamaynq.am</a></p>`,
    unsub ? `Այս նամակը ստանում եք, քանի որ բաժանորդագրվել եք hamaynq.am կայքում։ <a href="${escHtml(unsub)}" style="color:#5b6570">Դադարեցնել բաժանորդագրությունը</a>` : '');
  return { subject, text, html };
}
async function mailLeft(env) {                                     // e-mails still allowed today
  return MAIL_PER_DAY - Number((await kvGet(env, 'mail:' + dayStr(now()))) || 0);
}
async function sendReport(env) {
  const h = local(now()).getUTCHours();
  if (h < REPORT_FROM_HOUR || h >= DIGEST_HOURS[1]) return;
  const res = await fetch(`${env.SITE || 'https://hamaynq.am'}/data/report.json`, { cf: { cacheTtl: 300 } }).catch(() => null);
  if (!res || !res.ok) return;
  const rep = await res.json().catch(() => null);
  if (!rep || !rep.id || !rep.month || !rep.image) return;
  if (await kvGet(env, 'report_done:' + rep.month)) return;          // everyone has had this month's summary
  const key = 'report:' + rep.id;
  const state = (await kvGet(env, key)) || '';
  if (!state) {                                                       // new: the NGO checks it first
    const img = await fetch(rep.image, { method: 'HEAD' }).catch(() => null);
    if (!img || !img.ok) return;                                      // the site is not rebuilt yet
    for (const chat of admins(env)) {
      await tg(env, 'sendPhoto', { chat_id: chat, photo: rep.image, caption: reportCaption(rep, true), parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: 'Ուղարկել բոլոր բաժանորդներին', callback_data: 'rep:' + rep.id }]] } });
    }
    if (env.NGO_EMAIL && mailOn(env)) {
      const l = reportLetter(env, rep, '');
      await mail(env, env.NGO_EMAIL, 'Ստուգման համար. ' + l.subject, l.text, l.html);
    }
    await kvSet(env, key, 'checking');
    return;
  }
  if (state !== 'sending') return;
  // Telegram first, then e-mail (so that the e-mail quota never holds Telegram back); one message per address
  const origin = (await kvGet(env, 'origin')) || '';
  let sent = 0;
  for (const kind of ['tg', 'email']) {
    if (kind === 'email' && !mailOn(env)) continue;
    const ck = `report_cursor:${rep.id}:${kind}`;
    let cursor = (await kvGet(env, ck)) || '';
    if (cursor === '~') continue;                                       // this kind is done
    const { results: subs } = await env.DB.prepare(`SELECT address, MIN(token) AS token FROM subs WHERE confirmed = 1 AND kind = ? AND address > ?
        GROUP BY address ORDER BY address LIMIT 200`).bind(kind, cursor).all();
    let finished = true;
    for (const s of subs) {
      if (sent >= SENDS_PER_RUN) { finished = false; break; }
      if (kind === 'email' && (await mailLeft(env)) <= 0) { finished = false; break; }   // the rest tomorrow
      if (kind === 'tg') {
        const r = await tg(env, 'sendPhoto', { chat_id: s.address, photo: rep.image, caption: reportCaption(rep, false), parse_mode: 'HTML' });
        if (!r.ok && r.error_code === 403) {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM subs WHERE kind = 'tg' AND address = ?").bind(s.address),
            env.DB.prepare('DELETE FROM people WHERE chat_id = ?').bind(s.address),
          ]);
        }
      } else {
        const unsub = origin ? `${origin}/api/unsub?t=${s.token}` : '';
        const l = reportLetter(env, rep, unsub);
        await mail(env, s.address, l.subject, l.text, l.html, unsub ? { 'List-Unsubscribe': `<${unsub}>` } : undefined);
      }
      cursor = s.address;
      sent += 1;
    }
    if (finished && subs.length === 200) finished = false;              // more to read next time
    await kvSet(env, ck, finished ? '~' : cursor);
    if (!finished) return;
  }
  await kvSet(env, 'report_done:' + rep.month, rep.id);
  await kvSet(env, key, 'done');
}

async function sendDigests(env) {
  const h = local(now()).getUTCHours();
  if (h < DIGEST_HOURS[0] || h >= DIGEST_HOURS[1]) return;
  let batch = await kvGet(env, 'digest_batch');
  if (!batch) {
    const { results } = await env.DB.prepare('SELECT rowid FROM news WHERE batch IS NULL LIMIT 200').all();
    if (!results.length) return;
    batch = String(Date.now());
    await env.DB.prepare(`UPDATE news SET batch = ? WHERE rowid IN (${results.map(() => '?').join(',')})`).bind(batch, ...results.map((x) => x.rowid)).run();
    await kvSet(env, 'digest_batch', batch);
    await kvSet(env, 'digest_cursor', '');
  }
  const { results: items } = await env.DB.prepare('SELECT * FROM news WHERE batch = ? ORDER BY date DESC').bind(batch).all();
  let cursor = (await kvGet(env, 'digest_cursor')) || '';
  // one message per address (chat or e-mail), covering all its settlements
  const { results: subs } = await env.DB.prepare(`SELECT kind, address, group_concat(place, '|') AS places, MIN(token) AS token FROM subs
      WHERE confirmed = 1 AND (kind || ':' || address) > ? GROUP BY kind, address ORDER BY kind || ':' || address LIMIT 400`).bind(cursor).all();
  const origin = (await kvGet(env, 'origin')) || '';
  let sent = 0;
  let done = subs.length < 400;
  for (const s of subs) {
    if (sent >= SENDS_PER_RUN) { done = false; break; }
    cursor = `${s.kind}:${s.address}`;
    if (s.kind === 'email' && !mailOn(env)) continue;
    const places = s.places.split('|');
    const mine = items.filter((x) => {
      const where = JSON.parse(x.places || '[]');
      return places.includes(ALL) || where.some((p) => places.includes(p));
    });
    if (!mine.length) continue;
    if (s.kind === 'tg') {
      let r = { ok: true };
      for (const text of digestParts(mine, places)) {
        r = await tg(env, 'sendMessage', { chat_id: s.address, text, parse_mode: 'HTML', disable_web_page_preview: true });
        if (!r.ok) break;
      }
      if (!r.ok && r.error_code === 403) {                                         // the person blocked the bot: forget the subscription and the data
        await env.DB.batch([
          env.DB.prepare("DELETE FROM subs WHERE kind = 'tg' AND address = ?").bind(s.address),
          env.DB.prepare('DELETE FROM people WHERE chat_id = ?').bind(s.address),
        ]);
      }
    } else {
      const unsub = origin ? `${origin}/api/unsub?t=${s.token}` : '';
      await mail(env, s.address, 'Նորություններ hamaynq.am-ից',
        letterText(digestText(mine, places), unsub ? `Բաժանորդագրությունը դադարեցնել՝ ${unsub}` : ''),
        letterHtml(env, digestHtml(mine, places), unsub ? `Այս նամակը ստանում եք, քանի որ բաժանորդագրվել եք hamaynq.am կայքում։ <a href="${escHtml(unsub)}" style="color:#5b6570">Դադարեցնել բաժանորդագրությունը</a>` : ''),
        unsub ? { 'List-Unsubscribe': `<${unsub}>` } : undefined);
    }
    sent += 1;
  }
  if (done) {                                                                       // everyone has had this batch
    await kvSet(env, 'digest_batch', '');
    await kvSet(env, 'digest_cursor', '');
  } else {
    await kvSet(env, 'digest_cursor', cursor);
  }
}

async function housekeeping(env) {
  const dayAgo = new Date(Date.now() - 2 * 86400e3).toISOString();
  const yearAgo = new Date(Date.now() - 365 * 86400e3).toISOString();
  const monthAgo = new Date(Date.now() - 60 * 86400e3).toISOString();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM hits WHERE at < ?').bind(dayAgo),
    // the memorandum's proposal: personal data are deleted 12 months after a report is closed
    env.DB.prepare(`UPDATE reports SET name = NULL, contact = NULL WHERE (name IS NOT NULL OR contact IS NOT NULL)
      AND status IN ('answered','resolved','duplicate') AND status_at < ?`).bind(yearAgo),
    env.DB.prepare('DELETE FROM news WHERE batch IS NOT NULL AND seen < ?').bind(monthAgo),
    // registrations never activated in Telegram, and without a confirmed e-mail subscription, are deleted after 30 days
    env.DB.prepare(`DELETE FROM people WHERE activated IS NULL AND created < ?
      AND (email IS NULL OR email NOT IN (SELECT address FROM subs WHERE kind = 'email' AND confirmed = 1))`).bind(new Date(Date.now() - 30 * 86400e3).toISOString()),
    env.DB.prepare("DELETE FROM kv WHERE k LIKE 'mail:%' AND k < ?").bind('mail:' + dayStr(new Date(Date.now() - 7 * 86400e3).toISOString())),
    env.DB.prepare("DELETE FROM kv WHERE k LIKE 'login:%' AND CAST(v AS INTEGER) < ?").bind(Date.now()),
    env.DB.prepare("DELETE FROM kv WHERE k LIKE 'confirm:%' AND k < ?").bind('confirm:' + dayStr(new Date(Date.now() - 7 * 86400e3).toISOString())),
    env.DB.prepare("DELETE FROM kv WHERE k LIKE 'confirm_to:%' AND CAST(v AS INTEGER) < ?").bind(Date.now() - 86400e3),
    // the holiday welcome's marks are not needed once its last day has passed
    env.DB.prepare("DELETE FROM kv WHERE k LIKE 'welcome:%' AND ? > ?").bind(dayStr(now()), WELCOME_UNTIL),
  ]);
}


/* ---------- registration for news (name, surname, phone, e-mail), then Telegram with a one-time code ---------- */
async function register(req, env, ip) {
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  if (b.website) return json({ ok: true, link: null });                           // honeypot
  const first = clean(b.first_name, 60);
  const last = clean(b.last_name, 60);
  const phone = clean(b.phone, 30);
  const email = clean(b.email, 120).toLowerCase();
  const places = [...new Set((Array.isArray(b.places) ? b.places : [b.place]).filter((x) => x === ALL || NAMES.has(x)))].slice(0, 5);
  if (first.length < 2 || last.length < 2) return json({ error: 'name' }, 400);
  if ((phone.match(/\d/g) || []).length < 8 || !/^[+\d\s()-]+$/.test(phone)) return json({ error: 'phone' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'email' }, 400);
  if (!places.length) return json({ error: 'place' }, 400);
  if (!b.consent) return json({ error: 'consent' }, 400);
  if (!env.BOT_USERNAME) return json({ error: 'bot_off' }, 503);
  if (LINK.test(first + ' ' + last)) return json({ error: 'name' }, 400);
  const ipHash = (await hmac(secretKey(env), 'reg:' + ip)).slice(0, 32);
  const c = await env.DB.prepare('SELECT COUNT(*) AS d FROM hits WHERE ip_hash = ? AND at > ?').bind(ipHash, new Date(Date.now() - 86400e3).toISOString()).first();
  if ((c?.d || 0) >= LIMITS.regPerDay) return json({ error: 'limit' }, 429);
  const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM people WHERE created > ?').bind(new Date(Date.now() - 3600e3).toISOString()).first();
  if ((all?.n || 0) >= LIMITS.regAllPerHour) { await floodAlert(env, 'register'); return json({ error: 'busy' }, 429); }
  const token = randomToken().slice(0, 24);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO people (created, first_name, last_name, phone, email, places, token) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(now(), first, last, phone, email, JSON.stringify(places), token),
    env.DB.prepare('INSERT INTO hits (ip_hash, at) VALUES (?, ?)').bind(ipHash, now()),
  ]);
  // the news by e-mail too, if the person ticked it: a letter with a confirmation link
  const mailed = Boolean(b.email_news) && mailOn(env) ? await startEmailSub(env, new URL(req.url).origin, email, places) : false;
  return json({ ok: true, link: `https://t.me/${env.BOT_USERNAME}?start=reg_${token}`, mail: mailed });
}

/* ---------- admin sessions: a signed cookie set by the one-time link from the bot ---------- */
const SESSION_H = 12;
const sessionVer = async (env) => (await kvGet(env, 'session_ver')) || '1';
async function sessionOk(req, env) {
  const m = /(?:^|;\s*)hs=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('cookie') || '');
  if (!m || Number(m[1]) < Date.now()) return false;
  return m[2] === await hmac(secretKey(env), `admin:${m[1]}:${await sessionVer(env)}`);
}
// GET shows a button; only the POST from that button uses the one-time code. Link previews and browser
// prefetching only ever make GET requests, so they can no longer use the code up before the person does.
async function adminLogin(req, url, env) {
  const html = (body, status = 200, headers = {}) => new Response(adminShell(body), { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', ...headers } });
  const bad = () => html('<p class="msg">Հղումը սխալ է կամ ժամկետանց։ Telegram-ում բոտին գրեք <b>/admin</b> և բացեք նոր հղումը։</p>', 403);
  let t = '';
  if (req.method === 'POST') {
    if (!sameOrigin(req)) return bad();
    t = String(new URLSearchParams(await req.text()).get('t') || '');
  } else {
    t = url.searchParams.get('t') || '';
  }
  if (!/^[0-9a-f]{36}$/.test(t)) return bad();
  const exp = await kvGet(env, 'login:' + t);
  if (!exp || Number(exp) < Date.now()) return bad();
  if (req.method !== 'POST') {
    return html(`<form class="msg" method="post" action="/admin/login"><input type="hidden" name="t" value="${t}"><p>Մուտք ադմինի էջ։</p><p><button class="go" type="submit">Մուտք գործել</button></p></form>`);
  }
  await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind('login:' + t).run();   // one use only
  const until = Date.now() + SESSION_H * 3600e3;
  const sig = await hmac(secretKey(env), `admin:${until}:${await sessionVer(env)}`);
  const ua = (req.headers.get('user-agent') || '').replace(/\s+/g, ' ').slice(0, 120);
  const where = [req.cf?.city, req.cf?.country].filter(Boolean).join(', ');
  for (const chat of admins(env)) {
    await tg(env, 'sendMessage', { chat_id: chat, text: `Մուտք ադմինի էջ՝ ${local(now()).toISOString().slice(0, 16).replace('T', ' ')}${where ? ', ' + where : ''}\n${ua}\n\nԵթե Դուք չէիք, գրեք /logout։`, disable_web_page_preview: true });
  }
  return html('<p class="msg">Մուտքը հաջողվեց։ <a href="/admin">Բացել ադմինի էջը</a></p><script>location.replace("/admin")</script>', 200,
    { 'set-cookie': `hs=${until}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_H * 3600}` });
}
const sameOrigin = (req) => { const o = req.headers.get('origin'); return !o || o === new URL(req.url).origin; };

async function adminData(env) {
  const [reports, people, subs] = await Promise.all([
    env.DB.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 500').all(),
    env.DB.prepare('SELECT id, created, first_name, last_name, phone, email, places, chat_id, activated FROM people ORDER BY id DESC LIMIT 2000').all(),
    env.DB.prepare("SELECT place, kind, COUNT(DISTINCT address) AS n FROM subs WHERE confirmed = 1 GROUP BY place, kind").all(),
  ]);
  return json({
    memo_signed: env.MEMO_SIGNED === 'yes', statuses: STATUS,
    reports: reports.results.map((r) => ({ ...publicView(r, env), id: r.id, text: r.text, pub_text: r.pub_text, addr: r.addr, note: r.note, name: r.name, contact: r.contact, public: r.public })),
    people: people.results.map((x) => ({ ...x, places: JSON.parse(x.places || '[]') })),
    subs: subs.results,
  }, 200, { 'cache-control': 'no-store' });
}
async function adminAction(req, env) {
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  const who = 'admin-page';
  if (!id) return json({ error: 'id' }, 400);
  if (b.act === 'status' && STATUS[b.value]) await setStatus(env, id, b.value, who);
  else if (b.act === 'public' && [1, -1, 0].includes(b.value)) await setField(env, id, 'public', b.value, who);
  else if (b.act === 'note') await setField(env, id, 'note', clean(b.value, 500) || null, who);
  else if (b.act === 'pub_text') await setField(env, id, 'pub_text', clean(b.value, LIMITS.text[1]) || null, who);
  else if (b.act === 'delete_report') {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM reports WHERE id = ?').bind(id),
      env.DB.prepare('DELETE FROM events WHERE report_id = ?').bind(id),
      env.DB.prepare('DELETE FROM admin_msgs WHERE report_id = ?').bind(id),
    ]);
    return json({ ok: true });
  } else if (b.act === 'delete_person') {
    const p = await env.DB.prepare('SELECT chat_id, email FROM people WHERE id = ?').bind(id).first();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM people WHERE id = ?').bind(id),
      ...(p && p.chat_id ? [env.DB.prepare("DELETE FROM subs WHERE kind = 'tg' AND address = ?").bind(p.chat_id)] : []),
      ...(p && p.email ? [env.DB.prepare("DELETE FROM subs WHERE kind = 'email' AND address = ?").bind(p.email)] : []),
    ]);
    return json({ ok: true });
  } else return json({ error: 'act' }, 400);
  const r = await getReport(env, id);
  if (r) await refreshAdminMessages(env, r);
  return json({ ok: true });
}
async function peopleCsv(env) {
  const { results } = await env.DB.prepare('SELECT created, first_name, last_name, phone, email, places, activated FROM people ORDER BY id').all();
  // a name typed as "=…", "+…", "-…" or "@…" would run as a formula in Excel; such a cell gets a leading ' (phone numbers stay as they are)
  const cell = (v) => {
    let t = String(v ?? '');
    if (/^[=@\t\r]/.test(t) || (/^[+-]/.test(t) && !/^[+-]?[\d\s()-]+$/.test(t))) t = "'" + t;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const rows = [['Գրանցվել է', 'Անուն', 'Ազգանուն', 'Հեռախոս', 'Էլ. փոստ', 'Բնակավայրեր', 'Telegram-ը միացված է'],
    ...results.map((x) => [x.created.slice(0, 10), x.first_name, x.last_name, x.phone, x.email, JSON.parse(x.places || '[]').map((p) => (p === ALL ? 'Ամբողջ համայնքը' : p)).join('; '), x.activated ? x.activated.slice(0, 10) : 'ոչ'])];
  return new Response('\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n'), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="hamaynq-bajanordner-${dayStr(now())}.csv"`, 'cache-control': 'no-store' },
  });
}

function adminShell(body) {
  return `<!doctype html><html lang="hy"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Ադմին, hamaynq.am</title><style>${ADMIN_CSS}</style></head><body><header><b>hamaynq.am</b><span>Ադմինի էջ</span></header><main>${body}</main></body></html>`;
}
const ADMIN_CSS = `*{box-sizing:border-box}body{margin:0;font:15px/1.5 "Noto Sans Armenian",system-ui,"Segoe UI",sans-serif;color:#1e2124;background:#f7f7f7}
header{display:flex;gap:14px;align-items:baseline;padding:14px 24px;background:#1e2124;color:#fff}header span{color:#c4c7ca}
main{max-width:1240px;margin:0 auto;padding:24px}.msg{max-width:40em;margin:12vh auto;font-size:18px}button.go{padding:12px 22px;border:0;border-radius:4px;background:#1e2124;color:#fff;font:inherit;cursor:pointer}
nav{display:flex;gap:8px;margin-bottom:20px}nav button{min-height:44px;padding:9px 16px;border:1px solid #aaa;border-radius:4px;background:#fff;font:inherit;cursor:pointer}nav button[aria-pressed=true]{background:#1e2124;border-color:#1e2124;color:#fff}
.kpis{display:flex;flex-wrap:wrap;gap:12px 36px;margin-bottom:18px}.kpis b{display:block;font-size:28px;line-height:1.1}.kpis span{color:#4a4e53;font-size:13px}
.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:14px}select,input,textarea{font:inherit;padding:7px 10px;border:1px solid #aaa;border-radius:4px;background:#fff}select,input{min-height:44px}
a.btnl{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid #aaa;border-radius:4px;background:#fff;text-decoration:none}a.btnl:hover{border-color:#1e2124}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e3e3e3}th,td{padding:9px 10px;border-bottom:1px solid #e3e3e3;text-align:left;vertical-align:top}th{font-size:13px;color:#4a4e53;background:#fafafa;position:sticky;top:0}
td.num{white-space:nowrap;font-weight:600}.small{font-size:13px;color:#4a4e53}.hid{opacity:.55}.pend{background:#fffbe8}
button.a{min-height:44px;padding:8px 12px;border:1px solid #aaa;border-radius:4px;background:#fff;font:inherit;font-size:13px;cursor:pointer;margin:2px 0}button.a:hover{border-color:#1e2124}button.danger{color:#9b2c1f;border-color:#d9a7a0}button.danger.sure{background:#9b2c1f;color:#fff}
.text{white-space:pre-line;max-width:46ch}.ok{color:#2b5945}.note{margin-top:6px;padding-left:8px;border-left:2px solid #e3e3e3}
#toast{position:fixed;right:20px;bottom:20px;padding:10px 16px;background:#1e2124;color:#fff;border-radius:4px;display:none}a{color:#1e2124}
nav{flex-wrap:wrap}html,body{max-width:100%;overflow-x:hidden}
@media(max-width:760px){main{padding:12px}header{padding:12px}
table,thead,tbody,tr,th,td{display:block;width:100%}thead{display:none}table{border:0;background:none}
table.counts{display:table;max-width:none}table.counts thead{display:table-header-group}table.counts tbody{display:table-row-group}table.counts tr{display:table-row;border:0;margin:0;padding:0}table.counts th,table.counts td{display:table-cell;width:auto;padding:8px 10px;border-bottom:1px solid #e3e3e3}table.counts td::before{content:none}
tr{background:#fff;border:1px solid #e3e3e3;border-radius:6px;margin-bottom:12px;padding:6px 0}tr.pend{background:#fffbe8}
td{border:0;padding:6px 14px}td[data-l]::before{content:attr(data-l);display:block;font-size:12px;color:#4a4e53;margin-bottom:2px}
.text{max-width:none}select,input,textarea{font-size:16px;max-width:100%}td select{width:100%}
button.a{padding:8px 12px;font-size:14px}.kpis{gap:10px 24px}.kpis b{font-size:24px}}`;

const ADMIN_JS = String.raw`
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const d = (iso) => { if (!iso) return ''; const x = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return p(x.getDate()) + '.' + p(x.getMonth() + 1) + '.' + x.getFullYear() + ' ' + p(x.getHours()) + ':' + p(x.getMinutes()); };
let DATA = null, TAB = 'reports', FILTER = '', PFILTER = '';
const toast = (t) => { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => { e.style.display = 'none'; }, 2200); };
async function load() {
  const r = await fetch('/api/admin/data', { headers: { 'x-admin': '1' } });
  if (r.status === 401) { location.reload(); return; }
  DATA = await r.json(); draw();
}
async function act(body) {
  const r = await fetch('/api/admin/action', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: JSON.stringify(body) });
  if (!r.ok) { toast('Չստացվեց'); return; }
  toast('Պահված է'); await load();
}
function drawReports() {
  const list = DATA.reports.filter((r) => !FILTER || r.place === FILTER);
  const places = [...new Set(DATA.reports.map((r) => r.place))].sort();
  const open = DATA.reports.filter((r) => !['answered', 'resolved', 'duplicate'].includes(r.status)).length;
  return '<div class="kpis"><div><b>' + DATA.reports.length + '</b><span>ահազանգ</span></div><div><b>' + DATA.reports.filter((r) => r.public === 0).length + '</b><span>սպասում է ստուգման</span></div><div><b>' + open + '</b><span>բաց</span></div>' + (DATA.memo_signed ? '<div><b>' + DATA.reports.filter((r) => r.overdue).length + '</b><span>ժամկետանց</span></div>' : '') + '</div>'
    + '<div class="bar"><label>Բնակավայր <select id="f-place"><option value="">Բոլորը</option>' + places.map((p) => '<option' + (p === FILTER ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</select></label></div>'
    + (list.length ? '<table><thead><tr><th>Համար</th><th>Ամսաթիվ</th><th>Բնակավայր, ոլորտ</th><th>Տեքստ</th><th>Կապ (չի հրապարակվում)</th><th>Կարգավիճակ</th><th>Գործողություններ</th></tr></thead><tbody>'
    + list.map((r) => '<tr class="' + (r.public === -1 ? 'hid' : r.public === 0 ? 'pend' : '') + '"><td class="num">' + esc(r.num) + (r.urgent ? '<div class="small" style="color:#9b2c1f">Վթարային</div>' : '') + '</td><td class="small">' + d(r.created) + '</td><td><b>' + esc(r.place) + '</b><div class="small">' + esc(r.cat || '') + '</div>' + (r.addr ? '<div class="small">Հասցե՝ ' + esc(r.addr) + '</div>' : '') + '</td>'
      + '<td><div class="text">' + esc(r.text) + '</div>' + (r.pub_text ? '<div class="note small">Հրապարակվող՝ ' + esc(r.pub_text) + '</div>' : '') + (r.note ? '<div class="note small">Նշում՝ ' + esc(r.note) + '</div>' : '') + '</td>'
      + '<td class="small">' + esc([r.name, r.contact].filter(Boolean).join(', ') || '—') + '</td>'
      + '<td><select data-id="' + r.id + '" data-act="status" aria-label="Կարգավիճակ, ' + esc(r.num) + '">' + Object.entries(DATA.statuses).map(([k, v]) => '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select><div class="small">' + (r.public === 1 ? '<span class="ok">Հրապարակված</span>' : r.public === -1 ? 'Թաքցված' : 'Սպասում է ստուգման') + (r.overdue ? ', <b style="color:#9b2c1f">ժամկետանց</b>' : '') + '</div></td>'
      + '<td>' + (r.public === 1 ? '<button class="a" data-id="' + r.id + '" data-act="public" data-v="-1">Թաքցնել</button>' : '<button class="a" data-id="' + r.id + '" data-act="public" data-v="1">Հրապարակել</button>')
      + '<br><button class="a" data-id="' + r.id + '" data-act="note">Նշում</button> <button class="a" data-id="' + r.id + '" data-act="pub_text">Խմբագրել տեքստը</button><br><button class="a danger" data-id="' + r.id + '" data-act="delete_report">Ջնջել</button></td></tr>').join('')
    + '</tbody></table>' : '<p>Ահազանգ դեռ չկա։</p>');
}
function drawPeople() {
  const counts = {};
  DATA.subs.forEach((s) => { counts[s.place] = (counts[s.place] || 0) + s.n; });
  const active = DATA.people.filter((p) => p.activated).length;
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const list = DATA.people.filter((p) => !PFILTER || p.places.includes(PFILTER));
  return '<div class="kpis"><div><b>' + DATA.people.length + '</b><span>գրանցված</span></div><div><b>' + active + '</b><span>Telegram-ը միացրել է</span></div><div><b>' + (DATA.people.length - active) + '</b><span>դեռ չի միացրել</span></div></div>'
    + '<h3>Ըստ բնակավայրերի (Telegram բաժանորդներ)</h3>' + (rows.length ? '<table class="counts" style="max-width:520px"><thead><tr><th>Բնակավայր</th><th>Բաժանորդ</th></tr></thead><tbody>' + rows.map(([p, n]) => '<tr><td>' + esc(p === '*' ? 'Ամբողջ համայնքը' : p) + '</td><td><b>' + n + '</b></td></tr>').join('') + '</tbody></table>' : '<p>Բաժանորդ դեռ չկա։</p>')
    + '<h3 style="margin-top:28px">Գրանցվածները</h3><div class="bar"><label>Բնակավայր <select id="f-pplace"><option value="">Բոլորը</option>' + [...new Set(DATA.people.flatMap((p) => p.places))].sort().map((p) => '<option value="' + esc(p) + '"' + (p === PFILTER ? ' selected' : '') + '>' + esc(p === '*' ? 'Ամբողջ համայնքը' : p) + '</option>').join('') + '</select></label> <a class="btnl" href="/api/admin/people.csv">Ներբեռնել CSV (Excel)</a></div>'
    + (list.length ? '<table><thead><tr><th>Անուն, ազգանուն</th><th>Հեռախոս</th><th>Էլ. փոստ</th><th>Բնակավայրեր</th><th>Գրանցվել է</th><th>Telegram</th><th></th></tr></thead><tbody>'
    + list.map((p) => '<tr><td><b>' + esc(p.first_name + ' ' + p.last_name) + '</b></td><td>' + esc(p.phone) + '</td><td>' + esc(p.email || '') + '</td><td class="small">' + esc(p.places.map((x) => (x === '*' ? 'Ամբողջ համայնքը' : x)).join(', ')) + '</td><td class="small">' + d(p.created) + '</td><td class="small">' + (p.activated ? '<span class="ok">Միացված ' + d(p.activated).slice(0, 10) + '</span>' : 'Չի միացրել') + '</td><td><button class="a danger" data-id="' + p.id + '" data-act="delete_person">Ջնջել</button></td></tr>').join('')
    + '</tbody></table>' : '<p>Գրանցված դեռ չկա։</p>');
}
function draw() {
  $('app').innerHTML = '<nav><button data-tab="reports" aria-pressed="' + (TAB === 'reports') + '">Ահազանգեր</button><button data-tab="people" aria-pressed="' + (TAB === 'people') + '">Բաժանորդներ</button><button data-tab="reload">Թարմացնել</button></nav>' + (TAB === 'reports' ? drawReports() : drawPeople());
  // on a phone the rows become cards: each cell shows its column name
  document.querySelectorAll('#app table').forEach((t) => {
    const h = [...t.querySelectorAll('thead th')].map((th) => th.textContent);
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (h[i]) td.dataset.l = h[i]; }));
  });
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]');
  if (t) { if (t.dataset.tab === 'reload') load(); else { TAB = t.dataset.tab; draw(); } return; }
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = Number(b.dataset.id), a = b.dataset.act;
  if (a === 'public') act({ id, act: 'public', value: Number(b.dataset.v) });
  if (a === 'note' || a === 'pub_text') {
    const r = DATA.reports.find((x) => x.id === id);
    const cur = a === 'note' ? r.note : (r.pub_text || r.text);
    const cell = b.closest('td');
    cell.innerHTML = '<textarea rows="5" style="width:100%">' + esc(cur || '') + '</textarea><br><button class="a" data-save="' + a + '" data-id="' + id + '">Պահել</button> <button class="a" data-tab="reload">Չեղարկել</button>';
  }
  if (a === 'delete_report' || a === 'delete_person') {
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Հաստատել ջնջումը'; setTimeout(() => { b.classList.remove('sure'); b.textContent = 'Ջնջել'; }, 5000); return; }
    act({ id, act: a });
  }
});
document.addEventListener('click', (e) => {
  const s = e.target.closest('[data-save]');
  if (s) act({ id: Number(s.dataset.id), act: s.dataset.save, value: s.closest('td').querySelector('textarea').value });
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'f-place') { FILTER = e.target.value; draw(); }
  if (e.target.id === 'f-pplace') { PFILTER = e.target.value; draw(); }
  if (e.target.dataset.act === 'status') act({ id: Number(e.target.dataset.id), act: 'status', value: e.target.value });
});
load();
`;

/* ---------- entry points ---------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    const withCors = (res) => { Object.entries(cors).forEach(([k, v]) => res.headers.set(k, v)); return res; };
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      if (url.pathname !== '/') await ensureSchema(env);
      const ip = req.headers.get('cf-connecting-ip') || '0.0.0.0';
      if (url.pathname === '/api/report' && req.method === 'POST') return withCors(await createReport(req, env, ip));
      if (url.pathname === '/api/reports' && req.method === 'GET') return withCors(await listReports(url, env));
      if (url.pathname === '/api/info') {
        return withCors(json({ bot: env.BOT_USERNAME || null, register: Boolean(env.BOT_USERNAME), email: mailOn(env), memo_signed: env.MEMO_SIGNED === 'yes', turnstile: env.TURNSTILE_SITEKEY || null }, 200, { 'cache-control': 'public, max-age=300' }));
      }
      if (url.pathname === '/api/confirm') return confirmOrUnsub(url, env, false);
      if (url.pathname === '/api/unsub') return confirmOrUnsub(url, env, true);
      if (url.pathname === '/tg' && req.method === 'POST') return onTelegram(req, env);
      if (url.pathname === '/setup' && req.method === 'GET') return setup(req, env);
      if (url.pathname === '/api/register' && req.method === 'POST') return withCors(await register(req, env, ip));
      if (url.pathname === '/admin/login') return adminLogin(req, url, env);
      if (url.pathname === '/admin') {
        const page = (await sessionOk(req, env))
          ? adminShell('<div id="app">Բեռնվում է…</div><div id="toast" role="status"></div><script>' + ADMIN_JS + '</script>')
          : adminShell('<p class="msg">Այս էջը միայն ՀԿ-ի համար է։</p>');
        return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' } });
      }
      if (url.pathname.startsWith('/api/admin/')) {
        if (!(await sessionOk(req, env)) || !sameOrigin(req)) return json({ error: 'auth' }, 401);
        if (url.pathname === '/api/admin/data' && req.headers.get('x-admin') === '1') return adminData(env);
        if (url.pathname === '/api/admin/action' && req.method === 'POST' && req.headers.get('x-admin') === '1') return adminAction(req, env);
        if (url.pathname === '/api/admin/people.csv') return peopleCsv(env);
        return json({ error: 'not_found' }, 404);
      }
      if (url.pathname === '/') return new Response('hamaynq.am reports API', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      return new Response('not found', { status: 404 });
    } catch (e) {
      console.error(e && e.stack || e);
      return withCors(json({ error: 'server' }, 500));
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        await ensureSchema(env);
        await syncCommands(env);                                       // the bot's menu, once per version
        await collectNews(env);
        await sendDigests(env);
        await sendReport(env);
        await dailyHealth(env);
        if (local(now()).getUTCHours() === 3 && local(now()).getUTCMinutes() < 15) await housekeeping(env);
      } catch (e) { console.error(e && e.stack || e); }
    })());
  },
};
