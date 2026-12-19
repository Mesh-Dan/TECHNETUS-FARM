(function(root,M){
'use strict';
if(!M)return;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=x=>new Intl.NumberFormat('en-KE',{maximumFractionDigits:2}).format(x);
const money=x=>x==null?'Not recorded':'KSh '+Number(x).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
const types={commercial:'Commercial layers',kienyeji:'Improved Kienyeji',other:'Other laying birds'};
const phases={chicks:'Chicks',rearing:'Rearing',pullets:'Pullets / pre-lay',laying:'Laying',closed:'No live birds'};
const max=1000000;
const field=(label,name,{type='text',value='',required=false,len=120,maximum=max,step='1',minimum=0,placeholder=''}={})=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'"'+(type==='text'?' maxlength="'+len+'"':type==='number'?' min="'+minimum+'" max="'+maximum+'" step="'+step+'" inputmode="'+(step==='1'?'numeric':'decimal')+'"':'')+(required?' required':'')+(placeholder?' placeholder="'+esc(placeholder)+'"':'')+'></label>';
const pick=(title,name,options)=>'<label>'+esc(title)+'<select name="'+name+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'">'+esc(l)+'</option>').join('')+'</select></label>';
const note=(label)=>'<label class="lr-wide">'+esc(label)+'<textarea name="notes" rows="2" maxlength="500"></textarea></label>';
const card=(label,value)=>'<div class="card"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';
const cells=xs=>xs.map(x=>'<td>'+esc(x)+'</td>').join('');
const grid=(heads,rows)=>'<div class="scroll"><table><thead><tr>'+heads.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
const unit={type:'number',step:'0.01',maximum:99999999};
function mount(host,api){
 let alive=true,busy=false,serial=0,data=null,f=null,entries=null,status='',newKey=null,saleKey=null,paymentKey=null,linked=null,dirty=false,outboxBusy=false;
 const ok=()=>alive&&host.isConnected&&api.allowed();
 const capture=api.capture||api.write;
 function error(x){
  const m=String(x?.message||'');
  if(m.includes('technestus_layer_source_once')||m.includes('technestus_layer_purchase_once'))return 'That batch or supplier receipt is already registered as a layer flock.';
  return (root.TechnestusLayersOutbox?.classify(x)==='review'||['Use a new date','Choose a hatch','Choose a received','Check intake date','Check the log date','Layer intake exceeds','Bird removals','Eggs sold','Farm edit required','Hatchery view required','Sales view required'].some(k=>m.startsWith(k)))?m:'Could not confirm the save. Check your entries and connection, then retry this same form.';
 }
 const options=(source)=>[['','Choose recorded batch'],...(source||[]).map(q=>[q.id,[q.ref,q.breed,q.quantity+' original',q.born,q.supplier].filter(Boolean).join(' · ')])];
 function createForm(){return '<details class="panel" data-layer-new><summary>Register a layer flock</summary><p>Use one record per source batch. This links its origin for traceability; it does not move birds out of sale stock. Reconcile dedicated layer birds with the existing stock records before using both counts.</p>'+
  '<form data-layer-intake><div class="lr-fields">'+field('Flock name','label',{required:true,len:100})+
  pick('Bird type','bird_type',Object.entries(types))+field('Breed / strain','breed',{len:100,placeholder:'e.g. ISA Brown'})+
  pick('Origin','source_kind',[['supplier','Purchased or outsourced'],['farm','Hatched on this farm']])+
  '<div data-layer-farm hidden>'+pick('Confirmed hatch batch','hatch_id',options(data.hatches))+'</div>'+
  '<div data-layer-supplier>'+pick('Existing supplier batch (optional)','outside_id',[['','Record a supplier purchase below'],...options(data.outside).slice(1)])+'</div>'+
  '<div data-layer-manual class="lr-fields lr-wide">'+field('Supplier or receipt batch reference','source_ref')+field('Supplier name','supplier')+field('Purchase / received date','purchase_on',{type:'date'})+'</div>'+
  '<div data-layer-contact>'+field('Supplier phone or location (optional)','supplier_contact',{len:160})+'</div>'+
  field('Hatch date, if known','born_on',{type:'date'})+field('Date birds entered layer flock','entered_on',{type:'date',value:data.today,required:true})+
  field('Birds brought into flock','quantity',{type:'number',minimum:1,required:true})+pick('Stage on arrival','intake_stage',[['chicks','Chicks'],['pullets','Pullets / pre-lay'],['laying','Already laying']])+
  field('Purchase or opening flock cost (KSh, optional)','opening_cost',unit)+field('Opening good eggs in stock','opening_eggs',{type:'number',value:'0'})+
  field('House / pen','house',{len:100})+note('Intake notes (optional)')+
  '<label class="lr-wide lr-confirm"><input type="checkbox" name="inventory_confirmed" required> These birds are dedicated to the layer flock. I understand that registering them does not deduct from sale stock.</label></div>'+
  '<button type="submit">Save flock</button> <span role="status" data-layer-form-msg></span></form></details>';}
 function logForm(t){
  const feeds=(linked?.feed||[]).map(x=>[x.key,(x.name||x.feed)+' · '+n(x.kg)+' kg on hand']);

  return '<details class="panel" data-layer-log><summary>Record a daily update</summary><p>Enter feed, eggs and bird losses together. Save on this device if the connection drops. Pending entries do not change shared stock until accepted.</p><form data-layer-day><div class="lr-fields">'+
  field('Date','entry_on',{type:'date',value:data.today,required:true})+
  pick('Stage update (optional)','phase',[['','No change'],['rearing','Rearing'],['pullets','Pullets / pre-lay'],['laying','Laying']])+
  field('Eggs collected','eggs',{type:'number',value:'0'})+field('Cracked, dirty or rejected at collection','rejects',{type:'number',value:'0'})+
  '<p class="lr-wide">Grade eggs if needed. Any remaining good eggs go into ungraded stock.</p>'+
  field('Small good eggs','grade_small',{type:'number',value:'0'})+field('Standard good eggs','grade_standard',{type:'number',value:'0'})+
  field('Large good eggs','grade_large',{type:'number',value:'0'})+field('Good eggs used or written off','other_eggs',{type:'number',value:'0'})+
  pick('Grade of other eggs used or written off','other_grade',[['ungraded','Ungraded'],['small','Small'],['standard','Standard'],['large','Large']])+pick('Feed from inventory','feed_key',[['','No feed issued'],...feeds])+field('Feed issued (kg)','feed_kg',{type:'number',step:'0.001',value:'0'})+
  (linked?.canViewCosts?field('Other direct costs (KSh; enter 0 if none)','direct_cost',unit):'')+
  field('Birds dead','deaths',{type:'number',value:'0'})+field('Birds culled, sold or moved out','removed',{type:'number',value:'0'})+
  field('Average sample bird weight (g, optional)','weight_g',{type:'number',minimum:1,maximum:100000,step:'0.1'})+note('Health, vaccinations given, vet visits, feed type or other notes')+
  '</div><button type="submit">Save daily update</button> <span role="status" data-layer-form-msg></span></form></details>';
 }
 function saleForm(){
  if(!linked?.canSell)return '';
  return '<details class="panel" data-layer-sale-section><summary>Record egg sale</summary><p>One tray equals 30 eggs. The sale posts once; any unpaid amount is shown separately. Go online to save a sale.</p>'+
  '<form data-layer-sale><div class="lr-fields">'+field('Sale date','sale_on',{type:'date',value:data.today,required:true})+
  field('Customer','customer',{required:true,len:100})+pick('Egg grade','grade',[['ungraded','Ungraded'],['small','Small'],['standard','Standard'],['large','Large']])+
  pick('Selling unit','units',[['egg','Egg'],['tray','Tray (30 eggs)']])+field('Quantity in selling units','quantity',{type:'number',minimum:1,required:true})+
  field('Price in KSh per selling unit','unit_price',{...unit,minimum:0.01,required:true})+field('Amount received now (KSh)','paid',{...unit,value:'0',required:true})+
  pick('Payment method if paid','method',[['','Choose a method'],['cash','Cash'],['mpesa','M-Pesa'],['bank','Bank']])+
  field('Payment / sale reference (optional)','reference',{len:100})+'</div><p data-layer-sale-total role="status"></p>'+
  '<button type="submit">Save egg sale</button> <span role="status" data-layer-form-msg></span></form></details>';
 }
 function linkedPanel(){
  if(!linked)return '<p class="note">Connected feed and sales are unavailable. Refresh online before recording new activity.</p>';
  const grades=linked.grades||{},sales=Array.isArray(linked.sales)?linked.sales:[], m=linked.metrics||{};
  return '<section class="panel"><h3>Egg stock and sales</h3><div class="cards lr-cards">'+
  [['Ungraded','ungraded'],['Small','small'],['Standard','standard'],['Large','large']].map(([title,k])=>card(title+' eggs',grades[k]!=null?n(grades[k]):'—')).join('')+'</div>'+
  (sales.length&&m.saleMargin!=null?'<p>Estimated direct margin on linked egg sales: <strong>'+esc(money(m.saleMargin))+'</strong>. This is not net profit.</p>':sales.length&&linked.canViewCosts?'<p>Estimated direct margin is unavailable when recorded costs or opening egg costs are incomplete.</p>':'')+
  (sales.length?grid(['Date','Customer','Grade','Eggs','Sale total','Received','Still owed'],
  sales.map(x=>'<tr>'+cells([x.sale_on,x.customer,x.grade,x.eggs,money(x.total),money(x.paid),money(x.balance)])+'</tr>')):'<p>No linked egg sales recorded yet.</p>')+(linked.canSell&&sales.some(x=>Number(x.balance)>0)?'<details><summary>Record payment against an egg sale</summary><form data-layer-payment><div class="lr-fields">'+
   pick('Credit sale','sale_id',sales.filter(x=>Number(x.balance)>0).map(x=>[x.id,x.sale_on+' · '+x.customer+' · '+money(x.balance)+' owed']))+
   field('Date received','received_on',{type:'date',value:data.today,required:true})+
   field('Amount received (KSh)','amount',{...unit,minimum:0.01,required:true})+
   pick('Payment method','method',[['cash','Cash'],['mpesa','M-Pesa'],['bank','Bank']])+field('Receipt reference (optional)','reference',{len:100})+
   '</div><button type="submit">Save payment</button> <span role="status" data-layer-form-msg></span></form></details>':'')+'</section>';
 }
 function flockPage(f,entries){
  const t=M.report(f,entries), a=M.age(f.born_on,data.today), layAge=M.age(f.born_on,t.firstEgg);
  return '<section class="panel"><h3>'+esc('TCL-'+f.id+' · '+f.label)+'</h3><p>'+esc(types[f.bird_type]+' · '+f.breed+(f.house?' · '+f.house:''))+'</p>'+
  '<dl class="lr-origin"><div><dt>Original batch</dt><dd>'+esc(f.source_ref)+(f.origin?.egg_ref?' · Egg batch '+esc(f.origin.egg_ref):'')+(f.origin?.chicks_hatched?' · '+esc(f.origin.chicks_hatched)+' hatched':'')+(f.origin?.lot_quantity?' · '+esc(f.origin.lot_quantity)+' received in original lot':'')+'</dd></div>'+
  '<div><dt>'+ (f.source_kind==='supplier'?'Supplier & purchase':'Origin')+'</dt><dd>'+
  (f.source_kind==='supplier'?esc([f.supplier,f.purchase_on,f.supplier_contact].filter(Boolean).join(' · ')):'Farm hatch')+'</dd></div>'+
  '<div><dt>Intake</dt><dd>'+esc(f.entered_on+' · '+n(f.quantity)+' birds · '+(phases[f.intake_stage]||f.intake_stage))+'</dd></div>'+
  '<div><dt>Hatch date / age today</dt><dd>'+esc((f.born_on||'Not recorded')+(a===null?'':' · '+n(a)+' days'))+'</dd></div>'+
  '<div><dt>First recorded egg collection</dt><dd>'+esc(t.firstEgg?(t.firstEgg+(layAge===null?'':' · '+n(layAge)+' days old')):'Not recorded')+'</dd></div>'+
  '<div><dt>Opening flock cost</dt><dd>'+esc(money(f.opening_cost))+'</dd></div></dl>'+
  (f.notes?'<p>'+esc(f.notes)+'</p>':'')+'</section>'+
  '<div class="cards lr-cards">'+card('Current stage',phases[t.phase]||t.phase)+card('Live birds',n(t.birds))+card('Good eggs on hand',linked?.grades?n(Object.values(linked.grades).reduce((a,v)=>a+Number(v),0)):n(t.eggs))+card('Feed issued',n(t.feed)+' kg')+
   card('Latest logged laying rate',t.lastRate==null?'Not recorded':n(t.lastRate)+'%')+card('Good eggs collected',n(t.good))+
   (linked?.canViewCosts?card('Recorded cost per 30 good eggs',t.costPerTray===null?'Not known':money(t.costPerTray)):'')+(linked?.metrics?.saleRevenue!=null?card('Linked egg sales',money(linked.metrics.saleRevenue)):'')+'</div>'+
  '<section class="panel"><h3>Flock performance</h3><p>'+esc(n(t.collected)+' eggs collected · '+n(t.rejects)+' rejects · '+n(t.sold)+' sold · '+n(t.used)+' used or written off')+'</p>'+
  '<p>'+esc(n(t.deaths)+' deaths · '+n(t.removed)+' other removals'+(linked?.canViewCosts?' · '+money(t.recordedCost)+' recorded feed and direct costs':''))+'</p>'+
  '<p class="muted">Laying rate uses live birds at the start of the logged day. Cost per tray uses logged operating costs and good eggs, excluding the opening flock cost and unentered overhead. New feed issues reduce Feed Inventory; newer egg sales appear separately below. Historical entries have not been reposted. Other direct costs here are for flock analysis, not a second accounting expense.</p>'+
  (linked?.canViewCosts&&!t.costComplete?'<p class="note">Some costs are blank. Cost per tray stays unknown until costs are complete.</p>':'')+
  (t.lastRate>100?'<p class="note">Latest collection is above 100% of recorded birds. Check that eggs are from a single flock and day.</p>':'')+
  '</section>'+
  (capture()&&linked?.canDaily&&api.outbox?logForm(t):'')+linkedPanel()+saleForm()+
  '<section class="panel"><h3>Daily history</h3>'+
  (t.days.length?grid(['Date','Collected','Rejects','Sold','Other eggs out','Good eggs left','Feed kg','Live birds','Laying rate','Sample weight','Notes'],
  [...t.days].reverse().map(d=>'<tr><th scope="row">'+esc(d.entry_on)+'</th>'+cells([d.eggs,d.rejects,d.sold,d.other_eggs,d.closingEggs,d.feed_kg,d.closingBirds,d.rate==null?'—':n(d.rate)+'%',d.weight_g==null?'—':n(d.weight_g)+' g',d.notes||'—'])+'</tr>')):'<p>No daily entries yet.</p>')+'</section>';
 }
 function draw(){
  if(!ok())return;
  host.innerHTML='<div class="lr-root"><div class="head"><div><h2>Layers</h2><p>Follow a flock from purchase or hatch through rearing and laying.</p></div><button type="button" class="secondary" data-layer-refresh>Refresh</button></div>'+
   (api.sample?'<p class="note"><b>Sample data only.</b> Nothing here reaches the live farm.</p>':'')+
   '<p data-layer-status role="status">'+esc(status||(busy?'Loading…':''))+'</p><div data-layer-outbox></div>'+
   (data?(f?'<button type="button" class="secondary" data-layer-back>All flocks</button>'+(entries?flockPage(f,entries):'<p>Daily history is not loaded.</p>'):
   (api.write()?createForm():'')+'<section class="panel"><h3>Layer flocks</h3>'+
    (data.flocks.length?grid(['Flock','Breed / type','Origin','Birds brought in','Intake date',''],data.flocks.map(x=>'<tr><th scope="row">'+esc('TCL-'+x.id+' · '+x.label)+'</th>'+cells([x.breed+' · '+types[x.bird_type],x.source_ref+(x.supplier?' · '+x.supplier:''),x.quantity,x.entered_on])+'<td><button type="button" class="secondary" data-layer-id="'+esc(x.id)+'">Open flock</button></td></tr>')):'<p>No flocks registered yet.</p>')+'</section>'):'')+'</div>';
  host.querySelector('[data-layer-refresh]').onclick=()=>void read(f?.id);
  const back=host.querySelector('[data-layer-back]');if(back)back.onclick=()=>{dirty=false;void read();};
  for(const btn of host.querySelectorAll('[data-layer-id]'))btn.onclick=()=>void read(btn.dataset.layerId);
  const intake=host.querySelector('[data-layer-intake]');
  if(intake){
   const sync=()=>{
    const farm=intake.elements.source_kind.value==='farm', manual=!farm&&!intake.elements.outside_id.value;
    const linked=!manual;
    intake.querySelector('[data-layer-farm]').hidden=!farm;intake.querySelector('[data-layer-supplier]').hidden=farm;
    intake.querySelector('[data-layer-manual]').hidden=!manual;intake.querySelector('[data-layer-contact]').hidden=farm;
    intake.elements.hatch_id.required=farm;intake.elements.breed.required=manual;
    for(const k of ['source_ref','supplier','purchase_on'])intake.elements[k].required=manual;
    const origin=(farm?data.hatches:data.outside).find(x=>String(x.id)===(farm?intake.elements.hatch_id.value:intake.elements.outside_id.value));
    if(linked){
     if(origin?.breed)intake.elements.breed.value=origin.breed;
     intake.elements.born_on.value=origin?.born||'';
    }
   };
   intake.elements.source_kind.onchange=sync;intake.elements.hatch_id.onchange=sync;intake.elements.outside_id.onchange=sync;sync();
   intake.onsubmit=ev=>{ev.preventDefault();const d=Object.fromEntries(new FormData(intake));d.inventory_confirmed=d.inventory_confirmed==='on';
    d.source_id=d.source_kind==='farm'?d.hatch_id:d.outside_id;if(d.source_kind==='farm')d.supplier_contact='';
    newKey||=root.crypto.randomUUID();void save(intake,()=>api.create(newKey,d),id=>{newKey=null;return id;});};
  }
  const daily=host.querySelector('[data-layer-day]');
  if(daily){
   daily.oninput=()=>{dirty=true;};
   daily.onsubmit=async ev=>{
    ev.preventDefault();if(!ok()||!capture()||outboxBusy)return;
    const d=Object.fromEntries(new FormData(daily)), msg=daily.querySelector('[data-layer-form-msg]');
    d.grades={small:Number(d.grade_small),standard:Number(d.grade_standard),large:Number(d.grade_large)};
    delete d.grade_small;delete d.grade_standard;delete d.grade_large;
    if(Number(d.rejects)+Object.values(d.grades).reduce((a,x)=>a+x,0)>Number(d.eggs)){msg.textContent='Rejected and graded eggs cannot exceed eggs collected.';return;}
    if((Number(d.feed_kg)>0)!==Boolean(d.feed_key)){msg.textContent='Choose the feed and enter the kilograms issued, or leave both empty.';return;}
    outboxBusy=true;
    const b=daily.querySelector('[type=submit]');b.disabled=true;
    try{
     const pending=await api.outbox.current();
     if(pending.some(x=>String(x.entry.flock)===String(f.id)&&x.entry.d.entry_on===d.entry_on))throw Error('This flock and date already have an entry waiting on this device.');
     await api.outbox.enqueue({id:root.crypto.randomUUID(),flock:f.id,d,label:f.label});
     dirty=false; daily.reset();host.querySelector('[data-layer-log]').open=false;
     msg.textContent='';await refreshOutbox();void drain();
    }catch(e){msg.textContent=e.message?.startsWith('This flock')?e.message:'Not saved. This device could not store the entry.';}
    finally{b.disabled=false;outboxBusy=false;}
   };
  }
  const sale=host.querySelector('[data-layer-sale]');
  if(sale){
   let fixedSale=null;
   const updateSale=()=>{const x=new FormData(sale), total=Number(x.get('quantity'))*Number(x.get('unit_price'));
    sale.querySelector('[data-layer-sale-total]').textContent='Sale total: '+money(total)+' · Unpaid now: '+money(Math.max(0,total-Number(x.get('paid'))));};
   sale.oninput=()=>{dirty=true;updateSale();};updateSale();
   sale.onsubmit=ev=>{
    ev.preventDefault();
    const d=Object.fromEntries(new FormData(sale)),id=f.id,msg=sale.querySelector('[data-layer-form-msg]');
    if(!navigator.onLine){msg.textContent='Go online to record this sale.';return;}
    if(Number(d.paid)>Number(d.quantity)*Number(d.unit_price)+1e-8||(Number(d.paid)>0&&!d.method)){
      msg.textContent='Check the amount received and choose the payment method.';return;
    }
    if(fixedSale&&JSON.stringify(d)!==JSON.stringify(fixedSale)){msg.textContent='Restore the original sale details before retrying, then check the sale history.';return;}
    saleKey||=root.crypto.randomUUID();fixedSale=d;
    void save(sale,async()=>{
      try{return await api.sale(id,saleKey,d);}
      catch(e){if(root.TechnestusLayersOutbox?.classify(e)==='review'){fixedSale=null;saleKey=null;}throw e;}
    },()=>{saleKey=null;dirty=false;return id;});
   };
  }
  const payment=host.querySelector('[data-layer-payment]');
  if(payment){
   let fixedPayment=null;
   payment.oninput=()=>{dirty=true;};
   payment.onsubmit=ev=>{
    ev.preventDefault();
    const d=Object.fromEntries(new FormData(payment)),id=f.id,msg=payment.querySelector('[data-layer-form-msg]');
    if(!navigator.onLine){msg.textContent='Go online to record this receipt.';return;}
    if(fixedPayment&&JSON.stringify(d)!==JSON.stringify(fixedPayment)){msg.textContent='Restore the original receipt details before retrying, then check the balance.';return;}
    paymentKey||=root.crypto.randomUUID();fixedPayment=d;
    void save(payment,async()=>{
      try{return await api.payment(id,paymentKey,d);}
      catch(e){if(root.TechnestusLayersOutbox?.classify(e)==='review'){fixedPayment=null;paymentKey=null;}throw e;}
    },()=>{paymentKey=null;dirty=false;return id;});
   };
  }
  if(!api.outbox&&api.write()&&f)host.querySelector('[data-layer-outbox]').textContent='Device storage unavailable. Daily capture cannot save locally.';
  void refreshOutbox();
 }
 async function refreshOutbox(){
  if(!ok()||!api.outbox)return;
  const box=host.querySelector('[data-layer-outbox]');
  if(!box)return;
  try{
   const pending=await api.outbox.current();
   if(!ok()||!box.isConnected)return;
   box.innerHTML='<p class="lr-sync" role="status">'+esc((navigator.onLine?'Online':'Offline')+' · '+(pending.length?pending.length+' waiting on this device':'No pending flock entries'))+'</p>'+
    (pending.length?'<ul class="lr-sync-list">'+pending.map(r=>'<li><strong>'+esc(r.entry.label+' · '+r.entry.d.entry_on)+'</strong> '+
      (r.status==='review'?'Needs review: '+esc(r.reason):r.attempted?'Waiting for confirmation':'Saved on device')+
      ' <button type="button" class="secondary" data-layer-drop="'+esc(r.id)+'">Remove local copy</button></li>').join('')+'</ul><button type="button" class="secondary" data-layer-sync>Sync now</button>':'');
   const button=box.querySelector('[data-layer-sync]');if(button)button.onclick=()=>void drain();
   for(const b of box.querySelectorAll('[data-layer-drop]'))b.onclick=async()=>{
    if(root.confirm('Remove this unsynced copy from this device? If it reached the farm, this will not undo it. Check Daily history before re-entering.')){
     await api.outbox.drop(b.dataset.layerDrop);await refreshOutbox();void drain();
    }
   };
  }catch{if(ok()&&box.isConnected)box.textContent='Device storage is unavailable. Offline entries cannot be saved.';}
 }
 async function drain(){if(!ok())return;try{await api.outbox?.drain();}catch{await refreshOutbox();}}
 const onNetwork=()=>{void refreshOutbox();void drain();};
 root.addEventListener('online',onNetwork);root.addEventListener('offline',onNetwork);
 const retryTimer=root.setInterval(()=>{if(ok())void drain();},15000);
 api.outboxHooks?.({
  notify:()=>void refreshOutbox(),
  synced:()=>{if(!ok())return;if(!dirty&&!busy)void read(f?.id,'Daily entries synced.');else {status='Daily entries synced. Refresh to see shared totals.';const m=host.querySelector('[data-layer-status]');if(m)m.textContent=status;}}
 });
 async function save(form,work,getId){
  if(!ok()||!api.write()||busy)return;
  const ticket=++serial;
  busy=true;const b=form.querySelector('button[type="submit"]'), m=form.querySelector('[data-layer-form-msg]');b.disabled=true;m.textContent='Saving…';
  try{const value=await work();if(ticket!==serial||!ok())return;const id=getId(value);busy=false;await read(id,'Saved.');}
  catch(x){if(ticket===serial&&ok()){busy=false;m.textContent=error(x);b.disabled=false;}}
 }
 async function read(id,updated=''){
  if(!ok()||busy)return;
  if(!navigator.onLine&&data){status='Offline. Showing the last loaded flock. Shared totals may be out of date.';const m=host.querySelector('[data-layer-status]');if(m)m.textContent=status;return;}
  const ticket=++serial;busy=true;status='Loading layer records…';draw();
  try{
   const r=await api.read();
   if(!r||!M.date(r.today)||!['flocks','hatches','outside'].every(k=>Array.isArray(r[k])))throw Error();
   const selected=r.flocks.find(x=>String(x.id)===String(id));
   const [items,connected]=selected?await Promise.all([api.days(selected.id),api.linked?.(selected.id).catch(()=>null)]):[null,null];
   if(!ok()||ticket!==serial)return;
   if(selected&&!Array.isArray(items))throw Error();
   if(String(selected?.id)!==String(f?.id)){saleKey=null;paymentKey=null;}
   data=r; f=selected||null;entries=items;linked=connected;status=updated;dirty=false;
  }catch{if(ticket===serial){status=data?'Could not refresh. Showing the last loaded flock.':'Layer records could not be loaded. Open Layers online once before recording offline.';}}
  finally{if(ticket===serial){busy=false;draw();}}
 }
 void read().then(()=>drain());
 return ()=>{alive=false;serial++;root.clearInterval(retryTimer);root.removeEventListener('online',onNetwork);root.removeEventListener('offline',onNetwork);};
}
root.TechnestusLayers={mount};
})(window,window.TechnestusLayersMath);
