(()=>{
 const names={'1':'Division I','2':'Division II','3':'Division III','4':'Division IV','10':'Division X'},key='norcal-public-division-v1';
 const valid=v=>Object.hasOwn(names,String(v))?String(v):'';
 const route=location.pathname.match(/^\/division\/(1|2|3|4|10)\/?$/),query=new URL(location.href).searchParams;
 let selected=route?route[1]:query.has('division')?valid(query.get('division')):'';if(!route&&!query.has('division'))try{selected=valid(localStorage.getItem(key))}catch{}
 function href(path,value=selected){const url=new URL(path,location.origin);if(url.origin!==location.origin||!['/calendar/','/lodges/','/events/'].includes(url.pathname))return path;url.searchParams.set('division',valid(value)||'all');return url.pathname+url.search+url.hash;}
 function refreshLinks(){for(const a of document.querySelectorAll('a[href]')){const raw=a.getAttribute('href');if(raw&&/^\/(calendar|lodges|events)\/(?:[?#]|$)/.test(raw)&&!new URL(raw,location.origin).searchParams.has('event'))a.setAttribute('href',href(raw));}}
 function set(v){selected=valid(v);try{localStorage.setItem(key,selected)}catch{}if(!route){const url=new URL(location.href);url.searchParams.set('division',selected||'all');history.replaceState(history.state,'',url.pathname+url.search+url.hash)}refreshLinks();}
 function populate(el){el.replaceChildren(new Option('All divisions',''));for(const [id,name] of Object.entries(names))el.add(new Option(name,id));el.value=selected;}
 async function shareEvent(e){const url=new URL('/calendar/',location.origin);url.searchParams.set('event',e.id);if(e.division_id)url.searchParams.set('division',String(e.division_id));if(e.starts_at){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit'}).formatToParts(new Date(e.starts_at)).map(x=>[x.type,x.value]));url.searchParams.set('month',p.year+'-'+p.month)}if(navigator.share)try{await navigator.share({title:e.title||'Masonic event',url:url.href});return 'Shared'}catch(err){if(err?.name==='AbortError')return ''}try{await navigator.clipboard.writeText(url.href);return 'Link copied'}catch{window.prompt('Copy this event link:',url.href);return ''}}
 window.norcalPublicScope={names,valid,get:()=>selected,set,href,populate,refreshLinks,shareEvent};
 if(route||query.has('division'))try{localStorage.setItem(key,selected)}catch{}refreshLinks();
})();
