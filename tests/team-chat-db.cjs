const assert = require('node:assert/strict');
const fs = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');
const dir = __dirname+'/../supabase/migrations/';
const a = '10000000-0000-0000-0000-000000000001', b='10000000-0000-0000-0000-000000000002',
  disabled='10000000-0000-0000-0000-000000000003', blank='10000000-0000-0000-0000-000000000004';
const older='20000000-0000-0000-0000-000000000000', x='20000000-0000-0000-0000-000000000001',
  y='20000000-0000-0000-0000-000000000002', z='20000000-0000-0000-0000-000000000003';
const jpeg='/9j/AAAAAAAAAAAAAAAAAAAA';
(async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid\$\$;
      create table public.profiles(id uuid primary key references auth.users(id), full_name text not null, role text, active boolean);
      alter table public.profiles enable row level security;
      create policy self_profile on public.profiles for select to authenticated using (id=auth.uid());
      grant select on public.profiles to authenticated;
      insert into auth.users values ('${a}'),('${b}'),('${disabled}'),('${blank}');
      insert into public.profiles values ('${a}','Amina Wekesa','super_admin',true),('${b}','Kevin Otieno','employee',true),
        ('${disabled}','Disabled User','employee',false),('${blank}','','employee',true);
    `);
    await db.exec(fs.readFileSync(dir+'20261207190000_team_messages.sql','utf8'));
    await db.exec(`insert into public.team_messages(id,sender_id,sender_name,recipient_id,message) values
      ('${older}','${b}','Team member',null,'Old team note'),('30000000-0000-0000-0000-000000000001','${b}','Name','${a}','Not a channel message')`);
    await db.exec(fs.readFileSync(dir+'20261208050000_chat_identity.sql','utf8'));
    const run = (statement,args=[])=>db.query(statement,args).then(r=>r.rows);
    const actor = async (id,role='authenticated')=>{
      await db.exec('set role '+role);
      await run("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    };
    const history = ch=>run('select * from public.team_chat_history($1)',[ch]);
    const send = (id,ch,text,reply=null)=>run('select public.team_chat_send($1,$2,$3,$4)',[id,ch,text,reply]);
    const receive = (ch,ids)=>run('select public.team_chat_receive($1,$2)',[ch,ids]);
    const photo = (id)=>run('select * from public.team_chat_photos($1)',[[id]]);
    const profile=(name,change,jpg)=>run('select public.team_chat_profile($1,$2,$3)',[name,change,jpg]);
    const find=(rows,id)=>rows.find(m=>m.id===id);
    await actor('', 'anon');
    await assert.rejects(history('general'),/permission denied/);
    await actor(disabled);
    await assert.rejects(history('general'),/not allowed/);
    await assert.rejects(photo(a),/not allowed/);
    await assert.rejects(profile(null,true,jpeg),/not allowed/);
    await actor(a);
    assert.equal(find(await history('general'),older).sender_name,'Kevin Otieno');
    assert.equal((await history('general')).length,1);
    await send(x,'general','First message');
    await send(x,'general','First message');
    assert.equal((await history('general')).filter(m=>m.id===x).length,1);
    await assert.rejects(send(x,'general','different'),/ID conflict/);
    await receive('general',[x]);
    assert.equal(find(await history('general'),x).delivered_at,null);
    await assert.rejects(profile('Impostor',false,null),/Super Admin/);
    await assert.rejects(profile(null,true,'data:image/svg+xml,not-a-jpeg'),/check constraint/);
    await profile(null,true,jpeg);
    const first=(await photo(a))[0];
    await profile(null,true,jpeg);
    assert.notEqual((await photo(a))[0].revision,first.revision);
    await actor(b);
    assert.equal((await photo(a))[0].jpeg,jpeg);
    assert.deepEqual(await photo(b),[]);
    await assert.rejects(run('select * from public.team_chat_avatars'),/permission denied/);
    await assert.rejects(run('select * from public.team_chat_deliveries'),/permission denied/);
    await assert.rejects(send(y,'sales','Cross-channel reply',x),/only reply within/);
    await assert.rejects(send(y,'general','Private quote','30000000-0000-0000-0000-000000000001'),/only reply within/);
    await assert.rejects(send(y,'announcements','Unapproved'),/not allowed/);
    await assert.rejects(run("insert into public.team_messages(sender_id,sender_name,message) values($1,'Fake','test')",[a]),/not allowed/);
    await run("insert into public.team_messages(id,sender_id,sender_name,message) values($1,$2,'Fake','legacy client')",[z,b]);
    assert.equal((await run("select sender_name from public.team_messages where id=$1",[z]))[0].sender_name,'Kevin Otieno');
    await receive('sales',[x]);
    assert.equal(find(await history('general'),x).delivered_at,null);
    await receive('general',[x]);
    assert.equal(find(await history('general'),x).delivered_at,null,'non-sender cannot see delivery receipt');
    await send(y,'general','Reply content',x);
    const reply=find(await history('general'),y);
    assert.equal(reply.reply_to,x);
    assert.equal(reply.reply_message,'First message');
    assert.equal(reply.reply_name,'Amina Wekesa');
    await actor(a);
    assert.ok(find(await history('general'),x).delivered_at);
    await profile(null,true,null);
    assert.deepEqual(await photo(a),[]);
    await actor(blank);
    await assert.rejects(send('40000000-0000-0000-0000-000000000001','general','Unnamed'),/full name/);
    await profile('Named Person',false,null);
    await send('40000000-0000-0000-0000-000000000001','general','Named');
    assert.equal((await history('general')).at(-1).sender_name,'Named Person');
    console.log('PASS SQL: roles, trusted names, legacy client, private isolation, replies, real other-account delivery, photo ownership, idempotency');
  } finally { await db.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
