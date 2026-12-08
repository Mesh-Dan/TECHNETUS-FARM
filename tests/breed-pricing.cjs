const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');
const P=require('../public/breed-pricing.js');
const user='01000000-0000-0000-0000-000000000000';
async function main(){
 const db=await PGlite.create();
 try{
   await db.exec(`create role anon; create role authenticated;create schema auth;create table auth.users(id uuid primary key);
      insert into auth.users values ('${user}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.identity',true),'')::uuid$$;
      create function public.can_module(m text,w boolean) returns boolean language sql stable as $$
      select (m='sales' and (current_setting('test.permission',true)='edit' or (current_setting('test.permission',true)='view' and not w)))
      or (m='birds' and current_setting('test.farm',true)='yes')$$;
      create table public.app_records(record_id text, module text, deleted boolean, payload jsonb);
      insert into public.app_records values ('1','birds',false,'{"chainMovementId":"4","unitCost":55.1256}'),('2','birds',false,'{"unitCost":70}');`);
   await db.exec(fs.readFileSync('supabase/migrations/20261208230000_breed_age_pricing.sql','utf8'));
   const only=async(q,p=[])=> (await db.query(q,p)).rows[0].x;
   const change=(action,id,rev,breed,min,max,price)=>only('select public.technestus_breed_prices_change($1,$2,$3,$4,$5,$6,$7) x',[action,id,rev,breed,min,max,price]);
   const read=()=>only('select public.technestus_breed_prices_read() x');
   await db.exec(`set role anon;set test.identity='${user}';set test.permission='edit';`);
   await assert.rejects(read(),/permission denied/);
   await db.exec("set role authenticated;set test.permission='view';");
   assert.deepEqual(await read(),[]);
   await assert.rejects(change('add',null,null,'Sasso',1,3,100),/Sales edit/);
   await db.exec("set test.permission='edit';");
   const a=await change('add',null,null,'Sasso',1,3,100);
   await assert.rejects(change('add',null,null,' sasso ',3,7,150),/overlap/);
   assert.equal((await change('add',null,null,'sasso',4,7,150)).status,'ok');
   assert.equal((await change('update',a.id,0,'Sasso',1,3,120)).status,'conflict');
   assert.equal((await change('update',a.id,1,'Sasso',1,3,120)).status,'ok');
   const rows=await read();
   assert.equal(P.suggest(rows,' SASSO ',3,3),120);
   assert.equal(P.suggest(rows,'sasso',3,4),null);
   assert.equal(P.suggest(rows,'sasso',4,7),150);
   assert.equal(await only('select public.technestus_quote_farm_unit_cost($1) x',['1']),null);
   await db.exec("set test.farm='yes';");
   assert.equal(Number(await only('select public.technestus_quote_farm_unit_cost($1) x',['1'])),55.1256);
   assert.equal(await only('select public.technestus_quote_farm_unit_cost($1) x',['2']),null);
   await assert.rejects(db.query('select * from public.technestus_breed_prices'),/permission denied/);
 }finally{await db.close();}
 const args={quantity:50,outside:20,farmCost:70,outPrice:105,supplier:true,method:'delivery',delivery:'900',price:'100'};
 assert.deepEqual(P.estimate(args),{cost:5100,breakEven:102,margin:-100,below:true});
 assert.match(P.estimate({...args,delivery:''}).missing.join(' '),/delivery cost/);
 assert.match(P.estimate({...args,farmCost:null}).missing.join(' '),/farm-batch cost/);
 assert.match(P.estimate({...args,supplier:false}).missing.join(' '),/supplier/);
 let html=fs.readFileSync('public/breed-pricing-preview.html','utf8');
 html=html.replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,x)=>'<script>'+fs.readFileSync('public/'+x,'utf8')+'</script>');
 const dom=new JSDOM(html,{runScripts:'dangerously'});
 try{
   const d=dom.window.document;
   assert.match(d.getElementById('estimate').textContent,/Below estimated break-even/);
   const f=d.getElementById('trial');
   f.elements.age.value='21';f.dispatchEvent(new dom.window.Event('input'));
   d.getElementById('apply').click();
   assert.equal(f.elements.price.value,'200');
   assert.match(d.getElementById('estimate').textContent,/4,900/);
 }finally{dom.window.close();}
 const scripts=['breed-pricing.js','breed-pricing-erp.js','customer-quote-staff.js']
   .map(f=>'<script>'+fs.readFileSync('public/'+f,'utf8')+'</script>').join('');
 const fixture='<div class="head"><div class="toolbar"></div></div><div id="modal"></div><script>'+
  'let page="sales",sessionUser={id:"abc"},userProfile={active:true},canView=()=>true,canWrite=()=>true;'+
  'let render=()=>{},openModal=(t,h)=>{const d=document.getElementById("modal");d.className="show";d.innerHTML=h;};'+
  'window.TECHNESTUS_CUSTOMER_PORTAL_URL="https://orders.example.invalid/";'+
  'let supabaseClient={rpc:async(n)=>({data:n.includes("quote_queue")?{rows:[{id:"1",stage:"requested",request:{quantity:50,product:"Sample Kienyeji",minAge:1,maxAge:3,method:"delivery"}}],stock:[{id:"11",breed:"Sample Kienyeji",count:30}]}:n.includes("farm_unit_cost")?70:[{id:"1",breed:"Sample Kienyeji",min:1,max:3,price:100}]})};</script>';
 const qdom=new JSDOM(fixture+scripts,{url:'https://technetus-farm.vercel.app',runScripts:'dangerously'});
 try{
   const w=qdom.window,d=w.document;
   w.eval('render()');
   assert.ok(d.querySelector('#breed-prices-button'));
   w.technestusOpenQuotations();
   await new Promise(r=>setTimeout(r,0));
   d.querySelector('[data-quote]').click();
   await new Promise(r=>setTimeout(r,0));
   const f=d.querySelector('#cq-offer');
   assert.equal(f.elements.price.value,'100');
   f.elements.outside.value='20';f.elements.outPrice.value='105';f.elements.deliveryEstimate.value='900';
   f.elements.supplierConfirmed.checked=true;f.elements.stock.value='11';
   f.elements.stock.dispatchEvent(new w.Event('change',{bubbles:true}));
   await new Promise(r=>setTimeout(r,0));
   assert.match(d.getElementById('cq-break-even').textContent,/below estimated break-even.*102.00/);
   f.elements.price.value='125';f.elements.price.dispatchEvent(new w.Event('input',{bubbles:true}));
   assert.match(d.getElementById('cq-break-even').textContent,/1,150.00/);
 }finally{qdom.window.close();}
 console.log('PASS: sales permissions, private table, age overlap and exact boundaries, version conflicts, carried Farm cost, mixed/direct break-even and preview.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
