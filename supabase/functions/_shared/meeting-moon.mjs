import { SearchMoonPhase } from 'npm:astronomy-engine@2.1.19';
import { pacificCivilDate } from './meeting-recurrence.mjs';
// Start before the first local midnight and discard any phase in the preceding month.
export function firstPacificFullMoon(year,month){
 const monthKey=String(year)+'-'+String(month+1).padStart(2,'0');
 let start=new Date(Date.UTC(year,month,1,0,0,0)-86400000);
 for(let i=0;i<3;i++){
  const phase=SearchMoonPhase(180,start,35);
  if(!phase)throw Error('Full moon calculation failed');
  const day=pacificCivilDate(phase.date);
  if(day.slice(0,7)===monthKey)return day;
  if(day.slice(0,7)>monthKey)return null;
  start=new Date(phase.date.getTime()+86400000);
 }
 throw Error('Unable to resolve first full moon');
}
