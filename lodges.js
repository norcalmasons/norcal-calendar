(()=>{
 const endpoint='https://ltowvwvryodzrxtpattd.supabase.co/functions/v1/division-lodges?action=public';
 const search=document.getElementById('lodge-search');
 const district=document.getElementById('district-filter'),division=document.getElementById('lodge-division-filter'),scope=window.norcalPublicScope;scope.populate(division);
 const clear=document.getElementById('clear-filters');
 const main=document.querySelector('.directory-main');
 const count=document.getElementById('directory-count');
 const empty=document.getElementById('directory-empty');
 const note=document.querySelector('.directory-note');
 if(!search||!district||!main||!count||!empty)return;
 const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let cards=[],groups=[],allLodges=[],nextDates=new Map();const label=id=>scope.names[String(id)]||'Division '+id;
 function refreshIndex(){cards=[...document.querySelectorAll('.lodge-card')];groups=[...document.querySelectorAll('.district-group')];}
 function applyFilter(){
  const query=search.value.trim().replace(/\s+/g,' ').toLowerCase();
  const d=district.value;
  let shown=0;
  for(const card of cards){
   const okay=(!division.value||String(card.dataset.division||'4')===division.value)&&(!query||card.dataset.filter.includes(query))&&(d==='all'||card.dataset.district===d);
   card.hidden=!okay;
   if(okay)shown++;
  }
  for(const section of groups)section.hidden=![...section.querySelectorAll('.lodge-card')].some(card=>!card.hidden);
  count.textContent='Showing '+shown+' of '+cards.length+' lodges';
  empty.hidden=shown>0;
 }
 function card(l){
  const number=h(l.lodge_number),name=h(l.lodge_name);
  const d=h(l.district||''),city=h(l.city||''),state=h(l.state||'CA'),county=h(l.county||'');
  const street=h([l.address_line1,l.address_line2].filter(Boolean).join(', '));
  const day=h(l.meeting_day||'See official listing'),time=h(l.meeting_time||'');
  const notes=h(l.meeting_notes||'Every month');
  const official=/^https:\/\//i.test(l.official_url||'')?String(l.official_url):'';
  const map='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([l.venue_name,l.address_line1,l.address_line2,l.city,l.state,l.zip_code].filter(Boolean).join(', '));
  const text=[l.lodge_name,'lodge',l.lodge_number,l.district,l.city,l.county,l.meeting_day,l.meeting_time].join(' ').toLowerCase();
  return '<article class="lodge-card" data-filter="'+h(text)+'" data-district="'+d+'" data-division="'+h(l.division_id)+'">'+
   '<div class="lodge-card-head"><div><span class="lodge-number">LODGE NO. '+number+'</span><h3>'+name+'</h3></div><span class="district-tag">District '+d+'</span></div>'+
   '<div class="lodge-card-body"><p><span class="lodge-icon">⌖</span><span>'+street+'<br><small>'+city+', '+state+(county?' · '+county+' County':'')+'</small></span></p>'+
   '<p><span class="lodge-icon">◷</span><span>'+day+(time?' at '+time:'')+'<br><small>'+notes+'</small></span></p></div>'+
   (nextDates.has(l.id)?'<p class="lodge-next-date">Next scheduled meeting: '+h(nextDates.get(l.id))+'</p>':'')+
   '<div class="lodge-card-actions">'+(official?'<a href="'+h(official)+'" target="_blank" rel="noopener noreferrer">Official lodge listing ↗</a>':'')+
   '<a href="'+h(map)+'" target="_blank" rel="noopener noreferrer">Directions ↗</a><button type="button" class="lodge-correction-quick" data-lodge="'+h(l.lodge_name+' Lodge No. '+l.lodge_number)+'">Report correction</button></div></article>';
 }
 function render(lodges){
  const list=lodges.filter(l=>l&&l.active!==false&&l.lodge_name&&l.lodge_number&&l.district&&(!division.value||String(l.division_id)===division.value));
  document.getElementById('directory-total-lodges').textContent=String(list.length);document.getElementById('directory-total-districts').textContent=String(new Set(list.map(l=>l.district)).size);
  const by=new Map();
  list.forEach(l=>{const d=String(l.district);if(!by.has(d))by.set(d,[]);by.get(d).push(l);});
  const districts=[...by.keys()].sort((a,b)=>Number(a)-Number(b));
  const currentChoice=district.value;
  district.replaceChildren(new Option('All districts','all'));
  for(const d of districts)district.add(new Option('District '+d,d));
  district.value=districts.includes(currentChoice)?currentChoice:'all';
  const html=districts.map(d=>{
   const members=by.get(d).sort((a,b)=>String(a.lodge_name).localeCompare(String(b.lodge_name)));
   return '<section class="district-group" data-group="'+h(d)+'"><div class="district-heading"><div><p class="kicker">'+h(label(members[0].division_id))+'</p><h2>District '+h(d)+'</h2></div><span>'+members.length+' '+(members.length===1?'lodge':'lodges')+'</span></div><div class="lodge-grid">'+members.map(card).join('')+'</div></section>';
  }).join('');
  const stub=document.createElement('div');
  stub.innerHTML=html;
  document.querySelectorAll('.district-group').forEach(g=>g.remove());
  main.insertBefore(stub,empty);
  if(note)note.textContent='Showing regional lodge records maintained by authorized administrators. Meeting information may change; confirm with your lodge before traveling.';
  refreshIndex();applyFilter();
 }
 division.addEventListener('change',()=>{scope.set(division.value);district.value='all';if(allLodges.length)render(allLodges);else applyFilter();});
 main.addEventListener('click',e=>{const b=e.target.closest('button[data-lodge]');if(!b)return;const form=document.querySelector('#lodge-correction form');if(form?.elements.lodge){form.elements.lodge.value=b.dataset.lodge;document.getElementById('lodge-correction').scrollIntoView({behavior:'smooth'});form.elements.type?.focus();}});
 search.addEventListener('input',applyFilter);
 district.addEventListener('change',applyFilter);
 clear.addEventListener('click',()=>{search.value='';district.value='all';applyFilter();search.focus();});
 refreshIndex();applyFilter();
 async function load(){
  try{
   const res=await fetch(endpoint,{method:'GET',cache:'no-store',headers:{Accept:'application/json'}});
   if(!res.ok)throw Error('Lodge records unavailable');
   const data=await res.json();
   if(!Array.isArray(data.lodges)||!data.lodges.length)throw Error('No lodge records');
   allLodges=data.lodges;render(allLodges);
   try{const response=await fetch(endpoint.replace('division-lodges?action=public','division-stated-meetings'));if(!response.ok)return;const schedules=await response.json();const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const now=p.year+'-'+p.month+'-'+p.day;for(const lodge of schedules.lodges||[]){const date=lodge.occurrence_dates?.find(d=>d>=now);if(date)nextDates.set(lodge.id,new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'}).format(new Date(date+'T12:00:00Z')));}render(allLodges);}catch{}
  }catch(e){
   if(note)note.textContent='Live lodge updates are temporarily unavailable. Live records could not be loaded; the fallback directory is limited to Division IV. Please verify details with each lodge.';
   console.warn('Using static lodge directory fallback',e);
  }
 }
 load();
})();