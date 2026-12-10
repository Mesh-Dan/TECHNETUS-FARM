(()=>{
 'use strict';
 const route='batch-sales', enabled=location.hostname==='technetus-farm.vercel.app'||
   (['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_BATCH_SALES===true);
 if(!enabled)return;
 const names={lot:'technestus_outside_lot_add',alloc:'technestus_outside_allocate',sale:'technestus_farm_batch_quick_sale',expense:'technestus_batch_expense_link'};
 const see=()=>Boolean(sessionUser&&userProfile?.active===true&&['eggs','hatches','brooding','birds','sales','expenses'].every(canView));
 const can=act=>see()&&navigator.onLine&&(act==='expense'?canWrite('expenses'):act==='alloc'?canWrite('sales'):canWrite('sales')&&canWrite('birds'));
 const allowedErrors=['Farm and Sales','Sales edit','Accounting edit','Enter received','A lot already','Choose a supplier','Not enough','The supplier lot','The assigned supplier','That expense','Choose a dated','This expense','Choose a linked','Review sale','This month is closed','Could not create','Could not complete'];
 async function call(name,args){
   const {data,error}=await supabaseClient.rpc(name,args);
   if(error)throw Error(allowedErrors.some(x=>error?.message?.startsWith(x))?error.message:'Could not verify the update. Check the records before retrying.');
   return data;
 }
 async function read(){
   const snapshot=await call('technestus_batch_trace_read');
   if(!see()||!snapshot)return snapshot;
   // Read only the fields needed for review, through the existing sales permissions.
   try{
     const {data,error}=await supabaseClient.from('app_records')
       .select('record_id,date:payload->>date,item:payload->>item,qty:payload->>quantity')
       .eq('module','sales').eq('deleted',false).is('payload->>reservation_id',null)
       .order('payload->>date',{ascending:false,nullsFirst:false}).order('record_id').limit(101);
     if(error||!Array.isArray(data))return snapshot;
     const recorded=new Set((snapshot.orders||[]).filter(o=>o.sale!=null).map(o=>String(o.sale)));
     return {...snapshot,saleLinkReview:{rows:data.slice(0,100).filter(r=>!recorded.has(String(r.record_id))),limited:data.length>100}};
   }catch{return snapshot;}
 }
 const ui=window.TechnestusBatchSalesUI.make({view:()=>see()&&page===route,can,read,
   write:(act,p)=>{if(!can(act))throw Error('Your role cannot make this change.');return call(names[act],p);},
   saleId:()=>String(uid()),directEntry:()=>window.technestusOpenDirectSale?.()});
 let owner;
 const oldGo=go,oldRender=render,oldNav=nav;
 function button(){
   const b=document.createElement('button');b.type='button';b.textContent='Batch Sales & Profit';
   if(page===route)b.classList.add('active');
   b.onclick=()=>go(route);return b;
 }
 window.technestusResetBatchSales=()=>{owner=null;ui.reset();};
 window.technestusCanOpenBatchSales=see;
 window.technestusOpenBatchSales=()=>go(route);
 go=function(p){if(p!==route)return oldGo(p);if(see()){ui.reset();page=route;render();}};
 nav=function(){oldNav();if(see())document.getElementById('nav').append(button());};
 render=function(){
   if(owner!==sessionUser?.id){ui.reset();owner=sessionUser?.id;}
   if(page===route){
     if(!see()){page='dashboard';return oldRender();}
     nav();ui.mount(document.getElementById('main'));return;
   }
   const out=oldRender();
   if(see()&&['eggs','hatches','birds','sales','accounting'].includes(page))document.querySelector('#main .head .toolbar')?.append(button());
   return out;
 };
})();
