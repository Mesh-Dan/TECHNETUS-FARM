const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');
const sql=fs.readFileSync('supabase/migrations/20261209043500_technestus_feeding.sql','utf8');
const ids=['00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003'];
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.user',true),'')::uuid$$;
   create table public.profiles(id uuid primary key,role text,active boolean,permissions jsonb,write_permissions text[]);
   create table public.app_records(module text,record_id text,payload jsonb,deleted boolean);
   insert into profiles values ('${ids[0]}','super_admin',true,'{}',null),('${ids[1]}','employee',true,'{"farm":{"read":true,"write":true}}',null),('${ids[2]}','employee',false,'{}',null);
   insert into app_records values('birds','stock1','{"batch":"S1","quantity":80}',false),('brooding','empty','{"batch":"B1","current":0}',false);`);
  await db.exec(sql);
  const login=async n=>{await db.exec('reset role');await db.query("select set_config('app.user',$1,false)",[ids[n]]);await db.exec('set role authenticated');};
  const read=async()=> (await db.query('select public.technestus_feeding_read() as r')).rows[0].r;
  const post=(n,kind,kg,cost=null,batch=null,note='')=>db.query("select public.technestus_feeding_post($1,$2,date '2001-01-01',$3,$4,$5,$6,$7,$8)",['00000000-0000-0000-0001-'+String(n).padStart(12,'0'),kind,kind==='expense'?null:'Chick mash',kg,cost,batch?.[0]??null,batch?.[1]??null,note]);
  await login(0);await post(1,'receive',50,3600);await post(1,'receive',50,3600);
  await post(2,'receive',50,4400);await post(3,'reorder',20);
  await post(4,'expense',0,300,null,'Transport');await post(4,'expense',0,300,null,'Transport');
  assert.equal((await read()).stock[0].kg,100);assert.equal((await read()).spending.extras,300);
  assert.deepEqual((await read()).batches.map(x=>x.id),['stock1']);
  await login(1);
  await assert.rejects(post(5,'receive',10,100),/Accounting edit/);
  await assert.rejects(post(5,'reorder',99),/Accounting edit/);
  await post(6,'issue',80,null,['birds','stock1']);
  await assert.rejects(post(7,'issue',21,null,['birds','stock1']),/Not enough feed/);
  await assert.rejects(post(8,'issue',5,null,['brooding','empty']),/Choose an active/);
  const staff=await read();assert.equal(staff.stock[0].kg,20);assert.equal(staff.stock[0].reorder,20);
  assert.equal(staff.stock[0].cost,null);assert.equal(staff.totals[0].cost,null);assert.equal(staff.spending,null);
  assert.ok(staff.moves.every(x=>x.kind!=='expense'));
  await login(0);const admin=await read();assert.equal(admin.stock[0].cost,1600);
  assert.equal(admin.totals[0].cost,6400);assert.equal(admin.spending.purchases,8000);
  await login(2);await assert.rejects(read(),/access denied/);
  await db.exec('reset role; set role anon');await assert.rejects(read(),/permission denied/);
 }finally{await db.close();}
 const doc=new JSDOM('<main id="feed-demo-main"></main><p id="feed-demo"></p>',{url:'https://technetus-farm-fixture-technestus.vercel.app/',runScripts:'outside-only'});
 const w=doc.window,d=w.document;const wait=()=>new Promise(resolve=>setTimeout(resolve,20));
 try{
  w.structuredClone=structuredClone;
  w.eval(fs.readFileSync('dist/feeding.js','utf8'));w.eval(fs.readFileSync('dist/feeding-preview.js','utf8'));
  const form=(action)=>d.querySelector('[data-feed-action='+action+']');
  async function submit(action,values){const el=form(action);for(const [k,v] of Object.entries(values))el.elements[k].value=v;
   el.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait();}
  await wait();
  assert.match(d.querySelector('.feed-alert').textContent,/Growers mash/);
  await submit('issue',{feed:'Chick mash',batch:0,kg:40});
  assert.match(d.querySelector('.feed-alert').textContent,/Chick mash \(10 kg left\)/);
  assert.match(d.body.textContent,/DEMO-B01/);
  await submit('expense',{cost:300,note:'Transport'});assert.match(d.body.textContent,/Transport/);
  await submit('reorder',{feed:'Chick mash',kg:5});assert.doesNotMatch(d.querySelector('.feed-alert').textContent,/Chick mash/);
  await submit('receive',{feed:'Growers mash',kg:10,cost:800,note:'Fixture supply'});assert.equal(d.querySelector('.feed-alert'),null);
 }finally{w.close();}
 console.log('PASS feed: transactional stock, threshold, batch costing, expense deduplication, permissions and preview forms.');
})().catch(e=>{console.error(e);process.exitCode=1;});
