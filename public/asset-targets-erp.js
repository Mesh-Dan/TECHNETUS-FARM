(()=>{
 'use strict';
 if(location.hostname!=='technetus-farm.vercel.app'&&!(location.hostname==='localhost'&&window.TECHNESTUS_TEST_ASSETS))return;
 const route='asset-targets';
 const allowed=()=>Boolean(sessionUser&&userProfile?.active===true&&canView('accounting')&&canView('expenses'));
 const editable=()=>allowed()&&canWrite('expenses')&&navigator.onLine;
 const posting=()=>editable()&&canWrite('journals');
 const planning=()=>editable()&&canView('hatches');
 const safePrefixes=['Accounting','Journal','Hatchery','Use a valid','Enter','Choose','Only','The payment','The supplier','This','That payment','Farm and Sales','Invalid'];
 async function rpc(name,args){const {data,error}=await supabaseClient.rpc(name,args);
   if(error)throw Error(safePrefixes.some(s=>error.message?.startsWith(s))?error.message:'Could not verify the asset entry. Retry the same form before entering it again.');
   return data;
 }
 const ui=window.TechnestusAssetTargets.make({active:()=>allowed()&&page===route,edit:editable,post:posting,plan:planning,
   hatches:()=>canView('hatches')?db.hatches:[],id:()=>crypto.randomUUID(),read:()=>rpc('technestus_asset_targets_read'),
   async write(x){
     if(!editable())throw Error('Accounting edit access and an internet connection are required.');
     const out=await rpc('technestus_asset_target_write',x);
     if(['payment','receive','reverse'].includes(x.p_action))await refreshFarmRecords(true);
     return out;
   }});
 function button(){const b=document.createElement('button');b.type='button';b.dataset.route=route;b.textContent='Asset Purchase Targets';
   if(page===route)b.classList.add('active');b.onclick=()=>go(route);return b;}
 const oldGo=go,oldNav=nav,oldRender=render;let owner, previous=false;
 nav=function(){oldNav();if(allowed())document.getElementById('nav')?.append(button());};
 go=function(p){if(p!==route)return oldGo(p);if(allowed()){page=route;render();}};
 render=function(){
   if(owner!==sessionUser?.id){owner=sessionUser?.id;ui.reset();previous=false;}
   if(page===route&&allowed()){nav();previous=true;ui.mount(document.getElementById('main'));return;}
   if(previous){ui.reset();previous=false;}
   if(page===route)page='dashboard';
   const out=oldRender();
   if(allowed()&&page==='accounting')document.querySelector('#main .head .toolbar')?.append(button());
   return out;
 };
})();
