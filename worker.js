const gn = s => `https://news.google.com/rss/search?q=site:${s}+when:2d&hl=fa&gl=IR&ceid=IR:fa`;
const FEEDS = {
  fa: [['بی‌بی‌سی فارسی','https://feeds.bbci.co.uk/persian/rss.xml'],['ایران اینترنشنال','https://www.iranintl.com/feed',gn('iranintl.com')],['دویچه‌وله فارسی','https://rss.dw.com/xml/rss-per-all_volltext',gn('dw.com/fa-ir')],['رادیو فردا',gn('radiofarda.com')],['صدای آمریکا',gn('ir.voanews.com')]],
  eco: [['BBC Business','https://feeds.bbci.co.uk/news/business/rss.xml'],['CNBC','https://www.cnbc.com/id/20910258/device/rss/rss.html'],['The Guardian Economics','https://www.theguardian.com/business/economics/rss'],['NYT Economy','https://rss.nytimes.com/services/xml/rss/nyt/Economy.xml']],
  es: [['Marca','https://e00-marca.uecdn.es/rss/portada.xml'],['AS','https://feeds.as.com/mrss-s/pages/as/site/as.com/portada']],
  en: [['BBC Sport','https://feeds.bbci.co.uk/sport/rss.xml'],['Sky Sports','https://www.skysports.com/rss/12040']],
  it: [['La Gazzetta dello Sport','https://www.gazzetta.it/rss/home.xml'],['Corriere dello Sport','https://www.corrieredellosport.it/rss']],
  fr: [["L'Équipe",'https://dwh.lequipe.fr/api/edito/rss?path=/'],['RMC Sport','https://rmcsport.bfmtv.com/rss/football/']]
};
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] || m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
const clean = s => decode(decode(s.replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const tag = (x, n) => (x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`)) || [])[1] || '';

function parse(xml, src, g, google) {
  const out = [];
  const re = /<(item|entry)[\s>]([\s\S]*?)<\/\1>/g;
  let m;
  while (out.length < 12 && (m = re.exec(xml))) {
    const x = m[2];
    let title = clean(tag(x, 'title'));
    if (google) title = title.replace(/ - [^-]*$/, '');
    const url = clean(tag(x, 'link')) || decode((x.match(/<link[^>]*href="([^"]+)"/) || [])[1] || '');
    let img = '';
    for (const el of x.match(/<(media:content|media:thumbnail|enclosure)\s[^>]*>/g) || []) {
      const u = decode((el.match(/url="(https:[^"]+)"/) || [])[1] || '');
      if (u && (/thumbnail|image/.test(el) || /\.(jpe?g|png|webp)/.test(u))) { img = u; break; }
    }
    if (title && /^https?:\/\//.test(url)) out.push({
      src, g, img, title, url,
      text: google ? '' : clean(tag(x, 'description') || tag(x, 'summary')).slice(0, 220),
      t: Date.parse(tag(x, 'pubDate') || tag(x, 'dc:date') || tag(x, 'published') || tag(x, 'updated')) || 0
    });
  }
  return out;
}

async function load(g, [src, ...urls]) {
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000), cf: { cacheTtl: 60, cacheEverything: true } });
      if (!r.ok) continue;
      const items = parse(await r.text(), src, g, url.includes('news.google.com'));
      if (items.length) return items;
    } catch (e) {}
  }
  return [];
}

/* اتاق بازی دو نفره: فقط پیام‌ها را به نفر دیگر می‌رساند */
/* اعلان ربات */
const JSONH = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: JSONH });
const hmac = async (key, msg) => crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new TextEncoder().encode(msg));
/* تأیید امضای تلگرام؛ فقط صاحب حساب می‌تواند برای خودش پیام زمان‌بندی کند */
async function tgUser(initData, token) {
  const p = new URLSearchParams(initData), hash = p.get('hash');
  p.delete('hash');
  const check = [...p.entries()].map(([k, v]) => k + '=' + v).sort().join('\n');
  const secret = await hmac(new TextEncoder().encode('WebAppData'), token);
  const sig = [...new Uint8Array(await hmac(secret, check))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (!hash || sig !== hash || Date.now() / 1000 - Number(p.get('auth_date')) > 86400 * 3) return null;
  try { return JSON.parse(p.get('user')).id; } catch (e) { return null; }
}
const tgSend = async (token, chat_id, text) => {
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id, text }) });
  return { ok: r.ok, status: r.status, error: r.ok ? '' : (await r.json().catch(() => ({}))).description || 'HTTP ' + r.status };
};
async function notify(request, env) {
  if (!env.BOT_TOKEN) return reply({ error: 'no-token' });
  const raw = await request.text();
  if (raw.length > 200000) return reply({ error: 'too-big' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch (e) { return reply({ error: 'bad-json' }, 400); }
  const user = await tgUser(String(body.initData || ''), env.BOT_TOKEN);
  if (!user) return reply({ error: 'bad-init' });
  const stub = env.ROOMS.get(env.ROOMS.idFromName('notify:' + user));
  return stub.fetch(new Request('https://do/notify', { method: 'POST', body: JSON.stringify({ chat: user, items: body.items, test: !!body.test, off: !!body.off }) }));
}

export class Room {
  constructor(state, env) { this.env = env; this.state = state; }
  async fetch(request) {
    if (new URL(request.url).pathname.startsWith('/sync/')) return this.sync(request);
    if (new URL(request.url).pathname === '/notify') return this.schedule(request);
    const role = new URL(request.url).searchParams.get('role') === 'host' ? 'host' : 'guest';
    for (const old of this.state.getWebSockets(role)) try { old.close(4000, 'replaced'); } catch (e) {}
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [role]);
    const others = this.state.getWebSockets(role === 'host' ? 'guest' : 'host');
    for (const o of others) this.send(o, '{"t":"peer","on":true}');
    if (others.length) this.send(server, '{"t":"peer","on":true}');
    return new Response(null, { status: 101, webSocket: client });
  }
  /* صندوق مشترک دو نفره: پیام‌ها و کارها */
  async sync(request) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    const raw = await request.text();
    if (raw.length > 400000) return new Response('{}', { status: 413, headers });
    let body;
    try { body = JSON.parse(raw); } catch (e) { return new Response('{}', { status: 400, headers }); }
    const out = {};
    for (const [name, max] of [['msgs', 200], ['tasks', 300]]) {
      const map = new Map((await this.state.storage.get(name) || []).map(x => [x.id, x]));
      let changed = false;
      for (const x of Array.isArray(body?.[name]) ? body[name] : []) {
        if (!x || typeof x.id !== 'string' || x.id.length > 40 || JSON.stringify(x).length > 4000) continue;
        const old = map.get(x.id);
        if (!old || (x.u || 0) > (old.u || 0)) { map.set(x.id, x); changed = true; }
      }
      out[name] = [...map.values()].sort((a, b) => (a.at || 0) - (b.at || 0)).slice(-max);
      if (changed) await this.state.storage.put(name, out[name]);
    }
    return new Response(JSON.stringify(out), { headers });
  }
  async schedule(request) {
    const { chat, items, test, off } = await request.json(), store = this.state.storage;
    if (off) { await store.delete('items'); await store.deleteAlarm(); return reply({ ok: true, count: 0 }); }
    const sent = new Set(await store.get('sent') || []), now = Date.now();
    const list = (Array.isArray(items) ? items : []).filter(x => x && typeof x.text === 'string' && x.text.length <= 600 && Number.isFinite(x.at) && x.at > now - 600000 && !sent.has(x.id + '@' + x.at))
      .map(x => ({ id: String(x.id).slice(0, 60), at: x.at, text: x.text })).sort((a, b) => a.at - b.at).slice(0, 150);
    await store.put('chat', chat);
    await store.put('items', list);
    if (list.length) await store.setAlarm(Math.max(now + 1000, list[0].at)); else await store.deleteAlarm();
    if (test) {
      const r = await tgSend(this.env.BOT_TOKEN, chat, '✅ اعلان‌های پنل من فعال شد.');
      if (!r.ok) return reply({ error: r.error });
    }
    return reply({ ok: true, count: list.length });
  }
  async alarm() {
    const store = this.state.storage, chat = await store.get('chat'), now = Date.now();
    let list = await store.get('items') || [], sent = await store.get('sent') || [], retry = false;
    for (const x of list.filter(x => x.at <= now).slice(0, 20)) {
      const r = await tgSend(this.env.BOT_TOKEN, chat, x.text).catch(() => ({ ok: false, status: 0 }));
      /* خطای موقت دوباره تلاش می‌شود؛ خطای دائمی (مثلاً ربات مسدود) کنار گذاشته می‌شود */
      if (!r.ok && (r.status === 0 || r.status === 429 || r.status >= 500)) { retry = true; continue; }
      sent.push(x.id + '@' + x.at);
      list = list.filter(y => y !== x);
    }
    await store.put('items', list);
    await store.put('sent', sent.slice(-300));
    if (list.length) await store.setAlarm(retry ? now + 60000 : Math.max(now + 1000, list[0].at));
  }
  send(ws, msg) { try { ws.send(msg); } catch (e) {} }
  other(ws) { return this.state.getWebSockets(this.state.getTags(ws)[0] === 'host' ? 'guest' : 'host'); }
  webSocketMessage(ws, msg) {
    if (msg === 'ping' || typeof msg !== 'string' || msg.length > 20000) return;
    for (const o of this.other(ws)) this.send(o, msg);
  }
  webSocketClose(ws) {
    try { ws.close(1000); } catch (e) {}
    const mine = this.state.getWebSockets(this.state.getTags(ws)[0]).filter(x => x !== ws && x.readyState === 1);
    if (!mine.length) for (const o of this.other(ws)) this.send(o, '{"t":"peer","on":false}');
  }
}

/* واسطه فوتبال */
async function football(u) {
  const q = u.searchParams, lg = q.get('lg'), k = q.get('k') || '';
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' };
  if (!/^(eng|esp|ita|ger|fra)\.1$/.test(lg) || !/^(scoreboard|summary|standings|statistics|news|teams\/\d+\/(schedule|roster))$/.test(k)) return new Response('{}', { status: 400, headers });
  const p = new URLSearchParams();
  for (const n of ['dates', 'limit', 'event', 'fixture']) if (q.has(n)) p.set(n, q.get(n));
  const base = k === 'standings' ? 'https://site.api.espn.com/apis/v2/sports/soccer/' : 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
  const ttl = k === 'scoreboard' || k === 'summary' ? 20 : 300;
  try {
    const r = await fetch(`${base}${lg}/${k}?${p}`, { cf: { cacheTtl: ttl, cacheEverything: true }, signal: AbortSignal.timeout(9000) });
    return new Response(r.body, { status: r.status, headers });
  } catch (e) { return new Response('{}', { status: 502, headers }); }
}

export default {
  async fetch(request, env) {
    const room = new URL(request.url).pathname.match(/^\/room\/([A-Z0-9]{6})$/);
    if (room) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(request);
    }
    const url = new URL(request.url);
    if (url.pathname === '/notify') {
      if (request.method !== 'POST') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST' } });
      return notify(request, env);
    }
    const box = url.pathname.match(/^\/sync\/([A-Z0-9]{12})$/);
    if (box) {
      if (request.method !== 'POST') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST' } });
      return env.ROOMS.get(env.ROOMS.idFromName('sync:' + box[1])).fetch(request);
    }
    if (url.pathname === '/fb') return football(url);
    const g = url.searchParams.get('g');
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (!Object.hasOwn(FEEDS, g)) return new Response('{"items":[]}', { headers });
    const items = (await Promise.all(FEEDS[g].map(f => load(g, f)))).flat().sort((a, b) => b.t - a.t);
    return new Response(JSON.stringify({ at: Date.now(), items }), { headers });
  }
};
