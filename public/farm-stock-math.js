(function(root){
'use strict';
const integer=x=>x!==null&&x!==undefined&&x!==''&&/^\d+$/.test(String(x))&&Number.isSafeInteger(Number(x))?Number(x):null;
const kg=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x))&&Number(x)>=0?Number(x):null;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const age=(born,on)=>date(born)&&date(on)&&on>=born?(Date.parse(on)-Date.parse(born))/864e5:null;
const id=x=>String(x??'');
const label=(x,empty='Not recorded')=>String(x??'').trim()||empty;
const ref=r=>label(r.batch,'#'+r.id);
const sum=(rs,k)=>rs.reduce((m,r)=>m+(Number(r[k])||0),0);
const byRef=(a,b)=>String(a.ref).localeCompare(String(b.ref),'en',{numeric:true});
const viewDate=x=>date(x)?x:'Not recorded';
function build(s,feed=null){
 if(!s||!date(s.today)||!['machines','eggs','hatches','brooding','birds','layers'].every(k=>Array.isArray(s[k]))||![s.holds,s.outside].every(x=>x===null||Array.isArray(x)))return null;
 const warnings=[], missing=new Set(), unresolved=[];
 const warn=x=>warnings.push(x);
 const checked=(x,k)=>{const q=integer(x);if(q===null)missing.add(k);return q;};
 const eggIds=new Set(s.eggs.map(x=>id(x.id)));
 const hens=s.layers.filter(x=>integer(x.birds)>0);
 const hatchLayers=new Set(hens.filter(x=>x.originKind==='farm').map(x=>id(x.originId)).filter(Boolean));
 const supplierLayers=new Set(hens.filter(x=>x.originKind==='supplier').map(x=>id(x.originId)).filter(Boolean));
 const supplierRefs=new Set(hens.filter(x=>x.originKind==='supplier').map(x=>label(x.originRef,'').toLowerCase()).filter(Boolean));
 const reserved=new Map((s.holds||[]).map(x=>[id(x.id),x]));
 const sets=new Map(), doubtfulEggs=new Set(), machines=[], hatcher=[], hatchReview=[];
 const active=new Map();
 for(const h of s.hatches){
  const n=checked(h.eggs,'egg settings'),egg=id(h.egg),started=date(h.set)&&h.set<=s.today;
  const actual=date(h.actual)&&h.actual<=s.today, hatched=integer(h.hatched);
  const closed=actual||(hatched>0&&!date(h.actual));
  if(eggIds.has(egg)&&n!==null&&(started||closed))sets.set(egg,(sets.get(egg)||0)+n);
  else if(eggIds.has(egg)&&(started||closed||!date(h.set)))doubtfulEggs.add(egg);
  else if(!eggIds.has(egg)&&(started||closed||!date(h.set)))unresolved.push(ref(h));
  if(!started&&!closed){if(!date(h.set))warn('Hatch batch '+ref(h)+' has no verified setting date; excluded from machine counts.');continue;}
  if((date(h.actual)&&h.actual>s.today)||(date(h.transferred)&&h.transferred>s.today))warn('Check the future actual date on hatch batch '+ref(h)+'.');
  if(closed){
   const saleable=integer(h.saleable), moved=integer(h.moved);
   if(saleable!==null&&moved!==null&&moved>saleable)warn('Recorded chick movements exceed the saleable count for '+ref(h)+'.');
   const remaining=saleable===null||moved===null?null:Math.max(0,saleable-moved);
   const overlap=hatchLayers.has(id(h.id));
   if((remaining>0)||(remaining===null&&hatched>0))hatchReview.push({ref:ref(h),breed:label(h.breed),hatched:hatched??'Unknown',actual:viewDate(h.actual),count:overlap?'Review layer link':remaining??'Verify saleable count',verified:overlap?0:remaining??0});
   continue;
  }
  if(n===null||n===0)continue;
  const linked=s.machines.find(m=>id(h.machineId)&&id(h.machineId)===id(m.id));
  const matches=s.machines.filter(m=>label(h.machine,'').toLowerCase()&&label(m.name,'').toLowerCase()===label(h.machine,'').toLowerCase());
  const m=linked||(!h.machineId&&matches.length===1?matches[0]:null);
  const x={ref:ref(h),breed:label(h.breed),machine:m?label(m.name):label(h.machine,'Not linked'),count:n,set:viewDate(h.set),
    transfer:viewDate(h.transferDue),due:viewDate(h.due),actual:viewDate(h.transferred)};
  if(date(h.transferred)&&h.transferred<=s.today)hatcher.push(x);
  else {machines.push(x);active.set(m?id(m.id):'',(active.get(m?id(m.id):'')||0)+n);}
  if(date(h.due)&&h.due<s.today)warn('Hatch result overdue for '+ref(h)+'; this stays in its recorded stage until updated.');
 }
 const cap=s.machines.map(m=>{const capacity=integer(m.capacity),count=active.get(id(m.id))||0;return {ref:label(m.name,'Machine #'+m.id),capacity:capacity??'Unknown',count,space:capacity===null?'Unknown':capacity-count,status:label(m.status)};}).sort(byRef);
 if(active.get(''))warn(nfmt(active.get(''))+' setter eggs have no verified machine link; included in the setter total, not individual machine capacity.');
 if(cap.some(r=>typeof r.space==='number'&&r.space<0))warn('At least one setter is over its recorded capacity.');
 if(unresolved.length)warn(unresolved.length+' setting(s) have no verified egg source; storage balances may be overstated. Check the batch links before treating the balances as physical stock.');
 const eggs=s.eggs.filter(x=>!date(x.date)||x.date<=s.today).map(x=>{
  const received=checked(x.quantity,'egg receipts'),used=sets.get(id(x.id))||0;
  const room=received===null||doubtfulEggs.has(id(x.id))?null:received-used;
  if(room!==null&&room<0)warn('More eggs were set than received on '+ref(x)+'.');
  if(!date(x.date))warn('Egg batch '+ref(x)+' has no verified receipt date.');
  return {ref:ref(x),breed:label(x.breed),received:received??'Unknown',used,count:room===null||room<0?'Review':room,known:room===null||room<0?0:room,date:viewDate(x.date)};
 }).filter(x=>x.count!==0).sort(byRef);
 const brooding=s.brooding.map(x=>{
  const count=checked(x.count,'brooding'), overlap=hatchLayers.has(id(x.origin)), a=age(x.born,s.today);
  return {ref:ref(x),breed:label(x.breed),age:a??'Not recorded',count:count??'Unknown',house:label(x.house),overlap};
 }).filter(x=>x.count!==0).sort(byRef);
 const bird=s.birds.map(x=>{
  const count=checked(x.count,'bird stock'),h=reserved.get(id(x.id)),confirmed=integer(h?.confirmed)??0,quoted=integer(h?.quoted)??0,
   overlap=hatchLayers.has(id(x.origin)),a=age(x.born,s.today);
  const adjusted=s.holds===null||count===null||overlap?null:Math.max(0,count-confirmed-quoted);
  if(count!==null&&confirmed+quoted>count)warn('Holds exceed recorded Bird Stock on '+ref(x)+'.');
  return {ref:ref(x),breed:label(x.breed),age:a??'Not recorded',count:count??'Unknown',confirmed:s.holds===null?'Not shown':confirmed,quoted:s.holds===null?'Not shown':quoted,ready:adjusted??(overlap?'Review layer link':'Unverified'),known:adjusted??0,overlap};
 }).filter(x=>x.count!==0||x.confirmed>0||x.quoted>0).sort(byRef);
 const outside=(s.outside||[]).map(r=>{
  const q=checked(r.count,'supplier stock'), held=integer(r.held)??0, overlap=supplierLayers.has(id(r.id))||supplierRefs.has(label(r.batch,'').toLowerCase());
  if(q!==null&&held>q)warn('Holds exceed recorded supplier stock on '+ref(r)+'.');
  return {ref:ref(r),breed:label(r.breed),received:viewDate(r.received),count:q??'Unknown',held,
    ready:q===null||overlap?(overlap?'Review layer link':'Unverified'):Math.max(0,q-held),overlap};
 }).filter(x=>x.count!==0).sort(byRef);
 const layer=s.layers.map(r=>({ref:'TCL-'+r.id+' · '+label(r.label),breed:label(r.breed),phase:({chicks:'Chicks',rearing:'Rearing',pullets:'Pullets',laying:'Laying',closed:'No live birds'})[r.phase]||'Not recorded',
  count:checked(r.birds,'layers')??'Unknown', eggs:checked(r.eggs,'layer egg balances')??'Unknown', age:age(r.born,s.today)??'Not recorded',origin:label(r.originRef),last:viewDate(r.last),laying:r.phase==='laying'})).filter(x=>x.count!==0||x.eggs!==0).sort(byRef);
 if(bird.some(x=>x.overlap)||brooding.some(x=>x.overlap)||outside.some(x=>x.overlap)||hatchReview.some(x=>x.count==='Review layer link'))
  warn('Some layer flocks share an origin with sale or growing stock. Review those rows before treating them as free to sell; bird sections must not be added together.');
 if(s.holds===null)warn('Sales access is required to see holds, available-to-sell balances and supplier stock.');
 if(missing.size)warn('Missing or invalid counts in '+[...missing].join(', ')+'. Unknown counts are not counted as zero.');
 const feeds=(Array.isArray(feed)?feed:[]).map(r=>({ref:label(r.feed),count:kg(r.kg)??'Unknown',reorder:kg(r.reorder)??'Unknown',status:kg(r.kg)===null||kg(r.reorder)===null?'Verify balance':kg(r.kg)<=kg(r.reorder)?'Reorder':'On hand'})).sort(byRef);
 if(feed===null)warn('Feed balances could not be verified and are excluded.');
 return {today:s.today,asOf:s.asOf,cap,eggs,machines:machines.sort(byRef),hatcher:hatcher.sort(byRef),hatchReview:hatchReview.sort(byRef),
 brooding,bird,outside,layer,feeds,warnings,estimate:unresolved.length>0||eggs.some(x=>x.count==='Review'),
 sales:s.holds!==null,supplier:s.outside!==null,feed:feed!==null,
 totals:{storage:sum(eggs,'known'),setter:sum(machines,'count'),hatcher:sum(hatcher,'count'),pending:sum(hatchReview,'verified'),
 brooding:sum(brooding,'count'),bird:sum(bird,'count'),ready:sum(bird,'known'),outside:sum(outside,'count'),
 layers:sum(layer,'count'),laying:sum(layer.filter(r=>r.laying),'count'),layerEggs:sum(layer,'eggs'),feed:sum(feeds,'count')}};
}
const nfmt=n=>new Intl.NumberFormat('en-KE',{maximumFractionDigits:2}).format(n);
function csv(rows){
 return '\uFEFF'+rows.map(row=>row.map(x=>{
  let s=String(x??'');
  if(typeof x!=='number'&&(/^[\t\r\n]/.test(s)||/^[\s]*[=+@-]/.test(s)))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
 }).join(',')).join('\r\n')+'\r\n';
}
const api={build,csv,nfmt};if(typeof module!=='undefined')module.exports=api;else root.TechnestusFarmStockMath=api;
})(typeof window==='undefined'?null:window);
