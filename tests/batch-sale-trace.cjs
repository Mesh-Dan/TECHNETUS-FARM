const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');
const M=require('../public/batch-sales-math.js');
const migrations='supabase/migrations/';
const admin='10000000-0000-4000-8000-000000000001', reader='10000000-0000-4000-8000-000000000002';
const files=['20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql','20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql',
 '20261208040000_month_end_close.sql','20261208193000_hatch_order_planner.sql','20261208200000_customer_portal.sql','20261208210000_customer_quotations.sql','20261208220000_batch_sale_trace.sql'];
async function test(){
 const db=await PGlite.create();
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('test.user',true),'')::uuid\$\$;
 insert into auth.users values('${admin}'),('${reader}');`);
 await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
 await db.exec(`insert into public.profiles(id,email,full_name,role,permissions) values
 ('${admin}','owner@example.invalid','Fixture admin','super_admin','{}'),('${reader}','reader@example.invalid','Sales fixture','employee','{"sales":{"read":true}}');`);
 for(const f of files)await db.exec(fs.readFileSync(migrations+f,'utf8'));
 const out=async(q,p=[])=> (await db.query(q,p)).rows[0].x;
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 const record=(m,id,p,v=null)=>out('select public.apply_record_change($1,$2,$3,false,$4) x',[m,String(id),p,v]);
 const move=(id,to,n)=>out('select public.technestus_move_chicks($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) x',[id,'hatches','2',to,n,d(-22),'Sample house',20,null,200]);
 const res=(a,id,v,p,day=null)=>out('select public.technestus_reservation_change($1,$2,$3,$4,$5) x',[a,id,v,p,day]);
 const sale=(id,n,price,day,fee=0)=>out('select public.technestus_farm_batch_quick_sale($1,$2,$3,$4,$5,$6,$7,$8,$9) x',[id,'4',day,n,price,'Test buyer',0,'cash',fee]);
 const read=()=>out('select public.technestus_batch_trace_read() x');
 const d=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 await login(admin);
 await record('eggs',1,{id:1,batch:'E1',quantity:25,unitCost:28,date:d(-50)});
 await record('hatches',2,{id:2,batch:'H1',breed:'Kienyeji',eggBatchId:1,eggsSet:25,hatched:20,actualHatchDate:d(-22)});
 assert.equal((await move(4,'birds',20)).cost,900);
 await record('expenses',5,{id:5,date:d(-1),amount:100,category:'Other',description:'Extra cost'});
 await out('select public.technestus_batch_expense_link($1,$2,$3) x',['5','hatch','2']);
 await assert.rejects(out('select public.technestus_batch_expense_link($1,$2,$3) x',['5','hatch','2']),/already linked/);
 const p={customer:'Sample buyer',date:d(-1),stock:'4',quantity:12,price:140,outside:3,eggs:0,eggPrice:0,hatchCosts:0,hatchTransport:0,expectedRate:0,
 hatched:null,saleable:null,outPrice:80,outTransport:0,outOther:0,selling:60,pickupCash:0,deposit:0,target:null,expenses:[],confirmCosts:true,outConfirmed:true};
 assert.equal((await res('create',200,null,p)).version,1);
 await assert.rejects(sale(111,12,100,d(-19)),/Not enough unreserved/);
 assert.equal((await sale(111,8,100,d(-19),20)).saleId,'111');
 assert.equal((await sale(111,8,100,d(-19),20)).saleId,'111');
 await assert.rejects(res('close',200,1,{pickupCash:0},d(-1)),/Link received supplier/);
 const receive=(supplier,ref,qty,total)=>out('select public.technestus_outside_lot_add($1,$2,$3,$4,$5,$6,$7) x',[supplier,'Sasso',d(-5),d(-3),qty,total,ref]);
 const lot1=await receive('Farm X','R1',2,150),lot2=await receive('Farm Y','R2',1,80);
 const assign=async(a)=>out('select public.technestus_outside_allocate($1,$2,$3) x',[200,1,JSON.stringify(a)]);
 await assert.rejects(assign([{lot:lot1,quantity:3}]),/Not enough free/);
 assert.equal((await assign([{lot:lot1,quantity:2},{lot:lot2,quantity:1}])).cost,230);
 assert.equal((await res('close',200,2,{pickupCash:0},d(-1))).saleId,'200');
 assert.equal((await sale(112,3,150,d(-1))).saleId,'112');
 const data=await read(), r=M.report(data); const h=r.farm[0];
 assert.equal(h.final,true);assert.equal(h.sold,20);assert.deepEqual(h.sales.map(s=>s.age),[3,21,21]);
 assert.equal(h.finalMargin,144500);
 assert.equal(r.groups[0].final,true);
 assert.ok(r.bought.every(b=>b.final));assert.deepEqual(r.bought.map(l=>l.sold).sort(),[1,2]);
 assert.equal(r.bought.reduce((n,l)=>n+l.revenue,0),42000);
 await login(reader);await assert.rejects(read,/Farm, Sales and Accounting/);
 await login('','anon');await assert.rejects(read,/permission denied/);
 }finally{await db.close();}
}
async function ui(){
 const html=fs.readFileSync('dist/batch-sales-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync('dist/'+p,'utf8')+'</script>');
 const dom=new JSDOM(html,{url:'https://technetus-farm-test-technestus.vercel.app/batch-sales-preview.html',runScripts:'dangerously',pretendToBeVisual:true});
 try{
  await new Promise(r=>setTimeout(r,40));const d=dom.window.document;
  d.querySelector('[data-bst-action=group]').click();
  assert.match(d.querySelector('.bst-report').textContent,/Sold out · final egg-batch report/);
  assert.match(d.querySelector('.bst-report').textContent,/21 days/);
  assert.match(d.querySelector('.bst-report').textContent,/7,500.00/);
  d.querySelector('[data-bst-action=back]').click();
  d.querySelector('[data-id="outside:20"]').click();
  assert.match(d.querySelector('.bst-report').textContent,/Sample outside supplier/);
  assert.match(d.querySelector('.bst-report').textContent,/500.00/);
 }finally{dom.window.close();}
}
(async()=>{await test();await ui();console.log('PASS: linked sales at different ages, supplier splits, no duplicate posting, cost margin, expenses, sold-out reports and permission isolation');})().catch(e=>{console.error(e);process.exitCode=1;});
