(function(root){
'use strict';
const num=x=>Number(x)||0;
const known=x=>x!==null&&x!==undefined&&x!=='';
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const age=(born,on)=>date(born)&&date(on)&&on>=born?(Date.parse(on)-Date.parse(born))/86400000:null;
function report(f,days){
 const t={birds:num(f.quantity),eggs:num(f.opening_eggs),feed:0,good:0,collected:0,rejects:0,sold:0,used:0,deaths:0,removed:0,feedCost:0,directCost:0,revenue:0,costComplete:true,revenueComplete:true,firstEgg:null,phase:f.intake_stage,lastRate:null,lastDay:null,days:[]};
 let henDays=0,layTotal=0;
 for(const d of [...days].sort((a,b)=>String(a.entry_on).localeCompare(String(b.entry_on)))){
  const start=t.birds;
  t.collected+=num(d.eggs); t.rejects+=num(d.rejects);const good=num(d.eggs)-num(d.rejects);
  t.good+=good;t.sold+=num(d.sold);t.used+=num(d.other_eggs);t.eggs+=good-num(d.sold)-num(d.other_eggs);
  t.deaths+=num(d.deaths);t.removed+=num(d.removed);t.birds-=num(d.deaths)+num(d.removed);
  t.feed+=num(d.feed_kg);t.feedCost+=num(d.feed_cost);t.directCost+=num(d.direct_cost);t.revenue+=num(d.revenue);
  if((num(d.feed_kg)>0&&!known(d.feed_cost))||!known(d.direct_cost))t.costComplete=false;
  if(num(d.sold)>0&&!known(d.revenue))t.revenueComplete=false;
  if(num(d.eggs)>0&&!t.firstEgg)t.firstEgg=d.entry_on;
  if(d.phase)t.phase=d.phase;
  if(num(d.eggs)>0)t.phase='laying';
  const laying=t.phase==='laying';
  if(laying&&start>0){henDays+=start;layTotal+=num(d.eggs);}
  t.lastRate=laying&&start>0?num(d.eggs)*100/start:null;
  t.lastDay=d.entry_on;
  t.days.push({...d,good,closingEggs:t.eggs,closingBirds:t.birds,rate:t.lastRate});
 }
 t.recordedCost=t.feedCost+t.directCost;
 t.costPerTray=t.good>0&&t.costComplete?t.recordedCost*30/t.good:null;
 t.averageRate=henDays>0?layTotal*100/henDays:null;
 if(!t.birds)t.phase='closed';
 return t;
}
const api={report,age,date};if(typeof module!=='undefined')module.exports=api;else root.TechnestusLayersMath=api;
})(typeof window==='undefined'?null:window);
