/* Dependency-free auth: the login button must not depend on a third-party CDN. */
const ROOT='https://ltowvwvryodzrxtpattd.supabase.co';
const KEY='sb_publishable_XhQsebuVxOUWkEqQpfWgsg_1tIZPmQL';
const AUTH_STORAGE='norcal-dev-calendar-session-v1';
const authEvents=new Set();
let currentSession=null;
try{currentSession=JSON.parse(localStorage.getItem(AUTH_STORAGE)||'null')}catch{currentSession=null}
function setSession(v){
 currentSession=v;
 try{if(v)localStorage.setItem(AUTH_STORAGE,JSON.stringify(v));else localStorage.removeItem(AUTH_STORAGE)}catch{}
 for(const cb of authEvents){try{cb(v?'SIGNED_IN':'SIGNED_OUT',v)}catch(e){console.warn(e)}}
}
async function authFetch(path,options={}){
 const headers={'apikey':KEY,'content-type':'application/json',...(options.headers||{})};
 const resp=await fetch(ROOT+'/auth/v1/'+path,{...options,headers});
 let result={};try{result=await resp.json()}catch{}
 if(!resp.ok)throw Error(result.msg||result.error_description||result.message||result.error||'Authentication request failed');
 return result;
}
async function refreshSession(){
 if(!currentSession?.refresh_token)return null;
 try{
  const result=await authFetch('token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:currentSession.refresh_token})});
  const next={access_token:result.access_token,refresh_token:result.refresh_token||currentSession.refresh_token,expires_at:Math.floor(Date.now()/1000)+(Number(result.expires_in)||3600),user:result.user||currentSession.user};
  setSession(next);return next;
 }catch(error){console.warn('Sign-in expired',error);setSession(null);return null}
}
async function getSession(){
 if(!currentSession?.access_token)return {data:{session:null}};
 if(currentSession.expires_at && currentSession.expires_at<(Date.now()/1000+90))await refreshSession();
 return {data:{session:currentSession?.access_token?currentSession:null}};
}
async function acceptRedirect(){
 const hash=new URLSearchParams(location.hash.replace(/^#/,''));
 if(!hash.get('access_token'))return;
 const token=hash.get('access_token');
 const newSession={
  access_token:token,
  refresh_token:hash.get('refresh_token')||'',
  expires_at:Number(hash.get('expires_at'))||Math.floor(Date.now()/1000)+Number(hash.get('expires_in')||3600),
  user:null
 };
 try{
  newSession.user=await authFetch('user',{method:'GET',headers:{authorization:'Bearer '+token}});
  setSession(newSession);
  history.replaceState(null,'',location.pathname+location.search);
 }catch(e){console.error('Magic link invalid',e);setSession(null);return}
}
const db={auth:{
 getSession,
 async signInWithOtp({email,options}){
  try{
   const redirect=(options?.emailRedirectTo||location.origin+location.pathname);
   await authFetch('otp?redirect_to='+encodeURIComponent(redirect),{method:'POST',body:JSON.stringify({email,create_user:true})});
   return {error:null};
  }catch(error){return {error}}
 },
 async verifyOtp({email,token}){
  try{
   const result=await authFetch('verify',{method:'POST',body:JSON.stringify({email,token,type:'email'})});
   if(!result.access_token||!result.refresh_token)throw Error('Verification did not return a complete sign-in session.');
   const session={access_token:result.access_token,refresh_token:result.refresh_token,
    expires_at:Math.floor(Date.now()/1000)+(Number(result.expires_in)||3600),user:result.user||null};
   setSession(session);
   return {data:{session,user:session.user},error:null};
  }catch(error){return {data:{session:null,user:null},error}}
 },
 async signOut(){
  const {data:{session}}=await getSession();
  if(session){try{await authFetch('logout',{method:'POST',headers:{authorization:'Bearer '+session.access_token}})}catch{}}
  setSession(null);
  return {error:null};
 },
 onAuthStateChange(cb){authEvents.add(cb);return {data:{subscription:{unsubscribe(){authEvents.delete(cb)}}}}}
}};
const $=id=>document.getElementById(id);
const all=(q,p=document)=>[...p.querySelectorAll(q)];
const fmt=s=>s?new Date(s).toLocaleString('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'}):'—';
const local=s=>s?new Date(s).toLocaleString('sv-SE',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(' ','T'):'';
const safe=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
// Human-facing wording only. API and database statuses remain unchanged.
const nice=s=>{
 const label={pending:'Awaiting Publication',approved:'Verified for Publication',
  needs_correction:'Returned for Correction',rejected:'Not Published',
  new:'Submit an Event',change:'Update an Event',cancel:'Cancel an Event',
  submitted:'Submitted',invited_audience:'Attendees'};
 return label[String(s??'')]||String(s??'').replaceAll('_',' ').replace(/\b\w/g,x=>x.toUpperCase());
};
function canonicalHost(value){
 const str=String(value||'').replace(/\s+/g,' ').trim();
 const match=str.match(/^(.+?)\s*,?\s*(?:Lodge\s*,?\s*)?(?:(?:No\.?)\s*|#\s*)?(\d+)$/i);
 if(!match||/\b(?:chapter|association|district)\b/i.test(match[1]))return str;
 return match[1].replace(/[,\s]+$/,'').replace(/\s+Lodge$/i,'').trim()+' Lodge No. '+match[2];
}
const state={view:'public',mode:null,staff:null,user:null,config:null,event:null,original:null,page:0,historyPage:0,total:0,loginPurpose:'inspector',pendingOtp:null};
let toastTimer,turnstileToken='';
const deskScopedActions=new Set(['requests','detail','dashboard','calendar-sync-overview','events','event-detail','audit','inspector-edit','inspector-publish-edit','calendar-retry','event-undo','inspector-cancel-event','review']);
const deskScopedTabs=new Set(['dashboard','requests','events','history','resources','lodges','staff','regional-settings','corrections']);
const deskEventTabs=new Set(['dashboard','requests','events','history','resources']);
let deskDivisions=[],deskDivision=null,deskScopeReady=false,deskScopeVersion=0,deskIdentity='',deskScopePromise=null,deskTab='dashboard',deskSwitchBusy=false;
const deskSystemAdmin=()=>state.staff?.regional_role==='system_admin';
const deskDivisionRecord=id=>deskDivisions.find(d=>d.id===Number(id));
function deskDivisionName(id){return deskDivisionRecord(id)?.name||divisionName(id)||(id?'Division '+id:'');}
function deskScopeLabel(){return deskDivision===null?'All authorized divisions':deskDivisionName(deskDivision);}
function deskPreference(){return 'norcal-desk-division-v2:'+deskIdentity;}
const deskFilterIds=['filter-status','filter-type','filter-event-from','filter-event-to','filter-from','filter-to','request-date-range','event-status','event-range','event-sort','log-action','lodge-sort','staff-sort'];
function deskSaveWorkspace(){if(!deskIdentity)return;try{localStorage.setItem('norcal-desk-workspace-v1:'+deskIdentity,JSON.stringify({tab:deskTab,filters:Object.fromEntries(deskFilterIds.map(id=>[id,$(id)?.value||'']))}));}catch{}}
function deskRestoreWorkspace(){if(!deskIdentity)return 'dashboard';try{const saved=JSON.parse(localStorage.getItem('norcal-desk-workspace-v1:'+deskIdentity)||'{}');for(const id of deskFilterIds){const input=$(id),value=saved.filters?.[id];if(!input||typeof value!=='string')continue;if((input.type==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(value))||(input.tagName==='SELECT'&&Array.from(input.options).some(o=>o.value===value)))input.value=value;}const tab=document.querySelector('.tab[data-tab="'+String(saved.tab||'').replace(/[^a-z-]/g,'')+'"]');if(tab&&!tab.classList.contains('hidden')&&!tab.closest('.desk-nav-menu.hidden'))return tab.dataset.tab;}catch{}return 'dashboard';}
function deskOpenWorkspace(){return activateInspectorTab(deskRestoreWorkspace());}
for(const id of deskFilterIds)$(id)?.addEventListener('change',deskSaveWorkspace);
function deskDefaultDivision(){return deskDivisions.find(d=>d.id===state.staff?.division_id&&d.event_access)?.id??deskDivisions.find(d=>d.event_access)?.id??deskDivisions.find(d=>d.lodge_edit)?.id??deskDivisions[0]?.id??null;}
function deskResetScope(){
 deskDivisions=[];deskDivision=null;deskScopeReady=false;deskScopePromise=null;deskScopeVersion++;
 window.deskSelectedDivision=null;window.deskScopeGeneration=deskScopeVersion;
 const picker=$('desk-division');if(picker){picker.replaceChildren(new Option('Loading divisions…',''));picker.disabled=true;}
 $('desk-division-buttons')?.replaceChildren();
}
async function ensureDeskScope(){
 if(deskScopeReady)return;
 if(deskScopePromise)return deskScopePromise;
 const version=deskScopeVersion;
 const promise=(async()=>{
  const result=await api('desk-scope');
  if(version!==deskScopeVersion)throw Error('Staff session changed. Reopen the Inspector Desk.');
  deskDivisions=result.divisions||[];
  if(!deskDivisions.length)throw Error('No divisions are available.');
  const picker=$('desk-division');picker.replaceChildren();
  if(deskSystemAdmin())picker.add(new Option('All divisions',''));
  for(const d of deskDivisions)picker.add(new Option(d.name,String(d.id)));
  let saved='';try{saved=localStorage.getItem(deskPreference())||''}catch{}
  deskDivision=saved==='all'&&deskSystemAdmin()?null:deskDivisions.some(d=>String(d.id)===saved)?Number(saved):deskDefaultDivision();
  deskScopeReady=true;refreshDeskScopeUI();
 })();
 deskScopePromise=promise;
 try{await promise;}finally{if(deskScopePromise===promise)deskScopePromise=null;}
}
function refreshDeskScopeUI(){
 const picker=$('desk-division'),root=$('desk-division-buttons'),d=deskDivisionRecord(deskDivision);
 const applicable=deskScopedTabs.has(deskTab);
 picker.value=deskDivision===null?'':String(deskDivision);picker.disabled=!deskScopeReady||!applicable;
 root.replaceChildren();
 const options=[...(deskSystemAdmin()&&deskTab==='dashboard'?[{id:null,name:'All Divisions',event_access:true,lodge_edit:true}]:[]),...deskDivisions];
 for(const row of options){
  const b=document.createElement('button');b.type='button';b.className='desk-division-filter';
  b.setAttribute('aria-pressed',String(row.id===deskDivision));b.disabled=!applicable||deskSwitchBusy;
  const title=document.createElement('strong');title.textContent=row.name;
  const mode=document.createElement('small');mode.textContent=row.id===null?'Summary':row.lodge_edit?(row.onboarded===false?'Admin · setup pending':'Admin access'):row.event_access?'Event access':'View only';
  b.append(title,mode);b.onclick=()=>{picker.value=row.id===null?'':String(row.id);picker.dispatchEvent(new Event('change'));};root.append(b);
 }
 $('desk-division-caption').textContent=!applicable?'This section has its own scope.':deskScopeLabel()+(d?(d.lodge_edit?' · Administrative access':d.event_access?' · Event verification; directory view only':' · Directory view only'):' · Dashboard summary');
 window.deskSelectedDivision=deskDivision;
 window.deskScopeGeneration=deskScopeVersion;
}
$('desk-division').onchange=async e=>{
 const next=e.target.value===''?null:Number(e.target.value);
 if(deskSwitchBusy||!deskScopeReady||next===deskDivision||(next===null?(!deskSystemAdmin()||deskTab!=='dashboard'):!deskDivisions.some(d=>d.id===next)))return;
 const hasEditor=!!document.querySelector('#inspector-editor-host form, #event-editor-host form, #resources-editor:not(.hidden), #lodge-edit-form:not(.hidden)')||!$('staff-editor').classList.contains('hidden')||window.regionalSettingsDirty?.();
 if(window.regionalResourceBusy?.()||window.lodgeEditBusy?.()||window.regionalSettingsBusy?.()||document.querySelector('#staff-form button[type=submit]:disabled')){e.target.value=deskDivision===null?'':String(deskDivision);toast('Finish the current operation before switching divisions.',true);return;}
 deskSwitchBusy=true;refreshDeskScopeUI();
 try{
  if(hasEditor&&!await divisionQuestion('Discard open edits and switch divisions?',{title:'Switch division',confirmLabel:'Discard and switch'}))return;
  deskDivision=next;deskScopeVersion++;try{localStorage.setItem(deskPreference(),next===null?'all':String(next))}catch{}
  for(const id of ['request-detail','event-detail','resources-version-history']){const n=$(id);if(n){n.classList.add('hidden');n.replaceChildren();}}
  window.closeRegionalResourceEditor?.();window.closeLodgeEditor?.();clearStaffForm();$('staff-editor').classList.add('hidden');
  refreshDeskScopeUI();await activateInspectorTab(deskTab);
 }finally{deskSwitchBusy=false;refreshDeskScopeUI();}
};
$('desk-view-lodges').onclick=()=>activateInspectorTab('lodges');
$('desk-view-inspectors').onclick=()=>activateInspectorTab('staff');
function toast(t,error=false){const x=$('toast');x.textContent=t;x.className='toast'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>x.classList.add('hidden'),6500)}
function notify(t,error=false){const x=$('notice');x.textContent=t;x.className='notice'+(error?' error':'');}
/** Persistent edit feedback appears immediately below its action controls. */
function actionFeedback(anchor,text='',kind='success'){
 if(!anchor)return;
 let node=anchor.nextElementSibling;
 if(!node?.classList.contains('edit-action-feedback')){
  node=document.createElement('p');node.setAttribute('role','status');node.setAttribute('aria-live','polite');
  anchor.insertAdjacentElement('afterend',node);
 }
 node.textContent=text;
 node.className='edit-action-feedback'+(kind==='error'?' error':kind==='pending'?' pending':'')+(!text?' hidden':'')+(anchor.parentElement?.classList.contains('form-grid')?' wide':'');
 if(text)node.scrollIntoView({behavior:'smooth',block:'nearest'});
 return node;
}
function formFeedback(form,text='',kind='success'){
 const actions=[...(form?.querySelectorAll('.form-actions')||[])].at(-1);
 return actionFeedback(actions||form?.lastElementChild,text,kind);
}
function busy(b,v){b.disabled=v;if(!b.dataset.label)b.dataset.label=b.textContent;b.textContent=v?'Working…':b.dataset.label}
async function api(action,payload=null,filters={}){
 if(deskScopedActions.has(action)){
  await ensureDeskScope();
  if(deskDivision!==null&&!deskDivisionRecord(deskDivision)?.event_access)throw Error('This division is view only.');
  filters={...filters,division_id:deskDivision};
 }
 const url=new URL(ROOT+'/functions/v1/division-calendar');
 url.searchParams.set('action',action);
 for(const [k,v] of Object.entries(filters))if(v!==''&&v!=null)url.searchParams.set(k,v);
 const {data:{session}}=await db.auth.getSession();
 const headers={'apikey':KEY,...(session?{'Authorization':'Bearer '+session.access_token}:{})};
 if(payload!==null)headers['Content-Type']='application/json';
 const res=await fetch(url,{method:payload===null?'GET':'POST',headers,...(payload!==null?{body:JSON.stringify(payload)}:{})});
 let answer;try{answer=await res.json()}catch{throw Error('The server returned an unexpected response.')}
 if(!res.ok||answer.error)throw Error(answer.error||'The operation failed');
 return answer;
}
function show(view){
 state.view=view;
 document.body.classList.toggle('inspector-desk-mode',view==='admin');
 for(const k of ['public','signin','admin'])$(k+'-view').classList.toggle('hidden',k!==view);
 for(const k of ['public','signin','admin'])$('nav-'+k).classList.toggle('active',k===view);
 $('notice').classList.add('hidden');window.scrollTo({top:0});
 if(view==='admin'&&!$('admin-view').classList.contains('mfa-locked'))deskOpenWorkspace();
}

// Branded, accessible confirmation dialogs (rather than browser-name alerts).
function divisionQuestion(message,options={}){
 return new Promise(resolve=>{
  const dlg=$('division-confirm-dialog');
  if(!dlg||typeof dlg.showModal!=='function'){toast('Confirmation dialog could not open. Please refresh the page.',true);resolve(options.input?null:false);return}
  if(dlg.open){toast('Finish the current confirmation first.',true);resolve(options.input?null:false);return}
  const title=$('division-dialog-title'),text=$('division-dialog-message'),
        inputLabel=$('division-dialog-input-label'),input=$('division-dialog-input'),
        err=$('division-dialog-error'),no=$('division-dialog-no'),yes=$('division-dialog-yes');
  title.textContent=options.title||'Please confirm';
  text.textContent=message;
  inputLabel.classList.toggle('hidden',!options.input);
  input.value='';
  err.textContent='';err.classList.add('hidden');
  no.textContent=options.cancelLabel||'Go back';
  yes.textContent=options.confirmLabel||'Confirm';
  yes.className=options.danger?'danger':'primary';
  let answer=options.input?null:false;
  function cleanup(){
   dlg.removeEventListener('close',onClose);
   no.removeEventListener('click',onNo);
   yes.removeEventListener('click',onYes);
   dlg.removeEventListener('cancel',onCancel);
   resolve(answer);
  }
  function onClose(){cleanup()}
  function onNo(){answer=options.input?null:false;dlg.close()}
  function onCancel(){answer=options.input?null:false}
  function onYes(){
   if(options.input){
    const value=input.value.trim();
    if(!value){err.textContent='Please provide a reason before continuing.';err.classList.remove('hidden');input.focus();return}
    answer=value;
   }else answer=true;
   dlg.close();
  }
  dlg.addEventListener('close',onClose,{once:true});
  dlg.addEventListener('cancel',onCancel);
  no.addEventListener('click',onNo);
  yes.addEventListener('click',onYes);
  dlg.showModal();
  if(options.input)input.focus();else no.focus();
 });
}
function mode(k){
 state.mode=k;state.event=null;state.original=null;
 all('.choice').forEach(b=>b.classList.toggle('selected',b.dataset.mode===k));
 $('new-panel').classList.toggle('hidden',k!=='new');
 $('existing-panel').classList.toggle('hidden',k==='new');
 $('existing-editor').classList.add('hidden');
 $('lookup-title').textContent=k==='status'?'Check Submission Status':k==='cancel'?'Cancel an Event':'Update an Event';$('lookup-button').textContent=k==='status'?'Verify & Check Status →':'Verify & Find Event →';$('submission-status-result').classList.add('hidden');
}
function values(form){const f=Object.fromEntries(new FormData(form));all('[type=checkbox]',form).forEach(x=>{if(x.name)f[x.name]=x.checked});return f}
function composedCalendarTitle(form){
 const name=String(form.elements.event_name?.value||'').trim();
 const host=String(form.elements.hosted_by?.value||'').trim();
 const eventType=String(form.elements.event_type?.value||'');
 const district=String(form.elements.district?.value||'');
 const override=String(form.elements.calendar_title_override?.value||'').trim();
 if(form.querySelector('.calendar-title-override-toggle')?.checked&&override)return override;
 // Standard School of Instruction titles do not depend on event name or venue.
 if(eventType==='District School of Instruction')
  return /^\d{3,4}$/.test(district)?'District '+district+' School of Instruction':'';
 if(eventType==='Division School of Instruction'){const name=divisionName(formDivision(form));return name?name+' School of Instruction':'';}
 if(!name)return form.elements.title?.dataset.originalTitle||'';
 if(!host)return '';
 const lodge=(state.config?.lodge_titles||[]).find(x=>{
  const number=String(x.number||'').trim(),lodgeName=String(x.name||'').trim();
  return [lodgeName+' Lodge No. '+number,lodgeName+' No. '+number,x.abbreviation,lodgeName]
   .some(v=>v&&String(v).toLowerCase()===host.toLowerCase());
 });
 const prefix=String(lodge?.abbreviation||host).trim();
 let item=name;
 for(const p of [prefix,host])if(item.toLowerCase().startsWith((p+': ').toLowerCase()))item=item.slice(p.length+2).trim();
 return prefix+': '+item;
}
function titleControls(form){
 const hidden=form.elements.title,preview=form.querySelector('.calendar-title-preview span');
 const toggle=form.querySelector('.calendar-title-override-toggle');
 const override=form.elements.calendar_title_override;
 if(!hidden)return ()=>{};
 hidden.dataset.originalTitle=hidden.value||'';
 const eventName=form.elements.event_name;
 const nameOriginallyRequired=!!eventName?.required;
 if(eventName)eventName.dataset.defaultPlaceholder=eventName.placeholder||'';
 function update(){
  const school=['District School of Instruction','Division School of Instruction'].includes(form.elements.event_type?.value);
  if(eventName){
   eventName.required=nameOriginallyRequired&&!school;
   eventName.placeholder=school?'Optional — school title is automatic':eventName.dataset.defaultPlaceholder;
   eventName.closest('label')?.querySelector('.req')?.classList.toggle('hidden',school);
  }
  if(toggle&&override){
   override.disabled=!toggle.checked;
   if(!toggle.checked)override.value='';
  }
  const title=composedCalendarTitle(form);
  hidden.value=title;
  if(preview)preview.textContent=title||(form.elements.event_type?.value==='District School of Instruction'
   ?'Choose a district to generate the calendar title.':'Enter an event name and hosting lodge.');
  if(preview&&title.length>180)preview.textContent+=' (Too long; maximum 180 characters)';
 }
 for(const name of ['event_name','hosted_by','event_type','district','calendar_title_override']){
  const node=form.elements[name];node?.addEventListener('input',update);node?.addEventListener('change',update);
 }
 toggle?.addEventListener('change',update);
 update();return update;
}
const locationNames=['location_name','location_address1','location_address2','location_city','location_state','location_zip'];
function locationControls(form){
 const toggle=form.elements.location_tbd;
 const inputs=locationNames.map(name=>form.elements[name]).filter(Boolean);
 const details=form.querySelector('.location-details');
 const eventMode=form.elements.event_mode;
 const eventType=form.elements.event_type;
 const virtualField=form.elements.virtual_meeting_url;
 const districtField=form.elements.district;
 function update(){
  const online=eventMode?.value==='online';
  const divisionWide=divisionWideType(eventType?.value);
  if(districtField){
   const label=districtField.closest('label');
   if(divisionWide){districtField.value='';districtField.disabled=true;districtField.required=false;}
   else{districtField.disabled=false;districtField.required=form.id!=='modify-form';}
   label?.classList.toggle('hidden',divisionWide);
   const mark=label?.querySelector('.req');
   if(mark)mark.classList.toggle('hidden',divisionWide);
  }
  if(virtualField){
   const label=virtualField.closest('label');
   const offersOnline=online||eventMode?.value==='hybrid';
   label?.classList.toggle('hidden',!offersOnline);
   virtualField.disabled=!offersOnline;
   virtualField.required=online&&form.id!=='modify-form';
   if(!offersOnline)virtualField.value='';
  }
  toggle.disabled=!!online;
  if(online)toggle.checked=false;
  for(const field of inputs){
   const needsAddress=!online&&!toggle.checked;
   field.disabled=!needsAddress;
   field.required=needsAddress&&form.id!=='modify-form'&&field.name!=='location_address2';
   if(!needsAddress)field.value='';
  }
  if(!online&&!toggle.checked&&form.id!=='modify-form'&&!form.elements.location_state.value)form.elements.location_state.value='CA';
  details.classList.toggle('tbd-selected',toggle.checked&&!online);
  details.classList.toggle('online-selected',online);
  const description=details.querySelector('[data-location-description]');
  if(description)description.textContent=online?'Online meeting link':toggle.checked?'Location to be determined':eventMode?.value==='hybrid'?'Venue, street address, city, state, ZIP code and online meeting link':'Venue, street address, city, state and ZIP code';
  if(online)details.open=true;
 }
 toggle.addEventListener('change',()=>{
  update();
  if(!toggle.checked)details.open=true;
 });
 eventMode?.addEventListener('change',update);
 eventType?.addEventListener('change',update);
 districtField?.addEventListener('change',update);
 // Reveal the relevant collapsed section before the browser focuses an invalid field.
 form.addEventListener('invalid',e=>{const section=e.target.closest('details.form-section');if(section&&form.contains(section))section.open=true;},true);
 update();
 return update;
}
const syncNewLocation=locationControls($('new-form'));
const syncNewTitle=titleControls($('new-form'));
const syncEditLocation=locationControls($('modify-form'));
const syncEditTitle=titleControls($('modify-form'));

/* Convenience features use the current form only. No submitter information is stored. */
const newForm=$('new-form');
let publicLodges=null,lodgeOffer=null;
const hostKey=v=>String(v||'').trim().toLowerCase();
async function offerLodgeAddress(){
 const host=hostKey(newForm.elements.hosted_by.value);lodgeOffer=null;$('lodge-location-offer').classList.add('hidden');if(!host)return;
 try{if(!publicLodges){const res=await fetch(ROOT+'/functions/v1/division-lodges?action=public');if(!res.ok)return;publicLodges=(await res.json()).lodges||[];}
 if(host!==hostKey(newForm.elements.hosted_by.value))return;
 const matches=publicLodges.filter(l=>[l.lodge_name,l.lodge_name+' Lodge No. '+l.lodge_number,l.lodge_name+' No. '+l.lodge_number].some(v=>hostKey(v)===host)&&districtRecord(l.district));
 if(matches.length!==1)return;lodgeOffer=matches[0];$('lodge-location-caption').textContent='Use saved address: '+[lodgeOffer.venue_name,lodgeOffer.address_line1,lodgeOffer.city].filter(Boolean).join(', ');$('lodge-location-offer').classList.remove('hidden');
 }catch{}
}
newForm.elements.hosted_by.addEventListener('change',offerLodgeAddress);
$('use-lodge-location').onclick=()=>{if(!lodgeOffer)return;const l=lodgeOffer;if(newForm.elements.event_mode.value==='online')return toast('Choose an in-person or hybrid event first.',true);newForm.elements.location_tbd.checked=false;syncNewLocation();for(const [field,key] of [['location_name','venue_name'],['location_address1','address_line1'],['location_address2','address_line2'],['location_city','city'],['location_state','state'],['location_zip','zip_code']])newForm.elements[field].value=l[key]|| (field==='location_name'?l.lodge_name+' Lodge':field==='location_state'?'CA':'');if(!divisionWideType(newForm.elements.event_type.value))newForm.elements.district.value=l.district;syncDivisionRouting(newForm);syncNewTitle();$('new-location-details').open=true;};
let suggestedEnd='';
newForm.elements.start_local.addEventListener('change',()=>{const start=newForm.elements.start_local.value,end=newForm.elements.end_local;if(!start||end.value&&end.value!==suggestedEnd)return;const time=new Date(start+'Z');if(!Number.isFinite(time.getTime()))return;time.setUTCHours(time.getUTCHours()+2);end.value=time.toISOString().slice(0,16);suggestedEnd=end.value;});
function syncPublicContact(){if(!$('use-submitter-poc').checked)return;for(const [p,c] of [['poc_name','contact_name'],['poc_email','contact_email'],['poc_phone','contact_phone']])newForm.elements[p].value=newForm.elements[c].value;}
$('use-submitter-poc').onchange=()=>{if($('use-submitter-poc').checked)syncPublicContact();else for(const p of ['poc_name','poc_email','poc_phone'])newForm.elements[p].value='';};
for(const k of ['contact_name','contact_email','contact_phone'])newForm.elements[k].addEventListener('input',syncPublicContact);
function previewEvent(event){const address=[event.location_name,event.location_address1,event.location_address2,event.location_city,event.location_state,event.location_zip].filter(Boolean).join(', ');const date=v=>v?new Date(v+'Z').toLocaleString('en-US',{timeZone:'UTC',dateStyle:'full',timeStyle:'short'})+' Pacific':'Not provided';return [event.title||event.event_name,'Start: '+date(event.start_local),'End: '+date(event.end_local),'Location: '+(event.event_mode==='online'?'Online event':event.location_tbd?'Location TBD':address),event.invited_audience?'Attendees: '+event.invited_audience:'',event.attire?'Attire: '+event.attire:'',event.cost_details?'Cost: '+event.cost_details:'',event.public_description||'',event.registration_url?'Registration: '+event.registration_url:'',event.payment_url?'Payment: '+event.payment_url:'',event.flyer_url?'Flyer: '+event.flyer_url:'',event.poc_name||event.poc_email||event.poc_phone?'Public contact: '+[event.poc_name,event.poc_position,event.poc_email,event.poc_phone].filter(Boolean).join(' · '):'','Private submitter details are not published. Inspector verification is required before publication.'].filter(Boolean).join('\n\n');}
function submissionReceipt(code,host,again){document.querySelectorAll('.submission-receipt').forEach(n=>n.remove());const receipt=document.createElement('div');receipt.className='notice submission-receipt';receipt.append(document.createTextNode('Submission received · '+code+' · Awaiting verification. '));const copy=document.createElement('button');copy.type='button';copy.className='secondary';copy.textContent='Copy Submission ID';copy.onclick=async()=>{try{await navigator.clipboard.writeText(code);copy.textContent='Copied'}catch{window.prompt('Copy Submission ID:',code)}};receipt.append(copy);if(again){const next=document.createElement('button');next.type='button';next.className='secondary';next.textContent='Submit Another Event';next.onclick=()=>{receipt.remove();newForm.elements.hosted_by.value=host||'';syncDivisionRouting(newForm,true);syncNewTitle();offerLodgeAddress();newForm.elements.event_name.focus();};receipt.append(next)}const parent=again?newForm:$('existing-panel');parent.append(receipt);receipt.scrollIntoView({block:'nearest',behavior:'smooth'});}

bindDivisionRouting($('new-form'),syncNewTitle);
bindDivisionRouting($('modify-form'),syncEditTitle);
async function identity(){
 const m=await api('me');state.user=m.email;state.staff=m.staff;
 const key=m.staff&&m.mfa?.verified?String(m.staff.id||m.email):'';
 if(key!==deskIdentity){deskIdentity=key;deskResetScope();}
 $('nav-admin').classList.toggle('hidden',!m.staff);
 $('nav-signout').classList.toggle('hidden',!m.email);
 $('nav-signin').classList.toggle('hidden',!!m.email);
 if(m.staff){
  $('welcome').textContent='Welcome, '+(m.staff.display_name||m.staff.email);
  $('staff-role').textContent=accessLevelLabel(m.staff.role);
  all('.admin-only').forEach(x=>x.classList.toggle('hidden',m.staff.role!=='admin'));
 }
 all('.system-admin-only').forEach(x=>x.classList.toggle('hidden',m.staff?.regional_role!=='system_admin'||m.mfa?.verified!==true));
 const blocked=!!(m.staff&&(!m.mfa||m.mfa.required&&!m.mfa.verified));
 const wasLocked=$('admin-view').classList.contains('mfa-locked');
 $('admin-view').classList.toggle('mfa-locked',blocked);
 window.divisionSecurityInit?.(m.staff,m.mfa);
 // Restore the first work tab only after the server confirms an AAL2 session.
 if(wasLocked&&!blocked&&state.view==='admin')void deskOpenWorkspace();
}
window.divisionRefreshIdentity=identity;
function divisionName(id){return (state.config?.divisions||[]).find(d=>d.id===Number(id))?.name||''}
function districtRecord(code){return (state.config?.district_directory||[]).find(d=>d.district_code===String(code??'').trim())}
function districtDivision(code){return districtRecord(code)?.division_id??null}
function divisionWideType(type){return ['Division School of Instruction','Division Event'].includes(type)}
function populateDistrictOptions(select,allDistricts){
 const unique=new Set(allDistricts.map(x=>String(x).trim()));
 const placeholder=select.options[0]?.cloneNode(true)||new Option('Choose district','');
 select.replaceChildren(placeholder);
 for(const division of state.config?.divisions||[]){
  const rows=(state.config?.district_directory||[]).filter(d=>d.division_id===division.id&&unique.has(d.district_code)).sort((a,b)=>a.district_code.localeCompare(b.district_code,undefined,{numeric:true}));
  if(!rows.length)continue;
  const group=document.createElement('optgroup');group.label=division.name;
  for(const d of rows)group.append(new Option('District No. '+d.district_code,d.district_code));
  select.append(group);
 }
}
function formDivision(form){
 const fixed=Number(form.dataset.eventDivision||0);if(fixed)return fixed;
 return divisionWideType(form.elements.event_type?.value)?Number(form.elements.division_id?.value||0)||null:districtDivision(form.elements.district?.value);
}
function syncDivisionRouting(form,autoLodge=false){
 const district=form.elements.district,choice=form.elements.division_id,display=form.elements.derived_division;
 if(!display)return;
 const wide=divisionWideType(form.elements.event_type?.value),fixed=Number(form.dataset.eventDivision||0);
 if(autoLodge&&!wide&&district&&!fixed){
  const host=String(form.elements.hosted_by?.value||'').trim().toLowerCase();
  const matches=(state.config?.lodge_titles||[]).filter(x=>[x.name,x.name+' Lodge No. '+x.number,x.name+' No. '+x.number,x.abbreviation].some(v=>v&&String(v).toLowerCase()===host));
  if(matches.length===1&&districtRecord(matches[0].district))district.value=matches[0].district;
 }
 if(choice){
  choice.closest('label').classList.toggle('hidden',!wide||!!fixed);
  choice.disabled=!wide||!!fixed;choice.required=wide&&!fixed;
  if(!choice.disabled&&!choice.value&&(state.config?.divisions||[]).length===1)choice.value=String(state.config.divisions[0].id);
 }
 display.closest('label').classList.toggle('hidden',wide&&!fixed&&!!choice);
 display.value=divisionName(formDivision(form))||(fixed?'Division '+fixed:'');
}
function bindDivisionRouting(form,updateTitle){
 for(const key of ['district','event_type','division_id'])form.elements[key]?.addEventListener('change',()=>{syncDivisionRouting(form);updateTitle()});
 form.elements.hosted_by?.addEventListener('change',()=>{syncDivisionRouting(form,true);updateTitle()});
 syncDivisionRouting(form);updateTitle();
}
function preserveExistingDistrict(select,value){
 const code=String(value??'').trim();
 if(!code||[...select.options].some(option=>option.value===code))return;
 const option=document.createElement('option');
 option.value=code;option.textContent='District No. '+code+' (existing event)';
 select.append(option);
}
async function init(){
 try{
  const conf=await api('config');state.config=conf;syncNewTitle();
  const hostNames=[...new Set((conf.hosts||[]).map(canonicalHost).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const hostList=$('host-choices');hostList.replaceChildren();
  for(const name of hostNames){const opt=document.createElement('option');opt.value=name;hostList.append(opt)}
  // Only suggest public event details or general examples; never reuse submitted private contact information.
  const suggestionLists={venue:'venue-choices',city:'city-choices',cost:'cost-choices',attire:'attire-choices',audience:'audience-choices',position:'poc-position-choices'};
  for(const [field,listId] of Object.entries(suggestionLists)){
   const list=$(listId);
   if(!list)continue;
   const existing=new Set([...list.options].map(opt=>opt.value.toLocaleLowerCase()));
   for(const raw of conf.suggestions?.[field]||[]){
    const value=String(raw||'').trim();if(!value||existing.has(value.toLocaleLowerCase()))continue;
    existing.add(value.toLocaleLowerCase());const option=document.createElement('option');option.value=value;list.append(option);
   }
  }
  for(const id of ['event-type','edit-event-type','filter-type']){
   const el=$(id);
   for(const type of conf.event_types||[]){const op=document.createElement('option');op.value=type;op.textContent=type;el.append(op)}
  }
  // Directory-driven routing: show districts belonging to onboarded divisions.
  for(const id of ['new-district','edit-district']){
   populateDistrictOptions($(id),conf.districts||[]);
  }
  const divisionChoice=$('new-form').elements.division_id;
  for(const d of conf.divisions||[])divisionChoice.add(new Option(d.name,String(d.id)));
  const preferred=window.norcalPublicScope?.get();if(preferred&&[...divisionChoice.options].some(o=>o.value===preferred))divisionChoice.value=preferred;
  syncDivisionRouting($('new-form'));syncNewTitle();
  $('banner').classList.toggle('hidden',conf.public_submissions_enabled);
  if(conf.turnstile_site_key){
   const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.async=true;
   s.onload=()=>window.turnstile.render('#turnstile-widget',{sitekey:conf.turnstile_site_key,callback:t=>turnstileToken=t,'expired-callback':()=>turnstileToken=''});
   document.head.append(s);
  }
  await identity();
  if(location.pathname.startsWith('/inspectors/')) show(state.staff?'admin':'signin');
  if(!state.user)restoreOtp();
  const qs=new URLSearchParams(location.search);
  const action=qs.get('action');
  if(action==='change'||action==='cancel'||action==='status'){mode(action);$('lookup-code').value=qs.get('id')||qs.get('code')||''}
  db.auth.onAuthStateChange(()=>setTimeout(()=>identity().catch(()=>{}),0));
 }catch(e){notify('Connection problem: '+e.message,true)}
}
all('.choice').forEach(b=>b.addEventListener('click',()=>mode(b.dataset.mode)));
const onInspectorRoute=location.pathname.startsWith('/inspectors/');
const OTP_CACHE='division-iv-otp-pending-v1';
function signInCopy(){
 const contact=state.loginPurpose==='event-contact';
 $('signin-heading').textContent=contact?'Verify Event Contact Email':'Inspector Sign In';
 $('signin-intro').textContent=contact?'Enter the original submission email address to receive an eight-digit verification code.':'Enter your approved email address to receive an eight-digit verification code.';
 $('signin-help').textContent=contact?'Check Junk/Spam if the email does not arrive. Event contacts do not need inspector accounts or authenticator apps.':'Check Junk/Spam if the email does not arrive. Inspectors and administrators also complete authenticator verification.';
}
function clearOtp(){
 state.pendingOtp=null;
 try{sessionStorage.removeItem(OTP_CACHE)}catch{}
 $('signin-form').classList.remove('hidden');$('signin-code-form').classList.add('hidden');
 $('signin-code').value='';signInCopy();
}
function showOtp(){
 if(!state.pendingOtp)return;
 $('signin-form').classList.add('hidden');$('signin-code-form').classList.remove('hidden');
 $('signin-code-sent').textContent='Enter the eight-digit code emailed to '+state.pendingOtp.email+'.';
 $('signin-code').focus();
}
function rememberOtp(email,purpose){
 state.pendingOtp={email,purpose,route:location.pathname,sentAt:Date.now()};
 try{sessionStorage.setItem(OTP_CACHE,JSON.stringify(state.pendingOtp))}catch{}
 showOtp();
}
function restoreOtp(){
 try{
  const p=JSON.parse(sessionStorage.getItem(OTP_CACHE)||'null');
  if(!p||p.route!==location.pathname||!['inspector','event-contact'].includes(p.purpose)||typeof p.email!=='string'
   ||Date.now()-p.sentAt>15*60*1000||Date.now()<p.sentAt)return;
  state.pendingOtp=p;state.loginPurpose=p.purpose;$('signin-email').value=p.email;
  signInCopy();showOtp();if(p.purpose==='event-contact')show('signin');
 }catch{}
}
$('nav-public').onclick=()=>{if(onInspectorRoute)location.assign('/events/');else show('public')};
$('nav-signin').onclick=()=>{state.loginPurpose='inspector';if(!onInspectorRoute)location.assign('/inspectors/');else{clearOtp();show('signin')}};
$('nav-admin').onclick=()=>{if(!onInspectorRoute)location.assign('/inspectors/');else show('admin')};
$('nav-signout').onclick=async()=>{clearOtp();await db.auth.signOut();show('public');await identity();toast('Signed out')};
$('signin-form').onsubmit=async e=>{
 e.preventDefault();const btn=e.submitter;busy(btn,true);
 try{
  const email=$('signin-email').value.trim().toLowerCase();
  const destination=location.origin+(state.loginPurpose==='event-contact'?'/events/':'/inspectors/');
  const {error}=await db.auth.signInWithOtp({email,options:{emailRedirectTo:destination}});
  if(error)throw error;
  rememberOtp(email,state.loginPurpose);
  notify('Verification email requested. Enter the eight-digit code below. Check Junk/Spam if needed.');
 }catch(ex){notify(ex.message,true)}finally{busy(btn,false)}
};
$('signin-code-form').onsubmit=async e=>{
 e.preventDefault();const btn=e.submitter;busy(btn,true);
 try{
  const p=state.pendingOtp;if(!p)throw Error('Request a new email code.');
  const token=$('signin-code').value.trim();if(!/^[0-9]{8}$/.test(token))throw Error('Enter all eight digits from your email.');
  const {error}=await db.auth.verifyOtp({email:p.email,token});if(error)throw error;
  const purpose=p.purpose;clearOtp();await identity();
  if(purpose==='event-contact'){
   show('public');
   notify('Email verified. Opening your calendar submission.');
   if($('lookup-code').value.trim()&&$('lookup-email').value.trim())$('lookup-button').click();
  }else if(state.staff)show('admin'); // Existing server-enforced MFA lock remains until AAL2.
  else{show('public');notify('Email verified, but this account has no inspector access. Contact an administrator.',true)}
 }catch(ex){notify(ex.message||'Verification failed. If the code expired, request another.',true)}
 finally{busy(btn,false)}
};
$('signin-resend-code').onclick=async e=>{
 const btn=e.currentTarget,p=state.pendingOtp;
 if(!p){notify('Request an email code first.',true);return}
 if(Date.now()-p.sentAt<60000){notify('Wait at least 60 seconds before resending.',true);return}
 busy(btn,true);
 try{
  const destination=location.origin+(p.purpose==='event-contact'?'/events/':'/inspectors/');
  const {error}=await db.auth.signInWithOtp({email:p.email,options:{emailRedirectTo:destination}});
  if(error)throw error;
  rememberOtp(p.email,p.purpose);notify('A new email code was requested. Use the newest email.');
 }catch(ex){notify(ex.message,true)}finally{busy(btn,false)}
};
$('signin-change-email').onclick=()=>{clearOtp();$('signin-email').focus()};
$('new-form').onsubmit=async e=>{
 e.preventDefault();const btn=e.submitter;busy(btn,true);
 try{
  syncPublicContact();const f=values(e.target),event={};
  for(const k of ['title','event_name','event_type','hosted_by','district','start_local','end_local','event_mode','virtual_meeting_url','location_name','location_address1','location_address2','location_city','location_state','location_zip','location_tbd','public_description','attire','invited_audience','registration_url','payment_url','flyer_url','poc_name','poc_position','poc_phone','poc_email','cost_details'])event[k]=f[k]??'';
  const division_id=divisionWideType(event.event_type)?Number(f.division_id):null;
  if(event.end_local<=event.start_local)throw Error('End time must be after start time.');
  if(!await divisionQuestion(previewEvent(event),{title:'Preview Calendar Listing',cancelLabel:'Back to Edit',confirmLabel:'Submit for Verification'}))return;
  const result=await api('submit',{kind:'new',division_id,name:f.contact_name,email:f.contact_email,phone:f.contact_phone,message:f.contact_message,website:f.website||'',turnstile_token:turnstileToken,event});
  notify('Calendar submission received.\nSubmission ID: '+result.request_code+'\nSave this number. Your listing is awaiting inspector verification and publication. Lodges schedule their own events.');
  submissionReceipt(result.request_code,event.hosted_by,true);
  e.target.reset();suggestedEnd='';$('lodge-location-offer').classList.add('hidden');syncNewLocation();syncDivisionRouting(e.target);syncNewTitle();turnstileToken='';if(window.turnstile)window.turnstile.reset();
 }catch(ex){notify(ex.message,true)}finally{busy(btn,false)}
};
$('lookup-button').onclick=async e=>{
 const btn=e.currentTarget;busy(btn,true);
 try{
  const code=$('lookup-code').value.trim().toUpperCase(),email=$('lookup-email').value.trim().toLowerCase();
  if(!code||!email)throw Error('Enter the original Submission ID and contact email.');
  const {data:{session}}=await db.auth.getSession();
  if(!session||session.user.email?.toLowerCase()!==email){
    state.loginPurpose='event-contact';
    clearOtp();
    $('signin-email').value=email;show('signin');
    notify('Verify the original contact email first. Enter the emailed eight-digit code to continue.');
    return;
  }
  if(state.mode==='status'){const result=await api('submission-status',null,{code});const box=$('submission-status-result');box.replaceChildren();const labels={pending:'Awaiting Verification',approved:'Verified for Publication',needs_correction:'Returned for Correction',rejected:'Not Published'};const headline=document.createElement('strong');headline.textContent=labels[result.status]||'Status unavailable';box.append(headline,document.createElement('br'),document.createTextNode(result.title+' · '+code));if(result.message){const message=document.createElement('p');message.textContent=result.message;box.append(message)}if(result.published){const a=document.createElement('a');a.href='/calendar/?event='+encodeURIComponent(result.event_id)+'&division='+encodeURIComponent(result.division_id)+'&month='+encodeURIComponent(result.month);a.textContent='View Published Event ↗';box.append(document.createElement('br'),a)}box.classList.remove('hidden');return;}
  const result=await api('locate',null,{code});
  state.event=result.event;state.original={};
  const form=$('modify-form');form.dataset.eventDivision=String(result.event.division_id||'');
  for(const k of ['title','event_name','event_type','hosted_by','district','event_mode','virtual_meeting_url','location_name','location_address1','location_address2','location_city','location_state','location_zip','public_description','location_tbd','poc_name','poc_position','poc_phone','poc_email','cost_details','attire','invited_audience','registration_url','payment_url','flyer_url']){
    const v=k==='location_address1'?(result.event.location_address1||result.event.location_address||''):(result.event[k]??'');
    state.original[k]=v;
    if(form.elements[k]){
      if(k==='location_tbd')form.elements[k].checked=!!v;
      else{
       if(k==='district')preserveExistingDistrict(form.elements[k],v);
       form.elements[k].value=v;
      }
    }
   }
   syncEditLocation();syncDivisionRouting(form);
   form.elements.title.dataset.originalTitle=result.event.title||'';
   syncEditTitle();
   $('edit-location-details').open=false;
   for(const k of ['start_local','end_local']){
   const v=local(result.event[k==='start_local'?'starts_at':'ends_at']);state.original[k]=v;form.elements[k].value=v;
  }
  $('event-being-edited').textContent=result.event.title;
  $('event-summary').textContent=result.event.event_code+' · '+fmt(result.event.starts_at)+' · '+(result.event.location_name||'Location TBD');
  $('edit-fields').classList.toggle('hidden',state.mode==='cancel');
  $('cancel-label').classList.toggle('hidden',state.mode!=='cancel');
  $('modify-submit').textContent=state.mode==='cancel'?'Submit Cancellation →':'Submit Event Update →';
  $('existing-editor').classList.remove('hidden');toast('Event found');
 }catch(ex){notify(ex.message,true)}finally{busy(btn,false)}
};
$('modify-form').onsubmit=async e=>{
 e.preventDefault();const btn=e.submitter;busy(btn,true);
 try{
  if(!state.event)throw Error('Find your event first');
  const f=values(e.target),changes={};
  if(state.mode==='change'){
   for(const k of Object.keys(state.original)){
    if(String(f[k]??'')!==String(state.original[k]??''))changes[k]=f[k];
   }
   if(!Object.keys(changes).length)throw Error('Nothing changed. Edit at least one field.');
   if(!await divisionQuestion(previewEvent({...state.original,...changes}),{title:'Preview Updated Calendar Listing',cancelLabel:'Back to Edit',confirmLabel:'Submit Update'}))return;
  }
  const {data:{session}}=await db.auth.getSession();
  if(!session)throw Error('Sign in with the original contact email');
  const result=await api('submit',{kind:state.mode,name:session.user.user_metadata.full_name||session.user.email,email:session.user.email,request_code:state.event.event_code,changes,reason:$('cancel-reason').value,message:$('modify-message').value});
  notify('Your '+(state.mode==='cancel'?'cancellation':'update')+' submission was received.\nSubmission ID: '+result.request_code+'\nThe existing calendar listing remains unchanged until an inspector verifies and publishes the update.');
  $('existing-editor').classList.add('hidden');submissionReceipt(result.request_code,'',false);
 }catch(ex){notify(ex.message,true)}finally{busy(btn,false)}
};
let page=0,historyPage=0;
async function loadRequests(p=0){
 const scopeVersion=deskScopeVersion;page=Math.max(0,p);const out=$('request-list');out.textContent='Loading calendar submissions…';
 try{
  const filters={page,search:$('filter-search').value,status:$('filter-status').value,from:$('filter-from').value,to:$('filter-to').value,type:$('filter-type').value,lodge:$('filter-lodge').value,event_from:$('filter-event-from').value,event_to:$('filter-event-to').value};
  const data=await api('requests',null,filters);
  if(scopeVersion!==deskScopeVersion)return;
  $('count').textContent=data.total+' submission'+(data.total===1?'':'s');
  $('page-label').textContent='Page '+(page+1);
  $('prev-page').disabled=page===0;$('next-page').disabled=(page+1)*50>=data.total;
  out.replaceChildren();
  if($('filter-status').value==='pending'&&!filters.search&&!filters.from&&!filters.to&&!filters.type&&!filters.lodge&&!filters.event_from&&!filters.event_to)setDeskCount('desk-pending-count',data.total);
  if(!data.items.length){out.textContent=$('filter-status').value==='pending'?'No submissions awaiting verification match these filters.':'No submissions match your filters.';return}
  for(const item of data.items){
   const b=document.createElement('button');b.className='request-row';
   b.innerHTML='<span><strong>'+safe(item.event_title||nice(item.request_type))+'</strong><small>'+safe(deskDivisionName(item.division_id))+' · '+safe(item.request_code)+' · '+safe(nice(item.request_type))+'</small></span><small class="date">'+safe(fmt(item.submitted_at))+'</small><span class="chip '+safe(item.status)+'">'+safe(nice(item.status))+'</span>';
   b.onclick=()=>detail(item.id);out.append(b);
  }
 }catch(e){out.textContent='Unable to load submissions.';toast(e.message,true)}
}
$('refresh-requests').onclick=()=>loadRequests(0);
$('request-date-range').onchange=()=>{const k=$('request-date-range').value;const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));const date=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T12:00:00Z');const today=date.toISOString().slice(0,10);$('filter-event-from').value=k&&k!=='past'?today:'';if(k==='30'||k==='90')date.setUTCDate(date.getUTCDate()+Number(k));else if(k==='past')date.setUTCDate(date.getUTCDate()-1);$('filter-event-to').value=['30','90','past'].includes(k)?date.toISOString().slice(0,10):'';loadRequests(0);};
$('prev-page').onclick=()=>loadRequests(page-1);
$('next-page').onclick=()=>loadRequests(page+1);

/* Inspector review and published-event management. The original submission is never overwritten. */
const editorFields=['title','event_name','calendar_title_override','event_type','hosted_by','district','start_local','end_local','event_mode','virtual_meeting_url','public_description',
 'location_name','location_address1','location_address2','location_city','location_state','location_zip','location_tbd',
 'attire','invited_audience','registration_url','payment_url','flyer_url','poc_name','poc_position','poc_phone','poc_email','cost_details'];
function eventFormValues(e={}){
 const output={division_id:e.division_id};
 for(const key of editorFields)output[key]=e[key]??'';
 if(e.starts_at)output.start_local=local(e.starts_at);
 if(e.ends_at)output.end_local=local(e.ends_at);
 if(!output.location_address1&&e.location_address)output.location_address1=e.location_address;
 if(!output.location_state&& !e.id)output.location_state='CA';
 return output;
}
function inspectorEditor(host, initial, save, buttonLabel='Save Inspector Revision'){
 const f=document.createElement('form');
 f.dataset.eventDivision=String(initial.division_id||'');
 f.id='inspector-form';f.className='inspector-edit-form';
 f.addEventListener('invalid',e=>{
  const d=e.target.closest('details');if(d)d.open=true;
  if(f.querySelector(':invalid')===e.target)
   formFeedback(f,'Not saved: '+(e.target.closest('label')?.textContent.trim()||e.target.name)+': '+e.target.validationMessage,'error');
 },true);
 const source=$('new-form');
 for(const child of [...source.children]){
  if(child.classList.contains('form-title')&&child.textContent.includes('Your contact'))break;
  if(child.classList.contains('form-title')||child.classList.contains('form-grid')||child.matches('details')||child.matches('.location-tbd-control')){
   const node=child.cloneNode(true);
   node.removeAttribute('id');
   node.querySelectorAll('[id]').forEach(x=>x.removeAttribute('id'));
   f.appendChild(node);
  }
 }
 for(const key of editorFields){
  const field=f.elements[key];if(!field)continue;
  if(key==='location_tbd')field.checked=initial[key]===true;
  else{
   if(key==='district')preserveExistingDistrict(field,initial[key]);
   field.value=initial[key]??(key==='location_state'?'CA':'');
  }
 }
 // Preserve editing of older published events without a description; new public submissions require one.
 if(!initial.public_description&&f.elements.public_description)f.elements.public_description.required=false;
 // Older published events can have no dedicated POC; allow those to be edited without inventing contact data.
 for(const key of ['poc_name','poc_position','poc_phone','poc_email'])if(!initial[key]&&f.elements[key])f.elements[key].required=false;
 const details=f.querySelector('.location-details');
 if(details)details.open=false;
 // The override is restricted to authenticated inspector/admin editing.
 const overrideLabel=document.createElement('label');overrideLabel.className='wide calendar-override-label';
 const enable=document.createElement('input');enable.type='checkbox';enable.className='calendar-title-override-toggle';
 enable.checked=Boolean(initial.calendar_title_override);
 overrideLabel.append(enable,document.createTextNode(' Override calendar title (Inspector/Admin)'));
 const titleLabel=document.createElement('label');titleLabel.className='wide calendar-override-field';
 titleLabel.textContent='Custom final calendar title';
 const overrideInput=document.createElement('input');overrideInput.type='text';overrideInput.name='calendar_title_override';overrideInput.maxLength=180;
 overrideInput.value=initial.calendar_title_override||'';
 titleLabel.append(overrideInput);
 f.append(overrideLabel,titleLabel);
 if(!initial.event_name&&f.elements.event_name)f.elements.event_name.required=false; // legacy titles stay intact
 locationControls(f);
 const updateTitle=titleControls(f);
 bindDivisionRouting(f,updateTitle);
 overrideInput.addEventListener('input',updateTitle);
 const controls=document.createElement('div');controls.className='form-actions';
 f.addEventListener('input',()=>formFeedback(f));
 f.addEventListener('change',()=>formFeedback(f));
 const caption=document.createElement('span');caption.textContent=buttonLabel==='Save & Update Calendar'?'Saving updates the published event and queues Google Calendar synchronization.':'Changes await inspector verification before calendar publication.';
 const submit=document.createElement('button');submit.type='submit';submit.className='primary';submit.textContent=buttonLabel;
 const discard=document.createElement('button');discard.type='button';discard.className='secondary';discard.textContent='Discard';
 discard.onclick=async()=>{if(f.dataset.dirty==='1'&&!await divisionQuestion('Discard these unsaved changes?',{title:'Discard edits',confirmLabel:'Discard changes'}))return;host.replaceChildren();};
 f.addEventListener('input',()=>{f.dataset.dirty='1'});f.addEventListener('change',()=>{f.dataset.dirty='1'});
 controls.append(caption,discard,submit);f.append(controls);
 f.onsubmit=async e=>{
  e.preventDefault();busy(submit,true);
  formFeedback(f,'Saving changes…','pending');
  try{
   const data=values(f);
   const obj={};for(const key of editorFields)obj[key]=data[key]??(key==='location_tbd'?false:'');
   const result=await save(obj);
   if(f.isConnected){if(result!==false)f.dataset.dirty='0';formFeedback(f,result===false?'No changes saved.':'Changes saved.',result===false?'pending':'success');}
  }catch(error){formFeedback(f,'Not saved: '+error.message,'error')}finally{busy(submit,false)}
 };
 host.replaceChildren(f);
 host.scrollIntoView({block:'nearest',behavior:'smooth'});
}
async function savePublishedInspectorEdit(ev,fields){
 if(ev.status!=='active')throw Error('Cancelled events cannot be edited.');
 const before=eventFormValues(ev),changes=[];
 for(const key of editorFields)if(String(fields[key]??'')!==String(before[key]??''))changes.push(key.replaceAll('_',' '));
 if(!changes.length)throw Error('Change at least one field before saving.');
 if(!await divisionQuestion('Save these changes to the published event?\n\n'+changes.join(', ')+'\n\nThe existing Google Calendar event will be updated. Your edit is recorded.',{title:'Update published event',confirmLabel:'Save changes'}))return false;
 const response=await api('inspector-publish-edit',{id:ev.id,expected_version:ev.version,fields});
 return response;
}
function calendarState(ev,job){
 if(ev.status==='cancelled'){
  if(job?.action==='cancel'){
   if(job.status==='failed')return {label:'Removal failed',tone:'rejected'};
   if(job.status==='pending'||job.status==='running')return {label:'Removing from calendar',tone:'pending'};
  }
  return {label:'Cancelled',tone:'rejected'};
 }
 if(!job)return {label:ev.calendar_last_synced_at?'Previously synced':'Not published',tone:'pending'};
 if(job.event_version!==ev.version)return {label:'Sync status unknown',tone:'pending'};
 if(job.status==='failed')return {label:'Sync failed',tone:'rejected'};
 if(job.status==='pending')return {label:'Sync queued',tone:'pending'};
 if(job.status==='running')return {label:'Syncing',tone:'pending'};
 if(job.status==='succeeded')return {label:'Published',tone:'approved'};
 return {label:'Sync status unknown',tone:'pending'};
}
function auditAction(h){
 switch(h.action){
  case 'submitted':return h.request_type==='cancel'?'Cancellation submitted':h.request_type==='change'?'Event update submitted':'Event submitted';
  case 'approved':return h.request_type==='cancel'?'Cancellation verified for publication':h.request_type==='change'?'Update verified for publication':'Event verified for publication';
  case 'rejected':return 'Listing not published';
  case 'needs_correction':return 'Returned for correction';
  case 'inspector_edited':return 'Inspector revised submission';
  case 'inspector_updated_published':return 'Inspector updated published event';
  case 'inspector_undo_published':return 'Administrator undid inspector edit';
  case 'calendar_retry_requested':return 'Google Calendar retry queued';
  default:return nice(h.action);
 }
}
function showDifferences(host, before, after){
 const diff=[];
 for(const key of editorFields){
  if(String(before[key]??'')!==String(after[key]??''))diff.push([key,before[key],after[key]]);
 }
 host.replaceChildren();
 if(!diff.length){host.textContent='No inspector modifications have been saved.';return}
 const table=document.createElement('div');table.className='revision-comparison';
 for(const [key,oldValue,newValue] of diff){
  const row=document.createElement('div');row.className='revision-row';
  const name=document.createElement('b');name.textContent=nice(key);
  const from=document.createElement('span');from.textContent='Submitted: '+(oldValue===true?'Yes':oldValue===false?'No':oldValue||'—');
  const to=document.createElement('span');to.textContent='Revised: '+(newValue===true?'Yes':newValue===false?'No':newValue||'—');
  row.append(name,from,to);table.append(row);
 }
 host.append(table);
}
// Read-only coordination advisory. Calendar overlaps are never publication blockers.
async function showCoordinationAdvisory(host,fields,currentEventId){
 const start=String(fields.start_local||'').slice(0,16);
 const end=String(fields.end_local||'').slice(0,16);
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start)||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(end)){
  host.textContent='Calendar coordination: verify the event date and time before publication.';
  return;
 }
 try{
  const url='https://ltowvwvryodzrxtpattd.supabase.co/functions/v1/division-upcoming-events?month='+encodeURIComponent(start.slice(0,7));
  const response=await fetch(url,{headers:{Accept:'application/json'},cache:'no-store'});
  if(!response.ok)throw Error('Public calendar unavailable');
  const data=await response.json();
  const localTime=iso=>new Date(iso).toLocaleString('sv-SE',{timeZone:'America/Los_Angeles',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).replace(' ','T');
  const lodgeName=String(fields.hosted_by||'').toLowerCase().trim();
  const district=String(fields.district||'').trim();
  const city=hostKey(fields.location_city);const matches=(Array.isArray(data.events)?data.events:[]).filter(event=>{
   if(event.id===currentEventId)return false;
   const sameLodge=!!lodgeName&&String(event.hosted_by||'').toLowerCase().trim()===lodgeName;
   const sameDistrict=!!district&&String(event.district||'').trim()===district;
   const sameCity=!!city&&hostKey(event.location_city)===city;if(!sameLodge&&!sameDistrict&&!sameCity)return false;
   return localTime(event.starts_at)<end&&localTime(event.ends_at)>start;
  });
  if(!host.isConnected)return;
  host.replaceChildren();
  const heading=document.createElement('strong');heading.textContent='Calendar coordination (advisory only)';
  const note=document.createElement('p');note.textContent=matches.length
   ?matches.length+' potentially overlapping published event(s) in the same lodge, district or city: '+matches.slice(0,3).map(e=>e.title).join('; ')+(matches.length>3?'; and more':'')+'. Communicate with the hosts if useful. This does not prevent publication or change the lodge’s authority to schedule.'
   :'No overlapping published events found for this lodge, district or city in the selected month. This check does not include unpublished submissions.';
  host.append(heading,note);
 }catch{
  host.textContent='Calendar coordination check unavailable. Inspectors may review the public calendar manually. Publication is not blocked.';
 }
}

async function detail(id){
 const scopeVersion=deskScopeVersion;const target=$('request-detail');target.classList.remove('hidden');target.textContent='Loading…';
 try{
  const d=await api('detail',null,{id}),r=d.request,p=r.proposed_fields||{},event=d.event||{};
  if(scopeVersion!==deskScopeVersion)return;
  const submitted={...eventFormValues(event),...p};
  const effective={...eventFormValues(event),...(r.inspector_edits??p),division_id:r.division_id};
  const address=[effective.location_address1,effective.location_address2,effective.location_city,effective.location_state,effective.location_zip].filter(Boolean).join(', ')||effective.location_address||'—';
  const pairs=[['Division',deskDivisionName(r.division_id)],['Submission ID',r.request_code],['Submission type',nice(r.request_type)],['Submitted',fmt(r.submitted_at)],['Status',nice(r.status)],['Title',effective.title],['Event type',effective.event_type],['Hosting lodge',effective.hosted_by],['District',effective.district?('No. '+effective.district):'—'],['Start',effective.start_local],['End',effective.end_local],['Description',effective.public_description],['Event format',nice(effective.event_mode||'in_person')],['Venue',effective.location_tbd?'Location TBD':effective.location_name],['Address',effective.location_tbd?'Location TBD':address],['Event POC name',effective.poc_name],['Event POC position',effective.poc_position],['Event POC phone',effective.poc_phone],['Event POC email',effective.poc_email],['Cost',effective.cost_details],['Attire',effective.attire],['Attendees',effective.invited_audience],['Registration URL',effective.registration_url],['Payment URL',effective.payment_url],['Flyer / invitation URL',effective.flyer_url],['Cancellation reason',effective.reason],['Contact',r.requester_name],['Email',r.requester_email],['Telephone',r.requester_phone],['Message',r.requester_message]];
  target.innerHTML='<div class="review-title"><div><h2>'+safe(effective.title||nice(r.request_type))+'</h2><p class="muted">'+safe(deskDivisionName(r.division_id))+' · '+safe(r.request_code)+'</p></div><span class="chip '+safe(r.status)+'">'+safe(nice(r.status))+'</span></div><div class="detail-grid">'+pairs.map(([k,v])=>'<div><small>'+safe(k)+'</small>'+safe(v??'—')+'</div>').join('')+'</div><h3>Inspector revisions</h3><p class="help">The submitted details remain unchanged. Saved inspector corrections are recorded separately.</p><div id="request-diff"></div><div id="inspector-editor-host"></div><hr><h3>Review &amp; delivery</h3><label>Message to submitter (optional)<textarea id="review-note" rows="2"></textarea></label><div class="review-actions" id="review-actions"></div><div id="delivery-summary"></div><h3>Submission history</h3><div class="timeline" id="item-history"></div>';
  showDifferences($('request-diff'),submitted,effective);
  if(r.request_type==='change'){const box=document.createElement('div');box.className='revision-comparison';const heading=document.createElement('h3');heading.textContent='Changes requested by the submitter';target.querySelector('.detail-grid').before(heading,box);showDifferences(box,eventFormValues(event),submitted);}
  const advisory=document.createElement('div');
  advisory.className='coordination-advisory';advisory.setAttribute('role','status');
  advisory.textContent='Checking published calendar events for possible scheduling overlaps…';
  target.querySelector('.detail-grid')?.insertAdjacentElement('afterend',advisory);
  void showCoordinationAdvisory(advisory,effective,d.event?.id||r.event_id);
  const actions=$('review-actions');
  if(['pending','needs_correction'].includes(r.status)){
   if(['new','change'].includes(r.request_type)){
    const edit=document.createElement('button');edit.className='secondary';edit.textContent=r.inspector_edits?'Edit Saved Revision':'Edit Submission';
    edit.onclick=()=>inspectorEditor($('inspector-editor-host'),effective,async fields=>{
      const result=await api('inspector-edit',{id,expected_version:r.edit_version,fields});
      await detail(id);actionFeedback($('inspector-editor-host'),result.notice||'Inspector revision saved.');
    });
    actions.append(edit);
   }
   for(const [decision,label,style] of [['approved','Verify & Publish','primary'],['needs_correction','Return for Correction','secondary'],['rejected','Do Not Publish','danger']]){
    const button=document.createElement('button');button.className=style;button.textContent=label;
    button.onclick=()=>{
      if($('inspector-editor-host')?.querySelector('form')){toast('Save or discard your edits before reviewing.',true);return;}
      review(id,decision,r.edit_version);
    };
    actions.append(button);
   }
  }else{
   actions.textContent='Publication decision recorded. The original record remains in the history.';
  }
  const jobs=d.calendar||[],job=jobs[0],status=d.event?calendarState(d.event,job):null;
  const sent=(d.email||[]).filter(x=>x.status==='sent').length;
  const pending=(d.email||[]).filter(x=>['pending','sending'].includes(x.status)).length;
  const failures=(d.email||[]).filter(x=>x.status==='failed').length;
  $('delivery-summary').innerHTML='<p><b>Google Calendar:</b> '+safe(status?.label||(r.status==='approved'?'Queued':'Not yet published'))+'</p>'+(job?.last_error?'<p class="notice error">'+safe(job.last_error)+'</p>':'')+'<p><b>Email notifications:</b> '+sent+' sent'+(pending?', '+pending+' queued':'')+(failures?', '+failures+' failed':'')+'</p>';
  const hist=$('item-history');
  for(const h of d.history||[]){
   const box=document.createElement('div');
   box.innerHTML='<b>'+safe(nice(h.action))+'</b><br><small>'+safe(fmt(h.occurred_at))+' · '+safe(h.actor_email||'System')+'</small>';
   if(h.action==='inspector_edited'&&h.before_data?.fields&&h.after_data?.fields){
    const details=document.createElement('details');
    const label=document.createElement('summary');label.textContent='View changes in revision '+(h.after_data.revision||'');
    details.append(label);
    const changes=document.createElement('div');
    showDifferences(changes,h.before_data.fields,h.after_data.fields);
    details.append(changes);box.append(details);
   }
   hist.append(box)
  }
  target.scrollIntoView({block:'start',behavior:'smooth'});
 }catch(e){target.textContent=e.message;toast(e.message,true)}
}
async function review(id,decision,version){
 if(['approved','rejected'].includes(decision)&&!await divisionQuestion(decision==='approved'?'Verify this submission and queue Google Calendar publication? This verifies the listing, not the lodge’s authority to schedule its event.':'Mark this submission as not publishable? This does not cancel or prohibit the lodge activity.',{title:decision==='approved'?'Verify submission':'Do not publish',confirmLabel:decision==='approved'?'Verify & Publish':'Do Not Publish',danger:decision==='rejected'}))return;
 try{
  const note=$('review-note')?.value||'';
  if(decision==='needs_correction'&&!note.trim())throw Error('Explain what needs correction in the message to the submitter');
  actionFeedback($('review-actions'),'Saving publication decision…','pending');
  const result=await api('review',{id,decision,note,expected_version:version});
  await loadRequests(page);await detail(id);void refreshDeskCounts();
  actionFeedback($('review-actions'),result.notice||'Publication decision saved.');
 }catch(e){actionFeedback($('review-actions'),'Not saved: '+e.message,'error')}
}

async function retryEventSync(event,after){
 try{
  const result=await api('calendar-retry',{id:event.id,expected_version:event.version});
  if(after)await after();
  actionFeedback($('event-actions'),result.notice||'Calendar retry queued.');
 }catch(ex){actionFeedback($('event-actions'),'Calendar retry not queued: '+ex.message,'error');}
}
function dashboardElement(tag,className,textValue){
 const n=document.createElement(tag);
 if(className)n.className=className;
 if(textValue!==undefined)n.textContent=String(textValue);
 return n;
}
let countScopeVersion=-1;
async function refreshDeskCounts(){const version=deskScopeVersion;if(version!==countScopeVersion){setDeskCount('desk-pending-count',null);setDeskCount('desk-correction-count',null);countScopeVersion=version;}if(deskDivision!==null&&!deskDivisionRecord(deskDivision)?.event_access)return;try{const d=await api('dashboard');if(version!==deskScopeVersion)return;setDeskCount('desk-pending-count',Number(d.counts?.pending||0));setDeskCount('desk-correction-count',d.counts?.directory_corrections);}catch{}}
function setDeskCount(id,value){const n=$(id);n.textContent=String(value??'');n.classList.toggle('hidden',!Number.isFinite(value)||value===0);}
async function loadDashboard(){
 const scopeVersion=deskScopeVersion;const stats=$('dashboard-stats'),requests=$('dashboard-requests'),failures=$('dashboard-failures'),recent=$('dashboard-recent');
 stats.textContent='Loading dashboard…';requests.replaceChildren();failures.replaceChildren();recent.replaceChildren();
 try{
  const d=await api('dashboard'),counts=d.counts||{};
  if(scopeVersion!==deskScopeVersion)return;
  stats.replaceChildren();setDeskCount('desk-pending-count',Number(counts.pending||0));setDeskCount('desk-correction-count',counts.directory_corrections);
  const cards=[
    {name:'Awaiting Publication',value:counts.pending||0,kind:'requests',filter:'pending'},
    {name:'Returned for Correction',value:counts.corrections||0,kind:'requests',filter:'needs_correction'},
    ...(Number.isFinite(counts.directory_corrections)?[{name:'Directory Corrections',value:counts.directory_corrections,kind:'corrections',filter:null}]:[]),
    {name:'Calendar Sync Issues',value:counts.failed||0,kind:'events',filter:null},
    {name:'Upcoming Events',value:counts.upcoming||0,kind:'events',filter:'upcoming'}
  ];
  for(const card of cards){
   const button=dashboardElement('button','dashboard-stat');
   button.type='button';
   button.append(dashboardElement('strong','dashboard-number',card.value),
     dashboardElement('span','',card.name));
   button.onclick=async()=>{
    if(card.kind==='requests')$('filter-status').value=card.filter;
    if(card.kind==='events'){$('event-status').value='all';$('event-range').value=card.filter||'';}
    await activateInspectorTab(card.kind);
   };
   stats.append(button);
  }
  for(const req of d.requests||[]){
   const btn=dashboardElement('button','dashboard-entry');
   btn.type='button';
   btn.append(dashboardElement('strong','',req.title||'Event submission'),
     dashboardElement('small','muted',[deskDivisionName(req.division_id),req.code||'',nice(req.status)].filter(Boolean).join(' · ')+' · '+fmt(req.submitted_at)));
   btn.onclick=async()=>{await activateInspectorTab('requests',req.division_id);await detail(req.id)};
   requests.append(btn);
  }
  if(!d.requests?.length)requests.append(dashboardElement('p','muted','No submissions awaiting verification.'));
  for(const item of d.failures||[]){
   const box=dashboardElement('div','dashboard-entry dashboard-error');
   box.append(dashboardElement('strong','',item.title||'Event'),
     dashboardElement('small','muted',[deskDivisionName(item.division_id),item.code].filter(Boolean).join(' · ')),
     dashboardElement('p','dashboard-error-text',item.error||'Google Calendar did not accept the last update.'));
   const actions=dashboardElement('div','dashboard-entry-actions');
   const open=dashboardElement('button','secondary','Open Event');open.type='button';
   open.onclick=async()=>{await activateInspectorTab('events',item.division_id);await eventDetail(item.id)};
   const retry=dashboardElement('button','primary','Retry now');retry.type='button';
   retry.onclick=async()=>{
    retry.disabled=true;
    try{
     const current=await api('event-detail',null,{id:item.id});
     if(calendarState(current.event,current.calendar?.[0]).label!=='Sync failed' && calendarState(current.event,current.calendar?.[0]).label!=='Removal failed')
      throw Error('The event status changed. Refresh the dashboard.');
     await retryEventSync(current.event,loadDashboard);
    }catch(e){toast(e.message,true)}
    finally{retry.disabled=false}
   };
   actions.append(open,retry);box.append(actions);failures.append(box);
  }
  if(!d.failures?.length)failures.append(dashboardElement('p','muted','No current Google Calendar failures.'));
  for(const item of d.recent||[]){
   const btn=dashboardElement('button','dashboard-entry');
   btn.type='button';
   btn.append(dashboardElement('strong','',item.event_title||'Event submission'),
     dashboardElement('span','',auditAction(item)),
     dashboardElement('small','muted',[deskDivisionName(item.division_id),fmt(item.at),item.actor||'System'].filter(Boolean).join(' · ')));
   btn.onclick=async()=>{
    if(item.event_id){await activateInspectorTab('events',item.division_id);await eventDetail(item.event_id)}
    else if(item.request_id){await activateInspectorTab('requests',item.division_id);await detail(item.request_id)}
   };
   recent.append(btn);
  }
  if(!d.recent?.length)recent.append(dashboardElement('p','muted','No recent activity.'));
 }catch(ex){stats.textContent='Unable to load dashboard: '+ex.message;toast(ex.message,true)}
}
$('dashboard-refresh').onclick=()=>Promise.allSettled([loadDashboard(),window.loadCalendarSync?.(),window.loadWebsitePreview?.()]);
let eventPage=0;
async function loadEvents(p=0){
 const scopeVersion=deskScopeVersion;eventPage=Math.max(0,p);
 const list=$('event-list');list.textContent='Loading events…';$('event-detail').classList.add('hidden');
 try{
  const data=await api('events',null,{page:eventPage,status:$('event-status').value,search:$('event-search').value,range:$('event-range').value,sort:$('event-sort').value});
  if(scopeVersion!==deskScopeVersion)return;
  $('event-count').textContent=data.total+' event'+(data.total===1?'':'s');
  $('event-page').textContent='Page '+(eventPage+1);
  $('event-prev').disabled=eventPage===0;$('event-next').disabled=(eventPage+1)*50>=data.total;
  list.replaceChildren();
  if(!data.items.length){list.textContent='No events match your search.';return}
  for(const item of data.items){
   const btn=document.createElement('button');btn.type='button';btn.className='request-row';
   const sync=calendarState(item,item.latest_job);
   btn.innerHTML='<span><strong>'+safe(item.title)+'</strong><small>'+safe(deskDivisionName(item.division_id))+' · '+safe(item.event_code)+' · '+safe(item.hosted_by||'')+'</small></span><small class="date">'+safe(fmt(item.starts_at))+'</small><span class="chip '+sync.tone+'">'+safe(sync.label)+'</span>';
   btn.onclick=()=>eventDetail(item.id);list.append(btn);
  }
 }catch(e){list.textContent=e.message;toast(e.message,true)}
}
$('event-search-go').onclick=()=>loadEvents(0);$('event-range').onchange=$('event-sort').onchange=()=>loadEvents(0);
$('event-search').onkeydown=e=>{if(e.key==='Enter')loadEvents(0)};
$('event-prev').onclick=()=>loadEvents(eventPage-1);
$('event-next').onclick=()=>loadEvents(eventPage+1);
async function eventDetail(id){
 const scopeVersion=deskScopeVersion;const host=$('event-detail');host.classList.remove('hidden');host.textContent='Loading event…';
 try{
  const d=await api('event-detail',null,{id}),ev=d.event,initial=eventFormValues(ev);
  if(scopeVersion!==deskScopeVersion)return;
  const job=d.calendar?.[0],status=calendarState(ev,job);
  host.innerHTML='<h2>'+safe(ev.title)+'</h2><p class="muted">'+safe(deskDivisionName(ev.division_id))+' · '+safe(ev.event_code)+' · '+safe(nice(ev.status))+'</p><p><b>Starts:</b> '+safe(fmt(ev.starts_at))+' · <b>Location:</b> '+safe(ev.location_name||'Location TBD')+'</p><p><b>Event point of contact:</b> '+safe(ev.poc_name||'Not provided')+(ev.poc_position?' ('+safe(ev.poc_position)+')':'')+(ev.poc_phone?' · '+safe(ev.poc_phone):'')+(ev.poc_email?' · '+safe(ev.poc_email):'')+'</p>'+(ev.cost_details?'<p><b>Cost:</b> '+safe(ev.cost_details)+'</p>':'')+'<p><b>Google Calendar:</b> <span class="chip '+status.tone+'">'+safe(status.label)+'</span></p>'+(job?.last_error?'<p class="notice error">Sync issue: '+safe(job.last_error)+'</p>':'')+'<div class="review-actions" id="event-actions"></div><div id="event-editor-host"></div><h3>Recent history</h3><div id="event-history" class="timeline"></div>';
  const actions=$('event-actions');
  if(ev.status==='active'){const duplicate=document.createElement('button');duplicate.type='button';duplicate.className='secondary';duplicate.textContent='Duplicate as New Event';duplicate.onclick=async()=>{if(!await divisionQuestion('Create a new submission using this event’s public details? Dates and contact information will be cleared.',{title:'Duplicate event',confirmLabel:'Create draft'}))return;show('public');mode('new');newForm.reset();for(const key of editorFields){if(['title','calendar_title_override','start_local','end_local','virtual_meeting_url','poc_name','poc_position','poc_phone','poc_email'].includes(key))continue;const input=newForm.elements[key];if(!input)continue;if(key==='location_tbd')input.checked=!!initial[key];else input.value=initial[key]||'';}if(newForm.elements.division_id)newForm.elements.division_id.value=String(ev.division_id);syncNewLocation();syncDivisionRouting(newForm);syncNewTitle();newForm.elements.start_local.focus();};actions.append(duplicate);}
  if(ev.status==='active'){
   const edit=document.createElement('button');edit.className='secondary';edit.textContent='Edit Published Event';
   edit.onclick=()=>inspectorEditor($('event-editor-host'),initial,
     async fields=>{
       const result=await savePublishedInspectorEdit(ev,fields);
       if(result){
        await loadEvents(eventPage);await eventDetail(ev.id);
        actionFeedback($('event-actions'),result.notice||'Saved. Google Calendar update queued.');
       }
       return !!result;
      },
     'Save & Update Calendar');
   const cancel=document.createElement('button');cancel.className='danger';cancel.textContent='Cancel Event';
   cancel.onclick=async()=>{
    const reason=await divisionQuestion('Cancel '+ev.title+'? Enter the cancellation reason. This will queue removal from Google Calendar.',{title:'Cancel Event',input:true,confirmLabel:'Confirm Cancellation',danger:true});
    if(!reason)return;
    cancel.disabled=true;
    try{
     const result=await api('inspector-cancel-event',{event_id:ev.id,reason});
     await loadEvents(eventPage);await eventDetail(ev.id);
     actionFeedback($('event-actions'),result.notice||'Cancellation confirmed. Calendar update queued.');
    }catch(ex){actionFeedback($('event-actions'),'Cancellation not saved: '+ex.message,'error');cancel.disabled=false;}
   };
   actions.append(edit,cancel);
  }
  if(job&&job.event_version===ev.version&&job.status==='failed'&&
     job.action===(ev.status==='cancelled'?'cancel':'upsert')){
   const retry=document.createElement('button');retry.type='button';
   retry.className='primary';retry.textContent='Retry Google Calendar';
   retry.onclick=async()=>{
    retry.disabled=true;
    await retryEventSync(ev,async()=>{await loadEvents(eventPage);await eventDetail(ev.id)});
    retry.disabled=false;
   };
   actions.prepend(retry);
  }
  const lastEditor=(d.history||[]).find(h=>['inspector_updated_published','inspector_undo_published'].includes(h.action));
  if(state.staff?.role==='admin'&&ev.status==='active'&&lastEditor&&
     Number(lastEditor.after_data?.version)===ev.version&&lastEditor.before_data?.fields){
   const undo=document.createElement('button');undo.type='button';
   undo.className='secondary';undo.textContent='Undo last inspector edit';
   undo.onclick=async()=>{
    const fields=lastEditor.before_data.fields||{},present=lastEditor.after_data?.fields||{};
    const changed=editorFields.filter(k=>String(fields[k]??'')!==String(present[k]??''));
    const lines=changed.slice(0,12).map(k=>nice(k)+': '+String(present[k]??'—')+' → '+String(fields[k]??'—'));
    if(!await divisionQuestion('Undo the most recent inspector edit to '+ev.title+'?\n\n'+lines.join('\n')+
      (changed.length>12?'\n… and '+(changed.length-12)+' additional fields':'')+
      '\n\nThis restores the previous details, records the reversal, and queues another Google Calendar update.',{title:'Undo last inspector edit',confirmLabel:'Undo edit',danger:true}))return;
    undo.disabled=true;
    try{
     const result=await api('event-undo',{id:ev.id,history_id:lastEditor.id,expected_version:ev.version});
     await loadEvents(eventPage);await eventDetail(ev.id);
     actionFeedback($('event-actions'),result.notice||'Previous version restored.');
    }catch(ex){actionFeedback($('event-actions'),'Undo failed: '+ex.message,'error');undo.disabled=false;}
   };
   actions.append(undo);
  }
  for(const h of d.history||[]){
   const node=document.createElement('div');
   const title=document.createElement('b');title.textContent=auditAction(h);
   const meta=document.createElement('small');
   meta.textContent=[fmt(h.occurred_at),h.actor_email||'System',h.request_code||''].filter(Boolean).join(' · ');
   node.append(title,document.createElement('br'),meta);
   if(['inspector_updated_published','inspector_undo_published'].includes(h.action)&&h.before_data?.fields&&h.after_data?.fields){
    const disclosure=document.createElement('details');disclosure.className='audit-diff';
    const summary=document.createElement('summary');summary.textContent='See corrections';
    const changes=document.createElement('div');showDifferences(changes,h.before_data.fields,h.after_data.fields);
    disclosure.append(summary,changes);node.append(disclosure);
   }
   host.querySelector('#event-history').append(node);
  }
  host.scrollIntoView({block:'start',behavior:'smooth'});
 }catch(e){host.textContent=e.message;toast(e.message,true)}
}
async function activateInspectorTab(key,recordDivision=null){
 if($('admin-view').classList.contains('mfa-locked')){
  toast('Complete authenticator verification to access the Inspector Desk.',true);return;
 }
 if(['divisions','settings','newsletter'].includes(key)&&state.staff?.regional_role!=='system_admin'){toast('System administrator access is required.',true);return;}
 if((key==='settings'||key==='regional-settings'||key==='corrections'||key==='newsletter')&&state.staff?.role!=='admin'){
  toast('Administrator access is required to manage newsletters, lodges, inspectors, or settings.',true);
  return;
 }
 try{await ensureDeskScope();}catch(ex){toast(ex.message,true);return;}
 if(recordDivision&&deskDivision===null&&deskDivisionRecord(recordDivision)?.event_access){deskDivision=Number(recordDivision);deskScopeVersion++;}
 if(key!=='dashboard'&&deskScopedTabs.has(key)&&deskDivision===null){deskDivision=deskDefaultDivision();deskScopeVersion++;}
 deskTab=key;refreshDeskScopeUI();deskSaveWorkspace();void refreshDeskCounts();
 all('.tab').forEach(x=>x.classList.toggle('active',x.dataset.tab===key));
 all('.desk-nav-menu').forEach(menu=>{
  menu.classList.toggle('active',!!menu.querySelector('.tab.active'));
  menu.open=false;
 });
 for(const k of ['dashboard','import','lodges','corrections','requests','events','resources','history','staff','divisions','newsletter','regional-settings','settings'])
  $('tab-'+k)?.classList.toggle('hidden',k!==key);
 const record=deskDivisionRecord(deskDivision);
 const blocked=(deskEventTabs.has(key)&&deskDivision!==null&&!record?.event_access)||(['regional-settings','corrections'].includes(key)&&!record?.lodge_edit);
 $('desk-read-only-notice').classList.toggle('hidden',!blocked);
 if(blocked){$('tab-'+key)?.classList.add('hidden');$('desk-read-only-heading').textContent=deskScopeLabel()+' — view only';$('desk-read-only-message').textContent='Private submissions, event management, resources and settings are restricted to authorized divisions. Browse this division’s lodge and inspector directories instead.';return;}
 if(key==='dashboard'){await Promise.allSettled([loadDashboard(),window.loadCalendarSync?.(),window.loadWebsitePreview?.()]);}
 if(key==='lodges')await window.loadLodges?.();
 if(key==='corrections')await window.loadCorrections?.();
 if(key==='requests')await loadRequests(0);
 if(key==='import')await window.loadBulkImport?.();
 if(key==='events')await loadEvents(0);
 if(key==='resources')await window.loadResources?.();
 if(key==='history')await loadHistory(0);
 if(key==='staff')await loadStaff();
 if(key==='divisions')await loadDivisionDirectory().catch(ex=>toast(ex.message,true));
 if(key==='newsletter')await window.loadNewsletter?.();
 if(key==='regional-settings')await window.loadRegionalSettings?.(deskDivision);
 if(key==='settings')await Promise.allSettled([loadSettings(),window.loadWebsiteSettings?.(),window.loadNewsletter?.()]);
}
all('.tab').forEach(t=>t.onclick=async()=>{if(t.dataset.tab===deskTab)return;if(document.querySelector('#inspector-editor-host form,#event-editor-host form,#lodge-edit-form:not(.hidden),#resources-editor:not(.hidden)')||!$('staff-editor').classList.contains('hidden')||window.regionalSettingsDirty?.()){if(!await divisionQuestion('Leave this section? Unsaved edits may be lost.',{title:'Unsaved edits',confirmLabel:'Leave section'}))return;window.closeLodgeEditor?.();window.closeRegionalResourceEditor?.();$('staff-editor').classList.add('hidden');for(const id of ['inspector-editor-host','event-editor-host'])$(id)?.replaceChildren();}activateInspectorTab(t.dataset.tab);});
// Native details/summary menus support keyboard, touch, and mouse.
const deskMenus=all('.desk-nav-menu');
for(const menu of deskMenus){
 menu.querySelector('summary').addEventListener('click',()=>{
  for(const other of deskMenus)if(other!==menu)other.open=false;
 });
}
document.addEventListener('click',event=>{
 if(!event.target.closest('.desk-tabs'))for(const menu of deskMenus)menu.open=false;
});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const current=deskMenus.find(menu=>menu.open);
 if(current){current.open=false;current.querySelector('summary').focus();}
});
async function loadHistory(p=0){
 const scopeVersion=deskScopeVersion;historyPage=Math.max(0,p);
 const el=$('history-content');el.textContent='Loading activity…';
 try{
  const d=await api('audit',null,{page:historyPage,activity:$('log-action').value});
  if(scopeVersion!==deskScopeVersion)return;
  el.replaceChildren();
  for(const h of (Array.isArray(d.items)?d.items:[])){
   const box=document.createElement('article');box.className='audit-item';
   const row=document.createElement('div');row.className='audit-top';
   const left=document.createElement('div');
   const title=document.createElement('strong');title.textContent=h.event_title||'Event request';
   const action=document.createElement('div');action.className='audit-action';action.textContent=auditAction(h);
   const meta=document.createElement('small');meta.className='muted';meta.textContent=[deskDivisionName(h.division_id),h.request_code||h.event_code,fmt(h.occurred_at),h.actor_email||'System'].filter(Boolean).join(' · ');
   left.append(title,action,meta);
   row.append(left);
   if(h.request_id||h.event_id){
    const navigate=document.createElement('button');navigate.type='button';navigate.className='secondary';navigate.textContent=h.request_id?'View Submission':'View Event';
    navigate.onclick=async()=>{
     const key=h.request_id?'requests':'events';
     await activateInspectorTab(key);
     if(h.request_id)await detail(h.request_id);else await eventDetail(h.event_id);
    };
    row.append(navigate);
   }
   box.append(row);
   if(['inspector_edited','inspector_updated_published','inspector_undo_published'].includes(h.action)){
    const before=h.before_data?.fields,after=h.after_data?.fields;
    if(before&&after){
     const disclosure=document.createElement('details');disclosure.className='audit-diff';
     const summary=document.createElement('summary');summary.textContent='View fields changed';
     const diffs=document.createElement('div');showDifferences(diffs,before,after);
     disclosure.append(summary,diffs);box.append(disclosure);
    }
   }
   if(h.notes){const note=document.createElement('p');note.className='help';note.textContent=h.notes;box.append(note)}
   el.append(box);
  }
  if(!Array.isArray(d.items)||!d.items.length)el.textContent='No matching activity.';
  $('history-page').textContent='Page '+(p+1)+' · '+d.total+' activities';
  $('history-prev').disabled=p===0;$('history-next').disabled=(p+1)*50>=d.total;
 }catch(e){el.textContent=e.message;toast(e.message,true)}
}
$('refresh-history').onclick=()=>loadHistory(0);
$('log-action').onchange=()=>loadHistory(0);
$('history-prev').onclick=()=>loadHistory(historyPage-1);
$('history-next').onclick=()=>loadHistory(historyPage+1);
let showRemovedInspectors=false;
const staffProfileFields=['email','display_name','phone','first_name','middle_name','last_name','member_number','home_phone','mobile_phone','home_address','home_address2','city','state','zip'];
// Display labels only: role values stay 'inspector'/'admin' for all permission checks.
function accessLevelLabel(role){return role==='inspector'?'User':role==='admin'?'Admin':nice(role);}
let staffDivisions=[],staffDistricts=[];
function inspectorDistrictLabel(s){
 if(s.regional_role==='system_admin')return 'System Administrator · All divisions';
 return (s.assignments||[]).map(a=>{
  const d=staffDivisions.find(x=>x.id===a.division_id);
  return (d?.name||'Division '+a.division_id)+' — '+(a.role==='division_admin'?'Division Administrator':'Inspector')+(a.district?' · District '+a.district:a.role==='inspector'?' at Large':'');
 }).join(' | ')||'No assignments';
}
function renderStaffAssignments(assignments=[],systemAdmin=false){
 const root=$('staff-assignments');root.replaceChildren();
 root.dataset.systemAdmin=systemAdmin?'1':'0';
 if(systemAdmin){root.textContent='System Administrator — all divisions automatically. Global access cannot be changed here.';return}
 for(const d of staffDivisions){
  const saved=assignments.find(x=>x.division_id===d.id);
  const row=document.createElement('div');row.className='form-grid';row.style.marginBottom='12px';row.dataset.divisionId=String(d.id);
  const label=document.createElement('label');label.className='wide checkline';
  const check=document.createElement('input');check.type='checkbox';check.dataset.assignmentCheck='1';check.checked=!!saved;
  label.append(check,document.createTextNode(d.name+(d.onboarded?'':' — setup pending')));
  const roleLabel=document.createElement('label');roleLabel.textContent='Access level';
  const role=document.createElement('select');role.dataset.assignmentRole='1';
  for(const [v,t] of [['inspector','Inspector'],['division_admin','Division Administrator']])role.add(new Option(t,v));
  role.value=saved?.role||'inspector';roleLabel.append(role);
  const districtLabel=document.createElement('label');districtLabel.textContent='District assignment';
  const district=document.createElement('select');district.dataset.assignmentDistrict='1';
  district.add(new Option('Select assignment',''));district.add(new Option('No district / Inspector at Large','at_large'));
  for(const x of staffDistricts.filter(x=>x.division_id===d.id))district.add(new Option(x.district_name||'District '+x.district_code,x.district_code));
  if(saved?.district&&!Array.from(district.options).some(o=>o.value===saved.district))district.add(new Option('District '+saved.district+' (inactive)',saved.district));
  district.value=saved?saved.district||'at_large':'';
  districtLabel.append(district);
  function sync(){roleLabel.hidden=districtLabel.hidden=!check.checked;role.disabled=district.disabled=!check.checked;district.required=check.checked;staffFormRequirements()}
  check.addEventListener('change',sync);role.addEventListener('change',staffFormRequirements);row.append(label,roleLabel,districtLabel);root.append(row);sync();
 }
 if(!staffDivisions.length)root.textContent='Division directory unavailable. Refresh the inspector list before saving.';
}
function staffAssignments(){
 return Array.from($('staff-assignments').querySelectorAll('[data-division-id]')).filter(row=>row.querySelector('[data-assignment-check]').checked).map(row=>{
  const district=row.querySelector('[data-assignment-district]').value;
  return {division_id:Number(row.dataset.divisionId),role:row.querySelector('[data-assignment-role]').value,district:district==='at_large'?null:district};
 });
}
function staffFormRequirements(){
 const form=$('staff-form');
 const required=form.dataset.editing!=='1'&&staffAssignments().some(a=>a.role==='inspector');
 for(const key of ['member_number','first_name','last_name','mobile_phone','home_address','city','state','zip'])form.elements[key].required=required;
}
function clearStaffForm(){
 const form=$('staff-form');form.reset();formFeedback(form);
 form.dataset.editing='0';form.elements.email.readOnly=false;form.elements.enabled.disabled=false;form.elements.expected_updated_at.value='';renderStaffAssignments();
 form.elements.state.value='CA';
 $('staff-form-mode').textContent='Add Inspector';
 staffFormRequirements();
}
$('staff-new').onclick=()=>{clearStaffForm();$('staff-editor').classList.remove('hidden');$('staff-form').scrollIntoView({behavior:'smooth',block:'start'})};
$('staff-form-clear').onclick=()=>{clearStaffForm();$('staff-editor').classList.add('hidden');};
$('staff-form').addEventListener('change',staffFormRequirements);
staffFormRequirements();
async function loadStaff(){
 const root=$('staff-list'),generation=deskScopeVersion,division=deskDivision;root.textContent='Loading inspectors…';
 const full=deskSystemAdmin();
 $('desk-staff-title').textContent=deskScopeLabel()+' — Inspectors';
 $('staff-management-actions').classList.toggle('hidden',!full);if(!full)$('staff-editor').classList.add('hidden');
 try{
  if(!full){const r=await api('desk-inspectors',null,{division_id:division});if(generation!==deskScopeVersion)return;root.replaceChildren();const q=$('staff-search').value.trim().toLowerCase();for(const s of [...(r.items||[])].sort((a,b)=>$('staff-sort').value==='district'?String(a.district||'99999').localeCompare(String(b.district||'99999'),undefined,{numeric:true})||a.name.localeCompare(b.name):a.name.localeCompare(b.name))){if(q&&![(s.name||''),(s.district||'')].some(v=>v.toLowerCase().includes(q)))continue;const row=document.createElement('div');row.className='staff-row';const info=document.createElement('div');const title=document.createElement('strong');title.textContent=s.name;const meta=document.createElement('small');meta.textContent=(s.role==='division_admin'?'Division Administrator':'Inspector')+(s.district?' · District '+s.district:' · At large');info.append(title,document.createElement('br'),meta);const view=document.createElement('span');view.className='muted';view.textContent='View only';row.append(info,view);root.append(row);}if(!root.children.length)root.textContent='No inspectors match this division and search.';return;}
  const r=await api('staff',null,{division_id:division});if(generation!==deskScopeVersion)return;
  staffDivisions=r.divisions||[];staffDistricts=r.districts||[];
  if($('staff-form').dataset.editing!=='1')renderStaffAssignments();
  root.replaceChildren();
  const search=$('staff-search').value.trim().toLowerCase();
  const list=(r.items||[]).filter(x=>showRemovedInspectors||!x.removed_at).filter(x=>!search||[x.display_name,x.email,inspectorDistrictLabel(x)].some(v=>String(v||'').toLowerCase().includes(search))).sort((a,b)=>$('staff-sort').value==='district'?String(a.assignments?.find(x=>x.division_id===division)?.district||'99999').localeCompare(String(b.assignments?.find(x=>x.division_id===division)?.district||'99999'),undefined,{numeric:true})||String(a.display_name||a.email).localeCompare(String(b.display_name||b.email)):String(a.display_name||a.email).localeCompare(String(b.display_name||b.email)));
  for(const s of list){
   const row=document.createElement('div');row.className='staff-row';
   const info=document.createElement('div');
   const name=document.createElement('strong');name.textContent=s.display_name||s.email;
   const meta=document.createElement('small');
   const access=s.removed_at?'Removed on '+new Date(s.removed_at).toLocaleDateString():s.enabled?'Active':'Disabled';
   meta.textContent=[s.email,inspectorDistrictLabel(s),s.member_number?'Member '+s.member_number:null,access].filter(Boolean).join(' · ');
   info.append(name,document.createElement('br'),meta);
   const buttons=document.createElement('div');buttons.className='staff-actions';
   if(s.removed_at){
    const restore=document.createElement('button');restore.type='button';restore.className='secondary';
    restore.textContent='Restore access';
    restore.onclick=async()=>{
     if(!await divisionQuestion('Restore inspector access for '+(s.display_name||s.email)+'?',{title:'Restore inspector',confirmLabel:'Restore access'}))return;
     try{
      const result=await api('staff-restore',{id:s.id});await loadStaff();
      actionFeedback($('staff-list'),result.message||'Inspector access restored.');
     }catch(ex){actionFeedback(buttons,'Restore failed: '+ex.message,'error')}
    };
    buttons.append(restore);
   }else{
    const edit=document.createElement('button');edit.type='button';edit.className='secondary';edit.textContent='Edit';
    edit.onclick=()=>{
     $('staff-editor').classList.remove('hidden');const form=$('staff-form');
     for(const key of staffProfileFields)form.elements[key].value=s[key]??'';
     form.elements.enabled.checked=s.enabled;
     form.elements.enabled.disabled=s.regional_role==='system_admin';
     form.elements.expected_updated_at.value=s.updated_at||'';
     renderStaffAssignments(s.assignments||[],s.regional_role==='system_admin');
     form.dataset.editing='1';
     form.elements.email.readOnly=true;
     $('staff-form-mode').textContent='Edit Inspector: '+(s.display_name||s.email);
     staffFormRequirements();
     form.scrollIntoView({behavior:'smooth',block:'start'});
    };
    buttons.append(edit);
    if(s.role==='inspector'){
     const toggle=document.createElement('button');
     toggle.type='button';
     toggle.className=s.enabled?'secondary':'primary';
     toggle.textContent=s.enabled?'Deactivate':'Activate';
     toggle.setAttribute('aria-label',(s.enabled?'Deactivate ':'Activate ')+(s.display_name||s.email));
     toggle.title=s.enabled?'Temporarily disable sign-in and inspector access':'Restore sign-in and inspector access';
     toggle.onclick=async event=>{
      // Handle the status change entirely within this row: no list replacement,
      // edit-form navigation, or scroll/focus changes.
      event.preventDefault();
      event.stopPropagation();
      if(toggle.dataset.pending==='1')return;
      toggle.dataset.pending='1';
      toggle.disabled=true;
      const requested=!s.enabled;
      try{
       const result=await api('staff-toggle',{
        id:s.id,expected_enabled:s.enabled,enabled:requested
       });
       // Update only the record status on success, leaving every other
       // element (including the editing form and scroll position) untouched.
       s.enabled=result.staff.enabled===true;
       const updatedAccess=s.enabled?'Active':'Disabled';
       meta.textContent=[s.email,
        inspectorDistrictLabel(s),
        s.member_number?'Member '+s.member_number:null,
        updatedAccess].filter(Boolean).join(' · ');
       toggle.textContent=s.enabled?'Deactivate':'Activate';
       toggle.className=s.enabled?'secondary':'primary';
       toggle.setAttribute('aria-label',(s.enabled?'Deactivate ':'Activate ')+(s.display_name||s.email));
       toggle.title=s.enabled?'Temporarily disable sign-in and inspector access':'Restore sign-in and inspector access';
       actionFeedback(buttons,result.message||'Inspector access updated.');
      }catch(ex){
       actionFeedback(buttons,'Access not updated: '+ex.message,'error');
      }finally{
       toggle.disabled=false;
       delete toggle.dataset.pending;
      }
     };
     buttons.append(toggle);
     const remove=document.createElement('button');remove.type='button';remove.className='danger';
     remove.textContent='Remove inspector';
     remove.onclick=async()=>{
      if(!await divisionQuestion('Remove access for '+(s.display_name||s.email)+'?\n\nTheir previous publication decisions and history will be preserved. Access can be restored later.',{title:'Remove inspector',confirmLabel:'Remove access',danger:true}))return;
      try{
       const result=await api('staff-remove',{id:s.id});await loadStaff();
       actionFeedback($('staff-list'),result.message||'Inspector access removed.');
      }catch(ex){actionFeedback(buttons,'Remove failed: '+ex.message,'error')}
     };
     buttons.append(remove);
    }
   }
   row.append(info,buttons);root.append(row);
  }
  if(!list.length)root.textContent='No inspectors to display.';
  const removedCount=(r.items||[]).filter(x=>x.removed_at).length;
  $('toggle-removed').textContent=showRemovedInspectors?'Hide removed inspectors':'Show removed inspectors'+(removedCount?' ('+removedCount+')':'');
 }catch(e){root.textContent=e.message;toast(e.message,true)}
}
$('toggle-removed').onclick=()=>{showRemovedInspectors=!showRemovedInspectors;loadStaff();};
$('staff-sort').onchange=()=>loadStaff();
let staffSearchTimer;$('staff-search').oninput=()=>{clearTimeout(staffSearchTimer);staffSearchTimer=setTimeout(()=>{if(deskTab==='staff')loadStaff()},250);};
$('staff-form').addEventListener('invalid',e=>{
 if(e.currentTarget.querySelector(':invalid')!==e.target)return;
 formFeedback(e.currentTarget,'Not saved: '+(e.target.closest('label')?.textContent.trim()||e.target.name)+': '+e.target.validationMessage,'error');
},true);
$('staff-form').addEventListener('input',()=>formFeedback($('staff-form')));
$('staff-form').addEventListener('change',()=>formFeedback($('staff-form')));
$('staff-form').onsubmit=async e=>{
 e.preventDefault();const b=e.submitter;busy(b,true);
 formFeedback(e.target,'Saving inspector record…','pending');
 try{
  const payload=values(e.target);
  payload.assignments=staffAssignments();payload.enabled=e.target.elements.enabled.checked;payload.expected_updated_at=e.target.elements.expected_updated_at.value||null;
  if($('staff-assignments').dataset.systemAdmin!=='1'&&!payload.assignments.length)throw Error('Select at least one division');
  if(!e.target.reportValidity())return;
  const result=await api('staff-save',payload);
  clearStaffForm();
  await loadStaff();
  formFeedback($('staff-form'),result.message||'Inspector information saved.');
 }catch(ex){formFeedback(e.target,'Inspector record not saved: '+ex.message,'error')}
 finally{busy(b,false)}
};
let divisionDirectoryRows=[],districtDirectoryRows=[],selectedDivisionId=null;
function selectedDirectoryDivision(){return divisionDirectoryRows.find(d=>d.id===selectedDivisionId)}
function directoryStatus(message='',error=false){const el=$('directory-status');el.textContent=message;el.classList.toggle('directory-error',error)}
function showDirectoryEditor(kind){
 $('division-editor').classList.toggle('hidden',kind!=='division');
 $('district-editor').classList.toggle('hidden',kind!=='district');
 $('directory-detail').classList.toggle('hidden',!!kind||!selectedDirectoryDivision());
 $('directory-empty').classList.toggle('hidden',!!kind||!!selectedDirectoryDivision());
}
function directoryButton(label,callback){
 const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.onclick=callback;return b;
}
function openDivisionEditor(d=null){
 const form=$('division-directory-form');form.reset();formFeedback(form);
 form.elements.operation.value=d?'division_updated':'division_created';
 form.elements.division_id.readOnly=!!d;form.elements.division_id.value=d?String(d.id):'';
 form.elements.name.value=d?.name||'';
 form.elements.display_order.value=String(d?.display_order??(Math.max(0,...divisionDirectoryRows.map(x=>x.display_order))+1));
 $('division-edit-title').textContent=d?'Edit '+d.name:'Add Division';
 showDirectoryEditor('division');(d?form.elements.name:form.elements.division_id).focus();
}
function openDistrictEditor(d=null){
 const parent=selectedDirectoryDivision();if(!parent)return;
 const form=$('district-directory-form');form.reset();formFeedback(form);
 form.elements.operation.value=d?'district_updated':'district_created';
 form.elements.division_id.value=String(parent.id);
 form.elements.district_code.readOnly=!!d;form.elements.district_code.value=d?.district_code||'';
 form.elements.district_name.value=d?.district_name||'';form.elements.district_name.dataset.custom=d?'1':'';
 $('district-edit-title').textContent=d?'Edit '+d.district_name:'Add District';
 $('district-parent-label').textContent='Division: '+parent.name;
 showDirectoryEditor('district');(d?form.elements.district_name:form.elements.district_code).focus();
}
function renderDivisionDirectory(){
 const root=$('division-directory-list');root.replaceChildren();
 $('directory-count').textContent=String(divisionDirectoryRows.length);
 for(const d of divisionDirectoryRows){
  const n=districtDirectoryRows.filter(x=>x.division_id===d.id).length;
  const b=document.createElement('button');b.type='button';b.className='directory-division-button';
  b.setAttribute('aria-pressed',String(d.id===selectedDivisionId));
  const name=document.createElement('strong'),meta=document.createElement('small');
  name.textContent=d.name;meta.textContent=(d.onboarded?'Configured':'Setup pending')+' · '+n+' '+(n===1?'district':'districts');
  b.append(name,meta);b.onclick=()=>{selectedDivisionId=d.id;renderDivisionDirectory();showDirectoryEditor(null)};root.append(b);
 }
 if(!divisionDirectoryRows.length)root.textContent='No divisions configured.';
 const d=selectedDirectoryDivision();showDirectoryEditor(null);if(!d)return;
 const districts=districtDirectoryRows.filter(x=>x.division_id===d.id);
 $('directory-selected-name').textContent=d.name;
 $('directory-selected-meta').textContent=(d.onboarded?'Configured for development':'Setup pending')+' · Division '+d.id+' · Display order '+d.display_order;
 $('directory-district-count').textContent=String(districts.length);
 $('directory-lodge-count').textContent=String(d.lodge_count);
 const list=$('directory-district-list');list.replaceChildren();
 if(!districts.length){const empty=document.createElement('p');empty.className='directory-empty';empty.textContent='No districts yet. Select Add District to get started.';list.append(empty);return}
 for(const x of districts){
  const row=document.createElement('div');row.className='directory-district-row';
  const info=document.createElement('div'),label=document.createElement('strong'),meta=document.createElement('small');
  label.textContent=x.district_name;meta.textContent='District number: '+x.district_code+(x.active?'':' · Inactive');
  info.append(label,meta);row.append(info,directoryButton('Edit',()=>openDistrictEditor(x)));list.append(row);
 }
}
async function loadDivisionDirectory(preferred=selectedDivisionId){
 const root=$('division-directory-list');directoryStatus('Loading directory…');$('division-add').disabled=true;
 try{
  const data=await api('division-directory');divisionDirectoryRows=data.divisions||[];districtDirectoryRows=data.districts||[];
  selectedDivisionId=divisionDirectoryRows.some(d=>d.id===preferred)?preferred:(divisionDirectoryRows.find(d=>d.onboarded)?.id??divisionDirectoryRows[0]?.id??null);
  renderDivisionDirectory();directoryStatus();$('division-add').disabled=false;
 }catch(ex){directoryStatus(ex.message,true);if(!divisionDirectoryRows.length)root.textContent='Unable to load divisions. Select Refresh to try again.';throw ex}
}
$('division-add').onclick=()=>openDivisionEditor();
$('directory-refresh').onclick=()=>loadDivisionDirectory().catch(ex=>toast(ex.message,true));
$('directory-edit-division').onclick=()=>{const d=selectedDirectoryDivision();if(d)openDivisionEditor(d)};
$('directory-add-district').onclick=()=>openDistrictEditor();
$('division-clear').onclick=()=>showDirectoryEditor(null);
$('district-clear').onclick=()=>showDirectoryEditor(null);
$('district-directory-form').elements.district_code.addEventListener('input',e=>{
 const form=e.target.form;if(form.elements.operation.value==='district_created'&&!form.elements.district_name.dataset.custom)form.elements.district_name.value=e.target.value?'District '+e.target.value:'';
});
$('district-directory-form').elements.district_name.addEventListener('input',e=>{e.target.dataset.custom=e.target.value?'1':''});
async function saveDirectoryForm(event,kind){
 event.preventDefault();const form=event.target,b=event.submitter;busy(b,true);formFeedback(form,'Saving…','pending');
 try{
  const operation=form.elements.operation.value,division_id=Number(form.elements.division_id.value);
  const fields=kind==='division'?{name:form.elements.name.value.trim(),display_order:Number(form.elements.display_order.value)}:{district_code:form.elements.district_code.value.trim(),district_name:form.elements.district_name.value.trim()};
  const result=await api('division-directory-save',{operation,division_id,fields});
  try{await loadDivisionDirectory(division_id);directoryStatus(result.message||'Directory entry saved.')}
  catch{directoryStatus('Saved, but the directory could not refresh. Select Refresh.',true);showDirectoryEditor(null)}
 }catch(ex){formFeedback(form,'Not saved: '+ex.message,'error')}
 finally{busy(b,false)}
}
$('division-directory-form').onsubmit=e=>saveDirectoryForm(e,'division');
$('district-directory-form').onsubmit=e=>saveDirectoryForm(e,'district');
async function loadSettings(){
 try{const s=await api('settings');$('email-links').value=s.settings.public_email_links||''}catch(e){toast(e.message,true)}
}
$('save-links').onclick=async()=>{
 const btn=$('save-links');btn.disabled=true;
 actionFeedback(btn,'Saving email subscription links…','pending');
 try{
  await api('settings-save',{key:'public_email_links',value:$('email-links').value});
  actionFeedback(btn,'Email subscription links saved.');
 }catch(e){actionFeedback(btn,'Email links not saved: '+e.message,'error')}
 finally{btn.disabled=false}
};
$('email-links').addEventListener('input',()=>actionFeedback($('save-links')));
window.openBulkSubmission=async id=>{await activateInspectorTab('requests');await detail(id)};
window.divisionAppReady = true;
acceptRedirect().finally(init);
