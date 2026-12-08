const fs=require('node:fs');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const admin='10000000-0000-4000-8000-000000000001',reader='10000000-0000-4000-8000-000000000002';
async function suite(){
  const db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
  insert into auth.users values('${admin}'),('${reader}');`);
  await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
  await db.exec(`insert into public.profiles(id,email,full_name,role,permissions) values
   ('${admin}','owner@example.invalid','Sample owner','super_admin','{}'),
   ('${reader}','reader@example.invalid','Sample reader','employee','{"sales":{"read":true,"write":false}}');
   insert into public.app_records(module,record_id,payload) values('birds','22','{"id":22,"batch":"Sample flock","quantity":90,"breed":"Kienyeji"}');`);
  for(const f of ['20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql','20261208020000_reservation_payments.sql']){
    await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
  }
  const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
  const sql=async(q,args=[])=>(await db.query(q,args)).rows;
  const out=async(q,args)=>(await sql(q,args))[0].out;
  const change=(action,id,version=null,p=null,day=null)=>out('select public.technestus_reservation_change($1,$2,$3,$4,$5) as out',[action,id,version,p,day]);
  const payment=(b,id,k,a,m,r,d,v)=>out('select public.technestus_record_reservation_payment($1,$2,$3,$4,$5,$6,$7,$8) as out',[b,id,k,a,m,r,d,v]);
  const read=()=>out('select public.technestus_reservations_read() as out');
  const history=id=>out('select public.technestus_reservation_payment_history($1) as out',[id]);
  const d=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const booking={customer:'Sample sale',date:d(-2),stock:'22',quantity:100,price:100,outside:30,eggs:100,eggPrice:28,hatchCosts:200,hatchTransport:100,expectedRate:75,hatched:80,saleable:75,outPrice:65,outTransport:300,outOther:50,selling:200,pickupCash:0,deposit:0,target:null,expenses:[{name:'Packing',amount:50}],confirmCosts:true,outConfirmed:true};
  await login(admin);
  assert.equal((await change('create',1001,null,booking)).version,1);
  const deposit=()=>payment(1001,8001,'deposit',2500,'mpesa','SAMPLE-DEP',d(-4),1);
  const [a,b]=await Promise.all([deposit(),deposit()]);
  assert.equal(a.version,2);assert.equal(b.version,2);
  assert.equal((await history(1001)).length,1);
  assert.equal((await read()).bookings[0].paymentSummary.deposits,2500);
  const inspect=async(q)=>{await db.exec('reset role');const x=await sql(q);await db.exec('set role authenticated');return x;};
  assert.equal((await inspect("select count(*)::int as n from public.app_records where module='sales'"))[0].n,0);
  const [{payload:advance}]=await inspect("select payload from public.app_records where module='journals' and record_id='8001'");
  assert.deepEqual(advance.lines,[{account:'1010',debit:2500,credit:0},{account:'2160',debit:0,credit:2500}]);
  assert.equal(advance.date,d(-4));
  await assert.rejects(change('cancel',1001,2),/deposit refund/);
  await assert.rejects(change('edit',1001,2,{...booking,price:20}),/below the deposit/);
  await assert.rejects(change('close',1001,2,{pickupCash:8000,paymentMethod:'cash'},d(-2)),/plus deposits/);
  assert.equal((await change('close',1001,2,{pickupCash:1500,paymentMethod:'cash'},d(-2))).version,3);
  const [{payload:posted}]=await inspect("select payload from public.app_records where module='sales' and record_id='1001'");
  assert.equal(posted.total,10000);assert.equal(posted.pickupPayment,1500);assert.equal(posted.paid,4000);assert.equal(posted.balance,6000);
  const [{payload:release}]=await inspect("select payload from public.app_records where module='journals' and record_id='1001'");
  assert.deepEqual(release.lines,[{account:'2160',debit:2500,credit:0},{account:'1100',debit:0,credit:2500}]);
  await assert.rejects(payment(1001,8002,'balance',6100,'bank','SAMPLE-LATE',d(-1),3),/exceed the balance/);
  assert.equal((await payment(1001,8002,'balance',1000,'bank','SAMPLE-LATE',d(-1),3)).version,4);
  const row=(await read()).bookings[0];
  assert.deepEqual(row.paymentSummary,{deposits:2500,later:1000,pickup:1500,totalPaid:5000,balance:5000});
  assert.equal((await inspect("select (payload->>'balance')::numeric as n from public.app_records where module='sales' and record_id='1001'"))[0].n,'5000.00');
  await assert.rejects(db.exec("select public.apply_record_change('journals','8001',null,true,1)"),/posted journal is locked/);
  assert.equal((await change('create',1002,null,booking)).version,1);
  await assert.rejects(payment(1002,8100,'deposit',500,'mpesa','sample-dep',d(-3),1),/already used/);
  assert.equal((await payment(1002,8101,'deposit',500,'cash','RECEIPT-SAMPLE',d(-3),1)).version,2);
  assert.equal((await payment(1002,8102,'refund',500,'cash','REFUND-SAMPLE',d(-2),2)).version,3);
  assert.equal((await change('cancel',1002,3)).version,4);
  await login(reader);
  assert.equal((await history(1001)).length,2);
  await assert.rejects(payment(1001,8200,'balance',10,'cash','BLOCKED',d(-1),4),/Not authorized/);
  await login('','anon');
  await assert.rejects(history(1001),/permission denied/);
  await db.close();
  console.log('Payment DB checks passed: no revenue before pickup, deposits apply once, partial balances, refund/cancel, permissions and duplicate prevention.');
}
suite().catch(e=>{console.error(e);process.exit(1);});
