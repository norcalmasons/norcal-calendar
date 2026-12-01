import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(p,'utf8');
const routes=[1,2,3,4,10];
const home=read('index.html'),template=read('division-page.js'),nav=read('script.js'),header=read('shared/header.js'),weekly=read('home-weekly.js');
for(const s of [template,nav,header,weekly])new vm.Script(s);
for(const id of routes){
 const path='/division/'+id+'/';
 const page=read('division/'+id+'/index.html');
 assert.ok(home.includes('href="'+path+'"'));
 assert.ok(nav.includes("href:'"+path+"'"));
 assert.ok(header.includes('href="'+path+'"'));
 assert.ok(page.includes('data-public-division="'+id+'"'));
 assert.ok(page.includes('/division-page.js?v=1'));
 assert.ok(page.indexOf('/division-page.js')<page.indexOf('/home-weekly.js'));
 let main={dataset:{publicDivision:String(id)},innerHTML:''};
 vm.runInNewContext(template,{document:{querySelector:()=>main}});
 assert.match(main.innerHTML,/id="events"/);
 assert.match(main.innerHTML,/id="about"/);
 assert.match(main.innerHTML,/id="division-availability"/);
 assert.ok(!main.innerHTML.includes('DIVISION_NAME'));
}
assert.ok(weekly.includes('if(fixedDivision)selected=fixedDivision'));
assert.ok(weekly.includes('Array.isArray(lodge.occurrence_dates)'));
assert.ok(!home.includes('District Inspectors report to the Assistant Grand Lecturer'));
console.log('Division routes, shared template, fixed scope, navigation and server schedule wiring passed');
