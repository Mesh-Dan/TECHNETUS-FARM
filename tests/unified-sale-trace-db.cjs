const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const owner='10000000-0000-4000-8000-000000000001',viewer='10000000-0000-4000-8000-000000000002';
const day=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
const earlier=new Date(Date.now()-12*86400000).toISOString().slice(0,10);
const later=new Date(Date.now()-1*86400000).toISOString().slice(0,10);
(async()=>{
 const db=new PGlite();
 try{
 const rows=async(q,p=[]) => (await db.query(q,p)).rows;
 const out=async(q,p)=> (await rows(q,p))[0]?.v;
 const save=(m,id,p,v=null,d=false)=>out('select public.apply_record_change($1,$2,$3,$4,$5) v',[m,String(id),p,d,v]);
 const change=(act,id,v,data=null,pickup=null)=>out('select public.technestus_reservation_change($1,$2,$3,$4,$5) v',[act,id,v,data,pickup]);
 const direct=(id,stock,qty,lots,p=100,paid=0,inv=null)=>out('select public.technestus_record_direct_sale($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) v',
   [id,stock,qty,JSON.stringify(lots),day,p,'Walk-in demo',paid,'mpesa',20,inv]);
 const buy=(r,when=day)=>out('select public.technestus_outside_lot_add($1,$2,$3,$4,$5,$6,$7) v',['Sample supplier','Sasso',earlier,when,60,2400,r]);
 const options=()=>out('select public.technestus_direct_sale_lots() v');
 const read=(m,id)=>out('select payload v from public.app_records where module=$1 and record_id=$2',[m,String(id)]);
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await rows("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 insert into auth.users values('${owner}'),('${viewer}');`);
 await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
 await db.exec(`insert into public.profiles(id,email,role,active,permissions) values('${owner}','owner@example.invalid','super_admin',true,'{}'),
 ('${viewer}','viewer@example.invalid','employee',true,'{"sales":{"read":true},"farm":{"read":true}}');
 insert into public.app_records(module,record_id,payload) values('sales','11','{"id":11,"item":"Older sale","quantity":7,"total":70}');`);
 const before=await read('sales',11);
 for(const file of [
  '20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql',
  '20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql','20261208040000_month_end_close.sql',
  '20261208193000_hatch_order_planner.sql','20261208200000_customer_portal.sql','20261208210000_customer_quotations.sql','20261208220000_batch_sale_trace.sql',
  '20261209064500_asset_purchase_targets.sql','20261209073000_batch_numbering.sql','20261209192140_customer_service_contracts.sql',
  '20261210210000_duplicate_prevention.sql','20261210211500_unified_sale_trace.sql'
 ]) await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 assert.deepEqual(await read('sales',11),before);
 await login('','anon');await assert.rejects(options,/permission denied/);
 await login(viewer);await assert.rejects(direct(800,null,0,[]),/Sales edit/);
 await login(owner);
 await assert.rejects(save('sales',12,{id:12,date:day,item:'Unlinked new',quantity:2,total:250}),/Unlinked sales/);
 await assert.rejects(save('sales',11,{...before,saleSources:[{kind:'farm',id:18}]} ,1),/source cannot be reassigned/);
 await save('birds',21,{id:21,hatchDate:earlier,breed:'Sasso',quantity:100,intakeReference:'OPEN-001',unitCost:45});
 await save('birds',22,{id:22,hatchDate:later,breed:'Sasso',quantity:100,intakeReference:'OPEN-002',unitCost:45});
 await save('birds',23,{id:23,hatchDate:earlier,breed:'Sasso',quantity:100,intakeReference:'OPEN-003',unitCost:0});
 const l=await buy('L1'),future=await buy('L2',later);
 assert.equal((await options()).find(x=>x.id===l).available,60);
 await save('invoices',51,{id:51,customer:'Walk-in demo',date:day,quantity:10,amount:1000,number:'TINV-TEST-51'});
 await assert.rejects(direct(31,'21',9,[],100,900,'TINV-TEST-51'),/must match/);
 assert.equal((await read('birds',21)).quantity,100);
 assert.equal((await direct(31,'21',10,[],100,1000,'TINV-TEST-51')).saleId,'31');
 const f=await read('sales',31);
 assert.equal(f.saleRef,'SALE-31');assert.equal(f.saleChannel,'direct');assert.equal(f.invoice,'TINV-TEST-51');assert.equal(f.cogs,450);assert.equal(f.directOrderProfit,530);
 assert.equal(f.saleSources[0].quantity,10);assert.equal(f.saleSources[0].ageDays,10);
 assert.equal((await read('birds',21)).quantity,90);
 assert.equal((await direct(31,'21',10,[],100,1000,'TINV-TEST-51')).saleId,'31');assert.equal((await read('birds',21)).quantity,90);
 assert.equal((await direct(31,'21',11,[],100,1000)).status,'conflict');
 await assert.rejects(direct(32,'22',10,[]),/requested age/);
 await assert.rejects(direct(32,'23',10,[]),/unit cost/);
 await assert.rejects(direct(32,'21',10,[{lot:future,quantity:8}]),/already received/);
 assert.equal((await read('birds',21)).quantity,90);
 assert.equal(await read('sales',32),undefined);
 assert.equal((await direct(33,null,0,[{lot:l,quantity:8}])).saleId,'33');
 assert.deepEqual((await read('sales',33)).saleSources.map(x=>[x.kind,x.quantity,x.cost]),[['supplier',8,320]]);
 assert.equal((await direct(34,'21',4,[{lot:l,quantity:6}])).saleId,'34');
 assert.deepEqual((await read('sales',34)).saleSources.map(x=>[x.kind,x.quantity,x.cost]),[['farm',4,180],['supplier',6,240]]);
 assert.equal((await read('birds',21)).quantity,86);
 assert.equal((await options()).find(x=>x.id===l).available,46);
 const b={customer:'Booked demo',date:day,stock:'21',quantity:12,price:100,outside:5,eggs:7,
 eggPrice:45,hatchCosts:0,hatchTransport:0,expectedRate:100,hatched:7,saleable:7,
 outPrice:40,outTransport:0,outOther:0,selling:0,pickupCash:0,deposit:0,target:null,expenses:[],confirmCosts:true,outConfirmed:true};
 assert.equal((await change('create',39,null,b)).status,'ok');
 await assert.rejects(change('close',39,1,{pickupCash:0,paymentMethod:'cash'},day),/Link received supplier batch/);
 await assert.rejects(direct(38,'21',80,[]),/unreserved/);
 assert.equal((await out('select public.technestus_outside_allocate(39,1,$1) v',[JSON.stringify([{lot:l,quantity:5}])])).status,'ok');
 const deposit=await out("select public.technestus_record_reservation_payment(39,901,'deposit',100,'mpesa','TESTCODE1',$1,2) v",[day]);
 assert.equal(deposit.status,'ok');
 await save('invoices',52,{id:52,customer:'Booked demo',date:day,quantity:12,amount:1200,number:'TINV-TEST-52'});
 assert.equal((await change('close',39,3,{pickupCash:200,paymentMethod:'cash',invoice:'TINV-TEST-52'},day)).saleId,'39');
 const rs=await read('sales',39);
 assert.equal(rs.saleChannel,'reservation');assert.equal(rs.reservation_id,'39');assert.equal(rs.invoice,'TINV-TEST-52');assert.equal(rs.paid,300);assert.equal(rs.pickupPayment,200);
 assert.deepEqual(rs.saleSources.map(x=>[x.kind,x.quantity]),[['farm',7],['supplier',5]]);
 assert.equal((await read('birds',21)).quantity,79);assert.equal((await options()).find(x=>x.id===l).available,41);
 assert.equal((await change('close',39,3,{pickupCash:200,paymentMethod:'cash'},day)).saleId,'39');
 assert.equal((await read('birds',21)).quantity,79);
 assert.equal(await out("select new_value->>'saleChannel' v from public.audit_log where module='sales' and record_id='39' and action='create'"),'reservation');
 assert.equal(await out("select has_schema_privilege('authenticated','technestus_sale_trace_private','USAGE') v"),false);
 console.log('Sale trace database: direct farm, supplier and mixed sources, reservation and deposit, stock holds, atomic rollback, retries, audit, and untouched legacy sales passed.');
 }finally{await db.close()}
})().catch(e=>{console.error(e.message,e.stack);process.exitCode=1});
