'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const A=require('../public/farm-alerts.js');
const migrations=path.resolve(__dirname,'../supabase/migrations');
const base=process.env.ALERTS_BASE_MIGRATIONS||migrations;
const migration=(name,folder=base)=>fs.readFileSync(path.join(folder,name),'utf8');
const owner='00000000-0000-0000-0000-000000000001',
 birdView='00000000-0000-0000-0000-000000000002',
 broodView='00000000-0000-0000-0000-000000000003',
 noView='00000000-0000-0000-0000-000000000004';
test('Farm Alerts migrations: rates, aggregate history, authorization and revisions',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated; create schema auth;
   create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create table public.profiles(id uuid primary key,active boolean,role text,permissions jsonb,write_permissions text[]);
   create function public.can_module(p_module text,p_write boolean) returns boolean language sql stable as $$
   select coalesce((select p.active and (p.role='super_admin' or (p.permissions ? p_module and (not p_write or p_module=any(p.write_permissions)))) from public.profiles p where p.id=auth.uid()),false) $$;
   create table public.app_records(module text,record_id text,payload jsonb,deleted boolean);
   create table public.technestus_outside_lots(id bigint,reference text,supplier text,breed text,born date,received date,quantity int);
   insert into auth.users values ('${owner}'),('${birdView}'),('${broodView}'),('${noView}');
   insert into public.profiles values
    ('${owner}',true,'super_admin','["birds","brooding"]','{}'),
    ('${birdView}',true,'employee','["birds"]','{}'),
    ('${broodView}',true,'employee','["brooding"]','{}'),
    ('${noView}',true,'employee','[]','{}');
  `);
  await db.exec(migration('20261209043500_technestus_feeding.sql'));
  await db.exec(migration('20261219090918_technestus_layers_register.sql'));
  await db.exec(migration('20261219095900_technestus_farm_alerts.sql',migrations));
  await db.exec(`insert into public.technestus_layer_flocks(request_id,label,bird_type,breed,source_kind,source_ref,supplier,supplier_contact,purchase_on,born_on,entered_on,quantity,house,intake_stage,notes,actor)
   values('10000000-0000-0000-0000-000000000001','A flock','commercial','Demo','supplier','A1','Supplier','',timezone('Africa/Nairobi',now())::date-201,timezone('Africa/Nairobi',now())::date-202,timezone('Africa/Nairobi',now())::date-200,100,'House A','pullets','','${owner}'),
   ('10000000-0000-0000-0000-000000000002','B flock','commercial','Demo','supplier','B2','Supplier','','2020-01-01',null,timezone('Africa/Nairobi',now())::date-150,200,'House B','laying','','${owner}');
   insert into public.technestus_layer_days(flock_id,entry_on,request_id,eggs,rejects,sold,other_eggs,deaths,removed,feed_kg,phase,notes,actor)
   values (1,timezone('Africa/Nairobi',now())::date-2,'20000000-0000-0000-0000-000000000001',77,5,0,0,8,2,4,'laying','','${owner}'),
    (1,timezone('Africa/Nairobi',now())::date-1,'20000000-0000-0000-0000-000000000002',63,3,0,0,4,1,4,'','','${owner}'),
    (2,timezone('Africa/Nairobi',now())::date-1,'20000000-0000-0000-0000-000000000003',0,0,0,0,0,200,1,'','','${owner}');
   insert into technestus_feed_private.stock values ('mash-a','Layer mash',5,20,100);
   insert into technestus_feed_private.moves(move_id,feed_key,day,kind,kg,amount,batch_kind,batch_id,batch_label,detail,actor)
    values('30000000-0000-0000-0000-000000000001','mash-a',timezone('Africa/Nairobi',now())::date-16,'receive',120,0,null,null,null,'','${owner}'),
    ('30000000-0000-0000-0000-000000000002','mash-a',timezone('Africa/Nairobi',now())::date-13,'issue',30,0,'birds','layer:1','A flock','','${owner}'),
    ('30000000-0000-0000-0000-000000000003','mash-a',timezone('Africa/Nairobi',now())::date-7,'issue',30,0,'brooding','4','B4','','${owner}'),
    ('30000000-0000-0000-0000-000000000004','mash-a',timezone('Africa/Nairobi',now())::date-1,'issue',40,0,'birds','layer:1','A flock','','${owner}'),
    ('30000000-0000-0000-0000-000000000005','mash-a',timezone('Africa/Nairobi',now())::date,'issue',8,0,'birds','layer:1','A flock','','${owner}');
  `);
  const user=async id=>{await db.exec(`reset role; set request.jwt.claim.sub='${id}'; set role authenticated;`);};
  const read=async()=> (await db.query('select public.technestus_farm_alerts_read() as data')).rows[0].data;
  const save=async(revision,targets)=> (await db.query('select public.technestus_set_layer_alert_targets(1,$1,$2::jsonb) as rev',[revision,JSON.stringify(targets)])).rows[0].rev;
  await user(owner);
  const r=await read();
  assert.equal(r.flocks.length,1);
  assert.equal(r.flocks[0].birds,85);
  assert.equal(r.flocks[0].rate,70);
  assert.equal(r.flocks[0].age,201);
  assert.equal(r.feeds[0].issueDays,3);
  assert.equal(r.feeds[0].issuedKg,100);
  assert.equal(r.feeds[0].fullWindow,true);
  assert.equal(r.canEditTargets,true);
  assert.equal(A.evaluate(r).actions.length,1);
  await assert.rejects(save(0,[{age:200,pct:80},{age:110,pct:50}]),/increasing age/);
  await assert.rejects(save(0,[{age:200,pct:101}]),/rate from 0 to 100/);
  await assert.rejects(save(0,[{age:200,pct:75,other:'denied'}]),/valid percentage/);
  assert.equal(Number(await save(0,[{age:150,pct:62},{age:200,pct:80}])),1);
  await assert.rejects(save(0,[{age:150,pct:72}]),/Targets changed on another device/);
  const b=await read(); assert.equal(A.evaluate(b).actions.length,2);
  assert.equal(Number(await save(1,[])),2);
  assert.deepEqual((await read()).flocks[0].targets,[]);
  await user(birdView);
  const bv=await read();assert.equal(bv.flocks.length,1);assert.equal(bv.canEditTargets,false);
  assert.equal(bv.feeds[0].issuedKg,null);
  await assert.rejects(save(2,[{age:150,pct:62}]),/Farm edit required/);
  await assert.rejects(db.query('select * from technestus_alerts_private.layer_targets'),/permission denied/);
  await user(broodView);
  const bro=await read();assert.equal(bro.flocks,null);assert.equal(bro.feeds[0].kg,20);assert.equal(bro.feeds[0].issueDays,null);
  await user(noView);await assert.rejects(read(),/Farm view required/);
  await db.exec("reset role; set request.jwt.claim.sub=''; set role anon;");
  await assert.rejects(read(),/permission denied/);
 }finally{await db.close();}
});
