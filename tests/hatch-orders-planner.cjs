const assert=require('node:assert/strict'),fs=require('node:fs');
const M=require('../public/hatch-orders-math.js');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');

const initial={
 today:'2026-12-08',
 stock:[{key:'1',breed:'Kienyeji',born:'2026-12-06',count:20}],
 brooding:[],
 hatches:[{key:'8',breed:'Kienyeji',set:'2026-12-01',due:'2026-12-22',eggs:100},
          {key:'9',breed:'Kienyeji',set:'2026-11-10',due:'2026-12-01',eggs:200}],
 bookings:[
  {key:'a',date:'2026-12-22',stock:'1',count:40},
  {key:'b',date:'2026-12-25',stock:'1',count:50},
  {key:'c',date:'2026-12-25',count:7,outside:7,outsideConfirmed:false},
  {key:'d',date:'2026-12-25',count:10,outside:10,outsideConfirmed:true},
  {key:'e',stock:'1',count:5}
 ]};
function math(){
 const args={exactAges:{a:0,b:3}};
 const p=M.plan(initial,args);
 const a=p.details.find(x=>x.key==='a'), b=p.details.find(x=>x.key==='b');
 assert.equal(a.assigned,0);
 assert.equal(a.expected,40);
 assert.equal(b.expected,40);
 assert.equal(b.uncovered,10);
 assert.equal(p.totals.uncovered,17);
 assert.equal(p.totals.outsideConfirmed,10);
 assert.equal(p.lots.find(l=>l.key==='1').remaining,0);
 assert.equal(p.undated.length,1);
 assert.equal(p.dataIssues.overdueHatches.length,1);
 assert.equal(p.totals.booked,p.totals.assigned+p.totals.otherStock+p.totals.brooding+p.totals.expected+p.totals.outsideConfirmed+p.totals.uncovered);
 const delayed=structuredClone(initial);delayed.hatches[0].due='2026-12-23';
 const q=M.plan(delayed,args);
 assert.equal(q.details[0].uncovered,40);
 assert.equal(q.details[1].uncovered,50);
 const completed=structuredClone(initial);
 completed.today='2026-12-22';
 completed.hatches[0].actual='2026-12-22';completed.hatches[0].hatched=80;
 completed.stock.push({key:'200',breed:'Kienyeji',born:'2026-12-22',count:80,sourceHatch:'8'});
 const r=M.plan(completed,args);
 assert.equal(r.totals.expected,0);
 assert.equal(r.totals.otherStock,80);
 assert.equal(r.details[1].uncovered,10);
 const trial=M.trial(M.plan({...initial,bookings:[],hatches:[{key:'12',breed:'Sasso',set:'2026-12-01',due:'2026-12-22',eggs:300}]}),
   {date:'2026-12-23',breed:'SaSSo',age:'0-3',count:300});
 assert.deepEqual(trial.count,{stock:0,brooding:0,expected:240});
 assert.equal(trial.uncovered,60);
 const protectedStock=M.plan({...initial,stock:[{key:'1',breed:'Kienyeji',born:'2026-12-01',count:20}],hatches:[],
   bookings:[{key:'later',stock:'1',count:8,date:'2027-01-15'},{key:'nodate',stock:'1',count:7}]},{days:14});
 assert.equal(M.availability(protectedStock,'2026-12-08')[0].stock,5);
 assert.equal(M.trial(protectedStock,{date:'2026-12-08',breed:'Kienyeji',age:'4-7',count:10}).uncovered,5);
}
async function sql(){
 const pg=await PGlite.create();
 const snapshot=()=>pg.query('select public.technestus_hatch_order_snapshot() AS s').then(r=>r.rows[0].s);
 try{
  await pg.exec(`create role anon;create role authenticated;create schema auth;
   create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('test.actor',true),'')::uuid\$\$;
   create function public.can_module(text,boolean) returns boolean language sql stable as
   \$\$select current_setting('test.role',true)='both' OR ($1='sales' AND current_setting('test.role',true)='sales')\$\$;
   create table public.app_records(record_id text,module text,deleted boolean,payload jsonb);
   create table public.technestus_reservations(id bigint,stage text,payload jsonb);
   insert into app_records values ('1','birds',false,'{"activity":"private not exposed","batch":"B1","hatchDate":"2026-12-06","breed":"Sasso","quantity":25}'),('9','birds',true,'{"quantity":900}'),('2','hatches',false,'{"eggsSet":700}'),('3','brooding',false,'{"current":20}');
   insert into technestus_reservations values (5,'open','{"customer":"Sample","quantity":33,"price":12,"outConfirmed":true}'),(6,'closed','{"quantity":40}');
  `);
  await pg.exec(fs.readFileSync(__dirname+'/../supabase/migrations/20261208193000_hatch_order_planner.sql','utf8'));
  await pg.exec("set role anon;set test.actor='10000000-0000-0000-0000-000000000000';set test.role='both';");
  await assert.rejects(snapshot(),/permission denied/);
  await pg.exec("set role authenticated;set test.role='sales';");
  await assert.rejects(snapshot(),/Farm and Sales/);
  await pg.exec("set test.role='both';");
  const r=await snapshot();
  assert.equal(r.bookings.length,1);assert.equal(r.bookings[0].outsideConfirmed,true);
  assert.equal(r.stock[0].count,'25');assert.equal(r.stock.length,1);
  assert.equal(r.hatches[0].eggs,'700');assert.equal(r.brooding[0].count,'20');
  assert.ok(!JSON.stringify(r).includes('private not exposed'));assert.equal(r.bookings[0].price,undefined);
 }finally{await pg.close();}
}
async function ui(){
 const dist=__dirname+'/../dist/';
 const html=fs.readFileSync(dist+'hatch-orders-preview.html','utf8').replace(/<script src="([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync(dist+p,'utf8')+'</script>');
 const dom=new JSDOM(html,{url:'https://technetus-farm-fixture-technestus.vercel.app/hatch-orders-preview.html',runScripts:'dangerously',pretendToBeVisual:true});
 const w=dom.window,d=w.document,q=(s)=>d.querySelector(s);
 const submit=x=>x.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 try{
  for(let i=0;i<12&&!q('#hp-options');i++)await new Promise(r=>setTimeout(r,20));
  assert.ok(q('#hp-options'));assert.match(q('#main').textContent,/240/);
  assert.equal(q('.hp-cards .hp-warn').textContent,'60');
  const age=q('[data-hp-age="6"]');
  age.value='3';age.dispatchEvent(new w.Event('change'));
  assert.equal(q('.hp-cards .hp-warn').textContent,'300');
  const ag=q('[data-hp-age="6"]');
  ag.value='';ag.dispatchEvent(new w.Event('change'));
  const settings=q('#hp-options');settings.elements.rate.value='70';submit(settings);
  assert.equal(q('.hp-cards .hp-warn').textContent,'90');
  const f=q('#hp-trial');
  f.elements.breed.value='sasso';f.elements.age.value='0-3';f.elements.count.value='40';submit(f);
  assert.match(q('.hp-result').textContent,/5 short/);
 }finally{dom.window.close();}
}
(async()=>{math();await sql();await ui();console.log('PASS: strict-age delay, no double supply, later and undated commitments, outsourced confirmation, 300 vs 240, permission checks, preview UI.');})().catch(e=>{console.error(e);process.exitCode=1;});
