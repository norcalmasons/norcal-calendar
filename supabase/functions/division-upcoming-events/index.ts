// Development-only fail-closed project guard. Remove or parameterize for reviewed production release.
if (Deno.env.get('SUPABASE_URL') !== 'https://ltowvwvryodzrxtpattd.supabase.co') throw new Error('Wrong project: NorCal Dev only');
// Public, read-only preview of events already published to the Division IV Google Calendar.
// Never return submission records, contact information, private notes, meeting links or credentials.
import { createClient } from 'npm:@supabase/supabase-js@2.57.0';

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const allowedOrigins = new Set(['https://dev.norcalmasons.org','http://localhost:5173','http://127.0.0.1:5173']);
const response = (data: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
      'Vary': 'Origin',
      ...(allowedOrigins.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {})
    }
  });

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const cors = {
    'Access-Control-Allow-Origin': allowedOrigins.has(origin) ? origin : 'null',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
    'Vary': 'Origin'
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'GET') return response({ error: 'GET required' }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return response({ error: 'Origin not permitted' }, 403, origin);

  try {
    // Optional month-scoped calendar browsing. Default response remains future-only
    // for the existing public homepage and event detail consumers.
    const params = new URL(req.url).searchParams;
    const month = params.get('month'), week = params.get('week');
    const dayKey = (value: string) => {const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
    let weekEnd = '';
    if (week) {
      const date = new Date(week+'T12:00:00Z');
      if (month || !/^20[2-4][0-9]-\d{2}-\d{2}$/.test(week) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==week || date.getUTCDay()!==0)
        return response({error:'Use a Sunday date in YYYY-MM-DD format'},400,origin);
      date.setUTCDate(date.getUTCDate()+7);weekEnd=date.toISOString().slice(0,10);
    }
    const {data:divisions,error:divisionError}=await db.from('divisions').select('id,name,display_order').eq('onboarded',true).order('display_order');
    if(divisionError)throw divisionError;
    const ids=(divisions||[]).map(d=>d.id);
    if(!ids.length)return response({events:[],divisions:[]},200,origin);
    if (month && !/^(20[2-3][0-9])-(0[1-9]|1[0-2])$/.test(month)) {
      return response({ error: 'Use a valid YYYY-MM month' }, 400, origin);
    }
    const year = month ? Number(month.slice(0,4)) : 0;
    const monthIndex = month ? Number(month.slice(5,7))-1 : 0;
    // One-day UTC margins ensure Pacific local midnight events aren't omitted.
    const from = month ? new Date(Date.UTC(year,monthIndex,1)-86400000).toISOString() : '';
    const until = month ? new Date(Date.UTC(year,monthIndex+1,1)+86400000).toISOString() : '';
    const buildQuery=()=>db.from('events')
      .select('id,division_id,title,event_type,hosted_by,district,starts_at,ends_at,timezone,event_mode,location_name,location_address,location_address1,location_address2,location_city,location_state,location_tbd,public_description,attire,invited_audience,cost_details,registration_url,payment_url,flyer_url')
      .eq('status', 'active').in('division_id',ids)
      // NorCal Dev uses previously synchronized historical data; no live calendar IDs are copied.
      .not('calendar_last_synced_at', 'is', null);
    let query = buildQuery();
    query = week
      ? query.gte('starts_at',week+'T00:00:00Z').lt('starts_at',new Date(Date.parse(weekEnd+'T00:00:00Z')+86400000).toISOString())
      : month ? query.lt('starts_at', until).gt('ends_at', from)
      : query.gt('ends_at', new Date().toISOString());
    // Weekly view must never silently truncate a busy week.
    const data:any[]=[];
    const pageSize=250;
    query=query.order('starts_at',{ascending:true}).order('id',{ascending:true});
    for(let offset=0;;offset+=pageSize){
      const {data:page,error}=await query.range(offset,offset+pageSize-1);
      if(error)throw error;
      data.push(...(page||[]));
      if((page||[]).length<pageSize||!week)break;
      if(offset>=9750)throw Error('Weekly event limit exceeded');
    }
    const isSelectedMonth = (event: any) => {
      if(week){const local=dayKey(event.starts_at);return local>=week&&local<weekEnd;}
      if (!month) return true;
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit'
      }).formatToParts(new Date(event.starts_at));
      return parts.find(x => x.type === 'year')?.value + '-' +
        parts.find(x => x.type === 'month')?.value === month;
    };
    const events = (data || [])
      .filter(isSelectedMonth)
      // Do not feature obvious test entries; those must still be cancelled separately.
      .filter((event: any) => !/^(?:testing|test event|this is a test event)$/i.test(String(event.title || '').trim()))
       .slice(0, week ? data.length : month ? 250 : 120)
      .map((event: any) => ({
        id: event.id,
        division_id:event.division_id,
        title: String(event.title || '').slice(0, 180),
        event_type: String(event.event_type || 'Event').slice(0, 120),
        district: String(event.district || '').slice(0, 30),
        public_description: String(event.public_description || '').slice(0, 2500),
        location_address:String(event.location_address||[event.location_address1,event.location_address2,event.location_city,event.location_state].filter(Boolean).join(', ')).slice(0,450),
        address_display:String([event.location_address1,event.location_address2,event.location_city,event.location_state].filter(Boolean).join(', ')||event.location_address||'').slice(0,450),
        location_city:String(event.location_city||'').slice(0,120),
        cost_details:String(event.cost_details||'').slice(0,200),
        registration_url:String(event.registration_url||'').slice(0,1000),payment_url:String(event.payment_url||'').slice(0,1000),flyer_url:String(event.flyer_url||'').slice(0,1000),
        attire: String(event.attire || '').slice(0, 100),
        invited_audience: String(event.invited_audience || '').slice(0, 300),
        starts_at: event.starts_at,
        ends_at: event.ends_at,
        timezone: event.timezone || 'America/Los_Angeles',
        event_mode: event.event_mode === 'online' ? 'online' : event.event_mode === 'hybrid' ? 'hybrid' : 'in_person',
        location_name: String(event.location_name || '').slice(0, 150),
        location_tbd: Boolean(event.location_tbd),
        hosted_by: String(event.hosted_by || '').slice(0, 150)
      }));
    return response({ events, divisions:divisions||[] }, 200, origin);
  } catch (error) {
    console.error('Public upcoming events lookup failed', error);
    return response({ error: 'Unable to load upcoming events' }, 500, origin);
  }
});
