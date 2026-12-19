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
 let alive=true,busy=false,serial=0,data=null,f=null,entries=null,status='',newKey=null,dayKey=null;
 const ok=()=>alive&&host.isConnected&&api.allowed();
 function error(x){
  const m=String(x?.message||'');
  if(m.includes('technestus_layer_source_once')||m.includes('technestus_layer_purchase_once'))return 'That batch or supplier receipt is already registered as a layer flock.';
  return ['Use a new date','Choose a hatch','Choose a received','Check intake date','Check the log date','Layer intake exceeds','Bird removals','Eggs sold','Farm edit required','Hatchery view required','Sales view required'].some(k=>m.startsWith(k))?m:'Could not confirm the save. Check your entries and connection, then retry this same form.';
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
  return '<details class="panel" data-layer-log><summary>Record a daily update</summary><p>One combined entry per flock per day. Add it after checking the day’s totals. Saved days aren’t overwritten.</p><form data-layer-day><div class="lr-fields">'+
  field('Date','entry_on',{type:'date',value:data.today,required:true})+
  pick('Stage update (optional)','phase',[['','No change'],['rearing','Rearing'],['pullets','Pullets / pre-lay'],['laying','Laying']])+
  field('Eggs collected','eggs',{type:'number',value:'0'})+field('Cracked, dirty or rejected at collection','rejects',{type:'number',value:'0'})+
  field('Good eggs sold','sold',{type:'number',value:'0'})+field('Good eggs used or written off','other_eggs',{type:'number',value:'0'})+
  field('Egg sales value (KSh, not cash received)','revenue',unit)+field('Feed issued (kg)','feed_kg',{type:'number',step:'0.001',value:'0'})+
  field('Cost of feed used (KSh)','feed_cost',unit)+field('Other direct costs (KSh; enter 0 if none)','direct_cost',unit)+
  field('Birds dead','deaths',{type:'number',value:'0'})+field('Birds culled, sold or moved out','removed',{type:'number',value:'0'})+
  field('Average sample bird weight (g, optional)','weight_g',{type:'number',minimum:1,maximum:100000,step:'0.1'})+note('Health, vaccinations given, vet visits, feed type or other notes')+
  '</div><button type="submit">Save daily update</button> <span role="status" data-layer-form-msg></span></form></details>';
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
  '<div class="cards lr-cards">'+card('Current stage',phases[t.phase]||t.phase)+card('Live birds',n(t.birds))+card('Good eggs on hand',n(t.eggs))+card('Feed issued',n(t.feed)+' kg')+
   card('Latest logged laying rate',t.lastRate==null?'Not recorded':n(t.lastRate)+'%')+card('Good eggs collected',n(t.good))+
   card('Recorded cost per 30 good eggs',t.costPerTray===null?'Not known':money(t.costPerTray))+card('Recorded egg sales',t.revenueComplete?money(t.revenue):money(t.revenue)+' known')+'</div>'+
  '<section class="panel"><h3>Flock performance</h3><p>'+esc(n(t.collected)+' eggs collected · '+n(t.rejects)+' rejects · '+n(t.sold)+' sold · '+n(t.used)+' used or written off')+'</p>'+
  '<p>'+esc(n(t.deaths)+' deaths · '+n(t.removed)+' other removals · '+money(t.recordedCost)+' recorded feed and direct costs')+'</p>'+
  '<p class="muted">Laying rate uses live birds at the start of the logged day. Cost per tray uses logged operating costs and good eggs, excluding the opening flock cost and unentered overhead. No sales, expenses or feed are posted elsewhere by this register.</p>'+
  (!t.costComplete?'<p class="note">Some costs are blank. Cost per tray stays unknown until costs are complete.</p>':'')+
  (t.lastRate>100?'<p class="note">Latest collection is above 100% of recorded birds. Check that eggs are from a single flock and day.</p>':'')+
  '</section>'+
  (api.write()?logForm(t):'')+
  '<section class="panel"><h3>Daily history</h3>'+
  (t.days.length?grid(['Date','Collected','Rejects','Sold','Other eggs out','Good eggs left','Feed kg','Live birds','Laying rate','Sample weight','Notes'],
  [...t.days].reverse().map(d=>'<tr><th scope="row">'+esc(d.entry_on)+'</th>'+cells([d.eggs,d.rejects,d.sold,d.other_eggs,d.closingEggs,d.feed_kg,d.closingBirds,d.rate==null?'—':n(d.rate)+'%',d.weight_g==null?'—':n(d.weight_g)+' g',d.notes||'—'])+'</tr>')):'<p>No daily entries yet.</p>')+'</section>';
 }
 function draw(){
  if(!ok())return;
  host.innerHTML='<div class="lr-root"><div class="head"><div><h2>Layers</h2><p>Follow a flock from purchase or hatch through rearing and laying.</p></div><button type="button" class="secondary" data-layer-refresh>Refresh</button></div>'+
   (api.sample?'<p class="note"><b>Sample data only.</b> Nothing here reaches the live farm.</p>':'')+
   '<p data-layer-status role="status">'+esc(status||(busy?'Loading…':''))+'</p>'+
   (data?(f?'<button type="button" class="secondary" data-layer-back>All flocks</button>'+(entries?flockPage(f,entries):'<p>Daily history is not loaded.</p>'):
   (api.write()?createForm():'')+'<section class="panel"><h3>Layer flocks</h3>'+
    (data.flocks.length?grid(['Flock','Breed / type','Origin','Birds brought in','Intake date',''],data.flocks.map(x=>'<tr><th scope="row">'+esc('TCL-'+x.id+' · '+x.label)+'</th>'+cells([x.breed+' · '+types[x.bird_type],x.source_ref+(x.supplier?' · '+x.supplier:''),x.quantity,x.entered_on])+'<td><button type="button" class="secondary" data-layer-id="'+esc(x.id)+'">Open flock</button></td></tr>')):'<p>No flocks registered yet.</p>')+'</section>'):'')+'</div>';
  host.querySelector('[data-layer-refresh]').onclick=()=>void read(f?.id);
  const back=host.querySelector('[data-layer-back]');if(back)back.onclick=()=>{f=null;entries=null;dayKey=null;void read();};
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
  if(daily)daily.onsubmit=ev=>{ev.preventDefault();const d=Object.fromEntries(new FormData(daily)),id=f.id;dayKey||=root.crypto.randomUUID();
   void save(daily,()=>api.addDay(id,dayKey,d),()=>{dayKey=null;return id;});};
 }
 async function save(form,work,getId){
  if(!ok()||!api.write()||busy)return;
  const ticket=++serial;
  busy=true;const b=form.querySelector('button[type="submit"]'), m=form.querySelector('[data-layer-form-msg]');b.disabled=true;m.textContent='Saving…';
  try{const value=await work();if(ticket!==serial||!ok())return;const id=getId(value);busy=false;await read(id,'Saved.');}
  catch(x){if(ticket===serial&&ok()){busy=false;m.textContent=error(x);b.disabled=false;}}
 }
 async function read(id,updated=''){
  if(!ok()||busy)return;
  const ticket=++serial;busy=true;status='Loading layer records…';draw();
  try{
   const r=await api.read();
   if(!r||!M.date(r.today)||!['flocks','hatches','outside'].every(k=>Array.isArray(r[k])))throw Error();
   const selected=r.flocks.find(x=>String(x.id)===String(id));
   const items=selected?await api.days(selected.id):null;
   if(!ok()||ticket!==serial)return;
   if(selected&&!Array.isArray(items))throw Error();
   if(String(selected?.id)!==String(f?.id))dayKey=null;
   data=r; f=selected||null;entries=items;status=updated;
  }catch{if(ticket===serial){data=null;f=null;entries=null;status='Layer records could not be loaded. Try refreshing online.';}}
  finally{if(ticket===serial){busy=false;draw();}}
 }
 void read();
 return ()=>{alive=false;serial++;};
}
root.TechnestusLayers={mount};
})(window,window.TechnestusLayersMath);
