/* Approximate distance calculations using public U.S. Census TIGERweb representative points. */
(function(root){
'use strict';
const tiger='https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/';
const place=tiger+'Places_CouSub_ConCity_SubMCD/MapServer/';
const zip=tiger+'PUMA_TAD_TAZ_UGA_ZCTA/MapServer/1/query';
const key=s=>String(s||'').trim().replace(/,?\s+(?:CA|California)$/i,'').trim().toLowerCase();
function point(lat,lon){if(lat==null||lon==null||String(lat).trim()===''||String(lon).trim()==='')return null;lat=Number(lat);lon=Number(lon);return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180?{lat,lon}:null;}
function distance(a,b){const rad=x=>x*Math.PI/180;const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon);const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;return 3958.7613*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
async function query(endpoint,where,fields){
 const u=new URL(endpoint);for(const [k,v] of Object.entries({where,outFields:fields,returnGeometry:'false',f:'json'}))u.searchParams.set(k,v);
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
 try{const r=await fetch(u,{signal:c.signal});if(!r.ok)throw Error('Census lookup unavailable');const x=await r.json();if(x.error||x.exceededTransferLimit||!Array.isArray(x.features))throw Error('Incomplete Census lookup');return x.features.map(f=>f.attributes);}finally{clearTimeout(timer)}
}
let cache=null,loading=null;
async function cities(){
 if(cache)return cache;if(loading)return loading;
 loading=(async()=>{
  const sets=await Promise.all([4,5].map(id=>query(place+id+'/query',"STATE='06'","BASENAME,INTPTLAT,INTPTLON")));
  const map=new Map();
  for(const a of sets.flat()){const p=point(a.INTPTLAT,a.INTPTLON),k=key(a.BASENAME);if(!p||!k)continue;const old=map.get(k);if(old&&distance(old,p)>1){map.set(k,{ambiguous:true});continue;}if(!old)map.set(k,{...p,label:a.BASENAME+', CA',accuracy:'city'});}
  cache=map;return map;
 })();try{return await loading;}finally{loading=null}
}
async function origin(value){
 const raw=String(value||'').trim();
 if(/^\d{5}$/.test(raw)){const rows=await query(zip,"ZCTA5='"+raw+"'","ZCTA5,INTPTLAT,INTPTLON");if(rows.length!==1)return null;const p=point(rows[0].INTPTLAT,rows[0].INTPTLON);return p?{...p,label:'ZIP '+raw,accuracy:'zip'}:null;}
 const map=await cities(),p=map.get(key(raw));return p&&!p.ambiguous?p:null;
}
function venue(e){
 if(e.event_mode==='online'||e.location_tbd)return null;
 const p=point(e.latitude,e.longitude);
 if(p&&e.coordinate_accuracy==='address')return {...p,accuracy:'address'};
 if(!cache)return null;
 const direct=cache.get(key(e.location_city));
 if(direct&&!direct.ambiguous)return direct;
 const pieces=String(e.address_display||e.location_address||'').split(',').map(s=>s.trim()).filter(Boolean);
 for(let i=pieces.length-1;i>=Math.max(0,pieces.length-3);i--){
  const candidate=cache.get(key(pieces[i]));if(candidate&&!candidate.ambiguous)return candidate;
 }
 return null;
}
root.norcalGeo=Object.freeze({point,distance,cities,origin,venue});
})(window);
