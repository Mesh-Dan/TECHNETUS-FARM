const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const owner='10000000-0000-4000-8000-000000000001';
const outsider='10000000-0000-4000-8000-000000000002';
const day=new Date(Date.now()-86400000).toISOString().slice(0,10);
const mig=n=>fs.readFileSync('supabase/migrations/'+n,'utf8');
(async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 insert into auth.users values('${owner}'),('${outsider}');`);
 await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
 await db.exec(`insert into public.profiles(id,email,role,active) values('${owner}','sample@demo.invalid','super_admin',true),
 ('${outsider}','reader@demo.invalid','employee',true);
 insert into public.app_records(module,record_id,payload) values('hatches','13','{"id":13,"batch":"Legacy","eggsSet":50,"setDate":"2026-11-03"}'),
 ('investors','900','{"id":900,"investorId":"OLD-ID","phone":"0700000000"}'),
 ('investors','901','{"id":901,"investorId":"old-id","phone":"0700000000"}');`);
 for(const f of [
 '20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql',
 '20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql','20261208040000_month_end_close.sql',
 '20261208193000_hatch_order_planner.sql','20261208200000_customer_portal.sql','20261208210000_customer_quotations.sql','20261208220000_batch_sale_trace.sql','20261209064500_asset_purchase_targets.sql','20261209073000_batch_numbering.sql','20261209192140_customer_service_contracts.sql',
 '20261210210000_duplicate_prevention.sql'
 ])await db.exec(mig(f));
 const rows=async(q,p=[]) => (await db.query(q,p)).rows;
 const out=async(q,p)=> (await rows(q,p))[0].v;
 const save=(m,id,p,v=null,d=false)=>out('select public.apply_record_change($1,$2,$3,$4,$5) v',[m,String(id),p,d,v]);
 const change=(act,id,v,data=null,pickup=null)=>out('select public.technestus_reservation_change($1,$2,$3,$4,$5) v',[act,id,v,data,pickup]);
 const pay=(id,ref,ver=1)=>out("select public.technestus_record_reservation_payment(200,$1,'deposit',100,'mpesa',$2,$3,$4) v",[id,ref,day,ver]);
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await rows("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 const check=(...args)=>assert.rejects(save(...args),/Duplicate check:/);
 await login(owner);
 assert.equal((await save('investors',900,{id:900,investorId:'OLD-ID',phone:'0700000000',notes:'existing record stays editable'},1)).status,'ok');
 await check('investors',903,{id:903,investorId:'  Old-ID  '});
 assert.equal((await save('hatches',13,{id:13,eggsSet:50,setDate:'2026-11-03',notes:'Old batch'},1)).status,'ok');
 await save('eggs',20,{id:20,quantity:100,unitCost:30,date:day});
 const h=(id,q)=>({id,eggBatchId:20,eggsSet:q,setDate:day});
 await save('hatches',21,h(21,65)); await check('hatches',22,h(22,65));
 await save('hatches',23,h(23,35)); await check('eggs',20,{id:20,quantity:99},1);
 await check('eggs',20,null,1,true);
 await check('hatches',24,{id:24,eggBatchId:999,eggsSet:10,setDate:day});
 assert.equal((await save('hatches',23,{...h(23,35),hatched:20,actualHatchDate:day},1)).status,'ok');
 assert.equal((await save('hatches',21,h(21,60),1)).status,'ok');
 await save('hatches',25,h(25,5));
 const b={customer:'Demo',date:day,stock:'30',quantity:5,price:100,outside:0,
 eggs:10,eggPrice:28,hatchCosts:80,hatchTransport:10,expectedRate:70,hatched:7,saleable:7,
 outPrice:0,outTransport:0,outOther:0,selling:0,pickupCash:0,deposit:0,target:null,expenses:[],confirmCosts:true,outConfirmed:false};
 await check('birds',29,{id:29,quantity:40,batch:'manual demo',breed:'Demo',unitCost:10});
 await save('birds',30,{id:30,intakeReference:'Delivery Z-99',quantity:40,batch:'manual demo',breed:'Demo',unitCost:10});
 await check('brooding',302,{id:302,intakeReference:' delivery  z-99 ',quantity:40});
 await save('brooding',303,{id:303,intakeReference:'Delivery Z-100',quantity:40});
 assert.equal((await change('create',200,null,b)).status,'ok');
 await check('sales',199,{id:199,saleReference:'RES-200',date:day,total:500});
 assert.equal((await pay(201,'MPESA-EXAMPLE')).status,'ok');
 assert.equal((await pay(201,'MPESA-EXAMPLE')).status,'ok');
 const posted=x=>({id:x,date:day,reference:' \tMpEsA-eXample  ',description:'sample',lines:[{account:'1010',debit:100,credit:0},{account:'1100',debit:0,credit:100}]});
 await check('journals',31,posted(31));
 await save('receipts',32,{id:32,number:'TRC-32',reference:'mpesa-example',date:day,amount:100,method:'M-Pesa'});
 await check('receipts',33,{id:33,number:'TRC-33',reference:' MPESA-Example ',date:day,amount:100});
 await save('invoices',40,{id:40,number:'TINV-40',customer:'Demo',date:day,amount:200});
 await check('sales',42,{id:42,customer:'Someone else',invoice:'TINV-40',date:day,total:200});
 await save('sales',41,{id:41,customer:'Demo',invoice:' tinv-40 ',date:day,total:200,saleReference:'ORD-41'});
 assert.equal(await out("select payload->>'invoice' v from app_records where module='sales' and record_id='41'"),'TINV-40');
 await check('sales',42,{id:42,customer:'Demo',invoice:'TINV-40',date:day,total:200});
 await check('sales',43,{id:43,customer:'Demo',date:day,total:200,saleReference:' ord-41 '});
 await save('sales',44,{id:44,customer:'Demo',date:day,total:200,saleReference:'ORD-44'});
 await check('invoices',40,null,1,true);
 await save('invoices',45,{id:45,number:'TINV-45',customer:'Demo',date:day,amount:400});
 await check('receipts',46,{id:46,number:'TRC-46',invoice:'TINV-45',date:day,amount:100,reference:'MPESA-Example'});
 await save('receipts',47,{id:47,number:'TRC-47',invoice:'TINV-45',date:day,amount:100,reference:'MPESA-OTHER'});
 await check('sales',48,{id:48,customer:'Demo',invoice:'TINV-45',date:day,total:400});
 await check('journals',49,{...posted(49),reference:'MPESA-OTHER'});
 const uuid=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const asset=(num,act,target,body)=>out('select public.technestus_asset_target_write($1,$2,$3,$4) v',[uuid(num),act,target,body]);
 const target=await asset(510,'create',null,{name:'Demo asset',supplier:'Supplier',cost:'1000'});
 const assetPay=reference=>({date:day,amount:'100',method:'mpesa',reference});
 await assert.rejects(asset(511,'payment',target,assetPay('mpesa-example')),/Duplicate check:/);
 await asset(512,'payment',target,assetPay('ASSET-CODE'));
 await asset(512,'payment',target,assetPay('ASSET-CODE'));
 await check('journals',513,{...posted(513),reference:'asset-code'});
 const service=(act,id,p,ver)=>out('select public.technestus_service_change($1,$2,$3,$4) v',[act,id,p,ver]);
 const serviceData={requestId:uuid(520),kind:'hatch',source:'customer_eggs',customer:'Demo service',contact:'sample@example.invalid',breed:'Sasso',
   quantity:25,eggPrice:0,servicePrice:10,transport:0,upfront:0,terms:'Balance on collection',startDate:day};
 const contract=await service('create',null,serviceData,null);
 const sameContract=await service('create',null,serviceData,null);
 assert.equal(contract.id,sameContract.id);
 const paymentData={date:day,amount:50,reference:'ASSET-CODE'};
 await assert.rejects(service('payment',contract.id,paymentData,contract.version),/Duplicate check:/);
 await service('payment',contract.id,{...paymentData,reference:'SERVICE-CODE'},contract.version);
 await save('journals',521,{...posted(521),reference:'service-code',lines:[{account:'1010',debit:50,credit:0},{account:'4000',debit:0,credit:50}]});
 await check('journals',522,{...posted(522),reference:'SERVICE-CODE'});
 await assert.rejects(pay(212,'service-code',2),/Duplicate check:/);
 await save('payables',61,{id:61,billId:'ABC-1',supplier:'Demo supplier',date:day,amount:500});
 await check('payables',62,{id:62,billId:'abc-1',supplier:' Demo Supplier ',date:day,amount:500});
 await save('payables',63,{id:63,billId:'abc-1',supplier:'Second supplier',date:day,amount:500});
 await save('journals',67,{...posted(67),reference:'NEW-JOURNAL'});
 await assert.rejects(pay(202,'new-journal',2),/Duplicate check:/);
 assert.equal((await change('close',200,2,{pickupCash:0,paymentMethod:'cash'},day)).status,'ok');
 assert.equal((await change('close',200,2,{pickupCash:0,paymentMethod:'cash'},day)).status,'ok');
 assert.equal(await out("select count(*)::int v from app_records where module='sales' and record_id='200'"),1);
 assert.equal(await out("select count(*)::int v from app_records where module='journals' and payload->>'reservationPaymentKind'='deposit'"),1);
 assert.equal(await out("select has_schema_privilege('authenticated','technestus_duplicate_private','USAGE') v"),false);
 await login(outsider);await assert.rejects(save('sales',70,{id:70,saleReference:'untrusted',date:day}),/Not authorized|Access denied/);
 console.log('Duplicate guards: source egg balances, legacy edits, normalized invoice/sale/bill references, nonposting receipts, bidirectional ledger/payment checks, pickup retries and permissions passed.');
 } finally {await db.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
