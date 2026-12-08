(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('erp-demo-note').textContent='This sample menu is available only on the preview deployment.';
   document.querySelector('.demo-controls').hidden=true;return;
 }
 const api=window.TechnestusFolderNav;
 const all={dashboard:'Dashboard',incubators:'Incubators',eggs:'Egg batches',hatches:'Hatchery',brooding:'Brooding',birds:'Bird stock',mortality:'Mortality','hatch-orders':'Hatch-to-Orders Planner',customers:'Customers',sales:'Sales',invoices:'Invoices',receipts:'Receipts',accounting:'Accounting',expenses:'Expenses',payables:'Supplier bills',journals:'Journal entries','cash-forecast':'Weekly Cash Forecast','month-end':'Month-End Close',investors:'Investors',investments:'Agreements',repayments:'Repayments',reports:'Reports',analytics:'Monthly analytics','batch-sales':'Batch Sales & Profit','batch-budget':'Batch Budget vs Actual',communication:'Communication',users:'Users & permissions',audit:'Audit Trail',settings:'Data & settings'};
 const farm=new Set(['dashboard','incubators','eggs','hatches','brooding','birds','mortality','communication']);
 let role='admin',route='dashboard',state=api.createState(role);
 function setup(){
   const tablist=Object.entries(all).filter(([k])=>role==='admin'||farm.has(k)).map(([k,name])=>{
      const b=document.createElement('button');b.textContent=name;b.type='button';b.dataset.route=k;if(k===route)b.classList.add('active');
      b.onclick=()=>{route=k;setup();};
      return b;
   });
   api.mount(document.getElementById('nav'),tablist,state,route);
   document.getElementById('erp-demo-title').textContent=all[route];
   document.querySelectorAll('[data-role]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.role===role)));
 }
 document.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{role=b.dataset.role;route='dashboard';state=api.createState(role);setup();});
 setup();
})();
