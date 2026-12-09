((root)=>{
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const cents=v=>Math.round((Number(v)||0)*100);
 const money=v=>'KSh '+(v/100).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const metrics=(target,plans)=>{const paid=cents(target.paid), remaining=Math.max(0,cents(target.cost)-paid);
   const forecast=plans.reduce((s,p)=>s+Math.max(0,Math.round((Math.max(0,Number(p.units)*cents(p.price)-cents(p.costs)))*Number(p.share)/100)-cents(p.used)),0);
   return {paid,remaining,forecast,gap:Math.max(0,remaining-forecast)};};
 const button=(t,a)=>'<button type="button" class="secondary" data-at="'+a+'">'+t+'</button>';
 const field=(label,name,value='',type='text',extra='')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
 const note=s=>'<p class="note">'+esc(s)+'</p>';
 function make(api){
  let host, data, mode='', target='', status='', pending, generation=0, loading=false, busy=false;
  function reset(){generation++;host=null;data=null;mode='';target='';status='';pending=null;loading=false;busy=false;}
  function valid(g){return g===generation&&host?.isConnected&&api.active();}
  function form(caption,content,action,primary='Save'){
   const confirm=['payment','receive','reverse'].includes(action)?' data-confirm="true"':'';
   return '<section class="panel"><h3>'+caption+'</h3><form id="at-form" data-action="'+action+'"'+confirm+'><div class="at-fields">'+content+'</div>'+
     '<div class="toolbar"><button type="submit">'+primary+'</button>'+button('Cancel','cancel')+'</div></form></section>';
  }
  function pick(name,label,items,empty,required){
   return '<label>'+label+'<select name="'+name+'" '+(required?'required':'')+'><option value="">'+empty+'</option>'+
    items.map(([id,title])=>'<option value="'+esc(id)+'">'+esc(title)+'</option>').join('')+'</select></label>';
  }
  function list(best){
   return '<section class="panel"><h3>Asset targets</h3>'+(best.length?'<div class="at-list">'+best.map(t=>{
    const m=metrics(t,data.plans.filter(p=>p.target===t.id));
    return '<button type="button" class="secondary" data-at="open" data-key="'+esc(t.id)+'"><strong>'+esc(t.name)+'</strong><span>'+money(m.remaining)+' left of '+money(cents(t.cost))+'</span></button>';
   }).join('')+'</div>':'<p>No purchase targets yet.</p>')+'</section>';
  }
  function details(t,plans,events){
   const m=metrics(t,plans);
   const latest=events.find(e=>e.kind!=='reverse'&&!e.reversed);
   const label={payment:'Payment',receive:'Asset received',reverse:'Reversal'};
   return '<section class="panel"><h3>'+esc(t.name)+'</h3><p>Supplier: '+esc(t.supplier||'To be confirmed')+' · '+(t.received_on?'Received '+esc(t.received_on):'Not received')+
      (t.target_on?' · Target '+esc(t.target_on):'')+'</p><div class="at-metrics">'+[
      ['Purchase price',cents(t.cost)],['Paid to supplier',m.paid],['Remaining to pay',m.remaining],['Projected batch funding left',m.forecast],['Gap after projections',m.gap]
     ].map(([k,v])=>'<div><span>'+k+'</span><strong>'+money(v)+'</strong></div>').join('')+'</div><div class="toolbar">'+
     (api.edit()?button('Edit target','edit'):'')+(api.plan()?button('Earmark a hatch batch','plan'):'')+
     (api.post()&&m.remaining?button('Record actual payment','payment'):'')+
     (api.post()&&!t.received_on?button('Mark asset received','receive'):'')+
     (api.post()&&latest?button('Reverse latest posting','reverse'):'')+'</div></section>'+
     '<section class="panel"><h3>Earmarked batches</h3>'+
     (plans.length?plans.map(p=>{
       const sales=Number(p.units)*cents(p.price), net=Math.max(0,sales-cents(p.costs)), earmark=Math.round(net*Number(p.share)/100);
       return '<article class="at-plan"><strong>'+esc(p.label)+'</strong><p>Projected sales '+money(sales)+' · Planned cash costs '+money(cents(p.costs))+' · Earmarked '+money(earmark)+'</p>'+
        '<p>Recorded collections: '+(p.collected===null?'Not available':money(cents(p.collected)))+' · Applied to posted payments: '+money(cents(p.used))+'</p>'+
        (api.plan()&&!Number(p.used)?'<button class="secondary" type="button" data-at="unplan" data-key="'+esc(p.hatch)+'">Remove earmark</button>':'')+'</article>';
     }).join(''):'<p>No hatch batches assigned.</p>')+
     '<p class="muted">Only recorded collections from fully linked farm sales are shown here. Gross collections are not profit or free cash. Earmarks do not post to the ledger or pay the supplier.</p></section>'+
     '<section class="panel"><h3>Posting history</h3>'+(events.length?'<div class="scroll"><table><thead><tr><th>Date</th><th>Entry</th><th>Reference / reason</th><th>Amount</th></tr></thead><tbody>'+
     events.map(e=>'<tr><td>'+esc(e.day)+'</td><td>'+label[e.kind]+(e.reversed?' (reversed)':'')+'</td><td>'+esc(e.reference)+'</td><td>'+money(cents(e.amount))+'</td></tr>').join('')+'</tbody></table></div>':'<p>No posted entries.</p>')+'</section>';
  }
  function draw(){
   if(!host||!api.active())return;
   let html='<div class="head"><div><h2>Asset Purchase Targets</h2><p>Plan an asset purchase, earmark future batches and record actual supplier payments.</p></div><div class="toolbar">'+button('Refresh','refresh')+(data&&api.edit()?button('New target','create'):'')+'</div></div>'+
    '<p id="at-status" role="status">'+esc(status||(loading?'Loading asset targets…':''))+'</p>';
   if(!data){host.innerHTML=html;bind();return;}
   const t=data.targets.find(v=>v.id===target);
   const plans=data.plans.filter(p=>p.target===target), events=data.events.filter(e=>e.target===target), latest=events.find(e=>e.kind!=='reverse'&&!e.reversed);
   const day=data.today, posting='max="'+esc(day)+'" required'+(t?.last_posted?' min="'+esc(t.last_posted)+'"':'');
   const cashfield=(l,n,v,min='.01',extra='')=>field(l,n,v,'number','step=".01" min="'+min+'" required '+extra);
   if(['create','edit'].includes(mode)&&api.edit())html+=form(t&&mode==='edit'?'Edit asset target':'New asset target',
     field('Asset name','name',t?.name,'text','maxlength="100" required')+field('Supplier (required before posting)','supplier',t?.supplier,'text','maxlength="100"'+(t?.last_posted?' readonly':''))+
     cashfield('Agreed purchase price (KSh)','cost',t?.cost??'','.01',t?.last_posted?'readonly':'')+field('Target date (optional)','target_on',t?.target_on,'date'),mode);
   if(t&&mode==='plan'&&api.plan()){
     const used=new Set(data.plans.filter(p=>p.target!==target).map(p=>p.hatch));
     const batches=api.hatches().filter(b=>!used.has(String(b.id)));
     html+=form('Earmark future hatch proceeds',pick('hatch','Hatch batch',batches.map(b=>[b.id,[b.batch,b.breed,b.setDate].filter(Boolean).join(' · ')]),'Choose a hatch setting',true)+
        field('Expected chicks sold','units','','number','min="1" max="999999" step="1" required')+
        cashfield('Selling price per chick (KSh)','price','')+cashfield('Batch cash costs / reinvestment (KSh)','costs','','0')+
        field('Share of projected net cash for this asset (%)','share',100,'number','min=".01" max="100" step=".01" required')+
        note('Plan only. Include eggs, feed, transport and other cash you need to spend before deciding what to earmark.'),'plan');
   }
   if(t&&mode==='payment'&&api.post())
     html+=form('Record a supplier payment',field('Payment date','date',day,'date',posting)+cashfield('Amount actually paid (KSh)','amount','')+
       pick('method','Money paid from',[['cash','Cash on hand'],['mpesa','M-Pesa'],['bank','Bank']],'Select payment method',true)+
       field('Payment reference','reference','','text','maxlength="120" required')+
       pick('hatch','Funding source (optional)',plans.filter(p=>p.collected!==null&&cents(p.collected)>cents(p.used)).map(p=>[p.hatch,p.label+' · Collections not yet attributed: '+money(cents(p.collected)-cents(p.used))]),'General farm funds',false)+
       note('Record money you already paid. Do not also enter it as a supplier bill, expense or manual journal.'),'payment','Post payment');
   if(t&&mode==='receive'&&api.post())html+=form('Record the fixed asset as received',
     field('Date received / control passed','date',day,'date',posting)+field('Supplier invoice / delivery reference','reference','','text','maxlength="120" required')+
     note('Use only when the asset qualifies for recognition and has not already been booked. This posts the agreed cost, applies supplier deposits and records the unpaid amount as payable.'),'receive','Post asset receipt');
   if(t&&mode==='reverse'&&api.post()&&latest)html+=form('Reverse the latest asset posting',
     '<input type="hidden" name="event" value="'+esc(latest.id)+'">'+field('Correction posting date','date',day,'date',posting)+
     field('Reason','reference','','text','maxlength="120" required')+note('This creates an opposite journal for '+latest.reference+'. It does not send or refund money.'),'reverse','Post reversal');
   html+=t?button('Back to asset targets','back')+details(t,plans,events):list(data.targets);
   host.innerHTML=html;bind();
  }
  function bind(){
   for(const b of host.querySelectorAll('[data-at]'))b.onclick=()=>{
     if(busy)return;const a=b.dataset.at;status='';pending=null;
     if(a==='refresh'){void load(true);return;}
     if(a==='open'){target=b.dataset.key;mode='';}
     else if(a==='back'){target='';mode='';}
     else if(a==='cancel'){mode='';}
     else if(a==='unplan'){if(confirm('Remove this planned batch allocation?'))void submit('unplan',{hatch:b.dataset.key});return;}
     else {mode=a;if(a==='create')target='';}
     draw();
   };
   const f=host.querySelector('#at-form');if(!f)return;
   f.onsubmit=e=>{e.preventDefault();if(busy)return;
     const action=f.dataset.action, fields=Object.fromEntries(new FormData(f));
     if(f.dataset.confirm&&!confirm('Post this entry to the ERP ledger? No money will be transferred.'))return;
     void submit(action,fields,f);
   };
  }
  async function submit(action,body,f){
   if(busy||!api.active())return;
   const scope=target||null, g=generation, fingerprint=JSON.stringify([action,scope,body]);
   if(!pending||pending.fingerprint!==fingerprint)pending={id:api.id(),fingerprint};
   busy=true;const btn=f?.querySelector('button[type="submit"]');if(btn)btn.disabled=true;
   const info=host.querySelector('#at-status');if(info)info.textContent='Saving…';
   try{
     const id=await api.write({p_id:pending.id,p_action:action,p_target:scope,p_body:body});
     if(!valid(g))return;
     pending=null;target=id;mode='';status='Saved.';busy=false;await load(true);
   }catch(e){if(valid(g)){if(info)info.textContent=e.message||'Save not confirmed. Retry the same entry.';if(btn)btn.disabled=false;}}
   finally{if(valid(g))busy=false;}
  }
  async function load(force=false){
   if(loading||!host||!api.active())return;
   loading=true;const g=generation;if(!force)draw();
   try{const x=await api.read();if(valid(g))data=x;}
   catch(e){if(valid(g))status=(status?status+' ':'')+(e.message||'Could not load assets.');}
   finally{if(valid(g)){loading=false;draw();}}
  }
  return {reset,mount(node){if(!node||host===node)return;host=node;if(data)draw();else void load();}};
 }
 root.TechnestusAssetTargets={make,metrics,cents,money};
})(typeof window==='undefined'?module.exports:window);
