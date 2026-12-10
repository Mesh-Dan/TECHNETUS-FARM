const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const admin='10000000-0000-4000-8000-000000000001',staff='10000000-0000-4000-8000-000000000002',reader='10000000-0000-4000-8000-000000000003';
(async()=>{
 const db=await PGlite.create();
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
    insert into auth.users values('${admin}'),('${staff}'),('${reader}');`);
  await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
  await db.exec(`insert into public.profiles(id,email,full_name,role,permissions) values
   ('${admin}','admin@example.invalid','Owner','super_admin','{}'),
   ('${staff}','staff@example.invalid','Staff','employee','{"sales":{"read":true,"write":true}}'),
   ('${reader}','reader@example.invalid','Reader','admin','{"sales":{"read":true,"write":false}}');
   update public.profiles set active=false where id='${reader}';
   insert into public.app_records(module,record_id,payload) values('birds','22','{"id":22,"quantity":100,"batch":"B1"}');`);
  for(const file of ['20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql',
    '20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql','20261208040000_month_end_close.sql','20261208193000_hatch_order_planner.sql','20261208200000_customer_portal.sql',
    '20261208210000_customer_quotations.sql','20261208220000_batch_sale_trace.sql',
    '20261210054718_remove_eligible_reservations.sql']) await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
  const rows=(sql,args=[])=>db.query(sql,args).then(x=>x.rows);
  const one=(sql,args=[])=>rows(sql,args).then(x=>x[0].x);
  const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
  const remove=(id,v)=>one('select public.technestus_remove_reservation($1,$2) as x',[id,v]);
  const read=()=>one('select public.technestus_reservations_read() as x');
  const d=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const b={customer:'Sample sale',date:d,stock:'22',quantity:20,price:100,outside:0,eggs:100,eggPrice:28,hatchCosts:200,hatchTransport:100,expectedRate:75,hatched:80,saleable:75,outPrice:0,outTransport:0,outOther:0,selling:0,pickupCash:0,deposit:0,target:null,expenses:[],confirmCosts:true,outConfirmed:false};
  const change=(action,id,version=null,detail=null,pickup=null)=>one('select public.technestus_reservation_change($1,$2,$3,$4,$5) as x',[action,id,version,detail,pickup]);
  await login(admin);
  for(const id of [101,102,103,104,105,106]) assert.equal((await change('create',id,null,b)).status,'ok');
  assert.equal((await change('cancel',102,1)).version,2);
  const pay=(id,ref,kind,v)=>one('select public.technestus_record_reservation_payment(103,$1,$2,100,\'cash\',$3,$4,$5) as x',[id,kind,ref,d,v]);
  assert.equal((await pay(9001,'DEPOSIT','deposit',1)).status,'ok');
  assert.equal((await pay(9002,'REFUND','refund',2)).status,'ok');
  assert.equal((await change('cancel',103,3)).status,'ok');
  await db.exec('reset role');
  await db.exec(`insert into public.technestus_customer_portal_links(reservation_id,token_hash,expires_at,issued_by) values (104,decode(repeat('ab',32),'hex'),now()+interval '1 day','${admin}');
    insert into public.technestus_customer_quotes(token_hash,expires_at,stage,options,reservation_id)
      values (decode(repeat('ac',32),'hex'),now()+interval '1 day','accepted','[]',105);
    update public.technestus_reservations set stage='closed',sale_id='106',pickup_date=current_date where id=106;`);
  const snapshot=()=>rows('select module,record_id,payload,version from public.app_records order by 1,2');
  const before=await snapshot();
  await login('','anon');await assert.rejects(remove(101,1),/permission denied/);
  await login(staff);
  assert.equal((await read()).bookings.find(x=>x.id==='101').canRemove,false);
  await assert.rejects(remove(101,1),/Administrator with Sales Edit/);
  await login(reader);await assert.rejects(remove(101,1),/Administrator with Sales Edit/);
  await login(admin);
  const eligible=(await read()).bookings.filter(x=>x.canRemove).map(x=>x.id).sort();
  assert.deepEqual(eligible,['101','102']);
  assert.equal((await remove(101,2)).status,'conflict');
  for(const [id,v] of [[103,4],[104,1],[105,1],[106,1]]) await assert.rejects(remove(id,v),/Only unpaid bookings/);
  const duplicates=await Promise.all([remove(101,1),remove(101,1)]);
  assert.deepEqual(duplicates.map(x=>x.status).sort(),['conflict','ok']);
  assert.equal((await remove(102,2)).status,'ok');
  assert.equal((await change('edit',101,2,b)).status,'conflict');
  assert.deepEqual((await read()).bookings.map(x=>x.id).sort(),['103','104','105','106']);
  await db.exec('reset role');
  assert.deepEqual(await snapshot(),before);
  assert.deepEqual(await rows("select id::int,stage,removed_at is not null as removed from public.technestus_reservations where id<=102 order by id"),[{id:101,stage:'cancelled',removed:true},{id:102,stage:'cancelled',removed:true}]);
  assert.deepEqual(await rows("select record_id,old_value->>'stage' as before,new_value->>'removed' as removed from public.audit_log where module='reservations' and action='delete' order by record_id"),[{record_id:'101',before:'open',removed:'true'},{record_id:'102',before:'cancelled',removed:'true'}]);
  console.log('Reservation deletion DB passed: roles, payments/refunds, links, completed sales, stale versions, audit, and unaffected stock/ledger.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
