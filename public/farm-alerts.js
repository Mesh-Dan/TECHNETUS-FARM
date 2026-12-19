(function(root){
'use strict';
const dayMs=86400000;
const isDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const duration=(from,to)=>isDay(from)&&isDay(to)?(Date.parse(to)-Date.parse(from))/dayMs:Infinity;
const has=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
const num=x=>has(x)?Number(x):null;
const F=new Intl.NumberFormat('en-KE',{maximumFractionDigits:2});
const fmt=x=>F.format(x);
const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function nextThreshold(rows,age){
 if(!has(age))return null;
 return (Array.isArray(rows)?rows:[]).filter(t=>has(t.age)&&has(t.pct)&&Number(t.age)<=Number(age)).sort((a,b)=>b.age-a.age)[0]??null;
}
function assessFlock(row,today){
 const label=[row.label,row.house].filter(Boolean).join(' · ')||'Layer flock';
 const tgt=nextThreshold(row.targets,row.age);
 const rate=num(row.rate);
 const age=num(row.age);
 const timestamp=duration(row.latest,today);
 const out=(level,message)=>({level,message,label});
 if(!Array.isArray(row.targets)||!row.targets.length)return out('review','No flock target. Add rates by age to start comparisons.');
 if(!has(row.todayAge))return out('review','Hatch date missing. Enter or confirm it before using age-based targets.');
 if(!row.latest)return out('review','No daily log yet. Record egg collection before comparing the rate.');
 if(row.phase!=='laying')return out('none','Not marked as laying in the latest records.');
 if(timestamp<0||timestamp>2)return out('review','The latest daily log is out of date. Record a fresh day before comparing.');
 if(rate===null||rate<0||rate>100)return out('review','Check the recorded eggs and flock size before comparing.');
 if(!tgt)return out('none','No target applies at age '+fmt(age)+' days.');
 const actual='Recorded '+fmt(rate)+'% vs '+fmt(tgt.pct)+'% target at '+fmt(age)+' days old ('+row.latest+').';
 if(rate<Number(tgt.pct))return out('warning',actual+' Check the flock count and egg collection record.');
 return out('good',actual);
}
function assessFeed(row,forecastAllowed){
 const kg=num(row.kg), reorder=num(row.reorder), issued=num(row.issuedKg), days=num(row.issueDays);
 const label=row.feed||'Feed';const low=kg!==null&&reorder!==null&&kg<=reorder;
 const estimate=!!forecastAllowed&&row.fullWindow===true&&days>=3&&issued>0?kg===null?null:kg/(issued/14):null;
 const out=(level,message)=>({level,message,label,estimate});
 if(kg===null||kg<0)return out('review','No verified stock balance.');
 if(kg===0)return out('urgent','No recorded stock left. Check the store and arrange a refill.');
 if(estimate!==null&&estimate<=4){
  const time=estimate<1?'Less than one day':fmt(Math.floor(estimate*10)/10)+' days';
  return out(estimate<=1?'urgent':'warning',time+' of feed left at the recent recorded issue rate ('+fmt(kg)+' kg on hand). Check the store and plan a refill.');
 }
 if(low)return out('warning',fmt(kg)+' kg on hand, at or below the '+fmt(reorder)+' kg reorder level. Confirm and reorder as needed.');
 if(!forecastAllowed)return out('none',fmt(kg)+' kg on hand. Full Farm access is needed for the whole-farm usage forecast.');
 if(estimate===null)return out('review',fmt(kg)+' kg on hand. Not enough recent issue history for a forecast.');
 return out('good',fmt(kg)+' kg on hand; about '+fmt(Math.floor(estimate*10)/10)+' days at the recent recorded issue rate.');
}
function targetRows(values){
 const rows=[];
 for(const {age,pct} of values){
  if(age===''&&pct==='')continue;
  if(!/^\d{1,4}$/.test(String(age))||!/^\d{1,3}(?:\.\d{1,2})?$/.test(String(pct))||Number(age)>3650||Number(pct)>100)
   throw Error('Enter a whole age from 0–3650 days and a rate from 0–100%.');
  rows.push({age:Number(age),pct:Number(pct)});
 }
 rows.sort((a,b)=>a.age-b.age);
 if(rows.length>20)throw Error('Use at most 20 target rows.');
 if(rows.some((x,i)=>i>0&&rows[i-1].age===x.age))throw Error('Use each starting age only once.');
 return rows;
}
function evaluate(data){
 const layers=Array.isArray(data.flocks)?data.flocks.map(x=>({row:x,status:assessFlock(x,data.today)})):null;
 const feeds=Array.isArray(data.feeds)?data.feeds.map(x=>({row:x,status:assessFeed(x,data.forecastAllowed)})):null;
 const all=[...(layers||[]),...(feeds||[])];
 const actions=all.filter(x=>['urgent','warning'].includes(x.status.level)).sort((a,b)=>Number(b.status.level==='urgent')-Number(a.status.level==='urgent'));
 return {layers,feeds,actions,review:all.filter(x=>x.status.level==='review').length};
}
const status=x=>'<div class="tfa-status tfa-'+escape(x.level)+'"><strong>'+escape(x.label)+'</strong><span>'+escape(x.message)+'</span></div>';
const fields=(r={})=>'<div class="tfa-fields"><label>From age (days)<input type="number" inputmode="numeric" name="age" min="0" max="3650" step="1" value="'+escape(r.age)+'"></label>'+
 '<label>Target laying rate (%)<input type="number" inputmode="decimal" name="pct" min="0" max="100" step="0.01" value="'+escape(r.pct)+'"></label>'+
 '<button type="button" class="secondary" data-tfa-remove aria-label="Remove target row">Remove</button></div>';
function card(heading,body){return '<section class="panel"><h3>'+heading+'</h3>'+body+'</section>';}
function mountPage(host,data,api){
 if(!host||!data)return;
 const res=evaluate(data);
 host.innerHTML='<div class="tfa"><div class="head"><div><h2>Farm Alerts</h2><p>Laying targets and feed stock to check.</p></div><button type="button" class="secondary" data-tfa-refresh>Refresh</button></div>'+
 '<p class="muted">As of '+escape(data.today)+' (Kenya time). Alerts use shared records and do not send messages.</p>'+
 (res.feeds?card('Feed stock and runout',res.feeds.length?res.feeds.map(x=>status(x.status)).join('')+
 '<p class="muted">Runout is estimated from issues recorded over the prior 14 completed days, not a feed plan. A forecast requires at least three issue days and existing stock history. Check actual stock before buying.</p>':'<p>No feed stock recorded.</p>'):'')+
 (res.layers?card('Laying performance',res.layers.length?'<p class="muted">Targets are set by your farm. A target applies from its starting age until the next row. Checks use the age on the latest logged day and eggs collected per bird alive at the start of that day.</p>'+
 res.layers.map(({status:s,row:f})=>'<div class="tfa-flock">'+status(s)+(data.canEditTargets?
 '<details><summary>Edit flock age targets</summary><form data-tfa-form="'+escape(f.id)+'"><div data-tfa-rows>'+((f.targets?.length?f.targets:[{}]).map(fields).join(''))+'</div>'+
 '<div class="tfa-buttons"><button type="button" class="secondary" data-tfa-add>Add age target</button><button type="submit">Save targets</button></div>'+
 '<p role="status" aria-live="polite" data-tfa-note></p></form></details>':'')+'</div>').join(''):'<p>No active layer flocks recorded.</p>'):'')+'</div>';
 host.querySelector('[data-tfa-refresh]').onclick=api.refresh;
 for(const form of host.querySelectorAll('[data-tfa-form]')){
  const area=form.querySelector('[data-tfa-rows]');
  const note=form.querySelector('[data-tfa-note]');
  const flock=data.flocks.find(f=>String(f.id)===form.dataset.tfaForm);
  const editLocks=enabled=>{for(const p of form.querySelectorAll('input, button'))p.disabled=!enabled;};
  form.onclick=e=>{
   const target=e.target;
   if(target.matches('[data-tfa-remove]'))target.closest('.tfa-fields').remove();
   if(target.matches('[data-tfa-add]')){
    if(area.children.length>=20){note.textContent='Use at most 20 target rows.';return;}
    area.insertAdjacentHTML('beforeend',fields());area.lastElementChild.querySelector('input')?.focus();
   }
  };
  form.onsubmit=async e=>{
   e.preventDefault();note.textContent='';
   try{
    const rows=targetRows([...area.children].map(x=>({age:x.querySelector('[name=age]').value,pct:x.querySelector('[name=pct]').value})));
    editLocks(false);note.textContent='Saving…';await api.save(flock,rows);
   }catch(err){note.textContent=err?.message||'Could not confirm the save. Refresh before retrying.';editLocks(true);}
  };
 }
}
const api={assessFlock,assessFeed,targetRows,evaluate,status,mountPage};
if(typeof module!=='undefined')module.exports=api;else root.TechnestusFarmAlerts=api;
})(typeof window==='undefined'?null:window);
