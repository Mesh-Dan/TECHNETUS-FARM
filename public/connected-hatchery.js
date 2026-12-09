(function(){
'use strict';
const whole=x=>Number.isSafeInteger(Number(x))&&Number(x)>0;
const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const add=(s,n)=>new Date(Date.parse(s)+86400000*n).toISOString().slice(0,10);
const num=x=>Number(x)||0;
const tag=s=>String(s??'').trim().toLowerCase();
const fmt=x=>num(x).toLocaleString('en-KE');
const qty=h=>whole(h.eggsSet)?num(h.eggsSet):0;
const kenyaDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'});
const localToday=()=>{const p=Object.fromEntries(kenyaDate.formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const complete=h=>dateOK(h.actualHatchDate)||Number(h.hatched)>0;
const current=(h,day=localToday())=>dateOK(h.setDate)&&h.setDate<=day&&!complete(h)&&!(dateOK(h.actualTransferDate)&&h.actualTransferDate<=day);
window.technestusHatchCurrent=current;
const scheduled=(h,day)=>dateOK(h.setDate)&&h.setDate<=day&&!complete(h);
const eggFind=id=>db.eggs.find(e=>String(e.id)===String(id));
const machineFind=id=>db.incubators.find(m=>String(m.id)===String(id));
const legacyMatches=h=>db.incubators.filter(m=>tag(m.name)&&tag(h.machine)===tag(m.name));
const hatchMachine=h=>h.machineId?machineFind(h.machineId):(legacyMatches(h).length===1?legacyMatches(h)[0]:undefined);
const allSet=(e,exclude)=>db.hatches.filter(h=>h.id!==exclude&&String(h.eggBatchId??'')===String(e.id)).reduce((n,h)=>n+qty(h),0);
const unmatched=e=>db.hatches.filter(h=>!h.eggBatchId&&tag(h.batch)&&tag(h.batch)===tag(e.batch));
const capacity=m=>whole(m.capacity)?num(m.capacity):null;
const activeRows=()=>db.hatches.filter(h=>current(h));
const occupancy=(m,rows)=>rows.filter(h=>hatchMachine(h)?.id===m.id).reduce((n,h)=>n+qty(h),0);
const state=h=>complete(h)?'Hatch recorded':dateOK(h.actualTransferDate)?'Moved to hatcher':h.setDate>localToday()?'Scheduled':dateOK(h.hatchDate)&&h.hatchDate<localToday()?'Hatch result overdue':'In incubator';
const ht=(name,data)=>`<div class="scroll"><table><thead><tr>${name.map(s=>`<th scope="col">${esc(s)}</th>`).join('')}</tr></thead><tbody>${data||`<tr><td colspan="${name.length}" class="empty">No records yet.</td></tr>`}</tbody></table></div>`;
const td=x=>`<td>${esc(x)}</td>`;
const raw=x=>`<td>${x}</td>`;
const btn=(id,action,label,cls='secondary')=>`<button type="button" class="${cls}" data-hatch-id="${esc(id)}" data-hatch-action="${action}">${esc(label)}</button>`;
const summaryChip=(label,value)=>`<div class="card"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`;
function start(main,title,small,newLabel,module){
 const c=canWrite(module);
 main.innerHTML=`<div class="head"><div><h2>${esc(title)}</h2><div class="muted">${esc(small)}</div></div><div class="toolbar"><button type="button" class="secondary" data-hatch-action="export">Export CSV</button>${c?btn(0,'new',newLabel,''):""}</div></div>`;
}
function capacityPanel(){
 const rows=activeRows(),day=localToday();
 const details=db.incubators.map(m=>{
   const used=occupancy(m,rows),cap=capacity(m);
   const remaining=cap===null?'Set capacity':used>cap?`Over by ${fmt(used-cap)}`:fmt(cap-used);
   return `<tr>${td(m.name||'Unnamed incubator')}${td(cap===null?'—':fmt(cap))}${td(fmt(used))}${td(remaining)}</tr>`;
 }).join('');
 const unmatchedCount=rows.filter(h=>!hatchMachine(h)).reduce((n,h)=>n+qty(h),0);
 const overdue=rows.filter(h=>dateOK(h.hatchDate)&&h.hatchDate<day).length;
 return `<section class="panel"><h3>Incubator capacity</h3>${ht(['Incubator','Capacity','Eggs recorded inside','Spaces left'],details)}<p class="muted">Based on records set by today and not yet marked as moved out or hatched. ${unmatchedCount?`<strong>${fmt(unmatchedCount)} eggs have no unique incubator match and are not included in machine totals.</strong> `:''}${overdue?`<strong>${fmt(overdue)} overdue setting(s) are still counted. Record their outcome to update capacity.</strong>`:''}</p></section>`;
}
function eggPage(main){
 start(main,'Egg batches','Record eggs received, then send all or part of a batch to the hatchery.','＋ Add egg batch','eggs');
 const write=canWrite('eggs'), hatch=canView('hatches'), hatchWrite=canWrite('hatches');
 const rows=[...db.eggs].reverse().map(e=>{
   const set=allSet(e),received=num(e.quantity),left=received-set,n=unmatched(e).length;
   const actions=[hatch?btn(e.id,'view','View hatch settings'):'',hatchWrite&&left>0&&!n?btn(e.id,'set','Set eggs',''):'',write?btn(e.id,'edit','Edit'):'',write&&!set?btn(e.id,'delete','Delete','danger'):''].filter(Boolean).join(' ');
   return `<tr>${td(e.batch)}${td(e.source)}${td(e.breed)}${td(e.date)}${td(fmt(received))}${td(fmt(set))}${td(n?`Check ${n} unlinked setting(s)`:left<0?`Overallocated by ${fmt(-left)}`:fmt(left))}${td(cash(e.unitCost))}${raw(actions)}</tr>`;
 }).join('');
 main.insertAdjacentHTML('beforeend',`<section class="panel">${ht(['Batch','Source','Breed','Received date','Eggs received','Linked eggs set','Not yet set','Cost per egg','Actions'],rows)}</section>`);
}
let filterId=null;
function hatchPage(main){
 start(main,'Hatchery','Set eggs from a received batch, then record movement and hatch results.','＋ Set eggs','hatches');
 const write=canWrite('hatches');
 const day=localToday(),all=db.hatches;
 const filtered=filterId&&eggFind(filterId);
 const rows=(filtered?all.filter(h=>String(h.eggBatchId??'')===String(filterId)||(!h.eggBatchId&&tag(h.batch)===tag(filtered.batch))):all);
 if(filtered)main.insertAdjacentHTML('beforeend',`<div class="note">Showing settings for ${esc(filtered.batch)}. ${btn(0,'clear','Show all settings')}</div>`);
 const data=[...rows].reverse().map(h=>{
   const e=h.eggBatchId?eggFind(h.eggBatchId):null;
   const batch=h.batch||'—';
   const source=e?.batch||'—';
   const link=h.eggBatchId?(e?'Linked':'Source missing'):'Not linked';
   const actions=[e&&canView('eggs')?btn(e.id,'source','Open egg batch'):'',write?btn(h.id,'edit',!h.eggBatchId?'Edit / link':complete(h)?'Edit':'Record outcome'):'',write?btn(h.id,'delete','Delete','danger'):''].filter(Boolean).join(' ');
   const pendingMonth=complete(h)&&!dateOK(h.actualHatchDate)?'Not recorded (older record)':'—';
   return `<tr>${td(batch)}${td(source)}${td(link)}${td(hatchMachine(h)?.name||h.machine||'—')}${td(h.setDate)}${td(h.transferDate)}${td(h.hatchDate)}${td(h.actualTransferDate||'—')}${td(h.actualHatchDate||pendingMonth)}${td(fmt(h.eggsSet))}${td(complete(h)?fmt(h.hatched):'—')}${td(complete(h)?`${num(h.rate)}%`:'—')}${td(state(h))}${raw(actions)}</tr>`;
 }).join('');
 const todaySettings=all.filter(h=>scheduled(h,day)).length;
 main.insertAdjacentHTML('beforeend',`<section class="panel"><h3>Hatchery settings</h3>${ht(['Hatchery batch','Egg batch','Source link','Incubator','Set date','Day 18 transfer','Expected hatch','Moved out','Actual hatch','Eggs set','Chicks hatched','Hatch rate','Status','Actions'],data)}<p class="muted">${fmt(todaySettings)} started setting(s) without a recorded hatch result. Old hatch records are left unchanged until you explicitly link them.</p></section>`);
}
function openHatch(h,preferred){
 if(!canWrite('hatches'))return alert('You do not have permission to change hatchery records.');
 if(!h&&!db.eggs.length)return alert('Add an egg batch under Egg batches before setting eggs.');
 if(!h&&!db.incubators.length)return alert('Add an incubator before setting eggs.');
 const old=h?structuredClone(h):null,identity=sessionUser?.id;
 const eggId=h?.eggBatchId??preferred??'';
 const mId=hatchMachine(h??{})?.id??'';
 const eggOptions=db.eggs.map(e=>`<option value="${esc(e.id)}" ${String(e.id)===String(eggId)?'selected':''}>${esc(e.batch||'Unnamed batch')} · ${esc(e.date||'date unknown')}${e.source?' · '+esc(e.source):''}</option>`).join('');
 const mOptions=db.incubators.map(m=>`<option value="${esc(m.id)}" ${String(m.id)===String(mId)?'selected':''}>${esc(m.name||'Unnamed incubator')}</option>`).join('');
 const legacy=!!h&&!h.eggBatchId;
 const hatchCount=complete(h??{})?h.hatched:'';
 const field=(label,id,type,val='',more='')=>`<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(val)}" ${more}></div>`;
 openModal(h?'Edit hatchery setting':'Set eggs from a batch',`<form id="linkedHatchForm">
 <div class="fields">
 ${field('Hatchery batch number','hhBatchNumber','text',h?.batch||'','readonly placeholder="Assigned when saved"')}
 <div class="field"><label for="hhEgg">Egg batch</label><select id="hhEgg" ${!h?'required':''}><option value="">${legacy?'Keep older record unlinked':'Select egg batch'}</option>${eggOptions}</select></div>
 <div class="field"><label for="hhMachine">Incubator</label><select id="hhMachine" ${!h?'required':''}><option value="">${h?.machine?esc(h.machine)+' (existing name)':'Select incubator'}</option>${mOptions}</select></div>
 ${field('Set date','hhSet','date',h?.setDate||localToday(),'required')}
 ${field('Eggs set','hhQty','number',h?.eggsSet??'', 'min="1" step="1" required')}
 ${field('Date moved out to a separate hatcher (optional)','hhMoved','date',h?.actualTransferDate||'')}
 ${field('Actual hatch date','hhActual','date',h?.actualHatchDate||'')}
 ${field('Chicks hatched (enter 0 if none)','hhCount','number',hatchCount??'','min="0" step="1"')}
 ${field('Notes','hhNotes','text',h?.notes||'')}</div>
 <p id="hhAvailable" class="note" role="status"></p><p id="hhDates" class="muted"></p><p id="hhProblem" role="alert"></p>
 <div class="toolbar"><button type="submit">Save hatchery setting</button><button type="button" class="secondary" id="hhCancel">Cancel</button></div></form>`);
 const form=document.querySelector('#linkedHatchForm'), elements=id=>form.querySelector('#'+id), problem=elements('hhProblem');
 const get=id=>elements(id).value;
 const hint=()=>{
   const egg=eggFind(get('hhEgg')),set=get('hhSet');
   const msg=egg?`${fmt(Math.max(0,num(egg.quantity)-allSet(egg,h?.id)))} eggs available from ${egg.batch} for this setting.`:'Choose the egg batch you received.';
   elements('hhAvailable').textContent=msg;
   elements('hhDates').textContent=dateOK(set)?`Day 18 transfer: ${add(set,18)} · Expected hatch: ${add(set,21)}`:'';
 };
 elements('hhCancel').onclick=closeModal;
 form.oninput=hint;hint();
 form.onsubmit=async ev=>{
   ev.preventDefault(); if(form.dataset.busy||sessionUser?.id!==identity||!canWrite('hatches'))return;
   form.dataset.busy='1';const button=form.querySelector('[type=submit]');button.disabled=true;
   const fail=s=>{problem.textContent=s;};problem.textContent='';
   try{
     const wantedEgg=get('hhEgg'),wantedMachine=get('hhMachine'),set=get('hhSet'),n=Number(get('hhQty')),
       moved=get('hhMoved'),actual=get('hhActual'),countText=get('hhCount'),count=Number(countText),notes=get('hhNotes');
     if(!dateOK(set)||!whole(n))return fail('Enter a valid set date and a whole number of eggs.');
     if(moved&&(!dateOK(moved)||moved<set||moved>localToday()))return fail('The actual movement date must be between the set date and today.');
     if(actual&&(!dateOK(actual)||actual<set||actual>localToday()||(moved&&actual<moved)))return fail('The actual hatch date must be on or after setting or movement, and no later than today.');
     if(countText!==''&&(!Number.isSafeInteger(count)||count<0||count>n))return fail('The hatch count must be a whole number between zero and eggs set.');
     const untouchedLegacy=old&&!dateOK(old.actualHatchDate)&&Number(old.hatched)>0&&count===Number(old.hatched);
     if((actual&&countText==='')||(!actual&&countText!==''&&!untouchedLegacy))return fail('Enter both the actual hatch date and the chick count to record a hatch result.');
     if(!(await refreshFarmRecords(true)))return fail('Could not refresh shared records. Nothing was saved; reconnect and try again.');
     if(sessionUser?.id!==identity||!canWrite('hatches'))return fail('You can no longer save this record.');
     const latest=h&&db.hatches.find(r=>r.id===h.id);
     if(h&&(!latest||!farmSame(latest,old)))return fail('This setting changed on another device. Close and reopen it before editing.');
     const egg=eggFind(wantedEgg),m=machineFind(wantedMachine);
     if((!h||wantedEgg)&&!egg)return fail('Select an existing egg batch.');
     if(old?.eggBatchId&&!egg)return fail('This setting was linked to an egg batch. Reselect its source or choose the correct replacement batch.');
     if((!h||wantedMachine)&&!m)return fail('Select an existing incubator.');
     if(egg&&dateOK(egg.date)&&set<egg.date)return fail('Set date cannot be earlier than the date the eggs were received.');
     if(egg&&n+allSet(egg,h?.id)>num(egg.quantity))return fail('Not enough eggs remain in the selected batch. Check the source batch and linked settings.');
     if(!h&&egg&&unmatched(egg).length)return fail('A matching older hatchery setting is unlinked. Review and link it first so these eggs are not counted twice.');
     const row={...latest,id:h?.id??uid(),eggBatchId:egg?.id??null,
       batch:ERP_AUTO_BATCH_NUMBERS?(old?.batch??''):(egg?.batch??old?.batch??''),breed:egg?.breed||old?.breed||'',
       machineId:m?.id??null,machine:m?.name??old?.machine??'',
       setDate:set,eggsSet:n,transferDate:add(set,18),hatchDate:add(set,21),
       actualTransferDate:moved,actualHatchDate:actual,hatched:countText===''?0:count,
       rate:Math.round(count/n*1000)/10,notes};
     if(h)db.hatches[db.hatches.findIndex(r=>r.id===h.id)]=row;else db.hatches.push(row);
     if(await save()){closeModal();render();}
     else fail('The save was not confirmed. Refresh and check the shared records before retrying.');
   }catch{fail('The setting was not confirmed. Refresh shared records before retrying.');}
   finally{delete form.dataset.busy;button.disabled=false;}
 };
}
const baseSubmit=submitRecord;
submitRecord=async function(ev,module,id){
 if(module!=='eggs')return baseSubmit(ev,module,id);
 ev.preventDefault();
 if(!canWrite('eggs'))return alert('Access denied.');
 const form=ev.target, v=new FormData(form), batch=String(v.get('batch')??'').trim(), n=Number(v.get('quantity')), date=String(v.get('date')??'');
 const old=id?db.eggs.find(r=>r.id===id):null;
 if((!ERP_AUTO_BATCH_NUMBERS&&!batch)||!whole(n)||!dateOK(date))return alert(ERP_AUTO_BATCH_NUMBERS?'Enter the received date and a whole number of eggs.':'Enter a batch ID, received date and a whole number of eggs.');
 if(form.dataset.busy)return;
 form.dataset.busy='1';
 const who=sessionUser?.id;
 try{
   if(!(await refreshFarmRecords(true))||sessionUser?.id!==who||!canWrite('eggs'))return alert('Could not refresh shared records. Nothing was saved.');
   const current=id?db.eggs.find(r=>r.id===id):null;
   if(id&&(!old||!current||!farmSame(current,old)))return alert('This egg batch changed on another device. Reopen it before editing.');
   if(ERP_AUTO_BATCH_NUMBERS&&current&&tag(current.batch)!==tag(batch))return alert('The egg batch number cannot be changed here.');
   if(!ERP_AUTO_BATCH_NUMBERS&&(!old||tag(old.batch)!==tag(batch))&&db.eggs.some(e=>e.id!==id&&tag(e.batch)===tag(batch)))return alert('That egg batch ID already exists.');
   if(current&&n<allSet(current))return alert('Eggs received cannot be below the total eggs already set.');
   if(current&&db.hatches.some(h=>String(h.eggBatchId??'')===String(id)&&dateOK(h.setDate)&&h.setDate<date))return alert('Received date cannot be later than an existing linked setting.');
   return await baseSubmit(ev,module,id);
 }finally{delete form.dataset.busy;}
};
const baseRemove=removeRecord;
removeRecord=async function(module,id){
 if(module!=='eggs'&&module!=='incubators')return baseRemove(module,id);
 if(!canWrite(module))return alert('Access denied.');
 const who=sessionUser?.id;
 if(!(await refreshFarmRecords(true))||sessionUser?.id!==who||!canWrite(module))return alert('Could not refresh shared records. Nothing was deleted.');
 if(module==='eggs'&&db.hatches.some(h=>String(h.eggBatchId??'')===String(id)))return alert('This egg batch has linked hatchery settings and cannot be deleted.');
 if(module==='incubators'&&db.hatches.some(h=>hatchMachine(h)?.id===id))return alert('This incubator is linked to hatchery records and cannot be deleted.');
 return baseRemove(module,id);
};
let attachedMainHandler=null;
function controller(main){
 attachedMainHandler=e=>{
   const t=e.target.closest('[data-hatch-action]');if(!t||!main.contains(t))return;
   const id=Number(t.dataset.hatchId);const a=t.dataset.hatchAction;
   if(a==='export')return exportCSV(page);
   if(a==='clear'){filterId=null;return render();}
   if(a==='view'){filterId=id;return go('hatches');}
   if(a==='source'){
     go('eggs');
     const b=[...main.querySelectorAll('[data-hatch-id]')].find(x=>Number(x.dataset.hatchId)===id);
     b?.closest('tr')?.scrollIntoView?.({block:'nearest'});b?.focus();return;
   }
   if(a==='new')return page==='hatches'?openHatch():newRecord(page);
   if(a==='set')return openHatch(null,id);
   if(a==='edit')return page==='hatches'?openHatch(db.hatches.find(h=>h.id===id)):editRecord(page,id);
   if(a==='delete')return removeRecord(page,id);
 };
 main.addEventListener('click',attachedMainHandler);
}
const previous=render;
render=function(){
 if(!sessionUser)return;
 const main=document.getElementById('main');
 // Do not leave this module's click handler installed on other pages.
 if(attachedMainHandler){main.removeEventListener('click',attachedMainHandler);attachedMainHandler=null;}
 if(page!=='hatches')filterId=null;
 if(page==='eggs'||page==='hatches'){
   if(!canView(page))return;
   nav();(page==='eggs'?eggPage:hatchPage)(main);controller(main);return;
 }
 const result=previous();
 if(page==='incubators'&&canView('incubators')&&canView('hatches')){
   main.querySelector('.head')?.insertAdjacentHTML('afterend',capacityPanel());
 }
 return result;
};
})();
