const fs=require('node:fs');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const admin='10000000-0000-4000-8000-000000000001';
const employee='10000000-0000-4000-8000-000000000002';
async function run(){
  const db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
  insert into auth.users values('${admin}'),('${employee}');`);
  await db.exec(fs.readFileSync('supabase/schema.sql','utf8').replace('create extension if not exists pgcrypto;',''));
  await db.exec(`grant insert,update,delete on public.app_records to authenticated,service_role;
    insert into public.profiles(id,email,full_name,role,permissions) values
    ('${admin}','admin@example.invalid','Sample Admin','super_admin','{}'),
    ('${employee}','employee@example.invalid','Sample Employee','employee','{"farm":{"read":true,"write":true}}');`);
  await db.exec(fs.readFileSync('supabase/migrations/20261208010000_require_audited_farm_writes.sql','utf8'));
  const login=async id=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role authenticated');};
  await login(employee);
  await assert.rejects(db.exec("insert into public.app_records(module,record_id,payload) values('birds','1','{}')"),/permission denied/);
  await assert.rejects(db.exec("update public.app_records set payload='{}' where module='birds'"),/permission denied/);
  await assert.rejects(db.exec("delete from public.app_records where module='birds'"),/permission denied/);
  await db.exec("select public.apply_record_change('birds','1','{\"quantity\":100}',false,null)");
  await db.exec("select public.apply_record_change('birds','1','{\"quantity\":70}',false,1)");
  await db.exec("select public.apply_record_change('birds','1',null,true,2)");
  assert.equal((await db.query('select * from public.audit_log')).rows.length,0);
  await login(admin);
  const {rows}=await db.query('select actor,action,old_value,new_value from public.audit_log order by id');
  assert.deepEqual(rows.map(x=>x.action),['create','update','delete']);
  assert.ok(rows.every(x=>x.actor===employee));
  assert.equal(rows[1].old_value.quantity,100);
  assert.equal(rows[1].new_value.quantity,70);
  assert.equal(rows[2].old_value.quantity,70);
  await assert.rejects(db.exec("delete from public.audit_log"),/permission denied/);
  await db.exec('reset role');
  assert.equal((await db.query("select has_table_privilege('service_role','public.app_records','UPDATE') as allowed")).rows[0].allowed,true);
  await db.close();console.log('Audit database tests passed: audited RPC writes, admin-only reads, denied direct writes and intact service-role access.');
}
run().catch(e=>{console.error(e);process.exit(1);});
