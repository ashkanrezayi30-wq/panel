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

export default {
  async fetch(request) {
    const g = new URL(request.url).searchParams.get('g');
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (!Object.hasOwn(FEEDS, g)) return new Response('{"items":[]}', { headers });
    const items = (await Promise.all(FEEDS[g].map(f => load(g, f)))).flat().sort((a, b) => b.t - a.t);
    return new Response(JSON.stringify({ at: Date.now(), items }), { headers });
  }
};
