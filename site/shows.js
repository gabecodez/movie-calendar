const $=id=>document.getElementById(id)
const tag=(name,value,cls='')=>Object.assign(document.createElement(name),{textContent:value,className:cls})
const normalize=s=>s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'')
const cache=new Map()
async function read(url){
 const old=cache.get(url)
 if(old && Date.now()-old.time<300000)return old.data
 const r=await fetch(url,{signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error(r.status===404?'ZIP code not found.':'Could not load listings.')
 const data=await r.json()
 cache.set(url,{data,time:Date.now()})
 return data
}
function distance(a,b){
 const rad=Math.PI/180
 const h=Math.sin((a.latitude-b.latitude)*rad/2)**2+
 Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((a.longitude-b.longitude)*rad/2)**2
 return 7918*Math.asin(Math.sqrt(h))
}
let current=''
async function locate(zip){
 const [places,alamo,pa]=await Promise.all([read('https://api.zippopotam.us/us/'+zip),read('cinemas.json'),read('pa.json')])
 const cinemas=[...pa,...alamo.map(c=>({...c,name:'Alamo '+c.name}))]
 const point=places.places[0]
 return cinemas.map(c=>({...c,miles:distance(c,point)})).filter(c=>c.miles<=50).sort((a,b)=>a.miles-b.miles)
}
function message(e){
 return e.message==='ZIP code not found.'?e.message:'Listings unavailable. Please try again.'
}
const empty='No participating theaters within 50 miles. Check Fandango for more listings.'
$('near').onsubmit=async e=>{
 e.preventDefault()
 const zip=current=$('zip').value
 $('area').textContent='Checking nearby theaters…'
 try{
  const venues=await locate(zip)
  if(zip===current)$('area').textContent=venues.length?'Theaters near '+zip+' · '+venues.map(v=>v.name).join(', ')+' — Select a poster for times.':empty
 }catch(e){if(zip===current)$('area').textContent=message(e)}
}
$('zip').oninput=()=>{current='';$('area').textContent=''}
export function screenings(f,box){
 const panel=tag('div','','panel')
 panel.innerHTML='<small>Showtimes · within 50 miles</small><form><input aria-label="Showtime ZIP code" required pattern="[0-9]{5}" maxlength="5" inputmode="numeric" placeholder="ZIP code"><button class="dark">Show times</button></form><div role="status"></div>'
 const fandango=tag('a','More theaters on Fandango ↗')
 fandango.target='_blank'
 fandango.rel='noopener noreferrer'
 panel.append(fandango)
 box.append(panel)
 const form=panel.querySelector('form'),input=form.querySelector('input'),out=panel.querySelector('[role]')
 input.value=$('zip').value
 function updateLink(){
  const zip=input.value
  const base='https://www.fandango.com/'
  const day=panel.querySelector('select')?.value||f.date
  fandango.href=input.validity.valid?base+zip+'_movietimes'+(day>=new Date().toLocaleDateString('sv-SE')?'?date='+day:''):base+'movies-in-theaters'
 }
 input.oninput=updateLink
 updateLink()
 let run=0
 form.onsubmit=async e=>{
  e.preventDefault()
  const id=++run,zip=current=input.value
  $('zip').value=zip
  $('area').textContent='Theaters near ZIP '+zip
  out.textContent='Checking schedules…'
  updateLink()
  try{
   const venues=await locate(zip)
   if(id!==run)return
   if(!venues.length){out.textContent=empty;return}
   const markets=[...new Set(venues.map(c=>c.market).filter(Boolean))]
   const feeds=await Promise.allSettled(markets.map(m=>read('https://drafthouse.com/s/mother/v2/schedule/market/'+m)))
   if(id!==run)return
   const shows=[]
   let failed=0
   const nowET=new Date().toLocaleString('sv-SE',{timeZone:'America/New_York'}).replace(' ','T')
   const local=venues.filter(v=>v.movies)
   for(const venue of local){
    if(Date.now()-Date.parse(venue.updated)>36*3600000){failed++;continue}
    for(const [title,times] of Object.entries(venue.movies)){
     if(normalize(title)!==normalize(f.title))continue
     for(const time of new Set(times)){
      if(time>nowET)shows.push({venue,showTimeClt:time,day:time.slice(0,10)})
     }
    }
   }
   for(const [i,r] of feeds.entries()){
    if(r.status==='rejected'){failed++;continue}
    const d=r.value.data
    const slugs=new Set(d.presentations.filter(p=>!p.isHidden&&normalize(p.show.title)===normalize(f.title)).map(p=>p.slug))
    for(const s of d.sessions){
     if(!slugs.has(s.presentationSlug)||s.isHidden||!['ONSALE','SOLDOUT'].includes(s.status))continue
     const venue=venues.find(c=>c.market===markets[i]&&c.id===s.cinemaId)
     if(!venue||Date.parse(s.showTimeUtc.replace(/Z?$/,'Z'))<Date.now())continue
     shows.push({...s,venue,day:s.showTimeClt.slice(0,10),format:d.formats.find(x=>x.slug===s.formatSlug)?.title})
    }
   }
   shows.sort((a,b)=>a.showTimeClt.localeCompare(b.showTimeClt))
   out.replaceChildren()
   if(failed)out.append(tag('p','Some theater schedules could not load. Try again later.'))
   if(!shows.length){
    if(failed!==markets.length+local.length)out.append(tag('p','No upcoming times listed for this movie at '+venues.map(c=>c.name).join(', ')+'. Schedules may cover only the next few days.'))
    return
   }
   const dates=[...new Set(shows.map(s=>s.day))]
   const picker=tag('select','')
   picker.setAttribute('aria-label','Screening date')
   for(const day of dates)picker.add(new Option(new Date(day+'T12:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})+(day===f.date?' · Opening day':''),day))
   if(dates.includes(f.date))picker.value=f.date
   const results=tag('div','')
   out.append(picker,tag('p','Local theater times · Availability can change.'),results)
   picker.onchange=()=>{
    updateLink()
    results.replaceChildren()
    for(const v of venues){
     const slots=shows.filter(s=>s.day===picker.value&&s.venue===v)
     if(!slots.length)continue
     results.append(tag('b',v.name+' · '+v.miles.toFixed(1)+' mi'),tag('p',v.street1+', '+v.city))
     for(const s of slots){
      const time=new Date(s.showTimeClt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})
      const chip=tag('span',time,'slot')
      chip.append(tag('small',s.status==='SOLDOUT'?'Sold out':s.format||''))
      results.append(chip)
     }
     if(v.updated)results.append(tag('p','Checked '+new Date(v.updated).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' ET'))
     results.append(tag('hr',''))
    }
   }
   picker.onchange()
  }catch(e){if(id===run)out.textContent=message(e)}
 }
 if(input.validity.valid)form.requestSubmit()
}

