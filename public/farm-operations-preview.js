(()=>{
'use strict';
const host=document.querySelector('#preview-main'), net=document.querySelector('[data-net]');
const today='2026-12-19', scope='demo-only-'+crypto.randomUUID();
let testedOffline=false, clean,saleRows=[],entries=[], sold={},moves={},hooks;
const flock={id:42,label:'Demo layers',bird_type:'commercial',breed:'Demo Brown',hatch:'2026-05-21',born_on:'2026-05-21',entered_on:'2026-10-17',quantity:100,house:'House 2',source_kind:'supplier',source_ref:'DEMO-42',supplier:'Sample Hatchery',intake_stage:'laying',opening_eggs:60,opening_cost:6000};
let target=[{age:180,pct:85}];
const hist={entry_on:'2026-12-18',eggs:76,rejects:1,sold:0,other_eggs:0,feed_kg:10,feed_cost:500,direct_cost:0,deaths:0,removed:0};
const feed={key:'layer mash',feed:'Layer mash',kg:40};
let grades={ungraded:135,small:0,standard:0,large:0};
const receipts={};
Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!testedOffline});
const sleep=()=>new Promise(r=>setTimeout(r,120));
const business=message=>Object.assign(new Error(message),{code:'P0001'});
net.onclick=()=>{
 testedOffline=!testedOffline; net.setAttribute('aria-pressed',String(testedOffline));
 net.textContent=testedOffline?'Restore connection':'Simulate weak connection';
 window.dispatchEvent(new Event(testedOffline?'offline':'online'));
};
function layerPage(){
 const A=window.TechnestusLayersOutbox;
 const outbox=A.create({repo:A.repository(window.indexedDB,scope),active:()=>host.dataset.page==='layers',
  online:()=>navigator.onLine,notify:()=>hooks?.notify(),synced:()=>hooks?.synced(),
  send:async({id,d})=>{
   await sleep();if(!navigator.onLine)throw Error('Offline');
   if(moves[id])return moves[id];
   if(entries.some(e=>e.entry_on===d.entry_on)||d.entry_on<=hist.entry_on)throw business('A daily update is already recorded on that date.');
   const used=Number(d.feed_kg),good=Number(d.eggs)-Number(d.rejects);
   if(used>feed.kg)throw business('Not enough feed in inventory.');
   const next={...grades};
   next.ungraded+=good-Object.values(d.grades).reduce((a,b)=>a+b,0);
   for(const [k,v] of Object.entries(d.grades))next[k]+=v;
   next[d.other_grade]-=Number(d.other_eggs);
   if(Object.values(next).some(v=>v<0))throw business('Not enough eggs in this grade.');
   grades=next;feed.kg-=used;entries.push({...d,feed_cost:used*50,sold:0});return moves[id]={ok:true};
  }
 });
 const dispose=window.TechnestusLayers.mount(host,{
  sample:true, allowed:()=>host.dataset.page==='layers',write:()=>true,capture:()=>true,
  read:async()=>{if(testedOffline)throw Error();return {today,flocks:[flock],hatches:[],outside:[]};}, days:async()=>[hist,...entries],
  create:async()=>{throw business('Flock intake is not enabled in this demo. Open Demo layers to try the upgraded workflow.');},outbox,outboxHooks:x=>{hooks=x;},
  linked:async()=>({feed:[feed],grades,canSell:true,canDaily:true,canViewCosts:true,sales:saleRows,metrics:{saleMargin:saleRows.length?saleRows.reduce((a,s)=>a+s.total-s.eggs*6.7,0):null}}),
  sale:async(_,key,d)=>{
   await sleep();if(testedOffline)throw Error();if(sold[key])return sold[key];
   const eggs=Number(d.quantity)*(d.units==='tray'?30:1), total=Number(d.quantity)*Number(d.unit_price);
   if(eggs>grades[d.grade])throw business('Not enough eggs in the selected grade.');
   if(Number(d.paid)>total)throw business('Payment is greater than the sale total.');
   grades[d.grade]-=eggs;
   const s={id:key,customer:d.customer,grade:d.grade,eggs,total,paid:Number(d.paid),balance:total-Number(d.paid),sale_on:d.sale_on};
   saleRows.unshift(s);return sold[key]={ok:true};
  },
  payment:async(_,key,d)=>{
   await sleep();if(testedOffline)throw Error();if(receipts[key])return receipts[key];
   const s=saleRows.find(s=>s.id===d.sale_id),amount=Number(d.amount);
   if(!s||amount>s.balance)throw business('Payment is greater than the balance.');
   s.paid+=amount;s.balance-=amount;return receipts[key]={ok:true};
  }
 });
 clean=()=>{dispose();void outbox.close();hooks=null;};
}
function paint(p){
 clean?.();clean=undefined;host.dataset.page=p;
 if(p==='layers'){if(testedOffline)net.click();layerPage();return;}
 if(p==='workspaces'){
  host.innerHTML='<section class="panel"><h2>Dedicated farm workspaces</h2><p>Each customer farm runs on its own site with its own database, staff accounts, and reports. This preview does not create farm accounts or change the Technestus database.</p><p>Packaging has been tested with two sample farms. A real customer workspace is only provisioned after its hosting and database are confirmed.</p></section>';return;
 }
 const d=entries.at(-1)||hist;
 window.TechnestusFarmAlerts.mountPage(host,{today,canEditTargets:true,forecastAllowed:true,
  feeds:[{...feed,reorder:15,fullWindow:true,issuedKg:140,issueDays:14}],
  flocks:[{id:42,label:flock.label,house:flock.house,targets:target,phase:'laying',latest:d.entry_on,age:211,todayAge:212,rate:Number(d.eggs)}]},
  {refresh:()=>paint('alerts'),save:async(_f,rows)=>{target=rows;paint('alerts');}});
}
for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>paint(b.dataset.page);
paint('layers');
})();
