(()=>{
'use strict';
const A=window.TechnestusFarmAlerts;
if(!A)return;
const route='farm-alerts';
const view=()=>Boolean(sessionUser&&userProfile?.active===true&&(canView('birds')||canView('brooding')));
const write=()=>view()&&canWrite('birds');
const previousNav=nav,previousGo=go,previousRender=render;
let owner=null, generation=0, data=null, at=0, problem='', busy=false;
function reset(){
 const next=view()?sessionUser.id:null;
 if(owner!==next){owner=next;generation++;data=null;at=0;problem='';busy=false;}
}
function button(title='Farm Alerts'){
 const b=document.createElement('button');b.type='button';b.dataset.route=route;b.textContent=title;
 b.classList.toggle('active',page===route);b.onclick=()=>go(route);return b;
}
nav=function(){const result=previousNav();if(view())document.getElementById('nav')?.append(button());return result;};
go=function(next){if(next!==route)return previousGo(next);if(view()){page=route;render();}};
function paint(showPage=false){
 if(!view()||owner!==sessionUser?.id)return;
 if(page===route&&showPage){
  const host=document.getElementById('main');
  if(!host)return;
  if(data){
   A.mountPage(host,data,{refresh:()=>void load(true),save});
   if(problem){
    const p=document.createElement('p');p.className='note';p.setAttribute('role','status');
    p.textContent=problem+' Showing the last confirmed stock and records; refresh before relying on alerts.';host.querySelector('.head')?.after(p);
   }
  }else{
   const box=document.createElement('section'),title=document.createElement('h2'),note=document.createElement('p');
   title.textContent='Farm Alerts';note.textContent=problem||'Checking shared farm records…';note.setAttribute('role','status');
   box.className='panel';box.append(title,note);
   if(problem){const reload=document.createElement('button');reload.type='button';reload.textContent='Refresh';reload.onclick=()=>void load(true);box.append(reload);}
   host.replaceChildren(box);
  }
 }
 if(page!=='dashboard')return;
 let p=document.getElementById('tfa-dashboard');
 const header=document.querySelector('#todayPriorities')??document.querySelector('#main .head');
 if(!header)return;
 if(!p){p=document.createElement('section');p.id='tfa-dashboard';p.className='panel tfa noprint';const slot=document.querySelector('[data-fd-alerts]');if(slot)slot.append(p);else header.after(p);}
 const score=data?A.evaluate(data):null;
 p.innerHTML='<h3>Farm Alerts</h3>'+(problem?
 '<p role="status">Alerts are not current. Open Farm Alerts to refresh.</p>':score?
 (score.actions.length?score.actions.slice(0,3).map(x=>A.status(x.status)).join(''):'<p>No feed or laying alerts in the records checked.</p>')+
 (score.actions.length>3?'<p>Showing 3 of '+score.actions.length+' alerts.</p>':'')+
 (score.review?'<p class="muted">'+score.review+' check'+(score.review===1?' needs':'s need')+' more information.</p>':''):'<p>Checking shared farm records…</p>');
 p.append(button('Open Farm Alerts'));
}
async function load(force=false){
 reset();if(!view()||busy)return;
 if(!force&&data&&Date.now()-at<30000)return;
 if(!supabaseClient||!navigator.onLine){problem='Connect to the internet to check alerts.';paint(true);return;}
 const uid=owner, token=++generation;
 busy=true;problem='';if(!data)paint(true);
 try{
  const result=await supabaseClient.rpc('technestus_farm_alerts_read');
  if(token!==generation||uid!==sessionUser?.id||!view())return;
  if(result.error||!result.data||typeof result.data.today!=='string')throw Error('Farm alerts could not be checked.');
  data=result.data;at=Date.now();
 }catch{
  if(token===generation&&uid===sessionUser?.id)problem='Could not check shared farm alerts.';
 }finally{
  if(token===generation&&uid===sessionUser?.id){busy=false;paint(true);}
 }
}
async function save(flock,targets){
 if(!write()||owner!==sessionUser?.id||!supabaseClient||!navigator.onLine)throw Error('Connect and sign in with Farm edit access to save.');
 const uid=owner;
 const {error,data:revision}=await supabaseClient.rpc('technestus_set_layer_alert_targets',{p_flock:flock.id,p_revision:flock.revision,p_targets:targets});
 if(error)throw Error(error.code==='40001'?'Targets changed on another device. Refresh before saving.':'Could not confirm the save. Refresh shared records before retrying.');
 if(view()&&uid===sessionUser?.id&&page===route){
  generation++;busy=false;
  flock.revision=revision;flock.targets=targets;paint(true);void load(true);
 }
}
render=function(){
 reset();
 if(page===route){
  if(!view()){page='dashboard';return previousRender();}
  nav();paint(true);void load();return;
 }
 const result=previousRender();
 if(page==='dashboard'&&view()){paint();void load();}
 return result;
};
window.addEventListener('online',()=>{if(['dashboard',route].includes(page)&&view())void load(true);});
})();
