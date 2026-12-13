const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const owner='10000000-0000-4000-8000-000000000001',employee='10000000-0000-4000-8000-000000000002';
(async()=>{
 const db=new PGlite();
 try{
 const rows=async(q,p=[]) => (await db.query(q,p)).rows;
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
 insert into auth.users values('${owner}'),('${employee}');`);
 await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
 await db.exec(`insert into public.profiles(id,email,role,active,permissions) values
 ('${owner}','owner@example.test','super_admin',true,'{}'),
 ('${employee}','staff@example.test','employee',true,'{"investors":{"read":true,"write":true}}');`);
 for(const n of [
 '20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql','20261208020000_reservation_payments.sql',
 '20261208030000_batch_chain.sql','20261208040000_month_end_close.sql','20261208193000_hatch_order_planner.sql',
 '20261208200000_customer_portal.sql','20261208210000_customer_quotations.sql','20261208220000_batch_sale_trace.sql',
 '20261209064500_asset_purchase_targets.sql','20261209073000_batch_numbering.sql','20261209192140_customer_service_contracts.sql',
 '20261210210000_duplicate_prevention.sql','20261210211500_unified_sale_trace.sql','20261213175300_investment_test_cleanup.sql'
 ])await db.exec(fs.readFileSync('supabase/migrations/'+n,'utf8'));
 const seed=(m,id,p)=>rows('insert into public.app_records(module,record_id,payload) values($1,$2,$3)',[m,id,p]);
 const day='2026-12-10', closed='2026-11-01';
 await seed('investors','11',{investorId:'Person A'});
 await seed('investors','12',{investorId:'Person B'});
 await seed('investments','21',{agreementId:'Linked',investorId:'Person A',receivedDate:day,principal:100});
 await seed('investments','22',{agreementId:'Sample',investorId:'Person B',receivedDate:day,principal:50});
 await seed('investments','23',{agreementId:'Old',receivedDate:closed,principal:600});
 await seed('repayments','31',{agreementId:' linked ',date:day,paymentId:'Linked pay',amount:40});
 await seed('repayments','32',{agreementId:'Orphan',date:day,paymentId:'Sample pay',amount:50});
 await seed('repayments','33',{date:day,paymentId:'Posted',amount:90});
 await seed('expenses','41',{reference:' posted ',amount:90,date:day});
 await db.exec(`with event as (insert into public.technestus_month_end_events(event_kind,month_end,actor,note)
 values('close','2026-11-30','${owner}','Fixture month close') returning id)
 update public.technestus_month_end_state set closed_through='2026-11-30', active_close_id=(select id from event)`);
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await rows("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 const rm=(m,id,ref,v=1,why='Fictional onboarding test')=>rows('select public.technestus_remove_investment_test($1,$2,$3,$4,$5) v',[m,id,v,ref,why]).then(x=>x[0].v);
 await login('', 'anon');
 await assert.rejects(rm('repayments','32','REMOVE Sample pay'),/permission denied/);
 await login(employee);
 await assert.rejects(rm('repayments','32','REMOVE Sample pay'),/Only the Super Admin/);
 await login(owner);
 await assert.rejects(rm('expenses','41','REMOVE posted'),/Select an entry/);
 await assert.rejects(rm('repayments','32','wrong'),/confirmation/);
 await assert.rejects(rm('repayments','32','REMOVE Sample pay',1,'short'),/short reason/);
 await assert.rejects(rm('repayments','32','REMOVE Sample pay',2),/record changed/);
 await assert.rejects(rm('repayments','31','REMOVE Linked pay'),/linked to an agreement/);
 await assert.rejects(rm('repayments','33','REMOVE Posted'),/matching financial reference/);
 await assert.rejects(rm('investments','21','REMOVE Linked'),/linked repayments/);
 await assert.rejects(rm('investments','23','REMOVE Old'),/This month is closed/);
 await assert.rejects(rm('investors','11','REMOVE Person A'),/linked agreements/);
 assert.deepEqual(await rm('repayments','32','REMOVE Sample pay'),{status:'ok',version:2});
 await assert.rejects(rm('repayments','32','REMOVE Sample pay'),/record changed/);
 assert.deepEqual(await rm('investments','22','REMOVE Sample'),{status:'ok',version:2});
 assert.deepEqual(await rm('investors','12','REMOVE Person B'),{status:'ok',version:2});
 assert.deepEqual((await rows("select record_id from public.app_records where deleted order by record_id")).map(x=>x.record_id),['12','22','32']);
 const log=await rows("select action,old_value,new_value from public.audit_log order by id");
 assert.equal(log.length,3);
 assert.ok(log.every(x=>x.action==='delete'&&x.new_value.testCleanup.reason==='Fictional onboarding test'));
 assert.equal(log[0].old_value.amount,50);
 console.log('Test-only removal: role, version, confirmation, linked postings, closed period, audit and isolated soft deletes passed.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
