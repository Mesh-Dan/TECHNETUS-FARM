(function(root){
'use strict';
const text=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const whole=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
const cents=s=>{s=String(s??'').trim();if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(s))return NaN;let [a,b='']=s.split('.');return Number(a)*100+Number((b+'00').slice(0,2));};
const money=n=>'KSh '+(Number(n)/100).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const valid=d=>typeof d==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const plus=(d,n)=>valid(d)?new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10):'—';
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(t=>[t.type,t.value]));return [p.year,p.month,p.day].join('-');};
const amountFields={egg_unit:'Egg price per egg',service_unit:'Service fee per egg or chick',transport:'Agreed transport charge',upfront_service:'Service amount due before start'};
const headings={hatch:'Hatching service',brood:'Brooding service'};
function terms(d){
 const q=Number(d.quantity),e=Number(d.egg_unit),u=Number(d.service_unit),t=Number(d.transport),a=Number(d.upfront_service);
 return {egg:q*e,service:q*u,transport:t,total:q*(e+u)+t,upfront:q*e+(d.payment_plan==='upfront'?q*u:a)+(d.transport_upfront?t:0)};
}
function printBody(r){
 const d=r.details,z=terms(d),h=d.kind==='hatch';
 const a=(label,value)=>'<tr><th>'+text(label)+'</th><td>'+text(value)+'</td></tr>';
 return '<article class="doc tsvc-doc"><h2>'+text(headings[d.kind])+' agreement</h2><table>'+
 a('Contract ID',r.id)+a('Customer',d.customer)+a('Contact',d.contact)+a('Customer batch',r.batch_code)+
 a(h?'Egg source':'Chick source',d.source==='farm'?'Technestus purchases the eggs for the customer':d.source==='linked'?'Customer hatch: '+d.source_contract:'Customer supplies their own '+(h?'eggs':'chicks'))+
 a('Breed / source notes',d.breed+(d.source_notes?' · '+d.source_notes:''))+
 a(h?'Number of eggs':'Number of chicks',d.quantity)+
 a(h?'Planned setting date':'Planned brooding date',d.start_on)+
 (h?a('Planned transfer (Day 18)',plus(d.start_on,18))+a('Expected hatch (Day 21)',plus(d.start_on,21)):
 a('Brooding period / planned collection',d.days+' days / '+plus(d.start_on,Number(d.days))))+
 (h?a('Egg price × eggs',money(d.egg_unit)+' × '+d.quantity+' = '+money(z.egg)):'')+
 a((h?'Hatching per egg':'Brooding per chick')+' × quantity',money(d.service_unit)+' × '+d.quantity+' = '+money(z.service))+
 a('Transport agreed',money(z.transport)+(d.transport_upfront?' · due before start':' · as agreed'))+a('Total contract charge',money(z.total))+
 a('Pay before work starts',money(z.upfront))+a('Payment terms',d.payment_plan==='upfront'?'Service fee paid in full before work starts. '+d.payment_terms:d.payment_terms)+
 a('Collection and other agreed terms',d.other_terms)+'</table>'+
 '<ol><li>Both parties sign before work starts. Changes to price, scope or payment dates must be agreed in writing.</li>'+
 (h?'<li>All eggs bought for the customer must be paid for in full before work starts. The hatching fee is charged on all eggs set, not just those that hatch. Customer-supplied eggs do not incur an egg-purchase charge from Technestus.</li>'+
 '<li>Not every egg will hatch. The result depends on egg source, quality and handling. Above 70% is an indicative good result, not a minimum or a guarantee. The actual date and count will be recorded.</li>':
 '<li>The linked brooding batch is reserved for the named customer, not farm sale stock. The actual number of birds handed back will be recorded; this agreement does not promise a survival rate.</li>')+
 '<li>Transport applies only at the agreed charge shown above.</li></ol>'+
 '<div class="tsvc-sign"><p><strong>Customer</strong><br>Name __________________<br>Signature ______________<br>Date ___________________</p>'+
 '<p><strong>For Technestus Investment Farm</strong><br>Name __________________<br>Signature ______________<br>Date ___________________</p></div></article>';
}
const stages={draft:'Awaiting signatures',signed:'Signed · awaiting start',active:'In progress',completed:'Completed',cancelled:'Cancelled'};
function model(r){
 const h=r.kind==='hatch',k=n=>Math.round(Number(n||0)*100);
 return {id:r.id,batch_code:r.batch,raw:r,details:{kind:r.kind,customer:r.customer,contact:r.contact,
 source:r.source==='farm_purchase'?'farm':r.source==='linked_hatch'?'linked':'customer',source_notes:r.sourceRef||'',source_contract:r.linkedHatch||'',
 breed:r.breed||'',quantity:r.quantity,start_on:r.startDate,days:(Date.parse(r.endDate)-Date.parse(r.startDate))/86400000||0,
 egg_unit:k(r.eggPrice),service_unit:k(r.servicePrice),transport:k(r.transport),upfront_service:k(r.upfront)-k(r.eggTotal),transport_upfront:false,
 payment_plan:'agreed',payment_terms:r.terms,other_terms:r.notes}};
}
const commonDate=(v=today())=>'<label>Date<input type="date" name="date" required value="'+text(v)+'"></label>';
const field=(label,name,attr='required',v='')=>'<label>'+text(label)+'<input name="'+name+'" '+attr+' value="'+text(v)+'"></label>';
const numeric=(label,name,v='')=>field(label,name,'type="number" min="0" step=".01" inputmode="decimal" required',v);
const area=(label,name)=>'<label class="tsvc-wide">'+text(label)+'<textarea name="'+name+'" maxlength="'+(name==='terms'?700:1500)+'"></textarea></label>';
const option=(v,l)=>'<option value="'+text(v)+'">'+text(l)+'</option>';
const button=(label,action,id='')=>'<button type="button" class="secondary" data-tsvc="'+action+'" data-id="'+text(id)+'">'+text(label)+'</button>';
const css=`
.tsvc-box{margin:1rem 0}.tsvc-toolbar{display:flex;flex-wrap:wrap;gap:.55rem;align-items:center;margin:.6rem 0}
.tsvc-fields,.tsvc-sign{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:.7rem}
.tsvc-fields label{display:grid;gap:.22rem;font-weight:600}.tsvc-fields :is(input,select,textarea){width:100%;font:inherit;min-width:0;padding:.45rem;box-sizing:border-box}.tsvc-wide{grid-column:1/-1}.tsvc-msg{color:#812b27}
.tsvc-scroll{overflow:auto}.tsvc-scroll table{min-width:680px}.tsvc-doc table{width:100%;border-collapse:collapse}.tsvc-doc :is(th,td){text-align:left;padding:.3em;border-bottom:1px solid #ccd6c9;overflow-wrap:anywhere}.tsvc-doc th{width:41%}.tsvc-doc li{margin:.3em 0}.tsvc-sign{break-inside:avoid}
#tsvc-print{display:none}@media print{body.tsvc-printing>*:not(#tsvc-print){display:none!important}body.tsvc-printing #tsvc-print{display:block;color:#162314;background:white}#tsvc-print th,#tsvc-print td{font-size:11px}#tsvc-print article{font-size:12px}.tsvc-sign{grid-template-columns:1fr 1fr}}
`;
function mount(host,api,landing='list'){
 let rows=[],batches=[],batchReady=false,mode=landing,pending=false,problem='',token=0;
 const validView=()=>host.isConnected&&api.view();
 const find=id=>rows.find(r=>r.id===id);
 function frame(inner){
  host.innerHTML='<div class="head"><div><h2>Customer Service Contracts</h2><p class="muted">Hatching and brooding for named customers. Dedicated customer batches do not enter the farm’s sale stock.</p></div></div>'+
  '<section class="panel tsvc-box"><p class="tsvc-msg" role="alert">'+text(problem)+'</p>'+inner+'</section>';
 }
 const parent=r=>batches.find(b=>b.contractId===r.id);
 const same=(a,b)=>String(a??'').trim().toLowerCase()===String(b??'').trim().toLowerCase();
 const matches=(b,r)=>b.kind===r.kind&&Number(b.quantity)===Number(r.quantity)&&same(b.customer,r.customer)&&same(b.contact,r.contact);
 const allowed=r=>r&&['draft','signed','active'].includes(r.stage);
 const eligibleRemove=r=>batchReady&&['draft','cancelled'].includes(r.stage)&&!r.signedDate&&!r.actualStart&&!Number(r.paid)&&!r.payments?.length&&!r.linkedHatch&&!parent(r);
 const removeLabel=r=>r.stage==='cancelled'?'Delete contract':'Delete draft contract';
 async function readBatches(){
   if(!api.readBatches)return null;
   try{const found=await api.readBatches();return Array.isArray(found)?found:null;}catch{return null;}
 }
 async function refresh(){
  const key=++token;
  pending=true;frame('<p role="status">Loading agreements…</p>');
  try{const [data,batchData]=await Promise.all([api.read(),readBatches()]);if(key!==token||!validView())return;
    if(!Array.isArray(data))throw Error('Could not read the service register.');
    rows=data;batchReady=!!batchData;batches=batchData||[];problem='';
  }catch(e){if(key===token)problem=e.message||'Could not load agreements.';}
  finally{if(key===token&&validView()){pending=false;if(mode==='detail')mode='list';draw();}}
 }
 function draw(){
  if(!validView())return;
  const tab=api.readBatches?'<div class="tsvc-toolbar">'+button('Contracts','tab','list')+button('Hatchery customer batches','tab','hatch')+
     button('Brooding customer batches','tab','brood')+'</div>':'';
  if(mode==='hatch'||mode==='brood'){
    const kind=mode, filtered=batches.filter(b=>b.kind===kind);
    frame(tab+'<h3>'+text(headings[kind])+' customer batches</h3><p>Register a customer batch already placed or received, then link it to that customer’s contract. This register is separate from farm stock and does not post transfers or hatch results.</p>'+
      (!batchReady?'<p role="status">Customer batches could not be read. Refresh before linking.</p>'+button('Refresh','refresh'):
       (api.write()?button('Register customer batch','register',kind):'')+' '+button('Refresh','refresh')+
       '<div class="tsvc-scroll"><table><thead><tr>'+['Customer batch','Existing batch reference','Customer','Quantity','Placed / received','Linked contract','Actions'].map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+
       (filtered.map(b=>{const r=find(b.contractId);return '<tr>'+[b.id,b.reference,b.customer,b.quantity,b.date,b.contractId||'Not linked'].map(x=>'<td>'+text(x)+'</td>').join('')+
       '<td>'+(r?button('Open contract','open',r.id):!b.contractId&&api.write()?button('Link to contract','linkBatch',b.id):'')+'</td></tr>';}).join('')||'<tr><td colspan="7">No customer batches registered.</td></tr>')+'</tbody></table></div>'));return;
  }
  if(mode==='list'){
   frame(tab+'<div class="tsvc-toolbar">'+(api.write()?button('New hatching agreement','new','hatch')+' '+button('New brooding agreement','new','brood'):'')+' '+button('Refresh','refresh')+'</div>'+
     '<div class="tsvc-scroll"><table><thead><tr>'+['Contract','Service','Dedicated batch','Reserved for','Quantity','Status','Total','Recorded balance','Action'].map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+
     (rows.map(r=>'<tr>'+[
       r.id,headings[r.kind],parent(r)?.reference||r.batch,r.customer,r.quantity,stages[r.stage],money(r.total*100),money(r.balance*100)].map(s=>'<td>'+text(s)+'</td>').join('')+'<td>'+button('Open agreement','open',r.id)+'</td></tr>').join('')||'<tr><td colspan="9">No service agreements recorded.</td></tr>')+
     '</tbody></table></div>');
  }
 }
 function showForm(kind){
  const h=kind==='hatch';
  frame(button('Back','back')+'<h3>'+headings[kind]+' agreement</h3><form id="tsvc-form" class="tsvc-fields">'+
   field('Customer name','customer','required maxlength="120"')+field('Customer contact','contact','required maxlength="120"')+field('Breed','breed','maxlength="120"')+
   '<label>'+ (h?'Who supplies the eggs?':'Where do the chicks come from?')+'<select name="source">'+
   (h?option('farm_purchase','Technestus buys eggs for the customer')+option('customer_eggs','Customer brings eggs'):option('customer_chicks','Customer brings chicks')+option('linked_hatch','From the customer’s completed hatch'))+
   '</select></label>'+ field(h?'Supplier or egg source reference':'Source reference','sourceRef','maxlength="240"')+
   (!h?'<label data-service-linked hidden>Completed hatching contract<select name="linkedHatch">'+option('','Select a contract')+
     rows.filter(r=>r.kind==='hatch'&&r.stage==='completed'&&r.availableForBrood>0).map(r=>option(r.id,r.id+' · '+r.customer+' · '+r.availableForBrood+' available for brooding')).join('')+'</select></label>':'')+
   field(h?'Eggs to set':'Chicks to reserve','quantity','type="number" required min="1" max="100000" step="1"')+
   '<label>Planned '+(h?'setting':'start')+' date<input name="startDate" type="date" required value="'+today()+'"></label>'+
   (!h?'<label>Agreed collection date<input type="date" name="endDate" required></label>':'')+
   (h?numeric('Purchase price per egg (KSh)','eggPrice','0'):'')+numeric(h?'Hatching fee per egg (KSh)':'Brooding fee per chick (KSh)','servicePrice')+
   numeric('Agreed transport charge (KSh)','transport','0')+
   '<label>Payment arrangement<select name="plan">'+option('upfront','Pay full contract before work starts')+option('agreed','Use agreed payment schedule')+'</select></label>'+
   '<div data-service-upfront hidden>'+numeric('Total due before work starts (KSh)','upfront','0')+'</div>'+
   area('Payment timing / instalments','terms')+area('Collection details and other terms','notes')+
   '<p class="note tsvc-wide" id="tsvc-estimate" aria-live="polite"></p>'+
   '<div class="tsvc-wide"><button type="submit">Create agreement draft</button></div></form>');
  const f=host.querySelector('form');
  let lastRequestKey='',requestId;
  function recalc(){
   const x=f.elements,source=x.source.value,p=x.plan.value;
   if(x.eggPrice){x.eggPrice.disabled=source!=='farm_purchase';if(x.eggPrice.disabled)x.eggPrice.value='0';}
   const linked=host.querySelector('[data-service-linked]');if(linked){linked.hidden=source!=='linked_hatch';x.linkedHatch.required=!linked.hidden;x.linkedHatch.disabled=linked.hidden;}
   host.querySelector('[data-service-upfront]').hidden=p==='upfront';x.upfront.disabled=p==='upfront';x.terms.required=p==='agreed';
   const q=Number(x.quantity.value),e=cents(x.eggPrice?.value??0),u=cents(x.servicePrice.value),t=cents(x.transport.value);
   const all=q*(e+u)+t,min=q*e;
   let schedule=h&&valid(x.startDate.value)?' Planned transfer: '+plus(x.startDate.value,18)+' · Expected hatch: '+plus(x.startDate.value,21)+'.':'';
   host.querySelector('#tsvc-estimate').textContent=(q>0&&[e,u,t].every(Number.isFinite)?'Egg purchase: '+money(min)+' · Service: '+money(q*u)+' · Transport: '+money(t)+' · Total: '+money(all)+'. '+(p==='upfront'?'Due before start: '+money(all)+'.':'Upfront must cover at least '+money(min)+' for purchased eggs.'):'Enter quantity and charges to calculate the total.')+schedule;
  }
  f.oninput=recalc;recalc();
  f.onsubmit=e=>{
   e.preventDefault();if(pending)return;
   const fdata=Object.fromEntries(new FormData(f)),q=Number(fdata.quantity);
   const egg=cents(fdata.eggPrice??0),svc=cents(fdata.servicePrice),tr=cents(fdata.transport),all=q*(egg+svc)+tr;
   const upfront=fdata.plan==='upfront'?all:cents(fdata.upfront);
   if(!whole(q)||q<1||![egg,svc,tr,upfront].every(Number.isFinite)||upfront<q*egg||upfront>all||all<1||((fdata.source==='farm_purchase')&&egg<=0)||
      !valid(fdata.startDate)||(!h&&(!valid(fdata.endDate)||fdata.endDate<fdata.startDate)))return feedback('Check the quantity, pricing, upfront amount and planned dates.');
   const data={...fdata,kind,quantity:q,eggPrice:egg/100,servicePrice:svc/100,transport:tr/100,upfront:upfront/100,
      terms:fdata.plan==='upfront'?('Full contract due before work starts. '+fdata.terms).trim():fdata.terms};
   const key=JSON.stringify(data);
   if(key!==lastRequestKey){lastRequestKey=key;requestId=root.crypto?.randomUUID?.();}
   return mutate('create',null,{...data,requestId});
  };
 }
 function batchForm(kind){
   frame(button('Back to batches','tab',kind)+'<h3>Register '+(kind==='hatch'?'a Hatchery':'a Brooding')+' customer batch</h3><form class="tsvc-fields">'+
      field('Existing batch reference','reference','required maxlength="250"')+field('Customer name','customer','required maxlength="150"')+
      field('Customer contact (match the contract)','contact','required maxlength="150"')+
      field(kind==='hatch'?'Eggs placed':'Chicks received','quantity','type="number" required min="1" max="100000" step="1"')+
      commonDate()+'<div class="tsvc-wide"><button type="submit">Register batch</button></div></form>');
   host.querySelector('form').onsubmit=e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.currentTarget));return batchMutation('register',{...d,kind,quantity:Number(d.quantity)},{tab:kind});};
 }
 function linkForm(b,r){
   const fromBatch=!!b;
   const choices=fromBatch?rows.filter(x=>allowed(x)&&!parent(x)&&matches(b,x)):batches.filter(x=>!x.contractId&&matches(x,r));
   const home=fromBatch?{tab:b.kind}:{contract:r.id};
   const label=fromBatch?'Matching contract':'Matching customer batch';
   frame((fromBatch?button('Back to batches','tab',b.kind):button('Back to contract','open',r.id))+'<h3>'+label+'</h3>'+
     '<p>Only unlinked records with the same service type, customer name, contact and quantity can be paired.</p>'+
     (choices.length?'<form class="tsvc-fields"><label>'+label+'<select name="link" required>'+option('','Select one')+
       choices.map(x=>option(x.id,x.id+' · '+(fromBatch?x.customer:x.reference)+' · '+x.quantity)).join('')+'</select></label><div class="tsvc-wide"><button type="submit">Save batch link</button></div></form>':
       '<p role="status">No matching record. Check the customer details and quantity, or register the batch first.</p>'+(!fromBatch?button('Open customer batches','tab',r.kind):'') ));
   const f=host.querySelector('form');if(f)f.onsubmit=e=>{e.preventDefault();const k=new FormData(f).get('link'),item=b||batches.find(x=>x.id===k);
     if(item)return batchMutation('link',{id:item.id,version:item.version,contractId:r?.id||k},home);};
 }
 async function batchMutation(action,data,home){
   if(pending||!api.write()||!validView())return;
   const key=++token,b=host.querySelector('button[type="submit"]');pending=true;if(b)b.disabled=true;
   try{
     const saved=await api.batchChange(action,data);if(!saved?.id)throw Error('The update could not be confirmed. Refresh before retrying.');
     if(key!==token||!validView())return;
     if(action==='remove_contract')rows=rows.filter(r=>r.id!==saved.id);
     else{batches=batches.filter(x=>x.id!==saved.id);batches.unshift(saved);}
     const [fresh,freshRows]=await Promise.all([readBatches(),api.read().catch(()=>null)]);
     if(fresh){batchReady=true;batches=fresh;}
     if(Array.isArray(freshRows))rows=freshRows;
     if(key!==token||!validView())return;
     if(home.contract)summary(find(home.contract));else{mode=home.tab;draw();}
   }catch(e){if(key===token&&validView())feedback(e.message||'Could not confirm the update.');}
   finally{if(key===token){pending=false;if(b)b.disabled=false;}}
 }
 function confirmBatchAction(action,r){
   const b=parent(r),removing=action==='remove_contract';
   frame(button('Back to contract','open',r.id)+'<h3>'+(removing?removeLabel(r):'Unlink customer batch')+'</h3><p>'+
     (removing?'This unsigned, unpaid, unlinked '+(r.stage==='cancelled'?'cancelled contract':'draft')+' will be removed from the register. Its audit history is retained.':'The batch stays in the customer-batch register. Only its link to this draft will be removed.')+'</p>'+
     '<form class="tsvc-fields"><label class="tsvc-wide"><span><input type="checkbox" required> I confirm this change.</span></label><div class="tsvc-wide"><button type="submit">'+(removing?removeLabel(r):'Unlink batch')+'</button></div></form>');
   host.querySelector('form').onsubmit=e=>{e.preventDefault();return removing?batchMutation(action,{id:r.id,version:r.version},{tab:'list'}):batchMutation(action,{id:b.id,version:b.version},{contract:r.id});};
 }
 function summary(r){
  if(!r)return draw();mode='detail';
  const signed=r.stage==='signed',active=r.stage==='active',draft=r.stage==='draft';
  const t=r.actualStart||r.startDate, h=r.kind==='hatch', b=parent(r);
  frame(button('Back','back')+'<h3>'+text(r.id)+' · '+text(headings[r.kind])+'</h3>'+
   '<p><strong>'+text(r.batch)+'</strong> · Reserved for <strong>'+text(r.customer)+'</strong> · '+text(stages[r.stage])+'</p>'+
   (batchReady?'<p>Linked customer '+(h?'egg':'brooding')+' batch: '+(b?'<strong>'+text(b.reference)+'</strong> · '+text(b.id):'Not linked')+'</p>':'')+
   '<p>Quantity '+text(r.quantity)+' · Total '+money(r.total*100)+' · Upfront '+money(r.upfront*100)+' · Received '+money(r.paid*100)+' · Balance '+money(r.balance*100)+'</p>'+
   (h?'<p>Planned transfer '+text(plus(t,18))+' · Expected hatch '+text(plus(t,21))+(r.actualTransfer?' · Transferred '+text(r.actualTransfer):'')+'</p>':'<p>Agreed collection '+text(r.endDate||'Not set')+'</p>')+
   (r.actualEnd?'<p>Actual '+(h?'hatch':'handover')+' '+text(r.actualEnd)+' · '+text(r.result)+' '+(h?'hatched ('+(100*r.result/r.quantity).toFixed(1)+'%); '+r.saleable+' verified saleable':'returned')+'</p>':'')+
   (r.payments?.length?'<ul>'+r.payments.map(p=>'<li>'+text(p.date)+' · '+money(p.amount*100)+' · '+text(p.reference)+'</li>').join('')+'</ul>':'')+
   '<p class="muted">Payments here track amounts received for the contract. They don’t create accounting or cash ledger entries.</p><div class="tsvc-toolbar">'+button('Print agreement','print',r.id)+
   (api.write()?(eligibleRemove(r)?button(removeLabel(r),'remove_contract',r.id):'')+(batchReady&&allowed(r)&&!b?button('Link existing customer batch','linkContract',r.id):'')+
   (batchReady&&b&&draft&&!Number(r.paid)?button('Unlink batch','unlink',r.id):'')+
   (draft?button('Confirm both parties signed','sign',r.id)+(!r.paid&&!b?button('Cancel draft','cancel',r.id):''):'')+
   (r.stage!=='cancelled'&&r.balance>0?button('Record payment','payment',r.id):'')+
   (signed?button('Confirm work started','start',r.id):'')+
   (active?(h&&!r.actualTransfer?button('Record actual transfer','transfer',r.id):'')+button(h?'Record hatch result':'Record collection','finish',r.id):''):'')+'</div>');
 }
 const feedback=msg=>{const p=host.querySelector('.tsvc-msg');if(p)p.textContent=msg;};
 function step(action,r){
  const names={sign:'Confirm signatures',payment:'Record a payment received',start:'Record actual start date',finish:r.kind==='hatch'?'Confirm actual hatch':'Confirm birds handed back',cancel:'Cancel this unsigned draft',transfer:'Record actual egg transfer'};
  const h=r.kind==='hatch';
  frame(button('Open agreement','open',r.id)+'<h3>'+names[action]+'</h3><form id="tsvc-step" class="tsvc-fields">'+
   (action==='cancel'?'<label class="tsvc-wide"><span><input type="checkbox" required> Confirm that this unsigned draft should be cancelled.</span></label>':commonDate())+
   (action==='sign'?'<label class="tsvc-wide"><span><input type="checkbox" required> I have the agreement signed by the customer and Technestus.</span></label>':'')+
   (action==='payment'?numeric('Amount received (KSh)','amount')+field('Payment reference','reference','required maxlength="120"'):'')+
   (action==='start'?'<p class="note tsvc-wide">Any amount due upfront must be recorded before work can start.</p>':'')+
   (action==='finish'?field(h?'Chicks hatched (enter 0 if none)':'Chicks returned (enter 0 if none)','count','type="number" min="0" max="'+Number(r.quantity)+'" step="1" required'):'')+
   (action==='finish'&&h?field('Verified saleable chicks (optional)','saleable','type="number" min="0" max="'+Number(r.quantity)+'" step="1"')+'<p class="note tsvc-wide">Only verified saleable chicks can be assigned to a separate brooding agreement. Leave blank if not verified.</p>':'')+
   '<div class="tsvc-wide"><button type="submit">'+names[action]+'</button></div></form>');
  const f=host.querySelector('form');f.onsubmit=e=>{e.preventDefault();if(pending)return;const obj=Object.fromEntries(new FormData(f));
   if(action==='finish'){obj.count=Number(obj.count);if(obj.saleable==='')delete obj.saleable;else if(obj.saleable!=null)obj.saleable=Number(obj.saleable);}if(action==='payment')obj.amount=cents(obj.amount)/100;
   return mutate(action,r,obj);
  };
 }
 async function mutate(action,r,data){
  if(pending||!api.write()||!validView())return;
  const key=++token,b=host.querySelector('button[type="submit"]');pending=true;if(b)b.disabled=true;
  try{const saved=await api.change(action,r,data);if(key!==token||!validView())return;
   if(!saved?.id)throw Error('Could not confirm the update. Refresh before trying again.');
   rows=rows.filter(x=>x.id!==saved.id);rows.unshift(saved);problem='';
   try{const fresh=await api.read();if(Array.isArray(fresh))rows=fresh;}catch{}
   if(key===token&&validView())summary(find(saved.id)||saved);
  }catch(e){if(key===token&&validView())feedback(e.message||'The change was not confirmed.');}
  finally{if(key===token){pending=false;if(b)b.disabled=false;}}
 }
 const events=e=>{
   const b=e.target.closest('[data-tsvc]');if(!b||!host.contains(b)||pending||!validView())return;
   const a=b.dataset.tsvc,id=b.dataset.id,r=find(id);
   if(a==='back'){mode='list';return draw();}
   if(a==='refresh')return refresh();
   if(a==='tab'){mode=id;return draw();}
   if(a==='register'&&api.write()&&batchReady)return batchForm(id);
   if(a==='linkBatch'&&api.write()&&batchReady){const b=batches.find(x=>x.id===id&&!x.contractId);if(b)return linkForm(b,null);}
   if(a==='linkContract'&&api.write()&&batchReady&&allowed(r)&&!parent(r))return linkForm(null,r);
   if(a==='remove_contract'&&api.write()&&r&&eligibleRemove(r))return confirmBatchAction(a,r);
   if(a==='unlink'&&api.write()&&r?.stage==='draft'&&!Number(r.paid)&&parent(r))return confirmBatchAction(a,r);
   if(a==='new'&&api.write())return showForm(id);
   if(a==='open')return summary(r);
   if(a==='print'&&r)return api.print(printBody(model(r)));
   if(r&&api.write()&&['sign','payment','start','finish','cancel','transfer'].includes(a))return step(a,r);
 };
 host.addEventListener('click',events);refresh();
 return ()=>{token++;host.removeEventListener('click',events);};
}
function print(markup){
 let page=document.getElementById('tsvc-print');
 if(!page){page=document.createElement('section');page.id='tsvc-print';document.body.append(page);}
 page.innerHTML=(root.TechnestusLetterhead?.markup()||'<h1>Technestus Investment Farm</h1>')+markup;
 document.body.classList.add('tsvc-printing');
 const cleanup=()=>{document.body.classList.remove('tsvc-printing');page.replaceChildren();};
 window.addEventListener('afterprint',cleanup,{once:true});
 const logo=page.querySelector('img');
 if(logo&&!logo.complete){let done=false;const finish=()=>{if(!done){done=true;window.print();}};
  logo.addEventListener('load',finish,{once:true});logo.addEventListener('error',finish,{once:true});setTimeout(finish,1000);
 }else window.print();
}
const A={mount,print,printBody,model,terms,cents,today};
if(typeof module!=='undefined')module.exports=A;else{
  const el=document.createElement('style');el.textContent=css;document.head.append(el);root.TechnestusServiceContracts=Object.freeze(A);
}
})(typeof window==='undefined'?null:window);
