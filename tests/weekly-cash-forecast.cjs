const assert=require('node:assert/strict'),fs=require('node:fs');
const m=require('../public/cash-forecast-math.js');
const {PGlite}=require('@electric-sql/pglite');
const {JSDOM}=require('jsdom');
const opening={start:'2026-12-08',cash:300000,mpesa:500000,bank:400000};
const rows=[
 {id:'00000000-0000-0000-0000-000000000001',kind:'eggs',label:'Farm A',date:'2026-12-09',eggs:280,unit:2800,delivery:50000,excluded:false},
 {id:'00000000-0000-0000-0000-000000000002',kind:'eggs',label:'Farm B',date:'2026-12-10',eggs:160,unit:3000,delivery:35000,excluded:false},
 {id:'00000000-0000-0000-0000-000000000003',kind:'customer',label:'Invoice A',date:'2026-12-10',amount:2500000,excluded:false,source:'invoice:1'},
 {id:'00000000-0000-0000-0000-000000000004',kind:'feed',label:'starter feed',date:'2026-12-10',amount:250000,excluded:false},
 {id:'00000000-0000-0000-0000-000000000005',kind:'repayment',label:'Already paid',date:'2026-12-10',amount:999900,excluded:true}
];
const plan={...opening,rows};
function math(){
 const f=m.forecast(plan);
 assert.equal(f.weeks.length,8);assert.equal(f.horizon,'2027-02-01');
 assert.equal(f.weeks[0].eggQty,440);assert.equal(f.weeks[0].eggCost,1349000);
 assert.deepEqual(f.firstGap,{date:'2026-12-10',amount:399000});
 assert.equal(f.peakShortfall,399000);assert.equal(f.balance,2101000);
 assert.equal(f.weeks[1].opening,f.weeks[0].closing);
 assert.equal(m.dateKey('2026-02-30'),false);
 assert.equal(m.cents('11.01'),1101);
 const receivables=m.invoiceBalances([{id:1,number:'INV1',amount:200,dueDate:'2026-12-12'},{id:2,number:'INV2',amount:300},{id:3,number:'DUP',amount:900},{id:4,number:'DUP',amount:900}],
  [{invoice:'INV1',balance:100}],[{invoice:'INV1',amount:100},{invoice:'INV2',amount:200}]);
 assert.deepEqual(receivables.map(x=>[x.source,x.amount,x.date]),[['invoice:1',10000,'2026-12-12'],['invoice:2',10000,'']]);
}
async function dbTest(){
 const db=await PGlite.create();
 const read=()=>db.query("select public.technestus_cash_plan_read() AS r").then(x=>x.rows[0].r);
 const save=(v,p)=>db.query('select public.technestus_cash_plan_save($1,$2::jsonb) AS r',[v,JSON.stringify(p)]).then(x=>x.rows[0].r);
 try{
   await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as \$\$select nullif(current_setting('fixture.actor',true),'')::uuid\$\$;
    create function public.can_module(p_key text,p_write boolean) returns boolean language sql stable as
    \$\$select case current_setting('fixture.access',true) when 'edit' then true when 'view' then not p_write else false end AND p_key='expenses'\$\$;`);
   await db.exec(fs.readFileSync(__dirname+'/../supabase/migrations/20261208190000_weekly_cash_forecast.sql','utf8'));
   await db.exec(`set role anon; set fixture.actor='10000000-0000-0000-0000-000000000000';`);
   await assert.rejects(read(),/permission denied/);
   await db.exec("set role authenticated; set fixture.access='none';");
   await assert.rejects(read(),/Accounting view/);
   await db.exec("set fixture.access='view';");
   assert.equal((await read()).version,0);
   await assert.rejects(save(0,plan),/Accounting edit/);
   await assert.rejects(db.query('select * from public.weekly_cash_plan'),/permission denied/);
   await db.exec("set fixture.access='edit';");
   assert.equal((await save(0,plan)).version,1);
   assert.deepEqual((await read()).body,plan);
   assert.equal((await save(0,plan)).status,'conflict');
   assert.equal((await save(1,{...plan,cash:0})).version,2);
   assert.equal((await save(1,plan)).status,'conflict');
   await assert.rejects(save(2,{...plan,rows:[...rows,{...rows[2],id:'00000000-0000-0000-0000-000000000006'}]}),/duplicate/);
   await assert.rejects(save(2,{...plan,start:'2026-02-30'}),/out of range/);
   assert.equal((await read()).version,2);
 }finally{await db.close();}
}
const delay=()=>new Promise(r=>setTimeout(r,18));
async function wait(fn){for(let i=0;i<50;i++){const r=fn();if(r)return r;await delay();}throw Error('UI timeout');}
async function ui(){
 const dist=__dirname+'/../dist/';
 const html=fs.readFileSync(dist+'weekly-cash-preview.html','utf8').replace(/<script src="([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync(dist+p,'utf8')+'</script>');
 const dom=new JSDOM(html,{url:'https://technetus-farm-fixture-technestus.vercel.app/weekly-cash-preview.html',runScripts:'dangerously',pretendToBeVisual:true});
 const d=dom.window.document, q=x=>d.querySelector(x), a=x=>Array.from(d.querySelectorAll(x));
 const submit=x=>x.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
 try{
  await wait(()=>q('#wf-opening'));
  assert.match(q('#main').textContent,/440/);
  assert.match(q('#main').textContent,/Farm B \(sample\)/);
  q('[data-wf-id="eggs"]').click();
  let f=q('#wf-editor');
  f.elements.label.value='Third farm <sample>';f.elements.eggs.value='20';f.elements.unit.value='31';f.elements.delivery.value='120';f.elements.repeat.value='3';
  submit(f);
  assert.equal(a('td').filter(x=>x.textContent==='Third farm <sample>').length,3);
  assert.equal(q('td sample'),null);
  q('[data-wf-action="invoice"]').click();
  f=q('#wf-editor');
  assert.equal(f.elements.amount.value,'7500.00');
  submit(f);
  assert.match(q('#main').textContent,/Linked in plan/);
  q('[data-wf-action="save"]').click();
  await wait(()=>q('.wf-status').textContent.includes('Forecast saved'));
  q('[data-wf-action="reload"]').click();
  await wait(()=>q('.wf-status').textContent.includes('Shared plan loaded'));
  assert.equal(a('td').filter(x=>x.textContent==='Third farm <sample>').length,3);
  const app=fs.readFileSync(dist+'index.html','utf8');
  assert.ok(app.includes('cash-forecast-erp.js'));
 }finally{dom.window.close();}
}
(async()=>{math();await dbTest();await ui();console.log('PASS: egg costs by farm, cash timing, repeat planning, invoice balance, view/edit permissions, concurrent save protection, isolated demo');})().catch(e=>{console.error(e);process.exitCode=1;});
