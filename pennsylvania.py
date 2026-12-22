"""Read the public date tabs on Pennsylvania theater showtime pages."""
import datetime as dt
import json
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

sites = [
    ('Penn Cinema Lititz','https://lititz.penncinema.com/showtimes/'),
    ('Flagship Palmyra','https://flagshipcinemas.com/palmyra'),
    ('Flagship Pottstown','https://flagshipcinemas.com/pottstown'),
    ('Flagship Water Tower','https://flagshipcinemas.com/watertower'),
    ('Penn Cinema Huntingdon Valley','https://huntingdonvalley.penncinema.com/showtimes/'),
    ('Flagship Matamoras','https://flagshipcinemas.com/matamoras'),
]

def collect(page,name,url):
    configs=[]
    def capture(response):
        if response.url.endswith('/graphql') and 'addOrUpdateClientConfig' in (response.request.post_data or ''):
            configs.append(response)
    page.on('response', capture)
    page.set_default_timeout(16000)
    page.goto(url,wait_until='domcontentloaded')
    page.locator('.movie-container .text-h5').first.wait_for()
    site=next(s for r in configs for s in r.json()['data']['addOrUpdateClientConfig']['clientConfig']['sites']
              if s.get('lat') and s['hostname'] in (url,url.removesuffix('/showtimes/')))
    venue=dict(name=name,city=site['city'],street1=site['address1'],latitude=site['lat'],longitude=site['lon'],
               source=url,updated=dt.datetime.now(dt.timezone.utc).isoformat(),movies={})
    dates=[s for s in page.locator('button').all_inner_texts() if re.search(r'\b\d{1,2}\s+[A-Za-z]{3}$',s.strip())]
    for i,label in enumerate(dates[:4]):
        parts=label.split()
        today=dt.date.fromisoformat(page.evaluate("new Date().toLocaleDateString('sv-SE')"))
        date=next(today+dt.timedelta(days=n) for n in range(15)
                  if (today+dt.timedelta(days=n)).strftime('%b %d')==f'{parts[-1].title()} {int(parts[-2]):02}')
        if i:
            with page.expect_response(lambda r: r.url.endswith('/graphql') and 'showingsForDate' in (r.request.post_data or '') and str(date) in r.request.post_data) as pending:
                page.get_by_text(parts[-2],exact=True).first.evaluate('e=>e.closest("button").click()')
            pending.value.finished()
            page.wait_for_timeout(850)
        cards=page.locator('.movie-container').evaluate_all("""els=>els.map(e=>[e.querySelector('.text-h5')?.innerText.trim(),e.innerText])""")
        for title,body in cards:
            if not title: continue
            for t in re.findall(r'^(\d{1,2}:\d{2} [AP]M)\s*$',body,re.M|re.I):
                local=dt.datetime.combine(date,dt.datetime.strptime(t,'%I:%M %p').time())
                venue['movies'].setdefault(title,[]).append(local.isoformat())
    if not venue['movies']: raise ValueError('No dates parsed: '+str(dates))
    return venue

path=Path('site/pa.json')
results={v['name']:v for v in json.loads(path.read_text())} if path.exists() else {}
success=0
with sync_playwright() as p:
    browser=p.chromium.launch()
    for name,url in sites:
        page=browser.new_page(timezone_id='America/New_York',locale='en-US')
        try:
            v=collect(page,name,url)
            results[name]=v
            print(name,v['city'],len(v['movies']),sorted({d[:10] for slots in v['movies'].values() for d in slots}),flush=True)
            success+=1
        except Exception as e:
            print(name,str(e)[:230],flush=True)
        finally:
            page.close()
    browser.close()
if not success: raise RuntimeError('No theater schedules loaded')
path.write_text(json.dumps(list(results.values()),indent=1))


