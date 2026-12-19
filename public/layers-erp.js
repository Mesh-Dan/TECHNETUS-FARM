(()=>{
'use strict';
const route='layers';
if(!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_LAYERS===true)))return;
if(!window.TechnestusLayers)return;
const view=()=>Boolean(sessionUser&&userProfile?.active===true&&canView('birds'));
const write=()=>view()&&canWrite('birds');
// Local capture only. Server always revalidates permission when syncing.
const capture=()=>view()&&(userProfile.role==='super_admin'||
  (Array.isArray(userProfile.permissions)?userProfile.write_permissions?.includes('birds')===true:userProfile.permissions?.farm?.write===true));
const previousNav=nav,previousGo=go,previousRender=render;
let dispose=null,owner=null,outbox=null,hooks=null;
window.technestusResetLayers=()=>{dispose?.();dispose=null;owner=null;hooks=null;void outbox?.close();outbox=null;};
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
  const user=owner;
  const active=()=>page===route&&capture()&&owner===user&&sessionUser?.id===user;
  const scope=[location.origin,window.TECHNESTUS_CONFIG?.supabaseUrl||supabaseClient?.supabaseUrl,user].join('|');
  async function financial(kind,id,form){
   if(!active()||!write())throw Error('Sign in online with edit access to save this entry.');
   const original=JSON.stringify(Object.entries(form).sort(([a],[b])=>a.localeCompare(b)));
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scope,kind,id,original])));
   const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
   const storageKey='technestus-layer-write-v1:'+fingerprint;
   let requestId;
   try{
     requestId=localStorage.getItem(storageKey)||crypto.randomUUID();
     localStorage.setItem(storageKey,requestId);
   }catch{throw Error('Device storage unavailable. No sale or receipt was sent.');}
   try{
     const result=await rpc(kind,{p_flock:id,p_key:requestId,p_data:form},true);
     try{localStorage.removeItem(storageKey);}catch{}
     if(active())void refreshFarmRecords(true);
     return result;
   }catch(e){
     if(window.TechnestusLayersOutbox.classify(e)==='review'){try{localStorage.removeItem(storageKey);}catch{}}
     throw e;
   }
  }
  try{
   outbox=window.TechnestusLayersOutbox.create({
    repo:window.TechnestusLayersOutbox.repository(window.indexedDB,scope),active,online:()=>navigator.onLine,
    send:({flock,id,d})=>rpc('technestus_layers_linked_day',{p_flock:flock,p_key:id,p_data:d},true),
    notify:()=>hooks?.notify(),synced:()=>hooks?.synced()
   });
  }catch{outbox=null;}
  dispose=window.TechnestusLayers.mount(document.getElementById('main'),{
   allowed:()=>page===route&&view()&&owner===sessionUser?.id,write,capture,
   read:()=>rpc('technestus_layers_read'),
   days:id=>rpc('technestus_layers_days',{p_flock:id}),
   create:(key,d)=>rpc('technestus_layers_add_flock',{p_key:key,p_data:d},true),
   linked:id=>rpc('technestus_layers_linked_read',{p_flock:id}),
   sale:(id,_key,d)=>financial('technestus_layers_egg_sale',id,d),
   payment:(id,_key,d)=>financial('technestus_layers_egg_payment',id,d),
   outbox,outboxHooks:x=>{hooks=x;}
  });
 }
};
})();
