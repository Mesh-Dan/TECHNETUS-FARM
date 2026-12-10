(function(root){
'use strict';
const key=x=>String(x??'').trim().replace(/\s+/g,' ').toLowerCase();
const phone=x=>String(x??'').replace(/\D/g,'').replace(/^(254|0)([17]\d{8})$/,'$2');
const field=(...f)=>r=>{const k=f.map(v=>key(typeof v==='function'?v(r):r[v]));return k.every(Boolean)?JSON.stringify(k):'';};
const sale=field('customer','date','quantity',r=>Number(r.total??r.amount));
const purchase=field('date','source','breed','quantity','unitCost');
const stock=field(r=>r.hatchDate||r.startDate,'breed','quantity');
const rule=[
 {modules:['customers','investors'], label:'Same contact phone', sig:r=>phone(r.phone)},
 {modules:['customers','investors'], label:'Same name', sig:field('name')},
 {modules:['eggs'], label:'Similar egg purchase', sig:purchase},
 {modules:['hatches'], label:'Similar egg setting', sig:field(r=>r.machineId||r.machine,'breed','setDate','eggsSet')},
 {modules:['brooding','birds'], label:'Similar bird batch', sig:stock},
 {modules:['mortality'], label:'Similar loss entry', sig:field('date','batch','quantity','cause')},
 {modules:['sales','invoices'], label:'Same customer, date, quantity and amount', sig:sale,
   ignore:(a,b)=>a.module==='sales'&&b.module==='invoices'&&key(a.row.invoice)&&key(a.row.invoice)===key(b.row.number)||
                 b.module==='sales'&&a.module==='invoices'&&key(b.row.invoice)&&key(b.row.invoice)===key(a.row.number)},
 {modules:['receipts'], label:'Similar receipt', sig:field('customer','date','amount','method')},
 {modules:['expenses','journals','receipts'], label:'Same payment or posting reference', sig:field('reference'),
   ignore:(a,b)=>[a,b].some(x=>x.module==='receipts'&&!key(x.row.invoice))&&a.module!==b.module},
 {modules:['expenses'], label:'Similar expense', sig:field('date','category','description','amount')},
 {modules:['payables'], label:'Similar supplier bill', sig:field('supplier','date','amount','description')}
];
const name=m=>({customers:'Customers',investors:'Investors',eggs:'Egg batches',hatches:'Hatchery',brooding:'Brooding',birds:'Bird stock',mortality:'Mortality',sales:'Sales',invoices:'Invoices',receipts:'Receipts',expenses:'Expenses',journals:'Journal entries',payables:'Supplier bills'}[m]||m);
function describe({module,row}){
 const ref=row.batch||row.intakeReference||row.number||row.saleReference||row.reference||row.billId||row.investorId;
 const date=row.date||row.setDate||row.startDate||row.hatchDate;
 const label=row.customer||row.name||row.source||row.supplier||row.breed||'';
 return name(module)+' · '+[ref||('Record #'+row.id),label,date].filter(Boolean).join(' · ');
}
function entries(data,modules){return modules.flatMap(module=>(data[module]||[]).map(row=>({module,row})))}
function related(rule,a,b){
 if(a.module===b.module&&String(a.row.id)===String(b.row.id))return false;
 if(rule.modules.includes('customers')&&a.module!==b.module)return false; // being both a customer and an investor is fine
 if(rule.label==='Similar bird batch'&&a.row.chainHatchId&&String(a.row.chainHatchId)===String(b.row.chainHatchId))return false; // split or linked movements
 return !rule.ignore?.(a,b);
}
function matches(data,module,row,previous){
 const subject={module,row}, result=[];
 for(const rule of rulesFor(module)){
   const sig=rule.sig(row);
   if(!sig||(previous&&sig===rule.sig(previous)&&
     !(module==='sales'&&key(previous.invoice)!==key(row.invoice))))continue;
   for(const b of entries(data,rule.modules)){
     if(rule.sig(b.row)===sig&&related(rule,subject,b)) result.push({label:rule.label,...b});
   }
 }
 return [...new Map(result.map(x=>[x.module+':'+x.row.id,x])).values()];
}
function rulesFor(module){return rule.filter(r=>r.modules.includes(module));}
function groups(data){
 const out=[];
 for(const r of rule){
  const buckets=new Map();
  for(const e of entries(data,r.modules)){const k=r.sig(e.row);if(!k)continue;if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(e);}
  for(const set of buckets.values()){
    if(set.length<2)continue;
    const candidates=set.filter((a,i)=>set.some((b,j)=>i!==j&&related(r,a,b)));
    if(candidates.length>1)out.push({label:r.label,entries:candidates});
  }
 }
 return out;
}
const bookingSig=field('customer','date','quantity','price');
const bookingMatch=(bookings,row,id)=>{const k=bookingSig(row);return k?bookings.find(b=>b.stage==='open'&&String(b.id)!==String(id)&&bookingSig(b)===k):undefined;};
function confirmSave(data,module,row,previous,ask){
 const warnings=matches(data,module,row,previous);
 let prompt='';
 if(warnings.length){
   prompt='Possible duplicate. Check the existing record before continuing:\n\n'+warnings.slice(0,4).map(x=>describe(x)+' ('+x.label+')').join('\n');
   if(module==='sales'&&!row.invoice&&warnings.some(x=>x.module==='invoices'))prompt+='\n\nIf this sale is for an existing invoice, cancel and choose its invoice number.';
   if(module==='invoices'&&warnings.some(x=>x.module==='sales'))prompt+='\n\nIf this sale was already recorded, cancel and open that sale before issuing another invoice.';
 }
 if(!previous&&['brooding','birds'].includes(module)&&!row.chainMovementId)
   prompt+=(prompt?'\n\n':'')+'If these chicks already came through Hatchery or Brooding, cancel and use Move chicks on their original batch. Only continue for birds that are not already recorded.';
 return !prompt||ask(prompt+'\n\nContinue only if this is a separate entry.');
}
root.TechnestusDuplicates={key,phone,matches,groups,bookingMatch,sale,confirmSave,describe};
if(typeof document==='undefined')return;
const baseReports=reports;
reports=function(main){
 baseReports(main);
 main.querySelector('.head')?.insertAdjacentHTML('afterend','<div class="panel"><h3>Duplicate review</h3><p>Compare shared records. Matches are suggestions; nothing is merged or removed.</p><button type="button" class="secondary" id="tn-duplicate-review">Check for duplicates</button></div>');
 main.querySelector('#tn-duplicate-review')?.addEventListener('click',()=>{
   const visible=Object.fromEntries([...new Set(rule.flatMap(r=>r.modules))].filter(canView).map(k=>[k,db[k]||[]]));
   const findings=groups(visible);
   const unlinked=canView('hatches')?(db.hatches||[]).filter(r=>!r.eggBatchId):[];
   const show=(xs)=>xs.slice(0,100).map(item=>'<div class="note"><b>'+esc(item.label)+'</b><ul>'+item.entries.map(x=>'<li>'+esc(describe(x))+'</li>').join('')+'</ul></div>').join('');
   openModal('Duplicate review','<p>These are possible matches in your available sections. Check the original transaction before correcting anything. Shared phone numbers and separate orders can be legitimate.</p>'+
     (findings.length?show(findings):'<p>No similar entries found in the sections you can view.</p>')+
     (findings.length>100?'<p>Showing the first 100 match groups.</p>':'')+
     (unlinked.length?show([{label:'Hatchery settings without a source egg batch (not confirmed duplicates)',entries:unlinked.map(row=>({module:'hatches',row}))}]):'')+
     '<button type="button" class="secondary" onclick="closeModal()">Close</button>');
 });
};
})(typeof window==='undefined'?globalThis:window);
