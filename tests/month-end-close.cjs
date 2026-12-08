const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const admin='10000000-0000-4000-8000-000000000001',reader='10000000-0000-4000-8000-000000000002';
async function run(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 insert into auth.users values('${admin}'),('${reader}');`);
 await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
 await db.exec(`insert into public.profiles(id,email,full_name,role,permissions) values
 ('${admin}','owner@example.invalid','Sample owner','super_admin','{}'),
 ('${reader}','reader@example.invalid','Sample staff','employee','{"accounting":{"read":true,"write":true}}');`);
 for(const f of ['20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql','20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql','20261208040000_month_end_close.sql'])
   await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 const sql=async(q,p=[])=>(await db.query(q,p)).rows;
 const out=async(q,p)=>(await sql(q,p))[0].out;
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 const save=(m,id,x,v=null,d=false)=>out('select public.apply_record_change($1,$2,$3,$4,$5) as out',[m,String(id),x,d,v]);
 const read=end=>out('select public.technestus_month_end_read($1) as out',[end??null]);
 const close=(end,prior,cash,bank,books=50,physical=50)=>out('select public.technestus_month_end_change($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as out',['close',end,prior,cash,bank,books,physical,'Sample evidence','Reconciled for the fixture',true]);
 const reopen=(end,prior,note)=>out('select public.technestus_month_end_change(p_action=>$1,p_end=>$2,p_expected=>$3,p_note=>$4) as out',['reopen',end,prior,note]);
 const dates=(await sql(`select (date_trunc('month',now() at time zone 'Africa/Nairobi')::date-1)::text last,
  (date_trunc('month',now() at time zone 'Africa/Nairobi')::date-2)::text prior_day,
  (date_trunc('month',now() at time zone 'Africa/Nairobi')::date)::text next,
  (date_trunc('month',now() at time zone 'Africa/Nairobi')-interval '1 month 1 day')::date::text earlier`))[0];
 const {last,prior_day,next,earlier}=dates;
 await login(admin);
 assert.equal((await read()).cutoff,null);
 assert.equal((await close(earlier,null,0,0)).status,'ok');
 const j={id:1,date:prior_day,description:'Opening',lines:[{account:'1000',debit:2000},{account:'1010',debit:1000},{account:'3000',credit:3000}]};
 await save('journals',1,j);
 const sale={id:2,date:prior_day,total:500,paid:200,invoice:''};
 await save('sales',2,sale);
 await save('expenses',3,{id:3,date:prior_day,amount:150});
 const bill={id:4,date:prior_day,amount:200,paid:50,payments:[{date:prior_day,amount:50}]};
 await save('payables',4,bill);
 await save('invoices',5,{id:5,date:prior_day,number:'OLD-I',amount:500});
 const b={customer:'Sample order',date:prior_day,stock:'',quantity:10,price:100,outside:10,eggs:0,eggPrice:0,hatchCosts:0,hatchTransport:0,expectedRate:0,hatched:null,saleable:null,outPrice:60,outTransport:0,outOther:0,selling:0,pickupCash:0,deposit:0,target:null,expenses:[],confirmCosts:true,outConfirmed:true};
 const reserve=(a,id,v=null,p=null,date=null)=>out('select public.technestus_reservation_change($1,$2,$3,$4,$5) as out',[a,id,v,p,date]);
 await reserve('create',11,null,b);await reserve('close',11,1,{pickupCash:0},prior_day);
 const got=await read(last);
 assert.deepEqual(got.cashCheck,{cash:2000,bankMobile:1000,undated:0});
 await assert.rejects(close(last,earlier,1999,1000),/do not match/);
 await assert.rejects(close(last,earlier,2000,1000,50,49),/stock checks/);
 assert.equal((await close(last,earlier,2000,1000)).cutoff,last);
 assert.equal((await close(last,earlier,2000,1000)).status,'conflict');
 await assert.rejects(save('sales',2,{...sale,total:510},1),/month is closed/);
 await assert.rejects(save('journals',21,{...j,id:21},null),/month is closed/);
 await assert.rejects(save('sales',22,{...sale,id:22,date:next,invoice:'OLD-I'},null),/invoice link/);
 assert.equal((await save('expenses',24,{id:24,date:next,amount:30})).status,'ok');
 await assert.rejects(save('expenses',24,{id:24,date:prior_day,amount:30},1),/month is closed/);
 assert.equal((await save('payables',4,{...bill,paid:80,payments:[...bill.payments,{date:next,amount:30}]},1)).status,'ok');
 await assert.rejects(save('payables',4,{...bill,paid:40,payments:[{date:prior_day,amount:40}]},2),/supplier payment in a closed month/);
 const pay=(id,day)=>out('select public.technestus_record_reservation_payment($1,$2,$3,$4,$5,$6,$7,$8) as out',[11,id,'balance',100,'cash','SAMPLE-'+id,day,2]);
 await assert.rejects(pay(301,prior_day),/month is closed/);
 assert.equal((await pay(302,next)).status,'ok');
 await save('eggs',71,{id:71,unitCost:28});
 await save('hatches',72,{id:72,batch:'Sample hatch',eggBatchId:71,eggsSet:10,hatched:8,actualHatchDate:prior_day});
 const move=(id,date)=>out('select public.technestus_move_chicks($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as out',[id,'hatches','72','birds',8,date,'Sample room',8,null,0]);
 await assert.rejects(move(401,prior_day),/month is closed/);
 assert.equal((await move(402,next)).status,'ok');
 assert.deepEqual((await read(last)).cashCheck,{cash:2000,bankMobile:1000,undated:0});
 await login(reader);await assert.rejects(read(last),/Only the Super Admin/);await assert.rejects(reopen(last,last,'Sample reason for reopen'),/Only the Super Admin/);
 await login(admin);
 await assert.rejects(reopen(last,last,'short'),/reason to reopen/);
 assert.equal((await reopen(last,last,'Correct the original month-end expense')).cutoff,earlier);
 assert.equal((await save('sales',2,{...sale,total:510},1)).status,'ok');
 await assert.rejects(save('expenses',25,{id:25,date:earlier,amount:20}),/month is closed/);
 const hist=(await read()).history;
 assert.deepEqual(hist.map(x=>x.event_kind),['reopen','close','close']);
 assert.equal((await sql("select count(*)::int n from public.audit_log where module='month_end'"))[0].n,3);
 await login('','anon');await assert.rejects(read(last),/permission denied/);
 await db.close();
 console.log('Month-end DB tests passed: cash checks, cutoff enforcement, open-period payments, stock movements, owner permissions and audited reopen.');
}
run().catch(e=>{console.error(e);process.exit(1);});
