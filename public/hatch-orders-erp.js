(()=>{
 'use strict';
 const route='hatch-orders';
 if(!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_HATCH_PLANNER===true)))return;
 if(!window.TechnestusHatchOrdersUI)return;
 const access=()=>Boolean(sessionUser&&userProfile?.active===true&&['sales','hatches','brooding','birds'].every(canView));
 let owner=null;
 const app=window.TechnestusHatchOrdersUI.create({
   canView:()=>access()&&page===route,
   async read(){if(!supabaseClient||!navigator.onLine)throw Error('Connect to verify records.');
     const {data,error}=await supabaseClient.rpc('technestus_hatch_order_snapshot');
     if(error)throw error;return data;},
   openOrders:()=>window.openTechnestusSharedReservations?.()
 });
 const origRender=render,origNav=nav,origGo=go;
 function button(active){
   const b=document.createElement('button');b.type='button';b.textContent='Hatch-to-Orders Planner';
   if(active)b.classList.add('active');b.onclick=()=>go(route);return b;
 }
 window.technestusResetHatchOrders=()=>{owner=null;app.reset();};
 nav=function(){origNav();if(access())document.getElementById('nav').append(button(page===route));};
 go=function(p){if(p!==route)return origGo(p);if(access()){app.reset();page=route;render();}};
 render=function(){
   if(owner!==sessionUser?.id){app.reset();owner=sessionUser?.id||null;}
   if(page===route){
     if(!access()){page='dashboard';return origRender();}
     nav();app.mount(document.getElementById('main'));return;
   }
   const out=origRender();
   if(access()&&['hatches','sales'].includes(page))document.querySelector('#main .head .toolbar')?.append(button(false));
   return out;
 };
})();
