const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const dist=__dirname+'/../dist/',origin='https://technetus-farm.vercel.app';
const fixture=`
const staff={id:'00000000-0000-4000-8000-000000000001'};
const rows=[
 {module:'investors',record_id:'10',version:1,payload:{name:'Fixture name',investorId:'INV-TEST'}},
 {module:'investments',record_id:'11',version:2,payload:{investorId:'INV-TEST',agreementId:'A-01',receivedDate:'2026-12-04',totalPayable:500}},
 {module:'repayments',record_id:'12',version:4,payload:{agreementId:'A-01',paymentId:'P-LINKED',date:'2026-12-08',amount:100}},
 {module:'repayments',record_id:'13',version:5,payload:{agreementId:'NO-MATCH',paymentId:'P-TEST',date:'2026-12-08',amount:50}}
];
window.removals=[];
window.supabase={createClient:()=>({
 auth:{async signInWithPassword(){return {data:{user:staff}}},async getUser(){return {data:{user:staff}}},async signOut(){}},
 from(){const q={select(){return q},eq(){return q},in(){return q},order(){return q},async range(){return {data:rows.slice()}},
 async single(){return {data:{id:staff.id,full_name:'Fixture User',active:true,role:location.search?'employee':'super_admin',permissions:{investors:{read:true,write:true}}}}}};return q;},
 async rpc(method,args){if(method==='technestus_remove_investment_test'){window.removals.push(args);await Promise.resolve();rows.splice(rows.findIndex(x=>x.record_id===args.p_record_id),1);return {data:{status:'ok',version:args.p_expected_version+1}};}return {data:[]};},
 channel(){const q={on(){return q},subscribe(){return q}};return q;},removeChannel(){}
})};`;
class Assets extends ResourceLoader {fetch(v){
 const u=new URL(v);
 if(u.hostname==='cdn.jsdelivr.net')return Promise.resolve(Buffer.from(fixture));
 const p=dist+u.pathname.slice(1);
 return u.origin===origin&&fs.existsSync(p)&&fs.statSync(p).isFile()?Promise.resolve(fs.readFileSync(p)):null;
}}
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,15))}throw Error('timed out');}
async function run(ordinary){
 const log=new VirtualConsole(),errors=[];log.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync(dist+'index.html','utf8'),{url:origin+(ordinary?'/?staff':'/'),virtualConsole:log,resources:new Assets(),runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){w.structuredClone=structuredClone;w.alert=()=>{};}});
 const w=dom.window,d=w.document;
 try{
 await until(()=>d.readyState==='complete');
 const login=d.querySelector('#loginForm');
 login.elements.email.focus();login.elements.email.value='fixture@example.test';login.elements.password.focus();login.elements.password.value='fixture';
 login.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await until(()=>w.eval('farmSnapshot && !farmReading'));w.go('investments');
 const cleanup=[...d.querySelectorAll('#main button')].find(x=>x.textContent==='Remove test records');
 assert.equal([...d.querySelectorAll('#main button')].some(x=>x.textContent==='Delete'),false);
 if(ordinary){assert.equal(cleanup,undefined);w.openInvestmentTestCleanup();assert.equal(w.removals.length,0);return;}
 cleanup.click();
 const tbody=()=>d.querySelector('#mbody tbody'), tr=ref=>[...tbody().querySelectorAll('tr')].find(x=>x.textContent.includes(ref));
 assert.match(tr('P-LINKED').textContent,/Linked to an agreement/);
 assert.match(tr('A-01').textContent,/Has linked repayments/);
 assert.match(tr('INV-TEST').textContent,/Has linked agreements/);
 tr('P-TEST').querySelector('button').click();
 const f=d.querySelector('#tn-investment-cleanup'),submit=()=>f.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 f.elements.reason.value='Verified test entry';f.elements.confirmation.value='incorrect';submit();assert.equal(w.removals.length,0);
 f.elements.confirmation.value='REMOVE P-TEST';submit();submit();
 await until(()=>d.querySelector('#mbody .note').textContent.startsWith('Test entry removed.'));
 assert.equal(w.removals.length,1);
 assert.equal(w.removals[0].p_record_id,'13');
 assert.equal(w.removals[0].p_expected_version,5);
 assert.equal(tr('P-TEST'),undefined);
 assert.ok(tr('P-LINKED'));
 assert.equal(w.eval('db.investments[0].outstanding'),400);
 assert.deepEqual(errors,[]);
 }finally{w.close();}
}
(async()=>{await run(false);await run(true);console.log('Built ERP: admin-only test clean-up, exact confirmation, protected linked entries and single confirmed refresh passed.');})().catch(e=>{console.error(e);process.exitCode=1;});
