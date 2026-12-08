const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../public/batch-budget-math.js'),{JSDOM}=require('jsdom'),{PGlite}=require('@electric-sql/pglite');
const root=path.resolve(__dirname,'..');
function math(){
 const fixture={hatches:[{id:1,saleable:80,moved:75,eggCost:'2900',hatchCost:0}],brooding:[{hatch:'1',count:10,feed:580,med:0,other:0}],
  expenses:[{hatch:1,amount:150},{lot:4,amount:8000}],outside:[{id:4,count:20,cost:2000}],
  stock:[{hatch:1,unit:55}],orders:[{hatch:1,farmCost:5000}]};
 const h=M.compare(fixture,'hatch','1',{eggs:280000,hatch:0,brooding:50000,units:85});
 assert.equal(h.plannedTotal,330000);assert.equal(h.actualTotal,363000);assert.equal(h.variance,18000);
 assert.equal(h.lines.find(r=>r.key==='hatch').actual,0);assert.equal(h.lines.find(r=>r.key==='brooding').coverage,'partial');
 assert.equal(h.lines.find(r=>r.key==='other').planned,null);
 const o=M.compare(fixture,'outside',4,{landed:185000});
 assert.equal(o.variance,15000);assert.equal(o.actualTotal,1000000);
 const unopened=M.compare({hatches:[{id:2,saleable:null,moved:0}],brooding:[],expenses:[]},'hatch',2,{eggs:0});
 assert.equal(unopened.plannedTotal,0);assert.equal(unopened.actualTotal,null);assert.equal(unopened.variance,null);
 const direct=M.compare({hatches:[{id:2,saleable:25,moved:25,eggCost:100,hatchCost:0}],brooding:[],expenses:[]},'hatch',2,{brooding:0});
 assert.equal(direct.lines.find(r=>r.key==='brooding').actual,0);
 assert.equal(direct.lines.find(r=>r.key==='other').actual,null);
 assert.equal(M.input('0'),0);assert.equal(M.input(''),null);assert.equal(M.input('1.05'),105);
 assert.ok(Number.isNaN(M.input('1.005')));
}
async function sql(){
 const db=await PGlite.create();
 const uid='10000000-0000-0000-0000-000000000002';
 const x=(q,p=[])=>db.query(q,p).then(r=>r.rows[0]?.x);
 const save=(id,v,body,kind='hatch')=>x('select public.technestus_batch_budget_save($1,$2,$3,$4) x',[kind,id,v,JSON.stringify(body)]);
 const read=()=>x('select public.technestus_batch_budgets_read() x');
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values('${uid}');
  create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('fixture.actor',true),'')::uuid\$\$;
  create function public.can_module(text,boolean) returns boolean language sql stable as \$\$select case current_setting('fixture.access',true)
    when 'edit' then true when 'view' then not $2 when 'farm' then $1 not in ('sales','expenses') else false end\$\$;
  create table public.app_records(module text,record_id text,deleted boolean);insert into public.app_records values('hatches','7',false),('hatches','8',true);
  create table public.technestus_outside_lots(id bigint);insert into public.technestus_outside_lots values(5);`);
  await db.exec(fs.readFileSync(root+'/supabase/migrations/20261208231000_batch_budgets.sql','utf8'));
  await db.exec(`set role anon;set fixture.actor='${uid}';set fixture.access='edit';`);
  await assert.rejects(read(),/permission denied/);
  await db.exec("set role authenticated;set fixture.access='farm';");
  await assert.rejects(read(),/Farm, Sales/);
  await db.exec("set fixture.access='view';");
  assert.deepEqual(await read(),[]);
  await assert.rejects(save('7',0,{eggs:0}),/Accounting edit/);
  await assert.rejects(db.query('select * from public.technestus_batch_budgets'),/permission denied/);
  await db.exec("set fixture.access='edit';");
  await assert.rejects(save('8',0,{eggs:0}),/existing hatch/);
  await assert.rejects(save('7',0,{landed:1}),/Unexpected/);
  await assert.rejects(save('7',0,{eggs:-1}),/nonnegative/);
  await assert.rejects(save('7',0,{units:0}),/planned chick count/);
  const initial=await save('7',0,{eggs:0,brooding:null,units:80});
  assert.equal(initial.status,'ok');assert.equal(initial.version,1);
  assert.equal(initial.body.eggs,0);assert.equal(initial.body.brooding,null);
  assert.equal((await save('7',0,{eggs:22})).status,'conflict');
  const change=await save('7',1,{eggs:5000});
  assert.equal(change.version,2);assert.equal(change.firstSavedAt,initial.firstSavedAt);
  assert.equal((await save('5',0,{landed:200000},'outside')).status,'ok');
  assert.equal((await read()).length,2);
 }finally{await db.close();}
}
async function browser(){
 const p=root+'/public/';
 const html=fs.readFileSync(p+'batch-budget-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,f)=>'<script>'+fs.readFileSync(p+f,'utf8')+'</script>');
 const dom=new JSDOM(html,{url:'https://technetus-farm-demo-technestus.vercel.app/batch-budget-preview.html',runScripts:'dangerously',
  pretendToBeVisual:true,beforeParse(w){w.confirm=()=>true;}});
 try{
   const w=dom.window,d=w.document,q=f=>d.querySelector(f),pause=()=>new Promise(r=>setTimeout(r,35));
   await pause();
   assert.match(q('.bb-metrics').textContent,/370.00/);
   const form=q('#bb-form');form.elements.eggs.value='0';form.elements.hatch.value='';
   form.dispatchEvent(new w.Event('input',{bubbles:true}));assert.match(q('.bb-metrics').textContent,/650.00/);
   form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
   await pause();assert.match(q('#bb-status').textContent,/Budget saved/);assert.equal(q('#bb-form').elements.eggs.value,'0.00');
   const sel=q('#bb-target');sel.value='hatch:48';sel.dispatchEvent(new w.Event('change'));
   assert.match(q('.bb-table').textContent,/not recorded/);
   q('#bb-target').value='outside:20';q('#bb-target').dispatchEvent(new w.Event('change'));
   assert.match(q('.bb-table').textContent,/Supplier landed cost/);
 }finally{dom.window.close();}
}
(async()=>{math();await sql();await browser();console.log('PASS: comparable costs, missing vs zero, hatch and supplier lots, SQL permission and version protections, browser draft/save');})().catch(e=>{console.error(e);process.exitCode=1;});
