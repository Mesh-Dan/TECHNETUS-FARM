(()=>{
'use strict';
const route='farm-stock-summary';
if(!(location.hostname==='technetus-farm.vercel.app'||(['127.0.0.1','localhost'].includes(location.hostname)&&window.TECHNESTUS_TEST_FARM_STOCK===true)))return;
if(!window.TechnestusFarmStock)return;
const allowed=()=>Boolean(sessionUser&&userProfile?.active===true&&['incubators','eggs','hatches','brooding','birds'].every(canView));
const oldNav=nav,oldGo=go,oldRender=render;
let dispose=null,owner=null;
window.technestusResetFarmStock=()=>{dispose?.();dispose=null;owner=null;};
const button=()=>{const el=document.createElement('button');el.type='button';el.dataset.route=route;el.textContent='Farm Stock Summary';el.classList.toggle('active',page===route);el.onclick=()=>go(route);return el;};
nav=function(){oldNav();if(allowed())document.getElementById('nav').append(button());};
go=function(next){if(next!==route)return oldGo(next);if(allowed()){page=route;render();}};
async function rpc(method){
 if(!allowed()||!supabaseClient||!navigator.onLine)throw Error('Read unavailable');
 const {data,error}=await supabaseClient.rpc(method);
 if(error)throw error;return data;
}
render=function(){
 if(page!==route||owner!==sessionUser?.id||!allowed())window.technestusResetFarmStock();
 if(page!==route){const r=oldRender();if(allowed()&&page==='dashboard'&&!document.querySelector('.fd-home')){const b=button();b.classList.add('secondary');document.querySelector('#main .head')?.append(b);}return r;}
 if(!allowed()){page='dashboard';return oldRender();}
 nav();
 if(!dispose){owner=sessionUser.id;dispose=window.TechnestusFarmStock.mount(document.getElementById('main'),{
  allowed:()=>page===route&&allowed()&&owner===sessionUser?.id,
  read:()=>rpc('technestus_farm_stock_summary'),
  feed:async()=>{const r=await rpc('technestus_feeding_read');return r?.stock;}
 });}
};
})();
