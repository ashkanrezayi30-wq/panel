import json, re, html, os, time, datetime, email.utils, urllib.request, urllib.parse
import xml.etree.ElementTree as ET

def gn(site):  # Google News feed for one site
    return f'https://news.google.com/rss/search?q=site:{site}+when:2d&hl=fa&gl=IR&ceid=IR:fa'

# (name, group, urls tried in order)
FEEDS = [
    ('بی‌بی‌سی فارسی', 'fa', ['https://feeds.bbci.co.uk/persian/rss.xml']),
    ('ایران اینترنشنال', 'fa', ['https://www.iranintl.com/feed', gn('iranintl.com')]),
    ('دویچه‌وله فارسی', 'fa', ['https://rss.dw.com/xml/rss-per-all_volltext', gn('dw.com/fa-ir')]),
    ('رادیو فردا', 'fa', [gn('radiofarda.com')]),
    ('صدای آمریکا', 'fa', [gn('ir.voanews.com')]),
    ('یورونیوز فارسی', 'fa', [gn('parsi.euronews.com')]),
    ('ایندیپندنت فارسی', 'fa', [gn('independentpersian.com')]),
    ('BBC Business', 'eco', ['https://feeds.bbci.co.uk/news/business/rss.xml']),
    ('CNBC', 'eco', ['https://www.cnbc.com/id/20910258/device/rss/rss.html']),
    ('The Guardian Economics', 'eco', ['https://www.theguardian.com/business/economics/rss']),
    ('NYT Economy', 'eco', ['https://rss.nytimes.com/services/xml/rss/nyt/Economy.xml']),
    ('Marca', 'es', ['https://e00-marca.uecdn.es/rss/portada.xml']),
    ('AS', 'es', ['https://feeds.as.com/mrss-s/pages/as/site/as.com/portada']),
    ('BBC Sport', 'en', ['https://feeds.bbci.co.uk/sport/rss.xml']),
    ('Sky Sports', 'en', ['https://www.skysports.com/rss/12040']),
    ('La Gazzetta dello Sport', 'it', ['https://www.gazzetta.it/rss/home.xml']),
    ('Corriere dello Sport', 'it', ['https://www.corrieredellosport.it/rss']),
    ("L'Équipe", 'fr', ['https://dwh.lequipe.fr/api/edito/rss?path=/']),
    ('RMC Sport', 'fr', ['https://rmcsport.bfmtv.com/rss/football/']),
]

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    return urllib.request.urlopen(req, timeout=30).read()

def local(tag):
    return tag.split('}')[-1]

def clean(s):
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', s or '')).split())

def when(s):
    for f in (email.utils.parsedate_to_datetime, datetime.datetime.fromisoformat):
        try:
            d = f((s or '').strip().replace('Z', '+00:00'))
            if d.tzinfo is None:
                d = d.replace(tzinfo=datetime.timezone.utc)
            return int(d.timestamp() * 1000)
        except Exception:
            pass
    return 0

def parse(data, src, group, google):
    out = []
    root = ET.fromstring(data)
    for e in [e for e in root.iter() if local(e.tag) in ('item', 'entry')][:12]:
        d, img = {}, ''
        for c in e:
            k, u = local(c.tag), c.get('url') or ''
            kind = (c.get('type') or '') + (c.get('medium') or '')
            if not img and u.startswith('https') and (k == 'thumbnail' or 'image' in kind or re.search(r'\.(jpe?g|png|webp)', u)):
                img = u
            v = c.text or c.get('href') or ''
            if v.strip():
                d.setdefault(k, v)
        title, link = clean(d.get('title')), d.get('link', '').strip()
        text = clean(d.get('description') or d.get('summary'))[:220]
        if google:  # Google News adds the site name to the title and has no real summary
            title, text = title.rsplit(' - ', 1)[0], ''
        if title and link.startswith('http'):
            out.append({'src': src, 'g': group, 'img': img, 'title': title, 'url': link, 'text': text,
                        't': when(d.get('pubDate') or d.get('date') or d.get('published') or d.get('updated'))})
    return out

items = []
for src, group, urls in FEEDS:
    for url in urls:
        try:
            found = parse(get(url), src, group, 'news.google.com' in url)
            if found:
                items += found
                print('OK', src, len(found), url)
                break
            print('EMPTY', src, url)
        except Exception as ex:
            print('FAIL', src, url, ex)
if not items:
    raise SystemExit('no news')

# Persian translation; earlier translations are reused
cache = {}
try:
    repo = os.environ.get('GITHUB_REPOSITORY', '')
    for x in json.loads(get(f'https://raw.githubusercontent.com/{repo}/data/news.json'))['items']:
        for k in ('title', 'text'):
            if x.get(k + '_fa'):
                cache[x[k]] = x[k + '_fa']
except Exception as ex:
    print('no cache', ex)

failures = 0
def translate(s):
    global failures
    if not s or s in cache:
        return cache.get(s, '')
    if failures >= 5:
        return ''
    try:
        q = urllib.parse.urlencode({'client': 'gtx', 'sl': 'auto', 'tl': 'fa', 'dt': 't', 'q': s})
        r = json.loads(get('https://translate.googleapis.com/translate_a/single?' + q))
        cache[s] = ''.join(p[0] for p in r[0] if p[0])
        failures = 0
        time.sleep(0.2)
        return cache[s]
    except Exception as ex:
        failures += 1
        print('translate failed', ex)
        return ''

for x in items:
    if x['g'] != 'fa':
        x['title_fa'], x['text_fa'] = translate(x['title']), translate(x['text'])
print('translated', sum(1 for x in items if x.get('title_fa')))

items.sort(key=lambda x: x['t'], reverse=True)
now = int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000)
with open('news.json', 'w', encoding='utf-8') as f:
    json.dump({'at': now, 'items': items}, f, ensure_ascii=False)
