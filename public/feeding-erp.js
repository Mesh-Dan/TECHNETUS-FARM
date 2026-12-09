(()=>{
 'use strict';
 if(location.hostname!=='technetus-farm.vercel.app'&&!(location.hostname==='localhost'&&window.TECHNESTUS_TEST_FEEDING))return;
 const route='feeding';
 const view=()=>Boolean(sessionUser&&userProfile?.active===true&&(canView('birds')||canView('brooding')));
 const clientOnline=()=>navigator.onLine;
 const known=['Receiving feed','Issuing feed','Choose a feed','Choose an active','Check the date','Enter a valid','Choose a feed already','Not enough feed','This entry already'];
 async function rpc(name,args){
   const {data,error}=await supabaseClient.rpc(name,args);
   if(error)throw Error(known.some(prefix=>error.message?.startsWith(prefix))?error.message:
     'Could not verify the feed entry. Retry the same form to check before entering it again.');
   return data;
 }
 const ui=window.TechnestusFeeding.make({active:()=>view()&&page===route,online:clientOnline,id:()=>crypto.randomUUID(),
   read:()=>rpc('technestus_feeding_read'),post:p=>rpc('technestus_feeding_post',p)});
 function button(){
   const b=document.createElement('button');b.type='button';b.textContent='Feeding';b.dataset.route=route;
   if(page===route)b.classList.add('active');
   b.onclick=()=>go(route);return b;
 }
 const oldNav=nav, oldGo=go, oldRender=render;
 nav=function(){const out=oldNav();if(view())document.getElementById('nav')?.append(button());return out;};
 go=function(p){if(p!==route)return oldGo(p);if(view()){page=route;render();}};
 render=function(){
   if(page===route&&view()){nav();ui.mount(document.getElementById('main'));return;}
   ui.reset();
   if(page===route)page='dashboard';
   const out=oldRender();
   if(view()&&['birds','brooding'].includes(page))document.querySelector('#main .head .toolbar')?.append(button());
   return out;
 };
})();
