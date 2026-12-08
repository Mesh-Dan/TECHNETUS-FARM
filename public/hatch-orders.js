(function(root,M){
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
 const pretty=new Intl.DateTimeFormat('en-KE',{timeZone:'UTC',day:'numeric',month:'short'});
 const time=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
 const num=new Intl.NumberFormat('en-KE');
 const n=x=>num.format(x);
 const date=x=>M.valid(x)?pretty.format(new Date(x+'T00:00:00Z')):'Date missing';
 const td=(x,warning=false)=>'<td'+(warning?' class="hp-warn"':'')+'>'+esc(x)+'</td>';
 const qty=(v,warning=false)=>td(n(v),warning&&v>0);
 const header=x=>'<th scope="row">'+esc(x)+'</th>';
 const grid=(head,rows,empty)=>'<div class="scroll"><table class="hp-grid"><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+
   '</tr></thead><tbody>'+(rows.join('')||'<tr><td colspan="'+head.length+'">'+esc(empty)+'</td></tr>')+'</tbody></table></div>';
 const card=(title,value,warn=false)=>'<div><span>'+esc(title)+'</span><strong'+(warn?' class="hp-warn"':'')+'>'+esc(value)+'</strong></div>';
 const sourceName={stock:'Other stock',brooding:'Brooding',expected:'Expected hatch'};
 function create(api){
   let host=null,snapshot=null,error='',busy=false,serial=0,rate=80,horizon=42,day='',whatIf=null,exactAges=Object.create(null);
   function reset(){serial++;host=null;snapshot=null;error='';busy=false;rate=80;horizon=42;day='';whatIf=null;exactAges=Object.create(null);}
   async function load(){
     if(busy||!api.canView())return;
     const ticket=++serial;
     busy=true;error='';snapshot=null;draw();
     try{
       const r=await api.read();
       if(ticket!==serial)return;
       if(!r||!M.valid(r.today)||!['stock','brooding','hatches','bookings'].every(k=>Array.isArray(r[k])))throw Error();
       snapshot=r;
       if(!day||day<r.today)day=r.today;
     }catch{if(ticket===serial)error='Could not verify today’s farm and order records. Check the connection and refresh before promising chicks.';}
     finally{if(ticket===serial){busy=false;draw();}}
   }
   function report(p){
     const t=p.totals,issues=p.dataIssues;
     const dateGroups=M.availability(p,day);
     const breeds=[...new Map(p.lots.filter(x=>x.breedKey).map(x=>[x.breedKey,x.breed])).entries()].sort((a,b)=>a[1].localeCompare(b[1]));
     const trial=whatIf?M.trial(p,whatIf):null;
     return `<div class="hp-cards">${card('Chicks booked',n(t.booked))}${card('Assigned stock + outside in hand',n(t.assigned+t.outsideConfirmed))}
       ${card('Need reassignment / transfer / hatch',n(t.otherStock+t.brooding+t.expected))}${card('Still short after forecast',n(t.uncovered),t.uncovered>0)}</div>
       <section class="panel hp-panel"><h3>Pickups by date</h3>
       <p>Outside chicks count only when marked in hand. Other stock, Brooding and future hatches are possible cover, not automatic allocations. Temporary quotation holds are included until the quote expires or the customer confirms.</p>
       ${grid(['Pickup date','Bookings','Chicks booked','Assigned stock','Outside in hand','Other stock','Brooding','Expected hatch','Still short'],p.dates.map(d=>'<tr>'+header(date(d.date)+(d.date<p.now?' · overdue':''))+qty(d.orders)+qty(d.booked)+qty(d.assigned)+qty(d.outsideConfirmed)+qty(d.otherStock)+qty(d.brooding)+qty(d.expected)+qty(d.uncovered,true)+'</tr>'),'No dated pickups in this window.')}
       <details id="hp-details"><summary>Show each booking and its possible sources</summary>
       ${grid(['Pickup','Customer','Chicks','Breed / planned age','Exact age (optional)','Assigned','Outside in hand','Possible alternatives','Still short'],p.details.map(b=>{
         const assumed=(b.own===0?'Outside only':(b.lot?.breed||'Breed not recorded')+' · '+(b.exact!==null?b.exact+' days exactly':b.age?.label||'age not verified'));
         const suggestions=b.allocations.map(s=>sourceName[s.kind]+': '+s.label+' ('+n(s.count)+')').join(' · ');
         return '<tr>'+header(date(b.date)+(b.overdue?' · overdue':''))+td(b.customer||'Open booking')+qty(b.count)+td(assumed)+(b.own>0?'<td><input type="number" min="0" max="365" step="1" inputmode="numeric" aria-label="Exact chick age for '+esc(b.customer||'booking')+'" placeholder="Use age band" data-hp-age="'+esc(b.key)+'" value="'+esc(b.exact??'')+'"></td>':td('—'))+qty(b.assigned)+qty(b.outsideConfirmed)+td(suggestions||'—')+qty(b.uncovered,true)+'</tr>';
       }),'No open bookings in this window.')}</details>
       <p class="hp-muted">Age bands come from the assigned batch’s hatch date (today’s age for overdue orders). They are not customer requests. Enter an exact age here to test a strict customer requirement. This does not edit or save the booking.</p></section>
       <section class="panel hp-panel"><h3>Check before taking a new order</h3>
       <p>See remaining chicks by breed and age after allowing for existing bookings. Brooding chicks still need moving; future hatch counts are estimates.</p>
       <form id="hp-trial" class="hp-controls">
         <label>Pickup date<input name="date" type="date" min="${p.now}" max="${p.end}" value="${esc(day)}" required></label>
         <label>Breed<select name="breed"><option value="">Choose for a trial order</option>${breeds.map(([key,label])=>'<option value="'+esc(key)+'"'+(key===whatIf?.breed?' selected':'')+'>'+esc(label)+'</option>').join('')}</select></label>
         <label>Chick age<select name="age"><option value="">Choose age band</option>${M.bands.map(b=>'<option value="'+b.id+'"'+(b.id===whatIf?.age?' selected':'')+'>'+b.label+'</option>').join('')}</select></label>
         <label>Chicks requested<input name="count" type="number" inputmode="numeric" min="1" max="10000000" step="1" value="${esc(whatIf?.count||'')}"></label>
         <button type="submit">Test order</button></form>
       ${trial?'<p role="status" class="hp-result'+(trial.uncovered?' hp-warn':'')+'"><strong>'+n(trial.uncovered)+' short</strong> · '+n(trial.count.stock)+' in stock, '+n(trial.count.brooding)+' in brooding, '+n(trial.count.expected)+' from expected hatches. Nothing was reserved.</p>':''}
       ${grid(['Breed','Age on '+date(day),'Stock now','Brooding','Expected by then','Total possible'],dateGroups.map(g=>'<tr>'+header(g.breed)+td(g.age.label)+qty(g.stock)+qty(g.brooding)+qty(g.expected)+qty(g.stock+g.brooding+g.expected)+'</tr>'),'No age-verified chicks are left for this date in the current plan.')}
       </section>
       <section class="panel hp-panel"><h3>Hatch pipeline & records to check</h3>
       ${grid(['Expected hatch date','Hatch setting','Breed','Estimated chicks','Not allocated in plan'],p.lots.filter(x=>x.kind==='expected').map(x=>'<tr>'+header(date(x.born))+td(x.label)+td(x.breed)+qty(x.count)+qty(x.remaining)+'</tr>'),'No future hatch settings qualify for this planning window.')}
       ${p.undated.length?'<p class="hp-warn">'+n(p.undated.length)+' open booking(s) need a valid pickup date. Their assigned stock is held back but they don’t appear in the dated forecast.</p>':''}
       ${issues.overdueHatches.length?'<p class="hp-warn">Awaiting overdue hatch results: '+issues.overdueHatches.map(x=>esc(x.label||x.key)).join(', ')+'. Not counted as supply.</p>':''}
       ${issues.noDue.length?'<p>'+n(issues.noDue.length)+' setting(s) omitted because a date, egg count or breed is missing or invalid.</p>':''}
       ${issues.unmatchedStock.length?'<p>'+n(issues.unmatchedStock.length)+' booking(s) have no verified match for breed and age. Only their assigned physical stock and confirmed outside chicks can cover them.</p>':''}
       ${issues.noBandBrooding.length?'<p>'+n(issues.noBandBrooding.length)+' brooding lot(s) lack a verified hatch date or breed and are not offered as alternatives.</p>':''}
       <p class="hp-muted">A completed hatch is not counted again. Record the outcome and use the linked movement into Brooding or Bird Stock to make the chicks eligible. The forecast does not assume future egg purchases, mortality or outside deliveries.</p></section>`;
   }
   function draw(){
     if(!host?.isConnected||!api.canView())return;
     const keepDetails=host.querySelector('#hp-details')?.open;
     const p=snapshot?M.plan(snapshot,{rate,days:horizon,exactAges}):null;
     if(p&&(!M.valid(day)||day<p.now||day>p.end)){day=p.now;whatIf=null;}
     const stamp=snapshot?.asOf&&Number.isFinite(Date.parse(snapshot.asOf))?time.format(new Date(snapshot.asOf)):'';
     host.innerHTML=`<div class="head"><div><h2>Hatch-to-Orders Planner</h2><p class="hp-muted">Check planned pickups against farm stock and hatches before promising more chicks.</p></div>
       <div class="toolbar"><button type="button" class="secondary" id="hp-refresh"${busy?' disabled':''}>Refresh farm & orders</button>
       ${api.openOrders?'<button type="button" class="secondary" id="hp-orders">Open shared reservations</button>':''}</div></div>
       ${error?'<p class="hp-result hp-warn" role="alert">'+esc(error)+'</p>':''}
       ${busy?'<p role="status">Checking current stock, hatches and bookings…</p>':''}
       ${p?`<form id="hp-options" class="hp-controls hp-options"><label>Assumed hatch rate (%)<input type="number" name="rate" min="0" max="100" value="${rate}" required></label>
         <label>Planning window<select name="horizon">${[14,28,42,56,84].map(v=>'<option value="'+v+'"'+(horizon===v?' selected':'')+'>'+v+' days</option>').join('')}</select></label>
         <button type="submit">Recalculate</button><p class="hp-muted">Assumption only. Estimates are rounded down and can change after hatch. ${stamp?'Snapshot: '+esc(stamp)+' (Kenya time).':''}</p></form>`+report(p):''}`;
     host.querySelector('#hp-refresh').onclick=()=>void load();
     const orders=host.querySelector('#hp-orders');if(orders)orders.onclick=()=>api.openOrders();
     const opt=host.querySelector('#hp-options');
     if(opt)opt.onsubmit=e=>{e.preventDefault();rate=Number(opt.elements.rate.value);horizon=Number(opt.elements.horizon.value);draw();};
     const details=host.querySelector('#hp-details');if(details&&keepDetails)details.open=true;
     for(const field of host.querySelectorAll('[data-hp-age]'))field.addEventListener('change',()=>{
       if(!field.checkValidity()){field.reportValidity();return;}
       if(field.value==='')delete exactAges[field.dataset.hpAge];
       else exactAges[field.dataset.hpAge]=Number(field.value);
       draw();
     });
     const f=host.querySelector('#hp-trial');
     if(f){
       f.elements.date.onchange=()=>{const n=f.elements.date.value;if(!M.valid(n)||n<p.now||n>p.end)return;
         day=n;whatIf={date:day,breed:f.elements.breed.value,age:f.elements.age.value,count:Number(f.elements.count.value)};draw();};
       f.onsubmit=e=>{e.preventDefault();if(!M.valid(f.elements.date.value))return;
         if(!f.elements.breed.value||!f.elements.age.value||!(Number(f.elements.count.value)>0)){
           f.elements.count.setCustomValidity('Choose a breed, age and positive chick quantity for a trial order.');f.elements.count.reportValidity();f.elements.count.setCustomValidity('');return;
         }
         day=f.elements.date.value;whatIf={date:day,breed:f.elements.breed.value,age:f.elements.age.value,count:Number(f.elements.count.value)};draw();};
     }
   }
   return {mount(node){host=node;draw();if(!snapshot&&!error&&!busy)void load();},refresh:load,reset};
 }
 root.TechnestusHatchOrdersUI={create};
})(window,window.TechnestusHatchOrders);
