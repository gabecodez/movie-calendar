import datetime as dt
import json, re, time
from pathlib import Path
import requests
from bs4 import BeautifulSoup

today = dt.date.today()
output = Path('site/releases.json')
old = json.loads(output.read_text(encoding='utf8')) if output.exists() else {}
months = {}
for offset in range(7):
    year, month = divmod(today.year*12 + today.month-1 + offset, 12)
    key = f'{year}-{month+1:02}'
    url = f'https://www.boxofficemojo.com/calendar/{key}-01/'
    try:
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        table = BeautifulSoup(response.content,'html.parser').table
        films = []
        for row in table.select('tr')[1:]:
            cells = row.select('td')
            if not row.h3:
                day = dt.datetime.strptime(row.get_text(strip=True),'%a %b %d, %Y').date().isoformat()
                continue
            if not day.startswith(key):
                continue
            details = row.select_one('.mojo-schedule-release-details')
            lines = [' '.join(d.text.split()) for d in details.find_all('div',recursive=False)]
            genres = row.select_one('.mojo-schedule-genres')
            title = row.h3.get_text(strip=True)
            link = details.select_one('a[href*="/title/tt"]')
            imdb = re.search(r'tt\d+',link['href'])[0] if link else ''
            films.append(dict(date=day,title=title,imdb=imdb,
                poster=row.img.get('data-a-hires',row.img['src']) if row.img else '',
                genres=' '.join(genres.text.split()) if genres else '',
                cast=next((x[6:] for x in lines if x.startswith('With: ')),''),
                runtime=next((x for x in lines if re.match(r'^\d+ (hr|min)',x)),''),
                studio=cells[1].get_text(strip=True),scale=cells[2].get_text(strip=True)))
        if not films:
            raise ValueError('Missing releases')
        months[key] = dict(updated=today.isoformat(),films=films)
        print(key,len(films))
    except Exception as error:
        print(key,error)
        if key in old:
            months[key] = old[key]
        else:
            raise
    time.sleep(1)
if not any(m['updated']==today.isoformat() for m in months.values()):
    raise RuntimeError('Refresh failed')
output.write_text(json.dumps(months,indent=1),encoding='utf8')
