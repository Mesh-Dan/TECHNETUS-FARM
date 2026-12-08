(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('wf-demo').textContent='The sample forecast is available only on the preview deployment.';return;
 }
 const m=window.TechnestusCashForecast;
 const start=m.kenyaDate(), on=n=>m.add(start,n),id=()=>crypto.randomUUID();
 let state={version:1,body:{start,cash:300000,mpesa:500000,bank:400000,rows:[
   {id:id(),kind:'eggs',date:on(1),label:'Farm A (sample)',eggs:280,unit:2800,delivery:50000,excluded:false},
   {id:id(),kind:'eggs',date:on(2),label:'Farm B (sample)',eggs:160,unit:3000,delivery:35000,excluded:false},
   {id:id(),kind:'feed',date:on(3),label:'Starter feed (sample)',amount:250000,excluded:false},
   {id:id(),kind:'customer',date:on(5),label:'Expected chick collection (sample)',amount:2500000,excluded:false},
   {id:id(),kind:'repayment',date:on(9),label:'Repayment due (sample)',amount:650000,excluded:false}
 ]}};
 const clone=x=>JSON.parse(JSON.stringify(x));
 window.TechnestusCashForecastUI.create({
   canView:()=>true,canWrite:()=>true,read:async()=>clone(state),
   save:async(version,body)=>version===state.version?(state={status:'ok',version:version+1,body:clone(body),updatedAt:new Date().toISOString()}):{status:'conflict'},
   invoices:()=>[{source:'invoice:101',label:'Invoice DEMO-001',date:on(7),amount:750000}]
 }).mount(document.getElementById('main'));
})();
