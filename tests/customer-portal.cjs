const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),child=require('node:child_process');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'..'),dist=path.join(root,'dist');
const uid='10000000-0000-0000-0000-000000000000';
async function sql(){
 const pg=await PGlite.create();
 const query=(q,p=[])=>pg.query(q,p).then(r=>r.rows[0]?.v);
 const manage=(id,action,days=14,note='',ready=false)=>query('select public.technestus_manage_customer_link($1,$2,$3,$4,$5) v',[id,action,days,note,ready]);
 const open=t=>query('select public.technestus_customer_order($1) v',[t]);
 try{
   await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    insert into auth.users values ('${uid}');
    create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('test.id',true),'')::uuid\$\$;
    create function public.can_module(p_module text,p_edit boolean) returns boolean language sql stable as
    \$\$select p_module='sales' AND (current_setting('test.access',true)='edit' OR (current_setting('test.access',true)='view' AND not p_edit))\$\$;
    create table public.technestus_reservations(id bigint primary key,stage text,version int,payload jsonb,pickup_date date);
    create table public.technestus_reservation_payments(id bigint primary key,reservation_id bigint,kind text,amount numeric,method text,received_on date,reference text);
    create function public.technestus_reservation_payment_totals(p_id bigint) returns table(deposits numeric,later numeric,last_date date) language sql stable as
    \$\$select coalesce(sum(case kind when 'deposit' then amount when 'refund' then -amount else 0 end),0),
       coalesce(sum(amount) filter (where kind='balance'),0),max(received_on) from public.technestus_reservation_payments where reservation_id=p_id\$\$;
    insert into public.technestus_reservations values
     (10,'open',1,'{"customer":"Hidden Name","phone":"Hidden Phone","quantity":50,"price":100,"date":"2026-12-19","eggPrice":25,"pickupCash":0}',null),
     (20,'open',1,'{"customer":"Another person","quantity":40,"price":200,"date":"2026-12-21"}',null);
    insert into public.technestus_reservation_payments values
     (30,10,'deposit',1000,'mpesa','2026-12-08','SECRET PAYMENT CODE'),(31,10,'refund',100,'mpesa','2026-12-10','HIDDEN REFUND CODE');
   `);
   await pg.exec(fs.readFileSync(path.join(root,'supabase/migrations/20261208200000_customer_portal.sql'),'utf8'));
   await pg.exec(`set role anon;set test.id='${uid}';set test.access='edit';`);
   assert.equal(await open('a'.repeat(64)),null);
   await assert.rejects(manage(10,'status'),/permission denied/);
   await pg.exec("set role authenticated;set test.access='view';");
   await assert.rejects(manage(10,'issue'),/Sales edit/);
   await pg.exec("set test.access='edit';");
   await assert.rejects(manage(10,'issue',31),/30 days/);
   const a=await manage(10,'issue',14,'Collect at the gate.',true);
   const b=await manage(20,'issue');
   assert.match(a.token,/^[0-9a-f]{64}$/);
   assert.notEqual(a.token,b.token);assert.equal((await manage(10,'status')).token,undefined);
   await assert.rejects(pg.query('select * from public.technestus_customer_portal_links'),/permission denied/);
   await pg.exec("set role anon;");
   const guest=await open(a.token);
   assert.equal(guest.order,'TN-10');assert.equal(guest.status,'ready');
   assert.equal(guest.quantity,50);assert.equal(guest.deposit,900);assert.equal(guest.received,900);assert.equal(guest.balance,4100);
   assert.equal(guest.receipts.length,2);assert.equal(guest.receipts[0].receipt,'TNP-30');
   assert.doesNotMatch(JSON.stringify(guest),/Hidden|Another|SECRET|CODE|eggPrice|phone/);
   assert.equal((await open(b.token)).order,'TN-20');
   await pg.exec("reset role;update public.technestus_reservations set version=2 where id=10;");
   assert.equal((await open(a.token)).status,'booked');
   await pg.exec(`update public.technestus_reservations set version=3,stage='closed',pickup_date='2026-12-19',payload=payload||'{"pickupCash":2000,"paymentMethod":"cash"}' where id=10;
     insert into public.technestus_reservation_payments values (32,10,'balance',2100,'cash','2026-12-22','SECRET');
     set role anon;`);
   const closed=await open(a.token);
   assert.equal(closed.status,'collected');assert.equal(closed.balance,0);assert.equal(closed.received,5000);assert.equal(closed.pickupInstructions,'');
   assert.equal(closed.receipts.at(-1).kind,'pickup');
   await pg.exec("set role authenticated;");
   const replacement=await manage(10,'issue',1);
   assert.equal(await open(a.token),null);assert.equal((await open(replacement.token)).order,'TN-10');
   await manage(10,'revoke');
   assert.equal(await open(replacement.token),null);
   await pg.exec("reset role;update public.technestus_customer_portal_links set expires_at=now()-interval '1 second' where reservation_id=20;");
   assert.equal(await open(b.token),null);
   await pg.exec("set role authenticated;");
   const beforeCancel=await manage(20,'issue');
   await pg.exec("reset role;update public.technestus_reservations set stage='cancelled' where id=20;set role anon;");
   assert.equal(await open(beforeCancel.token),null);
 }finally{await pg.close();}
}
async function browser(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cp-standalone-'));
 const inline=(body,src)=>body.replace(/<script src="([^"]+)" defer><\/script>/g,(_,f)=>'<script>'+fs.readFileSync(path.join(src,f),'utf8')+'</script>');
 try{
   child.execFileSync(process.execPath,[path.join(root,'tools/build-customer-portal.cjs'),temp]);
   assert.deepEqual(fs.readdirSync(temp).sort(),['customer-portal.css','customer-portal.js','icons','images','index.html','portal-config.js','robots.txt','vercel.json']);
   const policy=JSON.parse(fs.readFileSync(path.join(temp,'vercel.json'),'utf8'));
   assert.match(JSON.stringify(policy),/frame-ancestors 'none'/);
   const demoHTML=inline(fs.readFileSync(path.join(dist,'customer-portal-preview.html'),'utf8'),dist);
   let dom=new JSDOM(demoHTML,{url:'https://technetus-farm-test-technestus.vercel.app/customer-portal-preview.html',runScripts:'dangerously'});
   const dd=dom.window.document;assert.match(dd.body.textContent,/Ready for pickup/);
   dd.querySelector('[data-example="collected"]').click();assert.match(dd.body.textContent,/Collected/);
   dd.querySelector('[data-index="1"]').click();assert.match(dd.querySelector('#cp-receipt').textContent,/Pickup payment received/);
   dd.querySelector('#cp-back-receipt').click();dd.querySelector('[data-example="expired"]').click();assert.match(dd.querySelector('#cp-body').textContent,/no longer active/);
   dom.window.close();
   const token='f'.repeat(64);let req;
   const realHTML=inline(fs.readFileSync(path.join(temp,'index.html'),'utf8'),temp);
   dom=new JSDOM(realHTML,{url:'https://orders.example.test/#'+token,runScripts:'dangerously',beforeParse(w){w.fetch=async(url,opts)=>{
     if(String(url).endsWith('technestus_customer_quote_guest'))return {ok:true,json:async()=>null};req=[String(url),opts];return {ok:true,json:async()=>({order:'TN-MOCK',status:'booked',pickupDate:'2026-12-19',quantity:15,total:1500,deposit:0,received:0,balance:1500,receipts:[],pickupInstructions:'<img src=x> literal'})};
   };}});
   try{
     await new Promise(r=>setTimeout(r,35));
     const w=dom.window,d=w.document;
     assert.equal(w.location.hash,'');assert.equal(w.localStorage.length,0);
     assert.match(req[0],/technestus_customer_order$/);assert.equal(req[1].method,'POST');
     assert.deepEqual(JSON.parse(req[1].body),{p_token:token});assert.equal(req[1].credentials,'omit');
     assert.match(d.querySelector('#cp-body').textContent,/TN-MOCK/);
     assert.equal(d.querySelector('#cp-body img'),null);
     assert.ok(!d.body.textContent.includes(token));
   }finally{dom.window.close();}
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
async function staff(){
 const html=`<div id="modal"></div><script>
 window.TECHNESTUS_CUSTOMER_PORTAL_URL='https://orders.example.test/';
 let sessionUser={id:'fake'},userProfile={active:true},page='sales';
 let canView=()=>true, canWrite=()=>true;
 let called=[];
 const supabaseClient={rpc:async(name,p)=>{
   called.push([name,p]);
   return {data:p.p_action==='status'?{active:false,note:'',ready:false}:p.p_action==='issue'?
   {active:true,token:'a'.repeat(64),expires:new Date().toISOString(),ready:p.p_ready,note:p.p_note}:{active:false,note:''}};
 }};
 const openModal=(title,body)=>{
   const modal=document.getElementById('modal');modal.classList.add('show');modal.innerHTML=body;
 };
 </script><script>`+fs.readFileSync(path.join(dist,'customer-portal-staff.js'),'utf8')+'</script>';
 const dom=new JSDOM(html,{url:'https://technetus-farm.vercel.app',runScripts:'dangerously',beforeParse(w){w.confirm=()=>true;}});
 try{
   const w=dom.window,d=w.document,find=x=>d.querySelector(x),settle=()=>new Promise(r=>setTimeout(r,10));
   assert.equal(w.technestusCanManageCustomerLink(),true);
   w.technestusManageCustomerLink({id:'21',stage:'open'});
   await settle();
   const f=find('#cp-staff-form');f.elements.note.value='Farm gate';f.elements.ready.checked=true;
   f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
   await settle();
   assert.equal(find('#cp-staff-url').value,'https://orders.example.test/#'+'a'.repeat(64));
   assert.match(find('#cp-staff-body').textContent,/Link created/);
   find('#cp-staff-revoke').click();
   await settle();
   assert.equal(find('#cp-staff-url'),null);assert.match(find('#cp-staff-body').textContent,/no longer works/);
 }finally{dom.window.close();}
}
(async()=>{await sql();await browser();await staff();console.log('PASS: isolated guest, staff link actions, payment receipts, expiry, revocation and private token handling');})().catch(e=>{console.error(e);process.exitCode=1;});
