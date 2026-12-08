(()=>{
 'use strict';
 const route='cash-forecast';
 const live=location.hostname==='technetus-farm.vercel.app'||
   ((location.hostname==='127.0.0.1'||location.hostname==='localhost')&&window.TECHNESTUS_TEST_FORECAST===true);
 if(!live||!window.TechnestusCashForecastUI)return;
 const see=()=>Boolean(sessionUser&&userProfile?.active===true&&canView('expenses'));
 const edit=()=>see()&&navigator.onLine&&(userProfile.role==='super_admin'||userProfile.role==='admin'||
   (Array.isArray(userProfile.permissions)?userProfile.write_permissions?.includes('expenses'):userProfile.permissions?.accounting?.write===true));
 let owner=null;
 async function rpc(name,args){
   if(!supabaseClient)throw Error('Not connected');
   const {data,error}=await supabaseClient.rpc(name,args);
   if(error)throw error;
   return data;
 }
 const box=window.TechnestusCashForecastUI.create({
   canView:()=>see()&&page===route,canWrite:edit,read:()=>rpc('technestus_cash_plan_read'),
   save:(p_version,p_body)=>rpc('technestus_cash_plan_save',{p_version,p_body}),
   invoices:()=>['invoices','sales','receipts'].every(canView)?
     window.TechnestusCashForecast.invoiceBalances(db.invoices,db.sales,db.receipts):null
 });
 const oldRender=render,oldNav=nav,oldGo=go;
 function makeButton(active){
   const b=document.createElement('button');b.type='button';b.textContent='Weekly Cash Forecast';
   if(active)b.classList.add('active');
   b.onclick=()=>go(route);return b;
 }
 nav=function(){oldNav();if(see())document.getElementById('nav').append(makeButton(page===route));};
 go=function(next){
   if(next!==route)return oldGo(next);
   if(!see())return;
   page=route;render();
 };
 window.technestusResetForecast=()=>{owner=null;box.reset();};
 render=function(){
   if(owner!==sessionUser?.id){box.reset();owner=sessionUser?.id||null;}
   if(page===route){
      if(!see()){page='dashboard';return oldRender();}
      nav();box.mount(document.getElementById('main'));return;
   }
   const out=oldRender();
   if(page==='accounting'&&see())document.querySelector('#main .head .toolbar')?.append(makeButton(false));
   return out;
 };
})();
