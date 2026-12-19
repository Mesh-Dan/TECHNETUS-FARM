(function(root){
'use strict';
const int=(x,max=10000000)=> x!==null && x!=='' && /^\d+$/.test(String(x)) && Number(x)<=max ? Number(x):null;
const cents=x=>/^\d{1,7}(?:\.\d{1,2})?$/.test(String(x))?Math.round(Number(x)*100):null;
function estimate(r){
 const units=int(r.units,99999),ready=int(r.ready,99999),price=cents(r.price);
 if(!units||ready===null||price===null)return null;
 const farm=Math.min(units,ready), outside=units-farm;
 const own=farm?cents(r.own):0, supplier=outside?cents(r.supplier):0, delivery=cents(r.delivery);
 if([own,supplier,delivery].includes(null))return {farm,outside};
 const revenue=units*price, cost=farm*own+outside*supplier+delivery;
 return {farm,outside,revenue,cost,margin:revenue-cost,breakEven:Math.ceil(cost/units),percent:revenue?(revenue-cost)*100/revenue:null};
}
function coverage(plan){
 const keys=['confirmed','held','inHand','otherStock','brooding','expected','short'];
 const empty=()=>Object.fromEntries(keys.map(k=>[k,0]));
 const totals=empty(), days=new Map();
 for(const r of plan.details){
  if(!days.has(r.date))days.set(r.date,{date:r.date,...empty()});
  const d=days.get(r.date);
  if(r.quoteHold===true){d.held+=r.count;totals.held+=r.count;continue;}
  const entry={confirmed:r.count,inHand:r.assigned+r.outsideConfirmed,otherStock:r.otherStock,brooding:r.brooding,expected:r.expected,short:r.uncovered};
  for(const k of Object.keys(entry)){d[k]+=entry[k];totals[k]+=entry[k];}
 }
 const undated=plan.undated.filter(r=>r.quoteHold!==true);
 return {totals,days:[...days.values()],undated:undated.reduce((sum,r)=>sum+r.count,0)};
}
function inquiries(rows,now){
 const groups=new Map(),seen=new Set();
 for(const r of rows){
  if(!['requested','quoted'].includes(r.stage)||r.booking||!(Date.parse(r.expires)>now)||!r.id||seen.has(r.id))continue;
  const q=r.request||{}, count=int(q.quantity,99999), lo=int(q.minAge,365), hi=int(q.maxAge,365), name=String(q.product||'').trim().replace(/\s+/g,' ');
  if(!count||lo===null||hi===null||hi<lo||!name)continue;
  seen.add(r.id);
  const key=JSON.stringify([name.toLowerCase(),lo,hi]);
  if(!groups.has(key))groups.set(key,{name,lo,hi,requests:0,quoted:0,tally:0});
  const g=groups.get(key);
  const quoted=r.stage==='quoted'&&Date.parse(r.hold)>now;
  g[quoted?'quoted':'requests']+=count;g.tally++;
 }
 return [...groups.values()].sort((a,b)=>b.requests+b.quoted-a.requests-a.quoted||a.name.localeCompare(b.name)||a.lo-b.lo);
}
const api={coverage,estimate,inquiries};
if(typeof module!=='undefined')module.exports=api;else root.TechnestusDemandMath=api;
})(typeof window==='undefined'?null:window);
