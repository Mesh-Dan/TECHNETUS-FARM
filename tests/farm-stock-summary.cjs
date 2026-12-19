const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const M=require('../public/farm-stock-math.js');
const sqlEnding=ending=>{
 const folder=path.join(__dirname,'../supabase/migrations');
 return fs.readFileSync(path.join(folder,fs.readdirSync(folder).find(x=>x.endsWith(ending))),'utf8');
};
const id='12345678-aaaa-bbbb-cccc-123456789000';
async function run(){
 const db=await PGlite.create();const query=(sql,args=[])=>db.query(sql,args).then(r=>r.rows);
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
 CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users VALUES ('${id}');
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
 CREATE FUNCTION public.can_module(text,boolean) RETURNS boolean LANGUAGE sql AS $$
 SELECT current_setting('test.role',true)='all' OR (current_setting('test.role',true)='farm' AND $1<>'sales' AND NOT $2) $$;
 CREATE TABLE public.app_records(record_id text,module text,deleted boolean,payload jsonb);
 CREATE TABLE public.technestus_outside_lots(id bigint,supplier text,breed text,born date,received date,quantity integer,total_cost numeric,reference text,batch_number text);
 CREATE TABLE public.technestus_outside_allocations(booking bigint,lot bigint,quantity integer);
 CREATE TABLE public.technestus_reservations(id bigint,stage text,payload jsonb);
 CREATE TABLE public.technestus_customer_quotes(stock_id text,own_qty int,stage text,hold_until timestamptz,expires_at timestamptz);
 CREATE TABLE public.technestus_hatch_cost_basis(hatch_id text,saleable int);
 CREATE TABLE public.technestus_batch_movements(hatch_id text,from_module text,quantity int);
 INSERT INTO public.app_records VALUES
 ('1','incubators',false,'{"name":"Inc 001","capacity":1056}'),
 ('4','eggs',false,'{"batch":"EG-004","quantity":900,"date":"2026-11-01"}'),
 ('5','eggs',true,'{"batch":"Deleted","quantity":9000}'),
 ('11','hatches',false,'{"batch":"H-011","eggsSet":440,"setDate":"2026-11-15","eggBatchId":"4","machineId":"1"}'),
 ('12','hatches',false,'{"batch":"H-012","eggsSet":120,"setDate":"2026-11-10","actualTransferDate":"2026-11-28","eggBatchId":"4","machineId":"1"}'),
 ('13','hatches',false,'{"batch":"H-013","eggsSet":200,"setDate":"2026-11-01","actualHatchDate":"2026-11-22","hatched":150,"eggBatchId":"4","machineId":"1"}'),
 ('6','brooding',false,'{"batch":"BR-006","current":20,"chainHatchId":"13","hatchDate":"2026-11-22"}'),
 ('8','birds',false,'{"batch":"BS-008","quantity":80,"chainHatchId":"13"}'),
 ('9','birds',false,'{"batch":"BS-009","quantity":65}');
 INSERT INTO public.technestus_hatch_cost_basis VALUES('13',130);
 INSERT INTO public.technestus_batch_movements VALUES('13','hatches',120),('13','brooding',80);
 INSERT INTO public.technestus_outside_lots VALUES(2,'Sample supplier','Kienyeji','2026-11-01','2026-11-05',60,5000,'INV-002','SUP-002');
 INSERT INTO public.technestus_reservations VALUES(1,'open','{"stock":"9","quantity":35,"outside":10}'),(2,'closed','{}');
 INSERT INTO public.technestus_customer_quotes VALUES('9',10,'quoted',now()+interval '1 day',now()+interval '2 days'),('9',50,'quoted',now()-interval '1 day',now()+interval '1 day');
 INSERT INTO public.technestus_outside_allocations VALUES(2,2,20),(1,2,10);
 `);
 await db.exec(sqlEnding('_technestus_layers_register.sql'));
 await db.exec(sqlEnding('_technestus_farm_stock_summary.sql'));
 await db.exec(`INSERT INTO public.technestus_layer_flocks(request_id,label,bird_type,breed,source_kind,source_id,source_ref,origin,supplier,supplier_contact,entered_on,quantity,opening_eggs,house,intake_stage,notes,actor)
 VALUES('aaaa0000-0000-0000-0000-000000000001','House A','kienyeji','Improved Kienyeji','farm','13','H-013','{}','','','2026-11-23',20,5,'A','laying','','${id}');
 INSERT INTO public.technestus_layer_days(flock_id,entry_on,request_id,eggs,rejects,sold,other_eggs,deaths,removed,feed_kg,phase,notes,actor)
 VALUES(1,'2026-12-01','bbbb0000-0000-0000-0000-000000000001',12,2,6,1,1,0,2,'laying','','${id}');
 SET ROLE anon; SET test.actor='${id}'; SET test.role='all';`);
 const snapshot=()=>query('select public.technestus_farm_stock_summary() as x').then(r=>r[0].x);
 await assert.rejects(snapshot(),/permission denied/);
 await db.exec("SET ROLE authenticated; SET test.role='partial';");
 await assert.rejects(snapshot(),/Full Farm view/);
 await db.exec("SET test.role='farm';");
 const restricted=await snapshot();assert.equal(restricted.holds,null);assert.equal(restricted.outside,null);
 assert.equal(M.build(restricted,null).sales,false);
 await db.exec("SET test.role='all';");
 const raw=await snapshot(), r=M.build(raw,[{feed:'Chick mash',kg:'14.25',reorder:20}]);
 assert.equal(r.totals.storage,140);assert.equal(r.totals.setter,440);assert.equal(r.cap[0].space,616);
 assert.equal(r.totals.hatcher,120);assert.equal(r.totals.pending,0);assert.equal(r.hatchReview[0].count,'Review layer link');
 assert.equal(r.totals.brooding,20);assert.equal(r.totals.bird,145);assert.equal(r.totals.ready,30);
 assert.equal(r.bird[0].ready,'Review layer link');assert.equal(r.outside[0].ready,30);
 assert.equal(r.totals.layers,19);assert.equal(r.totals.laying,19);assert.equal(r.totals.layerEggs,8);
 assert.equal(r.totals.feed,14.25);assert.equal(r.feeds[0].status,'Reorder');
 assert.match(M.csv([['=HYPERLINK("fake")',-10]]),/"'=HYPERLINK/);
 const x=structuredClone(raw);x.layers=[];x.birds[1].count=null;
 const unlinked=M.build(x,null);assert.equal(unlinked.totals.pending,10);
 assert.ok(unlinked.warnings.some(x=>x.includes('invalid counts')));
 await db.close();
 console.log('Stock database and math passed: permissions, stages, remaining capacity, holds, layer overlap, feed and CSV.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
