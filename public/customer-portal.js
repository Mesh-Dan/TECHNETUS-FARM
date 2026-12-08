(()=>{
 'use strict';
 const node=document.getElementById('cp-body');
 const mode=document.body.dataset.portalMode;
 if(!node)return;
 const demo=mode==='preview'&&(['localhost','127.0.0.1'].includes(location.hostname)||/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname));
 const fmt=new Intl.NumberFormat('en-KE',{currency:'KES',style:'currency'});
 const date=new Intl.DateTimeFormat('en-KE',{dateStyle:'long',timeZone:'UTC'});
 const price=n=>fmt.format(Number(n)).replace(/^KES\s*/,'KSh ');
 const safe=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
 const dates=x=>/^\d{4}-\d{2}-\d{2}$/.test(String(x))&&!isNaN(Date.parse(x))?date.format(new Date(x+'T00:00:00Z')):'Not scheduled';
 const type={deposit:'Deposit received',refund:'Deposit refunded',balance:'Balance payment received',pickup:'Pickup payment received'};
 const method={cash:'Cash',mpesa:'M-Pesa',bank:'Bank'};
 const state={booked:'Booking confirmed',ready:'Ready for pickup',collected:'Collected'};
 let token='',generation=0;
 const invalid='This order link is invalid, expired or no longer active. Ask Technestus for a new one.';
 function message(text,again=false){
   document.body.classList.remove('cp-printing');
   node.innerHTML='<section class="cp-panel"><h1>Your chick order</h1><p>'+safe(text)+'</p>'+
     (again?'<button id="cp-retry" type="button">Try again</button>':'')+'</section>';
   const retry=document.getElementById('cp-retry');if(retry)retry.onclick=()=>void load();
 }
 function receipt(order,r){
   return '<section class="cp-panel cp-receipt" id="cp-receipt"><h1>'+safe(type[r.kind]||'Payment record')+'</h1>'+
     '<p><strong>Receipt:</strong> '+safe(r.receipt)+'</p><p><strong>Order:</strong> '+safe(order.order)+'</p>'+
     '<p><strong>Date:</strong> '+safe(dates(r.date))+'</p><p><strong>Amount:</strong> '+safe(price(r.amount))+'</p>'+
     (method[r.method]?'<p><strong>Method:</strong> '+safe(method[r.method])+'</p>':'')+
     '<p class="cp-muted">Technestus payment acknowledgement. Not a tax invoice.'+(demo?' Sample only.':'')+'</p>'+
     '<div class="cp-actions"><button type="button" id="cp-print-receipt">Print / save PDF</button><button type="button" id="cp-back-receipt">Back to order</button></div></section>';
 }
 function show(order){
   if(!order||!Object.hasOwn(state,order.status)||!Array.isArray(order.receipts)||!Number.isFinite(Number(order.balance))){message(invalid);return;}
   document.body.classList.remove('cp-printing');
   node.innerHTML='<div id="cp-order"><section class="cp-panel"><div class="cp-summary"><h1>Your chick order</h1><span class="cp-status">'+state[order.status]+'</span></div>'+
     '<p><strong>Order:</strong> '+safe(order.order)+'</p><p><strong>Chicks:</strong> '+safe(order.quantity)+'</p>'+
     '<p><strong>'+(order.status==='collected'?'Collected on':'Planned pickup')+':</strong> '+safe(dates(order.pickupDate))+'</p>'+
     (order.pickupInstructions?'<p class="cp-note"><strong>Pickup instructions</strong><br>'+safe(order.pickupInstructions)+'</p>':'')+'</section>'+
     '<section class="cp-panel"><h2>Payment summary</h2><div class="cp-amounts">'+[
      ['Order total',order.total],['Deposit (net of refunds)',order.deposit],['Received',order.received],['Balance due',order.balance]
     ].map(([k,v])=>'<div><span>'+k+'</span><strong>'+safe(price(v))+'</strong></div>').join('')+'</div>'+
     '<p class="cp-muted">Only payments recorded by Technestus appear here. This page does not take payments.</p></section>'+
     '<section class="cp-panel"><h2>Payment receipts</h2>'+
     (order.receipts.length?'<ul class="cp-list">'+order.receipts.map((r,i)=>'<li><div><strong>'+safe(type[r.kind]||'Payment record')+' · '+safe(price(r.amount))+'</strong><p class="cp-muted">'+safe(dates(r.date))+'</p></div><button type="button" data-index="'+i+'">View receipt</button></li>').join('')+'</ul>':
       '<p>No recorded payments yet.</p>')+'</section>'+
     (!demo?'<p class="cp-meta cp-muted">Keep your private link to yourself. To reopen later, use the original link from Technestus.</p><div class="cp-actions"><button type="button" id="cp-refresh">Refresh order</button></div>':'')+'</div><div id="cp-single"></div>';
   const refresh=document.getElementById('cp-refresh');if(refresh)refresh.onclick=()=>void load();
   for(const b of node.querySelectorAll('[data-index]'))b.onclick=()=>{
     document.body.classList.add('cp-printing');
     const single=document.getElementById('cp-single');single.innerHTML=receipt(order,order.receipts[Number(b.dataset.index)]);
     const content=document.getElementById('cp-order');content.hidden=true;
     document.getElementById('cp-print-receipt').onclick=()=>window.print();
     document.getElementById('cp-back-receipt').onclick=()=>{single.replaceChildren();content.hidden=false;document.body.classList.remove('cp-printing');b.focus();};
     document.getElementById('cp-print-receipt').focus();
   };
 }
 async function load(){
   const c=window.TECHNESTUS_PORTAL_CONFIG;
   if(!token||!c?.url||!c?.key){message(invalid);return;}
   const shot=++generation, ctrl=new AbortController(), expires=setTimeout(()=>ctrl.abort(),10000);
   message('Loading your order…');
   try{
     const url=new URL('/rest/v1/rpc/technestus_customer_order',c.url);
     if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co'))throw Error();
     const res=await fetch(url,{method:'POST',headers:{apikey:c.key,'Content-Type':'application/json'},
       body:JSON.stringify({p_token:token}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:ctrl.signal});
     if(shot!==generation)return;
     if(!res.ok)throw Error();
     const order=await res.json();
     if(shot===generation)show(order);
   }catch{if(shot===generation)message('Could not load your order. Check your connection and try again.',true);}
   finally{clearTimeout(expires);}
 }
 if(demo){
   const demoOrder={order:'TN-SAMPLE',status:'ready',pickupDate:'2026-12-19',pickupInstructions:'Sample only: collect at the farm gate. Bring your order number.',
     quantity:50,total:5000,deposit:1000,received:1000,balance:4000,
     receipts:[{receipt:'TNP-SAMPLE-1',kind:'deposit',amount:1000,date:'2026-12-08',method:'mpesa'}]};
   document.getElementById('cp-preview-controls').hidden=false;
   for(const b of document.querySelectorAll('[data-example]'))b.onclick=()=>{
     if(b.dataset.example==='expired')return message(invalid);
     const d={...demoOrder,status:b.dataset.example};
     if(d.status==='collected'){d.received=5000;d.balance=0;d.pickupInstructions='';d.receipts=[...d.receipts,{receipt:'TNP-SAMPLE-2',kind:'pickup',date:d.pickupDate,amount:4000,method:'cash'}];}
     show(d);
   };
   show(demoOrder);
 }else if(mode==='live'){
   const fromHash=location.hash.slice(1);
   if(location.hash){try{history.replaceState(null,'',location.pathname);}catch{message(invalid);return;}}
   if(!/^[0-9a-f]{64}$/.test(fromHash)){message(invalid);return;}
   token=fromHash;
   window.addEventListener('pagehide',()=>{generation++;token='';node.replaceChildren();});
   window.addEventListener('pageshow',e=>{if(e.persisted)message(invalid);});
   void load();
 }else{message('The sample order is available only in preview.');}
})();
