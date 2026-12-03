import { firstPacificFullMoon } from '../supabase/functions/_shared/meeting-moon.mjs';
import { createMeetingMatcher, occurrenceDates } from '../supabase/functions/_shared/meeting-recurrence.mjs';
const reference=['2027-01-22','2027-02-20','2027-03-22','2027-04-20','2027-05-20','2027-06-18','2027-07-18','2027-08-17','2027-09-15','2027-10-15','2027-11-13','2027-12-13']; // Griffith Observatory / USNO, Pacific Time
for(let m=0;m<12;m++)if(firstPacificFullMoon(2027,m)!==reference[m])throw Error('Moon date mismatch: '+m);
const matches=createMeetingMatcher(firstPacificFullMoon);
const dates=occurrenceDates({day:'Thu on or after first full moon',notes:'Feb, May, Aug, Nov only'},'2027-01-01','2027-12-31',matches);
if(dates.join(',')!=='2027-02-25,2027-05-20,2027-08-19,2027-11-18')throw Error('Harmony mismatch');
console.log('Astronomy Engine verified against 2027 USNO Pacific dates');
