(()=>{
'use strict';
const route='market-demand';
if(!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_MARKET_DEMAND===true)))return;
const allowed=()=>Boolean(sessionUser&&userProfile?.active===true&&['sales','birds','brooding','hatches'].every(canView));
const beforeNav=nav,beforeGo=go,beforeRender=render;
let dispose=null,owner=null;
function button(){const b=document.createElement('button');b.type='button';b.dataset.route=route;b.textContent='Market Demand';if(page===route)b.classList.add('active');b.onclick=()=>go(route);return b;}
nav=function(){beforeNav();if(allowed())document.getElementById('nav').append(button());};
go=function(next){if(next!==route)return beforeGo(next);if(allowed()){page=route;return render();}};
async function read(method){
 if(!allowed()||!supabaseClient||!navigator.onLine)throw Error('Read unavailable');
 const {data,error}=await supabaseClient.rpc(method);
 if(error)throw error;
 return data;
}
render=function(){
 if(page!==route||owner!==sessionUser?.id){dispose?.();dispose=null;owner=null;}
 if(page!==route){const out=beforeRender();if(allowed()&&page==='sales')document.querySelector('#main .head .toolbar')?.append(button());return out;}
 if(!allowed()){page='dashboard';return beforeRender();}
 nav();
 if(!dispose){
  owner=sessionUser.id;
  dispose=window.TechnestusMarketDemand.mount(document.getElementById('main'),{
   allowed:()=>page===route&&allowed()&&owner===sessionUser?.id,
   snapshot:()=>read('technestus_hatch_order_snapshot'),
   quotes:async()=>{const q=await read('technestus_customer_quote_queue');return q?.rows;},
   openPlanner:()=>go('hatch-orders')
  });
 }
};
})();
