(function(root){
 'use strict';
 const DAY=864e5;
 const valid=d=>typeof d==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const add=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10);
 const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return [p.year,p.month,p.day].join('-');};
 const num=x=>{const n=Number(x);return Number.isSafeInteger(n)&&n>=0&&n<=10000000?n:0;};
 const breedKey=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
 const bands=[{id:'0-3',min:0,max:3,label:'0–3 days'},{id:'4-7',min:4,max:7,label:'4–7 days'},{id:'8-14',min:8,max:14,label:'8–14 days'},
  {id:'15-21',min:15,max:21,label:'15–21 days'},{id:'22-28',min:22,max:28,label:'22–28 days'},{id:'29+',min:29,max:Infinity,label:'29+ days'}];
 const ageInDays=(born,date)=>valid(born)&&valid(date)?(Date.parse(date)-Date.parse(born))/DAY:null;
 const band=(born,date)=>{
   const days=ageInDays(born,date);
   if(days===null)return null;
   return bands.find(a=>days>=a.min&&days<=a.max)||null;
 };
 const primaryKey=(a,b)=>String(a.key).localeCompare(String(b.key),'en',{numeric:true});
 const dateSort=(a,b)=>a.date.localeCompare(b.date)||primaryKey(a,b);
 const sourceOrder=['stock','brooding','expected'];
 const makeLot=(r,kind,born,count)=>({key:String(r.key),label:r.label||('Batch '+r.key),kind,born,count,remaining:count,breed:String(r.breed||'').trim(),breedKey:breedKey(r.breed)});
 function allocate(lots,need,day,breed,age,exact=null){
   const count={stock:0,brooding:0,expected:0},sources=[];
   if(!breed||(!age&&exact===null)||!valid(day))return {count,sources,uncovered:need};
   for(const kind of sourceOrder){
     for(const lot of lots){
       if(!need)break;
       if(lot.kind!==kind||!lot.remaining||lot.breedKey!==breed||(exact===null?band(lot.born,day)?.id!==age:ageInDays(lot.born,day)!==exact))continue;
       const take=Math.min(need,lot.remaining);
       lot.remaining-=take;need-=take;count[kind]+=take;
       sources.push({kind,count:take,key:lot.key,label:lot.label,born:lot.born});
     }
   }
   return {count,sources,uncovered:need};
 }
 function plan(snapshot,{rate=80,days=42,exactAges={}}={}){
   const now=valid(snapshot.today)?snapshot.today:today();
   const probability=Number.isFinite(Number(rate))?Math.min(100,Math.max(0,Number(rate))):80;
   const end=add(now,Math.max(1,Math.min(84,Math.trunc(days)||42))-1);
   const hatchByID=new Map(snapshot.hatches.map(h=>[String(h.key),h]));
   const linkedHatches=new Set([...snapshot.stock,...snapshot.brooding].map(x=>String(x.sourceHatch||'')));
   const physical=snapshot.stock.map(s=>makeLot(s,'stock',valid(s.born)&&s.born<=now?s.born:null,num(s.count)));
   const inStock=new Map(physical.map(r=>[r.key,r]));
   const brooding=snapshot.brooding.map(s=>{const born=valid(s.born)?s.born:hatchByID.get(String(s.sourceHatch))?.actual;return makeLot(s,'brooding',valid(born)&&born<=now?born:null,num(s.count));});
   const dataIssues={overdueHatches:[],noDue:[],unmatchedStock:[],noBandBrooding:[],closedHatches:0};
   dataIssues.noBandBrooding=brooding.filter(r=>r.count&&(!r.breedKey||!valid(r.born)||r.born>now));
   const expected=[];
   for(const h of snapshot.hatches){
     if(valid(h.actual)||num(h.hatched)>0||linkedHatches.has(String(h.key))){dataIssues.closedHatches++;continue;}
     if(!valid(h.set)||!valid(h.due)||h.due<h.set||!num(h.eggs)){
       dataIssues.noDue.push(h);continue;
     }
     if(h.due<now){dataIssues.overdueHatches.push(h);continue;}
     if(h.set>now||h.due>end)continue;
     const lot=makeLot(h,'expected',h.due,Math.floor(num(h.eggs)*probability/100));
     if(lot.breedKey)expected.push(lot);else dataIssues.noDue.push(h);
   }
   const lots=[...physical,...brooding,...expected].sort((a,b)=>String(a.born||'9999').localeCompare(String(b.born||'9999'))||primaryKey(a,b));
   const all=snapshot.bookings.map(b=>({...b,count:num(b.count),outside:Math.min(num(b.count),num(b.outside))})).filter(b=>b.count);
   const sortable=all.filter(b=>valid(b.date)).sort(dateSort);
   const undated=all.filter(b=>!valid(b.date)).sort(primaryKey);
   // Before suggesting alternatives, protect all existing exact-stock reservations,
   // including undated and beyond the current screen. Sort dated holds oldest first.
   const holds=new Map();
   for(const b of [...undated,...sortable]){
     const own=b.count-b.outside;
     const lot=inStock.get(String(b.stock));
     const take=lot?Math.min(own,lot.remaining):0;
     if(lot)lot.remaining-=take;
     holds.set(String(b.key),{lot,take,own});
   }
   const details=[];
   for(const b of sortable){
     if(b.date>end)break;
     const {lot,take,own}=holds.get(String(b.key));
     const at=b.date<now?now:b.date;
     const assumed=band(lot?.born,b.date);
     const age=b.date<now?band(lot?.born,at):assumed;
     const overdue=b.date<now;
     const exact=Object.hasOwn(exactAges,b.key)&&Number.isInteger(exactAges[b.key])&&exactAges[b.key]>=0&&exactAges[b.key]<=365?exactAges[b.key]:null;
     const matchesAssigned=exact===null||ageInDays(lot?.born,at)===exact;
     const assigned=matchesAssigned?take:0;
     const hasMatchKey=Boolean(lot?.breedKey&&(age||exact!==null));
     // Do not label stock from a future/invalid birth date as age-verified.
     const ageUnknown=own>0&&!hasMatchKey;
     if(ageUnknown)dataIssues.unmatchedStock.push(b);
     // Late orders are assessed against today's physical supply only; a future hatch cannot cover a past pickup.
     const available=overdue?lots.filter(x=>x.kind!=='expected'):lots;
     const alt=allocate(available,own-assigned,at,lot?.breedKey,age?.id,exact);
     const outsideConfirmed=b.outsideConfirmed===true?b.outside:0;
     const uncovered=alt.uncovered+(b.outside-outsideConfirmed);
     details.push({...b,lot,assigned,own,age,exact,ageUnknown,overdue,outsideConfirmed,
       otherStock:alt.count.stock,brooding:alt.count.brooding,expected:alt.count.expected,
       uncovered,allocations:alt.sources});
   }
   const totals={orders:details.length,booked:0,assigned:0,otherStock:0,brooding:0,expected:0,outsideConfirmed:0,uncovered:0};
   const dates=new Map();
   for(const b of details){
     if(!dates.has(b.date)) dates.set(b.date,{date:b.date,orders:0,booked:0,assigned:0,otherStock:0,brooding:0,expected:0,outsideConfirmed:0,uncovered:0});
     const d=dates.get(b.date);
     for(const k of Object.keys(totals)){const value=k==='orders'?1:k==='booked'?b.count:b[k];totals[k]+=value;d[k]+=value;}
   }
   return {now,end,rate:probability,totals,details,undated,dates:[...dates.values()],lots,dataIssues};
 }
 function availability(result,date){
   if(!valid(date)||date<result.now||date>result.end)return [];
   const groups=new Map();
   for(const lot of result.lots){
     if(!lot.remaining||!lot.breedKey)continue;
     const age=band(lot.born,date);
     if(!age)continue;
     const key=lot.breedKey+'|'+age.id;
     if(!groups.has(key))groups.set(key,{breed:lot.breed,breedKey:lot.breedKey,age,stock:0,brooding:0,expected:0});
     groups.get(key)[lot.kind]+=lot.remaining;
   }
   return [...groups.values()].sort((a,b)=>a.breed.localeCompare(b.breed)||a.age.min-b.age.min);
 }
 function trial(result,{date,breed,age,count}){
   if(!valid(date)||date<result.now||date>result.end||!breed||!bands.some(b=>b.id===age)||!num(count))return null;
   return allocate(result.lots.map(x=>({...x})),num(count),date,breedKey(breed),age);
 }
 const api={plan,trial,availability,valid,add,today,bands,breedKey};
 if(typeof module!=='undefined')module.exports=api;else root.TechnestusHatchOrders=api;
})(typeof window==='undefined'?null:window);
