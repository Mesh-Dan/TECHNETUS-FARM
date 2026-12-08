const fs=require('node:fs');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const actor='10000000-0000-4000-8000-000000000001';
const readOnly='10000000-0000-4000-8000-000000000002';
const salesOnly='10000000-0000-4000-8000-000000000003';
async function suite(){
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
create table public.profiles(id uuid primary key,full_name text,role text);
create function public.can_module(text,boolean) returns boolean language sql stable as $$
select case current_setting('test.user',true)
when '${actor}' then true
when '${readOnly}' then $1='sales' and not $2
when '${salesOnly}' then $1='sales'
else false end$$;
create table public.app_records (module text not null,record_id text not null,payload jsonb,deleted boolean default false,
 version integer default 1,updated_by uuid,updated_at timestamptz default now(),primary key(module,record_id));
create table public.audit_log(id bigint generated always as identity primary key,actor uuid,module text,record_id text,action text,old_value jsonb,new_value jsonb,occurred_at timestamptz default now());
insert into public.profiles values('${actor}','Sample owner','super_admin'),('${readOnly}','Sample reader','employee'),('${salesOnly}','Sample sales','employee');
insert into public.app_records(module,record_id,payload) values
 ('birds','22','{"id":22,"batch":"Sample flock","quantity":90,"breed":"Kienyeji","hatchDate":"2026-12-05"}'),
 ('sales','777','{"id":777,"total":10}');
`);
await db.exec(fs.readFileSync('supabase/migrations/20261208000000_shared_reservations.sql','utf8'));
const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
const change=async(a,id,v=null,p=null,day=null)=>(await db.query('select public.technestus_reservation_change($1,$2,$3,$4,$5) as out',[a,id,v,p,day])).rows[0].out;
const read=async()=>(await db.query('select public.technestus_reservations_read() as out')).rows[0].out;
const b={customer:'Fixture',date:'2026-12-08',stock:'22',quantity:100,price:100,outside:30,eggs:100,eggPrice:28,hatchCosts:200,hatchTransport:100,expectedRate:75,hatched:80,saleable:75,outPrice:65,outTransport:300,outOther:50,selling:200,pickupCash:0,deposit:0,expenses:[{name:'Packing',amount:50}],confirmCosts:true,outConfirmed:true};
await login('', 'anon');
await assert.rejects(read,/permission denied/);
await login(readOnly);
assert.equal((await read()).bookings.length,0);
await assert.rejects(change('create',1001,null,b),/Not authorized/);
await assert.rejects(db.query('select * from public.technestus_reservations'),/permission denied/);
await login(actor);
await assert.rejects(change('create',1001,null,{...b,posted:{profit:99999}}),/Unexpected reservation fields/);
await assert.rejects(change('create',1001,null,{...b,quantity:2.5}),/whole quantities/);
await assert.rejects(change('create',1001,null,{...b,deposit:50}),/advance deposits/i);
assert.equal((await change('create',1001,null,b)).version,1);
assert.equal((await change('create',1001,null,b)).version,1);
assert.equal((await change('edit',1001,2,b)).status,'conflict');
assert.equal((await read()).stock[0].quantity,90);
await login(salesOnly);
assert.equal((await read()).stock.length,0);
await assert.rejects(change('close',1001,1,{pickupCash:4000,paymentMethod:'cash'},'2026-12-08'),/Farm Edit/);
await login(actor);
const finish=()=>change('close',1001,1,{pickupCash:4000,paymentMethod:'cash'},'2026-12-08');
const out=await Promise.all([finish(),finish()]);
assert.deepEqual(out.map(x=>x.saleId),['1001','1001']);
const shared=await read();
assert.equal(shared.stock[0].quantity,20);
assert.equal(shared.bookings[0].posted.profit,4556.67);
assert.equal(shared.bookings[0].posted.cash,4000);
assert.equal(shared.bookings[0].posted.revenue,10000);
assert.equal(shared.bookings[0].updatedBy,'Sample owner');
assert.equal((await change('create',1002,null,b)).status,'ok');
await assert.rejects(change('close',1002,1,{pickupCash:0},'2026-12-08'),/Not enough farm birds/);
assert.equal((await read()).bookings.find(x=>x.id==='1002').stage,'open');
assert.equal((await change('cancel',1002,1)).status,'ok');
await db.exec('reset role');
const posted=(await db.query("select payload from public.app_records where module='sales' and record_id='1001'")).rows[0].payload;
assert.equal(posted.collectionMethod,'cash');assert.equal(posted.total,10000);assert.equal(posted.cogs,5193.33);assert.equal(posted.balance,6000);
const audit=(await db.query("select module,count(*)::integer as n from public.audit_log group by 1 order by 1")).rows;
assert.deepEqual(audit,[{module:'birds',n:1},{module:'reservations',n:4},{module:'sales',n:1}]);
await assert.rejects(db.exec("delete from public.app_records where module='sales' and record_id='1001'"),/from Reservations/);
await db.exec("update public.app_records set version=version+1 where module='sales' and record_id='777'");
await db.close();console.log('Reservation transaction passed: permissions, idempotency, stock, ledger amounts, audit entries, rollback and sale protection.');
}
suite().catch(e=>{console.error(e);process.exit(1);});
