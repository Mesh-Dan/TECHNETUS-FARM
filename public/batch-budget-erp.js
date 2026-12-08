(()=>{
 'use strict';
 const route='batch-budget';
 if(!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_BATCH_BUDGET===true)))return;
 if(!window.TechnestusBatchBudgetUI)return;
 const view=()=>Boolean(sessionUser&&userProfile?.active===true&&['eggs','hatches','brooding','birds','sales','expenses'].every(canView));
 const edit=()=>view()&&navigator.onLine&&canWrite('expenses');
 async function call(name,args){const {data,error}=await supabaseClient.rpc(name,args);if(error)throw Error('Batch Budget update unavailable');return data;}
 const ui=window.TechnestusBatchBudgetUI.make({view:()=>view()&&page===route,edit,
   async read(){
     const [snapshot,budgets]=await Promise.all([call('technestus_batch_trace_read'),call('technestus_batch_budgets_read')]);
     return {snapshot,budgets};
   },
   save(t,version,body){if(!edit())throw Error();return call('technestus_batch_budget_save',{p_kind:t.kind,p_id:String(t.id),p_version:version,p_body:body});}
 });
 const oldGo=go,oldNav=nav,oldRender=render;
 let owner;
 function button(){
   const b=document.createElement('button');b.type='button';b.textContent='Batch Budget vs Actual';
   if(page===route)b.classList.add('active');
   b.onclick=()=>go(route);return b;
 }
 window.technestusResetBatchBudget=()=>{owner=null;ui.reset();};
 nav=function(){oldNav();if(view())document.getElementById('nav')?.append(button());};
 go=function(p){if(p!==route)return oldGo(p);if(view()){page=route;render();}};
 render=function(){
   if(owner!==sessionUser?.id){ui.reset();owner=sessionUser?.id;}
   if(page===route){
     if(!view()){page='dashboard';return oldRender();}
     nav();ui.mount(document.getElementById('main'));return;
   }
   const out=oldRender();
   if(view()&&['hatches','birds','batch-sales','accounting'].includes(page))
     document.querySelector('#main .head .toolbar')?.append(button());
   return out;
 };
})();
