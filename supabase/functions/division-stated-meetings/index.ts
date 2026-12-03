// Development-only fail-closed project guard. Remove or parameterize for reviewed production release.
if (Deno.env.get('SUPABASE_URL') !== 'https://ltowvwvryodzrxtpattd.supabase.co') throw new Error('Wrong project: NorCal Dev only');
/* Public, read-only subset of the Division IV Lodge Directory.
   Never exposes private lodge-admin fields or uses user-provided SQL. */
import { createMeetingMatcher, occurrenceDates, pacificCivilDate, addCivilDays } from '../_shared/meeting-recurrence.mjs';
import { firstPacificFullMoon } from '../_shared/meeting-moon.mjs';
import { createClient } from 'npm:@supabase/supabase-js@2.57.0';
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
 {auth:{persistSession:false,autoRefreshToken:false}});
const origins=new Set(['https://dev.norcalmasons.org','http://localhost:5173','http://127.0.0.1:5173']);
function response(payload:unknown,status=200,origin=''){
 return new Response(JSON.stringify(payload),{
  status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'public, max-age=300',
   'vary':'Origin',...(origins.has(origin)?{'access-control-allow-origin':origin}:{})}
 });
}
Deno.serve(async request=>{
 const origin=request.headers.get('origin')||'';
 if(request.method==='OPTIONS')return new Response(null,{
  status:204,headers:{'access-control-allow-methods':'GET,OPTIONS',
   'access-control-allow-headers':'content-type,apikey',
   'vary':'Origin',...(origins.has(origin)?{'access-control-allow-origin':origin}:{})}
 });
 if(origin&&!origins.has(origin))return response({error:'Origin not allowed'},403);
 if(request.method!=='GET')return response({error:'Only GET is supported'},405,origin);
 try{
  const {data:divisions,error:divisionError}=await db.from('divisions').select('id,name,display_order').eq('onboarded',true).order('display_order');
  if(divisionError)throw divisionError;
  const ids=(divisions||[]).map(d=>d.id);
  if(!ids.length)return response({lodges:[],divisions:[]},200,origin);
  const data:any[]=[];
  for(let offset=0;;offset+=250){
   const {data:page,error}=await db.from('lodges')
   .select('id,division_id,lodge_name,lodge_number,district,meeting_day,meeting_time,meeting_notes,venue_name,address_line1,address_line2,city,state,official_url')
   .eq('active',true).in('division_id',ids).order('lodge_name',{ascending:true}).order('id').range(offset,offset+249);
   if(error)throw Error('Lodge information is temporarily unavailable');
   data.push(...(page||[]));if((page||[]).length<250)break;
   if(offset>=9750)throw Error('Directory limit exceeded');
  }
  const today=pacificCivilDate(new Date());
  // The public weekly browser supports 52 weeks in either direction.
  const from=addCivilDays(today,-380),through=addCivilDays(today,380);
  const matches=createMeetingMatcher(firstPacificFullMoon);
  const lodges=(data||[]).map(lodge=>({
   occurrence_dates:occurrenceDates(lodge,from,through,matches),
   id:lodge.id,division_id:lodge.division_id,city:String(lodge.city||''),venue:String(lodge.venue_name||''),official_url:String(lodge.official_url||''),
   name:String(lodge.lodge_name||'').trim(),
   number:String(lodge.lodge_number||'').trim(),
   district:String(lodge.district||'').trim(),
   day:String(lodge.meeting_day||'').trim(),
   time:String(lodge.meeting_time||'').trim(),
   notes:String(lodge.meeting_notes||'').trim(),
   address:[lodge.address_line1,lodge.address_line2,lodge.city,lodge.state].map(x=>String(x||'').trim()).filter(Boolean).join(', ')
  }));
  return response({lodges,divisions:divisions||[]},200,origin);
 }catch(error){
  console.error('Public stated meetings directory:',error instanceof Error?error.message:'Unknown error');
  return response({error:'Stated meeting schedules are temporarily unavailable'},503,origin);
 }
});
