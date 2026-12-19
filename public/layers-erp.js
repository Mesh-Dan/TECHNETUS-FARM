(()=>{
'use strict';
const route='layers';
if(!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_LAYERS===true)))return;
if(!window.TechnestusLayers)return;
const view=()=>Boolean(sessionUser&&userProfile?.active===true&&canView('birds'));
const write=()=>view()&&canWrite('birds');
const previousNav=nav,previousGo=go,previousRender=render;
let dispose=null,owner=null;
window.technestusResetLayers=()=>{dispose?.();dispose=null;owner=null;};
function button(){const b=document.createElement('button');b.type='button';b.dataset.route=route;b.textContent='Layers';b.classList.toggle('active',page===route);b.onclick=()=>go(route);return b;}
nav=function(){previousNav();if(view())document.getElementById('nav').append(button());};
go=function(next){if(next!==route)return previousGo(next);if(view()){page=route;render();}};
async function rpc(name,args,writable=false){
 if(!(writable?write():view())||!supabaseClient||!navigator.onLine)throw Error('Access unavailable');
 const {data,error}=await supabaseClient.rpc(name,args);
 if(error)throw error;
 return data;
}
render=function(){
 if(page!==route||owner!==sessionUser?.id||!view())window.technestusResetLayers();
 if(page!==route)return previousRender();
 if(!view()){page='dashboard';return previousRender();}
 nav();
 if(!dispose){
  owner=sessionUser.id;
  dispose=window.TechnestusLayers.mount(document.getElementById('main'),{
   allowed:()=>page===route&&view()&&owner===sessionUser?.id,write,
   read:()=>rpc('technestus_layers_read'),
   days:id=>rpc('technestus_layers_days',{p_flock:id}),
   create:(key,d)=>rpc('technestus_layers_add_flock',{p_key:key,p_data:d},true),
   addDay:(id,key,d)=>rpc('technestus_layers_add_day',{p_flock:id,p_key:key,p_data:d},true)
  });
 }
};
})();
