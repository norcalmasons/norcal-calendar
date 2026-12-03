/* Shared Pacific civil-date recurrence engine. No network or database calls.
   The lunar provider is injected so ordinary schedules and tests need no dependency. */
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const dateOf=iso=>new Date(iso+'T12:00:00Z');
const isoOf=d=>d.toISOString().slice(0,10);
export function addCivilDays(iso,n){const d=dateOf(iso);d.setUTCDate(d.getUTCDate()+n);return isoOf(d);}
const civil=(y,m,d=1)=>isoOf(new Date(Date.UTC(y,m,d,12)));
export function pacificCivilDate(instant){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
const monthIndex=s=>months.findIndex(x=>x.toLowerCase()===s.toLowerCase());
const weekdayIndex=s=>weekdays.findIndex(x=>x.toLowerCase()===s.toLowerCase());
function allowed(notes,m){
 if(!/\bonly\b/i.test(notes))return true;
 return months.some((s,i)=>i===m&&new RegExp('\\b'+s+'\\b','i').test(notes));
}
function parseRule(raw){
 const m=raw.trim().match(/^(.*?)(?:\s+\[([A-Za-z, ]+)\])?$/);
 if(!m)return null;
 const text=m[1], selected=m[2]?.split(',').map(s=>monthIndex(s.trim()));
 if(selected&&(!selected.length||selected.some(i=>i<0)))return null;
 let a=text.match(/^([1-5])(?:st|nd|rd|th)\s+(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/i);
 if(a)return {kind:'monthly',nth:+a[1],weekday:weekdayIndex(a[2]),selected};
 a=text.match(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) on or after first full moon$/i);
 if(a)return {kind:'lunar',weekday:weekdayIndex(a[1]),selected};
 a=text.match(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) on or before (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ([1-9]|[12]\d|3[01])$/i);
 if(a){const month=monthIndex(a[2]),day=+a[3];if(day>new Date(Date.UTC(2001,month+1,0)).getUTCDate())return null;return {kind:'annual',weekday:weekdayIndex(a[1]),month,day,selected};}
 return null;
}
export function validMeetingDay(day){return !String(day||'').trim()||String(day).split(';').every(s=>parseRule(s));}
export function createMeetingMatcher(firstFullMoon){
 const cache=new Map();
 function fullMoon(y,m){
  const key=y+'-'+m;
  if(!cache.has(key)){
   if(typeof firstFullMoon!=='function')throw Error('Lunar provider unavailable');
   cache.set(key,firstFullMoon(y,m));
  }
  return cache.get(key);
 }
 return function matchesMeeting(lodge,iso){
  const d=dateOf(iso),y=d.getUTCFullYear(),m=d.getUTCMonth(),weekday=d.getUTCDay();
  const raw=String(lodge.meeting_day??lodge.day??'').trim(),notes=String(lodge.meeting_notes??lodge.notes??'');
  if(!raw)return false;
  // Explicit fixed-date exclusions apply to the actual Pacific meeting date, not the whole month.
  if(m===6&&d.getUTCDate()===4&&/\bexcept (?:July 4(?:th)?|4th of July)\b/i.test(notes))return false;
  const rules=raw.split(';').map(parseRule);
  if(rules.some(r=>!r))return false; // fail closed on malformed schedules
  for(const r of rules){
   if(r.weekday!==weekday)continue;
   const permits=month=>(!r.selected||r.selected.includes(month))&&allowed(notes,month);
   if(r.kind==='monthly'&&permits(m)&&r.nth===Math.floor((d.getUTCDate()-1)/7)+1)return true;
   if(r.kind==='annual'){
    for(const year of [y,y+1]){
     if(!permits(r.month))continue;
     const anchor=civil(year,r.month,r.day);
     const offset=(dateOf(anchor).getUTCDay()-r.weekday+7)%7;
     if(addCivilDays(anchor,-offset)===iso)return true;
    }
   }
   if(r.kind==='lunar'){
    // A full moon late in a month can produce a meeting in the following month.
    for(const anchor of [dateOf(civil(y,m)),dateOf(civil(y,m-1))]){
     const ay=anchor.getUTCFullYear(),am=anchor.getUTCMonth();
     if(!permits(am))continue;
     const moon=fullMoon(ay,am);
     if(!moon)continue; // some Februaries have no full moon
     const offset=(r.weekday-dateOf(moon).getUTCDay()+7)%7;
     if(addCivilDays(moon,offset)===iso)return true;
    }
   }
  }
  return false;
 };
}
export function occurrenceDates(lodge,from,through,match){
 const dates=[];for(let day=from;day<=through;day=addCivilDays(day,1))if(match(lodge,day))dates.push(day);return dates;
}
