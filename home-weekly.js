/* Public weekly agenda. Uses approved events and regular lodge directory schedules. */
(()=>{
'use strict';
const by=id=>document.getElementById(id);
if(!by('weekly-divisions'))return;
 const zone='America/Los_Angeles';
 const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
 const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const dateOf=iso=>new Date(iso+'T12:00:00Z');
 const isoOf=date=>date.toISOString().slice(0,10);
 const addDays=(iso,count)=>{const date=dateOf(iso);date.setUTCDate(date.getUTCDate()+count);return isoOf(date);};
 const pacificDate=at=>{
  const fields=Object.fromEntries(new Intl.DateTimeFormat('en-US',{
   timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(at).map(part=>[part.type,part.value]));
  return fields.year+'-'+fields.month+'-'+fields.day;
 };
 const currentWeek=()=>{const today=pacificDate(new Date());return addDays(today,-dateOf(today).getUTCDay());};
 const weekLabel=(start,end)=>{
  const fmt=iso=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'}).format(dateOf(iso));
  const startYear=start.slice(0,4),endYear=end.slice(0,4);
  return startYear===endYear?fmt(start)+' – '+fmt(end)+', '+endYear
   :fmt(start)+', '+startYear+' – '+fmt(end)+', '+endYear;
 };
 const clock=value=>{
  const m=String(value||'').match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if(!m)return '99:99';
  return String((Number(m[1])%12)+(m[3].toUpperCase()==='PM'?12:0)).padStart(2,'0')+':'+m[2];
 };
 const matchesMonth=(notes,month)=>{
  if(!/\bonly\b/i.test(notes))return true;
  const included=months.map((name,i)=>new RegExp('\\b'+name+'\\b','i').test(notes)?i:-1).filter(i=>i!==-1);
  return included.includes(month);
 };
 const matchesSchedule=(lodge,date)=>{
  if(Array.isArray(lodge.occurrence_dates))return lodge.occurrence_dates.includes(isoOf(date));
  if(date.getUTCMonth()===6&&date.getUTCDate()===4&&/\bexcept (?:July 4(?:th)?|4th of July)\b/i.test(String(lodge.notes||'')))return false;
  const m=String(lodge.day||'').match(/^(\d)(?:st|nd|rd|th)\s+(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/i);
  if(!m)return false;
  return Number(m[1])===Math.floor((date.getUTCDate()-1)/7)+1
    &&m[2].toLowerCase()===weekdays[date.getUTCDay()].toLowerCase()
    &&matchesMonth(String(lodge.notes||''),date.getUTCMonth());
 };
 function meetingsForWeek(start,lodges){
  const items=[];
  for(let i=0;i<7;i++){
   const iso=addDays(start,i),date=dateOf(iso);
   for(const lodge of lodges){
    if(matchesSchedule(lodge,date))items.push({iso,date,lodge});
   }
  }
  return items.sort((a,b)=>a.iso.localeCompare(b.iso)
   ||clock(a.lodge.time).localeCompare(clock(b.lodge.time))
   ||String(a.lodge.name||'').localeCompare(String(b.lodge.name||'')));
 }
 // Resolve the scheduled Pacific wall clock to UTC, including daylight saving time.
 // Lodge meetings occur during daytime/evening; the date's noon offset is authoritative.
 const meetingStart=(iso,time)=>{
  const match=String(time||'').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if(!match||Number(match[1])<1||Number(match[1])>12||Number(match[2])>59)return null;
  const localHour=(Number(match[1])%12)+(match[3].toUpperCase()==='PM'?12:0);
  const zoneLabel=new Intl.DateTimeFormat('en-US',{timeZone:zone,timeZoneName:'shortOffset'})
   .formatToParts(new Date(iso+'T20:00:00Z')).find(p=>p.type==='timeZoneName')?.value||'';
  const offset=zoneLabel.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
  if(!offset)return null;
  const hours=Number(offset[2]),minutes=Number(offset[3]||0);
  const offsetMinutes=(offset[1]==='+'?1:-1)*(hours*60+minutes);
  const [year,month,day]=iso.split('-').map(Number);
  return new Date(Date.UTC(year,month-1,day,localHour,Number(match[2]))-offsetMinutes*60000).toISOString();
 };
 const meetingCalendarEvent=(iso,lodge)=>{
  const start=meetingStart(iso,lodge.time);
  if(!start)return null;
  const title=String(lodge.name||'Lodge')+(lodge.number?' No. '+lodge.number:'');
  const identifier=String(lodge.number||lodge.name||'lodge').toLowerCase().replace(/[^a-z0-9]+/g,'-');
  return {
   id:'stated-'+lodge.division_id+'-'+identifier+'-'+iso,stated_meeting:true,title:title+' — Stated Meeting',
   starts_at:start,ends_at:new Date(Date.parse(start)+2*60*60*1000).toISOString(),
   division_id:lodge.division_id,hosted_by:title,district:String(lodge.district||''),
   event_mode:'in_person',location_tbd:!lodge.address,
   location_name:lodge.venue||'',location_city:lodge.city||'',location_address:String(lodge.address||''),
   public_description:'Regular stated meeting. The two-hour duration is an estimate; please confirm the actual end time and any schedule changes with the lodge. This is one meeting, not a recurring calendar appointment.'
  };
 };

const ROOT='https://ltowvwvryodzrxtpattd.supabase.co/functions/v1/';
const node=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n};
const fmtTime=value=>new Intl.DateTimeFormat('en-US',{timeZone:zone,hour:'numeric',minute:'2-digit'}).format(new Date(value));
let offset=0,divisions=[],lodges=[],events=[],selected='',errorEvents='',errorLodges='',readyEvents=false,readyLodges=false,seq=0,controller=null;
const preference='norcal-public-division-v1';
const fixedDivision=document.querySelector('main[data-public-division]')?.dataset.publicDivision||'';
const divisionNames={'1':'Division I','2':'Division II','3':'Division III','4':'Division IV','10':'Division X'};
const geo=window.norcalGeo,geoPref='norcal-public-location-v1';
let originPoint=null,radius='',geoSeq=0,geoBusy=false;
function geoStatus(msg){by('weekly-radius-status').textContent=msg;}
function geoControls(busy){geoBusy=busy;by('weekly-find').disabled=busy;by('weekly-my-location').disabled=busy;by('weekly-radius').disabled=busy;}
function saveGeo(){try{localStorage.setItem(geoPref,JSON.stringify({query:originPoint?.accuracy==='device'?'':by('weekly-location').value.trim(),radius:by('weekly-radius').value,unknown:by('weekly-include-unknown').checked}));}catch{}}
function applyGeo(p){originPoint=p;radius=by('weekly-radius').value;geoStatus('Location: '+p.label+' · Approximate straight-line distance (city-area estimates).');saveGeo();render(true);}
async function findGeo(){
 const q=by('weekly-location').value.trim();if(!q){geoStatus('Enter a California city or ZIP code.');return;}
 const seq=++geoSeq;geoControls(true);geoStatus('Finding location…');
 try{const [p]=await Promise.all([geo.origin(q),geo.cities()]);if(seq!==geoSeq)return;if(!p)throw Error('Location not found or ambiguous. Try a California city or five-digit ZIP code.');applyGeo(p);}
 catch(e){if(seq!==geoSeq)return;geoStatus(e.message||'Location lookup unavailable. Previous filter is unchanged.');}
 finally{if(seq===geoSeq)geoControls(false);}
}
async function useGeo(){
 if(!navigator.geolocation){geoStatus('Device location is unavailable. Enter a city or ZIP code.');return;}
 const seq=++geoSeq;geoControls(true);geoStatus('Requesting device location…');
 try{const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:false,timeout:12000,maximumAge:60000}));
 if(seq!==geoSeq)return;await geo.cities();if(seq!==geoSeq)return;
 const p=geo.point(pos.coords.latitude,pos.coords.longitude);if(!p)throw Error('Invalid device location');
 by('weekly-location').value='';applyGeo({...p,label:'Current location',accuracy:'device'});}
 catch(e){if(seq===geoSeq)geoStatus('Unable to use current location. Enter a city or ZIP code instead.');}
 finally{if(seq===geoSeq)geoControls(false);}
}
function clearGeo(){geoSeq++;originPoint=null;radius='';by('weekly-location').value='';by('weekly-radius').value='';by('weekly-include-unknown').checked=false;geoControls(false);geoStatus('No distance filter. Approximate straight-line distance.');try{localStorage.removeItem(geoPref)}catch{}render(true);}
function withDistance(e){const p=originPoint?geo.venue(e):null;return {...e,miles:p?geo.distance(originPoint,p):null};}
function inDivision(e){return !selected||String(e.division_id)===selected;}
if(fixedDivision)selected=fixedDivision;else selected=window.norcalPublicScope?.get()||'';
function label(id){return divisions.find(d=>Number(d.id)===Number(id))?.name||divisionNames[String(id)]||('Division '+id)}
function syncDivisions(data){if(!Array.isArray(data))return;divisions=data.slice().sort((a,b)=>a.display_order-b.display_order);if(fixedDivision){selected=fixedDivision;const available=divisions.some(d=>String(d.id)===fixedDivision);const status=by('division-availability');if(status){status.hidden=available;status.textContent=available?'':label(fixedDivision)+' is not yet activated for public events and stated meetings.';}}renderTabs();}
function renderTabs(){
 const root=by('weekly-divisions');root.replaceChildren();if(fixedDivision){root.hidden=true;return;}
 for(const d of [{id:'',name:'All Divisions'},...Object.entries(divisionNames).map(([id,name])=>({id,name}))]){
  const b=node('button','',d.name);b.type='button';b.setAttribute('aria-pressed',String(String(d.id)===selected));
  b.onclick=()=>{selected=String(d.id);window.norcalPublicScope?.set(selected);renderTabs();render(true)};
  root.append(b);
 }
}
function link(url,text){
 try{const u=new URL(url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return null;
 const a=node('a','weekly-link',text);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}catch{return null}
}
function card(e,meeting){
 const article=node('article','weekly-item');
 article.append(node('h4','',e.title||'Event'));
 const meta=node('div','weekly-meta');
 meta.append(document.createTextNode([label(e.division_id),e.district?'District '+e.district:''].filter(Boolean).join(' • ')));
 const addr=e.event_mode==='online'?'Online event':e.location_tbd?'Location TBD':e.address_display||e.location_address||e.location_name||'Location TBD';
 meta.append(document.createTextNode(' • '));
 const map=e.event_mode!=='online'&&!e.location_tbd&&e.location_address?link('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(e.location_address),addr):null;
 if(map)meta.append(map);else meta.append(document.createTextNode(addr));
 if(e.event_mode==='hybrid')meta.append(document.createTextNode(' • Online option'));
 if(originPoint){meta.append(document.createTextNode(' • '));meta.append(e.miles==null?document.createTextNode('Distance unavailable'):node('strong','weekly-mileage','~'+Math.round(e.miles)+' mi'));}
 article.append(meta);if(!meeting&&e.invited_audience)article.append(node('p','weekly-meta','Attendees: '+e.invited_audience));
 const time=meeting?(e.meeting_time||'Time TBD'):(fmtTime(e.starts_at)+' – '+fmtTime(e.ends_at));
 article.append(node('p','weekly-time',time));
 const actions=node('div','weekly-actions');
 const details=node('details','weekly-details');details.append(node('summary','','Details'));
 const inner=node('div','weekly-detail-content');
 if(meeting&&e.day?.endsWith('-01-01')&&/January 1/i.test(e.meeting_notes||''))inner.append(node('p','','Confirm holiday meeting with lodge.'));
 if(e.hosted_by)inner.append(node('p','','Hosted by: '+e.hosted_by));
 if(e.location_name&&e.location_name!==addr)inner.append(node('p','','Venue: '+e.location_name));
 for(const [k,v] of [['Cost',e.cost_details],['Attire',e.attire],['Attendees',e.invited_audience],['Schedule',e.meeting_notes]])if(v)inner.append(node('p','',k+': '+v));
 if(e.public_description)inner.append(node('p','weekly-description',e.public_description));
 for(const [url,name] of [[e.registration_url,'Registration'],[e.payment_url,'Payment'],[e.flyer_url,'Flyer / invitation'],[e.official_url,'Official lodge listing']]){const a=link(url,name+' ↗');if(a)inner.append(a)}
 if(!meeting){const a=node('a','weekly-link','Full event listing ↗');a.href='/calendar/?event='+encodeURIComponent(e.id)+'&division='+encodeURIComponent(e.division_id)+'#events-list';inner.append(a);const share=node('button','weekly-link','Share Event');share.type='button';share.onclick=async()=>{const status=await window.norcalPublicScope?.shareEvent(e);if(status)share.textContent=status;};inner.append(share)}
 details.append(inner);actions.append(details);
 const add=e.starts_at&&e.ends_at&&window.divisionHomeCalendarActions?.create(e);
 if(add)actions.append(add);else actions.append(node('span','weekly-note','Add to Calendar — time TBD'));
 article.append(actions);return article;
}
function visible(e){return inDivision(e)&&(!originPoint||!radius||(e.miles==null?by('weekly-include-unknown').checked:e.miles<=Number(radius)));}
function list(root,count,items,meeting,error,ready,scrollToday){
 root.replaceChildren();root.setAttribute('aria-busy',String(!ready));
 count.textContent=ready&&!error?items.length+' '+(meeting?'meeting':'event')+(items.length===1?'':'s'):'';
 if(!ready||error||!items.length){root.append(node('p','weekly-empty',!ready?'Loading…':error||('No '+(meeting?'stated meetings':'events')+' match this week and filter.')));return}
 const today=pacificDate(new Date());let day='',group=null;
 for(const e of items){
  const key=e.day;
  if(key!==day){day=key;group=node('section','weekly-day');group.dataset.day=day;const h=node('h4','weekly-date',new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric'}).format(dateOf(day))+(day===today?' · Today':''));if(day===today)h.classList.add('weekly-date-today');group.append(h);root.append(group);}
  group.append(card(e,meeting));
 }
 if(scrollToday){root.scrollTop=0;if(offset===0){const first=[...root.querySelectorAll('.weekly-day')].find(n=>n.dataset.day>=today);if(first)root.scrollTop=first.getBoundingClientRect().top-root.getBoundingClientRect().top+root.scrollTop;}}
}
function render(scrollToday=false){
 const start=addDays(currentWeek(),offset*7);
 by('weekly-label').textContent=weekLabel(start,addDays(start,6));
 by('weekly-print-date').textContent=by('weekly-label').textContent+' · Pacific Time';
 by('weekly-prev').disabled=offset<=-52;by('weekly-next').disabled=offset>=52;
 const allEvents=events.filter(inDivision).map(e=>withDistance({...e,day:pacificDate(new Date(e.starts_at))}));const eventItems=allEvents.filter(visible);
 const allMeetings=meetingsForWeek(start,lodges.filter(inDivision)).map(({iso,lodge})=>withDistance({...meetingCalendarEvent(iso,lodge),id:'stated-'+lodge.id+'-'+iso,day:iso,division_id:lodge.division_id,district:lodge.district,title:lodge.name+(lodge.number?' No. '+lodge.number:'')+': Stated Meeting',hosted_by:lodge.name,location_address:lodge.address,location_city:lodge.city,location_name:lodge.venue,location_tbd:!lodge.address,meeting_time:lodge.time,meeting_notes:lodge.notes,official_url:lodge.official_url}));const meetingItems=allMeetings.filter(visible);
 const unknown=[...allEvents,...allMeetings].filter(e=>inDivision(e)&&e.miles==null).length;
 by('weekly-scope-summary').textContent=(selected?label(selected):'All Divisions')+(selected&&readyEvents&&readyLodges&&!divisions.some(d=>String(d.id)===selected)?' • Public calendar not yet activated':'')+(originPoint?' • '+originPoint.label+' • '+(radius?radius+'-mile radius':'Unlimited distance'):'')+(originPoint&&radius&&unknown&&!by('weekly-include-unknown').checked?' • '+unknown+' online or distance-unavailable listings hidden':'');
 list(by('upcoming-events'),by('weekly-event-count'),eventItems,false,errorEvents,readyEvents,scrollToday);
 list(by('home-stated-meetings-list'),by('weekly-meeting-count'),meetingItems,true,errorLodges,readyLodges,scrollToday);
}
async function get(path,signal){const r=await fetch(ROOT+path,{headers:{Accept:'application/json'},signal,cache:'no-store'});if(!r.ok)throw Error('Service unavailable');return r.json()}
async function loadWeek(){
 const version=++seq;if(controller)controller.abort();controller=new AbortController();const signal=controller.signal;readyEvents=false;events=[];errorEvents='';render(true);
 const start=addDays(currentWeek(),offset*7);const timer=setTimeout(()=>{if(version===seq)controller.abort()},15000);
 try{const result=await get('division-upcoming-events?week='+encodeURIComponent(start),signal);if(version!==seq)return;if(!Array.isArray(result.events))throw Error('Invalid events');events=result.events.filter(e=>Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at)));syncDivisions(result.divisions);}
 catch(e){if(version!==seq)return;errorEvents='Events are temporarily unavailable. Please try another week or refresh.';}
 finally{clearTimeout(timer);if(version===seq){readyEvents=true;render(true)}}
}
async function loadLodges(){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
 try{const result=await get('division-stated-meetings',c.signal);if(!Array.isArray(result.lodges))throw Error('Invalid lodge schedules');lodges=result.lodges;syncDivisions(result.divisions);const count=by('weekly-lodge-count');if(count)count.textContent=String(fixedDivision?lodges.filter(l=>String(l.division_id)===fixedDivision).length:lodges.length);}
 catch{errorLodges='Meeting schedules are temporarily unavailable. Please check the Lodge Directory.';const status=by('division-availability');if(status&&!readyEvents){status.textContent='Unable to check division availability. Please refresh.';}}
 finally{clearTimeout(timer);readyLodges=true;render(true)}
}
by('weekly-prev').onclick=()=>{if(offset>-52){offset--;loadWeek()}};
by('weekly-next').onclick=()=>{if(offset<52){offset++;loadWeek()}};
by('weekly-today').onclick=()=>{offset=0;loadWeek()};
by('weekly-radius-form').onsubmit=e=>{e.preventDefault();findGeo();};
by('weekly-my-location').onclick=useGeo;
by('weekly-clear-location').onclick=clearGeo;
by('weekly-radius').onchange=()=>{if(originPoint){radius=by('weekly-radius').value;saveGeo();render(true)}else if(by('weekly-radius').value){geoStatus('Choose a city, ZIP or current location to apply the radius.');}};
by('weekly-include-unknown').onchange=()=>{if(originPoint){saveGeo();render(true)}};
try{const saved=JSON.parse(localStorage.getItem(geoPref)||'null');if(saved){by('weekly-radius').value=['','10','25','50','100'].includes(saved.radius)?saved.radius:'';by('weekly-include-unknown').checked=!!saved.unknown;if(saved.query){by('weekly-location').value=saved.query;findGeo();}}}catch{}
by('weekly-print').onclick=()=>window.print();
renderTabs();render();loadWeek();loadLodges();
})();
