(()=>{
'use strict';
const route='service-contracts';
if(location.hostname!=='technetus-farm.vercel.app')return;
const can=()=>!!(sessionUser&&userProfile?.active===true&&['admin','super_admin'].includes(userProfile.role));
const see=()=>can()&&page===route;
const api=window.TechnestusServiceContracts;
let teardown,landing='list';
const oldRender=render,oldGo=go;
async function rpc(name,args){
  const {data,error}=await supabaseClient.rpc(name,args);
  if(error){const msg=String(error.message||'');throw Error(error.code==='P0001'&&msg.length<260?msg:'Could not verify this contract request. Refresh the register before trying again.');}
  return data;
}
function open(target){landing=target;go(route);}
go=function(to){if(to!==route)return oldGo(to);if(can()){page=route;return render();}};
render=function(){
 if(teardown){teardown();teardown=null;}
 if(page===route){
   if(!can()){page='dashboard';return oldRender();}
   nav();
   teardown=api.mount(document.getElementById('main'),{view:see,write:()=>see()&&navigator.onLine,
    read:()=>rpc('technestus_service_read'),change:(action,r,data)=>rpc('technestus_service_change',{p_action:action,p_id:r?.id??null,p_version:r?.version??null,p_data:data}),
    readBatches:()=>rpc('technestus_service_batches'),batchChange:(action,data)=>rpc('technestus_service_batch_change',{p_action:action,p_data:data}),print:api.print},landing);
   return;
 }
 const x=oldRender();
 if(can()&&['hatches','brooding'].includes(page)){
   const bar=document.querySelector('#main .head .toolbar');
   if(bar){const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent='Customer Service Contracts';b.onclick=()=>open('list');bar.append(b);const d=b.cloneNode();d.textContent='Customer Batches';d.onclick=()=>open(page==='hatches'?'hatch':'brood');bar.append(d);}
 }
 return x;
};
})();
