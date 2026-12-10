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
 ('${reader}','reader@example.invalid','Sample reader','employee','{"farm":{"read":true,"write":false}}');`);
 for(const f of ['20261208000000_shared_reservations.sql','20261208010000_require_audited_farm_writes.sql','20261208020000_reservation_payments.sql','20261208030000_batch_chain.sql','20261208040000_month_end_close.sql','20261210033500_hatch_count_correction.sql'])
   await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 const sql=async(q,p=[])=>(await db.query(q,p)).rows;
 const out=async(q,p)=>(await sql(q,p))[0].out;
 const d=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const login=async(id,role='authenticated')=>{await db.exec('reset role');await db.query("select set_config('test.user',$1,false)",[id]);await db.exec('set role '+role);};
 const save=(m,id,x,v=null,d=false)=>out('select public.apply_record_change($1,$2,$3,$4,$5) as out',[m,String(id),x,d,v]);
 const move=(id,from,src,to,qty,date,place,saleable=null,eggs=null,other=null)=>out('select public.technestus_move_chicks($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as out',[id,from,String(src),to,qty,date,place,saleable,eggs,other]);
 const read=()=>out('select public.technestus_batch_chain_read() as out');
 const pull=async(m,id)=>(await sql('select payload,version from public.app_records where module=$1 and record_id=$2',[m,String(id)]))[0];
 await login(admin);
 await save('eggs',11,{id:11,batch:'Batch A',unitCost:28,quantity:100,date:d(-30)});
 const h={id:22,batch:'Batch A',breed:'Improved Kienyeji',eggBatchId:11,eggsSet:100,hatched:84,actualHatchDate:d(-6)};
 await save('hatches',22,h);
 await save('hatches',22,{...h,hatched:80,rate:80},1);
 const v=async()=> (await pull('hatches',22)).version;
 const correct=(version,count,sync)=>out('select public.technestus_correct_hatch_count($1,$2,$3,$4,$5) as out',['22',version,count,'Physical recount',sync]);
 await move(101,'hatches',22,'brooding',80,d(-6),'Brooder 1',80,null,200);
 await assert.rejects(save('hatches',22,{...h,hatched:76},2),/linked chick movements/);
 await assert.rejects(correct(1,76,true),/another device/);
 const c=await correct(await v(),76,true);
 assert.equal(c.brooderAdjusted,true);
 assert.equal((await pull('brooding',101)).payload.current,76);
 assert.equal((await pull('brooding',101)).payload.quantity,76);
 assert.equal((await pull('brooding',101)).payload.chainInitialCost,3000);
 assert.equal((await pull('hatches',22)).payload.rate,76);
 assert.equal((await read()).basis[0].saleable,76);
 assert.equal((await read()).basis[0].moved,76);
 assert.equal((await read()).basis[0].valueMoved,3000);
 await move(102,'brooding',101,'birds',20,d(-4),'Bird house');
 await assert.rejects(correct(await v(),75,true),/cannot be adjusted/);
 await assert.rejects(correct(await v(),75,false),/below the verified/);
 await correct(await v(),78,false);
 assert.equal((await pull('brooding',101)).payload.current,56);
 assert.equal((await pull('birds',102)).payload.quantity,20);
 assert.equal((await pull('hatches',22)).payload.hatched,78);
 assert.equal((await sql("select count(*)::int n from public.audit_log where action='hatch_count_correction'"))[0].n,4);
 await login(reader);
 await assert.rejects(correct(4,79,false),/access/);
 await login('','anon');
 await assert.rejects(correct(4,79,false),/permission denied/);
 await db.close();console.log('PASS: transactional hatch and brooder corrections, carry-cost preservation, prior moves protected, audit and permissions.');
}
run().catch(e=>{console.error(e);process.exit(1);});
