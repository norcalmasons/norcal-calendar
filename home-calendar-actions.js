/* Shared homepage personal-calendar choices for published events and stated meetings.
   Reuses the public, read-only Google and RFC 5545 exports from event-calendar.js. */
(function(root){
 'use strict';
 const exports=root.divisionEventCalendar;
 if(!exports)return;
 function create(event){
  if(!event||!event.starts_at||!event.ends_at)return null;
  const details=document.createElement('details');
  details.className='home-calendar-actions';
  const summary=document.createElement('summary');
  summary.textContent='Add to Calendar';
  summary.setAttribute('aria-label','Add '+String(event.title||'this event')+' to your personal calendar');
  const choices=document.createElement('div');
  choices.className='home-calendar-choices';
  const google=document.createElement('a');
  google.className='home-calendar-option';
  google.textContent='Google Calendar ↗';
  google.href=exports.googleLink(event);
  google.target='_blank';
  google.rel='noopener noreferrer';
  const apple=document.createElement('a');
  apple.className='home-calendar-option';
  apple.textContent='Apple Calendar / Download ICS';
  apple.href='#';
  apple.setAttribute('aria-label','Download '+String(event.title||'this event')+' for Apple or iPhone Calendar');
  apple.addEventListener('click',function(click){
   click.preventDefault();
   // iPhone/Safari can download an .ics file for opening in Calendar.
   const content=exports.icsContent(event);
   const blob=new Blob([content],{type:'text/calendar;charset=utf-8'});
   const url=URL.createObjectURL(blob);
   const name=(event.stated_meeting?'stated-meeting-':'norcal-event-')
    +String(event.id||'event').replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,85)+'.ics';
   const download=document.createElement('a');
   download.href=url;
   download.download=name;
   download.style.display='none';
   document.body.append(download);
   download.click();
   download.remove();
   details.open=false;
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  });
  const outlook=document.createElement('a');
  outlook.className='home-calendar-option';outlook.textContent='Outlook Calendar ↗';
  const outlookUrl=new URL('https://outlook.live.com/calendar/0/deeplink/compose');
  for(const [k,v] of Object.entries({path:'/calendar/action/compose',rru:'addevent',subject:event.title,startdt:event.starts_at,enddt:event.ends_at,body:event.public_description||'',location:event.location_tbd?'Location TBD':event.location_address||event.location_name||''}))outlookUrl.searchParams.set(k,v);
  outlook.href=outlookUrl.href;outlook.target='_blank';outlook.rel='noopener noreferrer';
  const tip=document.createElement('p');
  tip.className='home-calendar-tip';
  tip.textContent=(event.stated_meeting?'Estimated 2-hour duration. Confirm with the lodge. ':'')+
   'Open the downloaded .ics file on iPhone. Saved copies do not update automatically.';
  choices.append(google,outlook,apple,tip);
  details.append(summary,choices);
  google.addEventListener('click',()=>{details.open=false;});
  return details;
 }
 // Close a menu when the visitor clicks elsewhere, without accumulating
 // document-level listeners each time weekly meeting cards are re-rendered.
 document.addEventListener('click',event=>{
  if(event.target.closest('.home-calendar-actions'))return;
  document.querySelectorAll('.home-calendar-actions[open]').forEach(menu=>{menu.open=false;});
 });
 root.divisionHomeCalendarActions=Object.freeze({create});
})(window);
