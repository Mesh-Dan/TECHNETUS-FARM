(function(root,M){
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
 const num=x=>Number(x).toLocaleString('en-KE');
 const money=x=>'KSh '+(Number(x)/100).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const tr=c=>'<tr>'+c.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>';
 const grid=(headers,rows,empty)=>'<div class="scroll"><table class="bst-grid"><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
  (rows.join('')||'<tr><td colspan="'+headers.length+'">'+esc(empty)+'</td></tr>')+'</tbody></table></div>';
 const button=(msg,act,key='')=>'<button type="button" class="secondary" data-bst-action="'+act+'" data-id="'+esc(key)+'">'+esc(msg)+'</button>';
 const metric=(name,value)=>'<div><span>'+esc(name)+'</span><strong>'+esc(value)+'</strong></div>';
 const field=(label,name,type='text',value='',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+' required></label>';
 const ksh=(label,name,value='',min='0')=>field(label,name,'number',value,'min="'+min+'" step=".01" inputmode="decimal"');
 const nowDate=x=>x||new Date().toISOString().slice(0,10);
 function flatReport(r){
  const headline=r.final?(r.lost?'Reconciled · final batch report':'Sold out · final batch report'):(r.difference!==0||r.lossProblems.length)?'Stock, mortality and sales need reconciliation':!r.completeInput?'Waiting for verified hatch or costs':'Batch still open';
  return '<article class="bst-report"><h2>'+esc(r.label)+'</h2><p><strong>'+esc(headline)+'</strong>'+(r.eggLabel?' · Egg batch '+esc(r.eggLabel):'')+(r.supplier?' · '+esc(r.supplier):'')+'</p>'+
   '<div class="bst-metrics">'+metric('Chicks sold',num(r.sold))+(r.kind==='hatch'?metric('Recorded deaths',num(r.lost)):'')+metric('Remaining',num(r.remaining))+metric('Sale revenue',money(r.revenue))+
    metric(r.final?'Final direct batch profit':'Direct margin on traced sales',money(r.final?r.finalMargin:r.margin))+metric('Recorded full batch costs',money(r.base+r.extra))+metric('Cash credited to these sales',money(r.paid))+'</div>'+
   (r.kind==='hatch'?'<p>Eggs set: '+num(r.eggsSet)+' · Hatched: '+num(r.hatched)+' · Saleable: '+num(r.capacity)+' · Egg cost '+money(r.eggCost)+' · Hatch '+money(r.hatchCost)+' · Brooding '+money(r.broodCost)+'.</p>':
     '<p>Received on '+esc(r.received)+' · '+esc(r.breed)+' · '+num(r.capacity)+' received · '+num(r.held||0)+' held for open orders.'+(r.supplierReference?' Supplier reference: '+esc(r.supplierReference)+'.':'')+'</p>')+
   (r.difference?'<p class="bst-warn">'+(r.difference<0?'Counted above saleable or received total: ':'Unexplained difference: ')+num(Math.abs(r.difference))+' birds. Check current stock, linked deaths and sales.</p>':'')+
   (r.lossProblems.length?'<ul class="bst-warn">'+r.lossProblems.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'')+
   (r.kind==='hatch'?'<h3>Linked mortality after transfer</h3>'+grid(['Date','Batch','Stage','Deaths'],r.losses.map(l=>tr([l.date,l.label,l.module==='brooding'?'Brooding':'Bird Stock',num(l.qty)])),
     'No eligible linked deaths. Pre-transfer and older unlinked mortality do not change this report.')+
     '<p class="muted">Compare the physical count and update the stock or brooding record separately if needed. Logging mortality does not deduct stock. The final direct result includes all recorded batch costs, including costs not recovered through sales.</p>':'')+
   (r.kind==='hatch'?'<h3>Recorded chick movements</h3>'+grid(['Date','From / source ID','To / lot ID','Chicks','Carried cost'],
      r.movements.map(m=>tr([m.date,m.from+' · '+m.source,m.to+' · '+m.id,num(m.quantity),money(M.cents(m.cost))])),'No linked chick movements yet.'):'')+
   '<h3>Each sale</h3>'+grid(['Sale / date','Age','Lot / source','Chicks','Price per chick','Revenue','Carried cost','Selling expenses','Extra batch cost','Direct margin'],
     r.sales.map(x=>tr([x.reference+' · '+x.date,x.age===null?'Unknown':x.age+' days',x.source,num(x.qty),money(x.price),money(x.revenue),money(x.cost),money(x.direct),money(x.extra),money(x.margin)])),
     'No linked completed sales.')+
   '<h3>Extra expenses linked from Accounting</h3>'+grid(['Date','Category','Description','Amount'],r.expenses.map(e=>tr([e.date,e.category,e.label,money(M.cents(e.amount))])),'No additional expenses linked.')+
   '<p class="muted">Direct batch profit excludes unlinked overheads. Cash is displayed separately. Any shared selling expense is split by birds supplied; overlapping costs must not be linked twice.</p></article>';
 }
 function make(api){
  let host,snapshot,summary,sel,mode='overview',msg='',busy=false,epoch=0,retrySale=null;
  const on=()=>host?.isConnected&&api.view();
  const which=()=>[...summary.farm,...summary.bought].find(r=>r.kind+':'+r.key===sel);
  const clear=()=>{epoch++;host=null;snapshot=null;summary=null;sel=null;mode='overview';msg='';busy=false;retrySale=null;};
  async function read(){
   if(!on()||busy)return;
   const tick=++epoch;busy=true;msg='';draw();
   try{const v=await api.read();if(tick!==epoch)return;
     if(!v||!['eggs','hatches','brooding','stock','orders','allocations','outside','expenses'].every(k=>Array.isArray(v[k])))throw Error('Snapshot unavailable');
     snapshot=v;summary=M.report(v);
   }catch{if(tick===epoch)msg='Could not verify the batch records. Refresh before using the figures.';}
   finally{if(tick===epoch){busy=false;draw();}}
  }
  async function action(name,data,success,form){
   if(!on()||busy)return;
   const tick=++epoch;busy=true;msg='';
   form?.querySelectorAll('button').forEach(b=>b.disabled=true);
   try{
    const r=await api.write(name,data);if(tick!==epoch)return;
    if(r?.status==='conflict')throw Error('The reservation changed. Refresh before retrying.');
    if(name==='sale')retrySale=null;
    busy=false;await read();if(!on())return;
    msg=success;mode='overview';draw();
   }catch(e){if(tick===epoch&&on()){
     msg=e?.message||'Could not confirm the save. Check the records before retrying.';
     const output=host.querySelector('#bst-feedback');if(output)output.textContent=msg;
   }}finally{if(tick===epoch){busy=false;form?.querySelectorAll('button').forEach(b=>b.disabled=false);}}
  }
  function tools(){
   return (api.can('lot')?button('Receive outsourced batch','lot'):'')+' '+(api.can('sale')?button(api.directEntry?'Record direct sale':'Record direct farm sale','sale'):'')+
     ' '+(api.can('alloc')?button('Link supplier lots to a reservation','alloc'):'');
  }
  function linkReview(){
   const eggIds=new Set(snapshot.eggs.map(e=>String(e.id)));
   const missingHatches=snapshot.hatches.filter(h=>!h.egg||!eggIds.has(String(h.egg)));
   const review=snapshot.saleLinkReview;
   return '<details class="panel bst-card bst-review" open><summary><strong>Batch links to review</strong></summary>'+
     '<p>This is a read-only list. Check the original farm records before assigning a batch. Do not record an existing sale again.</p>'+
     '<h3>Sales recorded outside the linked workflow</h3>'+
     (review?grid(['Sale date','Recorded item','Quantity','Sale reference'],
        review.rows.map(r=>tr([r.date||'Not recorded',r.item||'Not recorded',r.qty??'Not recorded',r.record_id])),
        'No unmatched sales in the records checked.')+
        (review.limited?'<p class="muted">Only the latest 100 candidate sales were checked.</p>':''):
        '<p class="muted">The standalone sales check is unavailable here. This does not mean all sales are linked.</p>')+
     '<p class="muted">These sales still count in Sales and Accounting, not against any specific batch in this report. Non-bird sales may not need a batch.</p>'+
     '<h3>Hatches without a source egg batch</h3>'+
     grid(['Hatch batch','Set date','Eggs set','Reason'],missingHatches.map(h=>tr([h.label||h.id,h.set||'Not recorded',h.eggsSet??'Not recorded',
       h.egg?'Linked egg record not found':'No egg batch selected'])),'Every recorded hatch links to an egg batch.')+'</details>';
  }
  function overview(){
   return linkReview()+'<section class="panel bst-card"><h3>Egg batches to sales</h3>'+
     grid(['Original egg batch','Eggs received','Eggs set','Traced chicks sold','Recorded deaths','Remaining chicks','Sales revenue','Status','Report'],
      summary.groups.map(g=>'<tr>'+[g.label,num(g.received),num(g.set),num(g.sold),num(g.lost),num(g.remaining),money(g.revenue),g.final?(g.lost?'Reconciled':'Sold out'):'Open / reconcile'].map(v=>'<td>'+esc(v)+'</td>').join('')+
       '<td>'+button('Open egg batch','group',g.id)+'</td></tr>'),'No egg batches are recorded.')+'</section>'+
     '<section class="panel bst-card"><h3>Individual hatch and outsourced reports</h3>'+
     grid(['Batch','Source','Saleable / received','Sold','Deaths','Remaining','Direct margin','Report'],
      [...summary.farm,...summary.bought].map(r=>'<tr>'+[r.label,r.kind==='outside'?'Outsourced · '+r.supplier:r.eggLabel||'Farm · no egg link',num(r.capacity),num(r.sold),r.kind==='hatch'?num(r.lost):'—',num(r.remaining),money(r.final?r.finalMargin:r.margin)].map(v=>'<td>'+esc(v)+'</td>').join('')+
       '<td>'+button(r.final?(r.lost?'Final report':'Sold-out report'):'View batch','detail',r.kind+':'+r.key)+'</td></tr>'),'No traced batches yet.')+'</section>'+
     (summary.legacy.length?'<section class="panel bst-card"><h3>Reservations with unmatched bird quantities</h3><p>Only the unmatched quantities shown here are excluded until supported by a verified lot. No historical links were guessed.</p>'+
       grid(['Order','Date','Chicks','Reason'],summary.legacy.map(x=>tr([x.id,x.date,x.qty,x.kind])), '')+'</section>':'');
  }
  function fm(){
   if(mode==='group'){
     const g=summary.groups.find(g=>String(g.id)===sel);if(!g)return '';
     return '<div class="bst-report"><h2>'+esc(g.label)+'</h2><p>'+esc(g.final?(g.lost?'Reconciled · final egg-batch report':'Sold out · final egg-batch report'):'Waiting for all linked batches to close or reconcile')+'</p>'+
       '<div class="bst-metrics">'+metric('Chicks sold',num(g.sold))+metric('Recorded deaths',num(g.lost))+metric('Revenue',money(g.revenue))+metric(g.final?'Final direct profit':'Traced direct margin',money(g.final?g.finalMargin:g.margin))+'</div>'+
       (g.received!==g.set?'<p class="bst-warn">Eggs received and eggs set don’t match. Check remaining eggs or missing hatch links.</p>':'')+
       g.sets.map(flatReport).join('')+'</div>'+button('Print / save report','print');
   }
   if(mode==='detail'){
    const r=which();if(!r)return '';
    const options=snapshot.expenses.filter(x=>!x.hatch&&!x.lot).map(x=>'<option value="'+esc(x.id)+'">'+esc((x.date||'')+' · '+(x.label||x.category||x.id)+' · '+money(M.cents(x.amount)))+'</option>').join('');
    return flatReport(r)+button('Print / save report','print')+(api.can('expense')?
      '<form id="bst-form" class="bst-fields panel"><label>Link an expense already recorded in Accounting<select name="expense" required><option value="">Choose a separate, not-yet-carried cost</option>'+options+'</select></label>'+
      '<p>Do not link egg, hatch, brooding or delivery costs already included above. This does not create another accounting entry.</p><button type="submit">Link existing expense</button></form>'+
      (r.expenses.length?'<p>Remove a reporting-only link: '+r.expenses.map(e=>button(e.label||e.category||e.id,'unlink',e.id)).join(' ')+'</p>':''):'');
   }
   if(mode==='lot')return '<form id="bst-form" class="bst-fields panel"><h3>Receive outsourced batch</h3><p>Only record chicks already in hand. The ERP assigns a lot number on save; enter the separate supplier receipt or batch reference below.</p>'+
      field('Supplier','supplier','text','','maxlength="120"')+field('Breed','breed','text','','maxlength="100"')+field('Actual hatch date','born','date')+field('Date received','received','date',nowDate(snapshot.today))+
      field('Live chicks received','quantity','number','','min="1" step="1"')+ksh('Landed cost for all chicks (purchase + supplier transport etc.)','total','','.01')+
      field('Supplier receipt / batch reference','reference','text','','maxlength="120"')+'<button type="submit">Save received batch</button></form>';
   if(mode==='sale')return '<form id="bst-form" class="bst-fields panel"><h3>Record direct sale from linked Bird Stock</h3><p>Only for a new walk-in sale. For an existing reservation, complete pickup there instead.</p>'+
      '<label>Linked Bird Stock lot<select name="stock" required><option value="">Choose unreserved stock</option>'+snapshot.stock.filter(l=>Number(l.free)>0).map(l=>'<option value="'+esc(l.id)+'">'+esc(l.label||l.id)+' · '+esc(l.born)+' · '+num(l.free)+' unreserved</option>').join('')+'</select></label>'+
      field('Customer name / walk-in reference','customer','text','','maxlength="120"')+field('Actual sale date','date','date',nowDate(snapshot.today))+
      field('Chicks handed over','quantity','number','','min="1" step="1"')+ksh('Selling price per chick','price','','.01')+ksh('Amount actually collected','paid','0')+ksh('Direct selling/delivery expense for this order','cost','0')+
      '<label>Payment method<select name="method"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank</option></select></label>'+
      '<p id="bst-estimate" class="note">Choose the lot and enter price and quantity to preview direct margin.</p><button type="submit">Post sale and deduct stock</button></form>';
   if(mode==='alloc'){
     const b=summary.openOutside.find(o=>String(o.id)===sel);
     const allocated=snapshot.allocations.filter(a=>String(a.booking)===sel);
     return '<form id="bst-form" class="bst-fields panel"><h3>Allocate received supplier lots to an open reservation</h3>'+
       '<label>Reservation<select name="booking" required><option value="">Choose an open order with outsourced chicks</option>'+summary.openOutside.map(o=>'<option value="'+esc(o.id)+'" '+(String(o.id)===sel?'selected':'')+'>'+esc(o.customer||o.id)+' · '+esc(o.date)+' · '+esc(o.outside)+' outsourced</option>').join('')+'</select></label>'+
       (b?'<p>Assign all '+esc(b.outside)+' outsourced chicks. This updates their landed cost in Shared reservations, but does not post a sale.</p>'+
        summary.bought.map(l=>{
          const a=allocated.find(x=>String(x.lot)===String(l.key));
          const stock=Math.max(0,l.remaining-l.held+(Number(a?.quantity)||0));
          return stock>0?'<label>'+esc(l.label+' · '+l.breed+' · '+l.supplier)+' · '+num(stock)+' available'+
          '<input data-lot="'+esc(l.key)+'" type="number" min="0" max="'+stock+'" step="1" value="'+esc(a?.quantity||0)+'" inputmode="numeric"></label>':'';
        }).join('')+'<button type="submit">Save linked supplier quantities</button>':'')+'</form>';
   }
   return overview();
  }
  async function print(){
   const area=host.querySelector('.bst-report');if(!area)return;
   const active=document.createElement('div');active.id='bst-print-page';active.innerHTML=(window.TechnestusLetterhead?.markup()||'')+area.innerHTML;
   document.body.append(active);document.body.classList.add('bst-printing');
   try{window.print();}finally{active.remove();document.body.classList.remove('bst-printing');}
  }
  function draw(){
    if(!on())return;
    host.innerHTML='<div class="head"><div><h2>Batch Sales &amp; Profit</h2><p>Follow your eggs and outsourced lots through each sale.</p></div><div class="toolbar">'+button('Refresh','refresh')+(summary?' '+tools():'')+'</div></div>'+
     '<p id="bst-feedback" role="status">'+esc(msg||(busy?'Loading verified batch records…':''))+'</p>'+
     (summary?(mode!=='overview'?'<p>'+button('Back to batch list','back')+'</p>':'')+fm():'');
    for(const b of host.querySelectorAll('[data-bst-action]'))b.onclick=()=>{
     const act=b.dataset.bstAction,id=b.dataset.id;
     if(act==='refresh'){void read();return;}
     if(act==='sale'&&api.directEntry){api.directEntry();return;}
     if(act==='print'){void print();return;}
     if(act==='unlink'){const current=which();if(current&&confirm('Remove this expense link from the report? The accounting expense stays.'))void action('expense',{p_expense:id,p_kind:'remove',p_target:String(current.key)},'Reporting link removed.');return;}
     sel=id;mode=act==='back'?'overview':act;msg='';draw();
    };
    const f=host.querySelector('#bst-form');if(!f)return;
    if(mode==='alloc')f.elements.booking.onchange=()=>{sel=f.elements.booking.value;draw();};
    if(mode==='sale'){
      const estimate=()=>{
       const s=snapshot.stock.find(x=>String(x.id)===f.elements.stock.value);
       const qty=Number(f.elements.quantity.value),value=Number(f.elements.price.value),fee=Number(f.elements.cost.value);
       if(s&&qty&&value)f.querySelector('#bst-estimate').textContent='Estimated direct sale margin before extra linked expenses: '+money(Math.round(100*(qty*(value-Number(s.unit))-fee)));
      };f.oninput=estimate;
    }
    f.onsubmit=e=>{
      e.preventDefault();const d=new FormData(f),val=k=>String(d.get(k)||'').trim(),num=k=>Number(d.get(k));
      if(mode==='detail'){const r=which();void action('expense',{p_expense:val('expense'),p_kind:r.kind,p_target:String(r.key)},'Expense linked; batch margins refreshed.',f);}
      if(mode==='lot')void action('lot',{p_supplier:val('supplier'),p_breed:val('breed'),p_born:val('born'),p_received:val('received'),p_quantity:num('quantity'),p_total:num('total'),p_ref:val('reference')},'Supplier lot saved.',f);
      if(mode==='alloc'){
       const b=summary.openOutside.find(o=>String(o.id)===sel);if(!b)return;
       const lots=[...f.querySelectorAll('[data-lot]')].filter(x=>Number(x.value)>0).map(x=>({lot:x.dataset.lot,quantity:Number(x.value)}));
       const count=lots.reduce((s,x)=>s+x.quantity,0);
       if(count!==Number(b.outside)&&count!==0){host.querySelector('#bst-feedback').textContent='Enter exactly '+b.outside+' outsourced chicks, or zero to clear the allocation.';return;}
       if(count===0&&!confirm('Clear these supplier allocations?'))return;
       void action('alloc',{p_booking:b.id,p_version:b.version,p_lots:lots},'Supplier lots and landed costs saved to the reservation.',f);
      }
      if(mode==='sale'&&confirm('Post this sale now and deduct the confirmed handover quantity?')){
       const args={p_stock:val('stock'),p_date:val('date'),p_quantity:num('quantity'),p_price:num('price'),p_customer:val('customer'),
         p_paid:num('paid'),p_method:val('method'),p_delivery_cost:num('cost')};
       const key=JSON.stringify(args);
       if(!retrySale||retrySale.key!==key)retrySale={key,id:api.saleId()};
       void action('sale',{p_id:retrySale.id,...args},'Sale posted once. Batch margin and stock are updated.',f);
      }
    };
  }
  return {mount(node){host=node;draw();if(!snapshot&&!busy&&!msg)void read();},reset:clear};
 }
 root.TechnestusBatchSalesUI={make};
})(window,window.TechnestusBatchSalesMath);
