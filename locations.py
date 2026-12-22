import requests,json,concurrent.futures
base='https://drafthouse.com/s/mother/'
def get(path):
    response=requests.get(base+path,timeout=25)
    response.raise_for_status()
    return response.json()['data']
def sites(m):
    data=get('v2/schedule/market/'+m['slug'])
    return [dict(market=m['slug'],**{key:c[key] for key in ['id','name','latitude','longitude','city','state','street1']}) for c in data['market'][0]['cinemas'] if c['status']=='OPEN']
markets=get('v1/page/cclamp?useUnifiedSchedule=true')['marketSummaries']
with concurrent.futures.ThreadPoolExecutor(3) as pool:
    cinemas=sum(pool.map(sites,[m for m in markets if m['isOpenForBusiness']]),[])
print(len(cinemas),set(c['market'] for c in cinemas))
if len(cinemas)>20:
    with open('site/cinemas.json','w') as out:
        json.dump(cinemas,out,indent=1)
