const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const M=require('../public/layers-math.js');
const folder=path.join(__dirname,'../supabase/migrations');
const sql=fs.readFileSync(path.join(folder,fs.readdirSync(folder).find(x=>x.endsWith('_technestus_layers_register.sql'))),'utf8');
const id='12345678-aaaa-bbbb-cccc-123456789000', key=n=>'aaaaaaaa-aaaa-aaaa-aaaa-'+String(n).padStart(12,'0');
async function run(){
const db=await PGlite.create(); const q=(s,a=[])=>db.query(s,a).then(r=>r.rows);
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users VALUES ('${id}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
CREATE FUNCTION public.can_module(text,boolean) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.role',true)='edit' OR (current_setting('test.role',true)='view' AND NOT $2) $$;
CREATE TABLE public.app_records(record_id text,module text,deleted boolean,payload jsonb);
INSERT INTO public.app_records VALUES
 ('11','hatches',false,'{"batch":"H-011","hatched":96,"eggsSet":120,"actualHatchDate":"2025-01-01","breed":"Improved Kienyeji","eggBatchId":"4"}'),
 ('4','eggs',false,'{"batch":"EG-004"}'),
 ('12','hatches',false,'{"batch":"H-012","hatched":0,"actualHatchDate":"2025-01-01","breed":"Improved Kienyeji"}'),
 ('7','birds',false,'{"quantity":80}');
CREATE TABLE public.technestus_outside_lots(id bigint,supplier text,breed text,born date,received date,quantity integer,total_cost numeric,reference text);
INSERT INTO public.technestus_outside_lots VALUES(2,'Sample Supplier','ISA Brown','2024-11-01','2025-01-03',60,30000,'PUR-002');`);
await db.exec(sql);
const read=()=>q('select public.technestus_layers_read() as x').then(r=>r[0].x);
const add=(i,d)=>q('select public.technestus_layers_add_flock($1,$2::jsonb) as x',[key(i),JSON.stringify(d)]).then(r=>r[0].x);
const daily=(f,i,d)=>q('select public.technestus_layers_add_day($1,$2,$3::jsonb) as x',[f,key(i),JSON.stringify(d)]);
await db.exec(`SET ROLE anon; SET test.actor='${id}'; SET test.role='edit';`);
await assert.rejects(read,/permission denied/);
await db.exec("SET ROLE authenticated; SET test.role='view';");
assert.equal((await read()).hatches.length,1);
await assert.rejects(q('select * from public.technestus_layer_flocks'),/permission denied/);
const base={label:'House A',bird_type:'kienyeji',source_kind:'farm',source_id:'11',entered_on:'2025-01-04',quantity:'80',opening_eggs:'0',opening_cost:'4000',house:'A',intake_stage:'chicks',inventory_confirmed:true};
await assert.rejects(add(1,base),/Farm edit required/);
await db.exec("SET test.role='edit';");
await assert.rejects(add(1,{...base,quantity:'97'}),/exceeds the original/);
const f=await add(2,base);
assert.equal(await add(2,base),f);
await assert.rejects(add(3,base),/duplicate key/);
const ext=await add(4,{...base,label:'Purchased pullets',bird_type:'commercial',source_kind:'supplier',source_id:'2',intake_stage:'pullets',quantity:'60'});
const extFlock=(await read()).flocks.find(x=>String(x.id)===String(ext));
assert.equal(extFlock.supplier,'Sample Supplier');assert.equal(extFlock.source_ref,'PUR-002');assert.equal(extFlock.purchase_on,'2025-01-03');
const manual=await add(5,{...base,label:'Purchased locally',bird_type:'commercial',breed:'Lohmann Brown',source_kind:'supplier',source_id:'',source_ref:'RECEIPT-5',supplier:'Local supplier',supplier_contact:'Sample contact',purchase_on:'2025-01-02',quantity:48});
assert.ok(manual);
const day={entry_on:'2025-06-12',eggs:'50',rejects:'2',sold:'25',other_eggs:'2',deaths:'1',removed:'2',phase:'laying',feed_kg:'9',feed_cost:'450',direct_cost:'30',revenue:'500'};
await assert.rejects(daily(f,7,{...day,sold:'49'}),/exceed available/);
await assert.rejects(daily(f,7,{...day,removed:'81'}),/exceed the recorded flock/);
await daily(f,8,day);await daily(f,8,day);
await assert.rejects(daily(f,9,day),/Use a new date/);
const flock=(await read()).flocks.find(x=>String(x.id)===String(f));
assert.equal(flock.origin.egg_ref,'EG-004');
const events=(await q('select public.technestus_layers_days($1) as x',[f]))[0].x;
assert.equal(events.length,1);
await db.exec('RESET ROLE;');
assert.equal((await q("select payload->>'quantity' as x from public.app_records where module='birds'"))[0].x,'80');
const rep=M.report(flock,events);
assert.equal(rep.birds,77);assert.equal(rep.eggs,21);assert.equal(rep.firstEgg,'2025-06-12');assert.equal(rep.lastRate,62.5);
assert.equal(rep.costPerTray,300);
assert.equal(M.report(flock,[{...events[0],feed_cost:null}]).costPerTray,null);
assert.equal(M.age('2025-01-01','2025-06-12'),162);
await db.close();console.log('Layer SQL and math: role checks, source lineage, duplicate protection, egg and flock balances, missing costs and sale stock unchanged.');
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
