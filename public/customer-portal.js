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
 const ages=[['1–3 days',1,3],['1 week',7,7],['2 weeks',14,14],['3 weeks',21,21],['About 1 month',28,31],['Other age',0,0]];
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
     '<p><strong>'+(order.status==='collected'?(order.delivery?'Fulfilled on':'Collected on'):(order.delivery?'Planned delivery':'Planned pickup'))+':</strong> '+safe(dates(order.status==='collected'?order.pickupDate:(order.deliveryDate||order.pickupDate)))+'</p>'+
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
 function quotation(model,change){
   const req=model.request, q=model.quote;
   const ageLabel=req?(req.minAge===req.maxAge?req.minAge+' days':req.minAge+'–'+req.maxAge+' days'):'';
   const modeLabel=x=>x==='delivery'?'Delivery':'Farm pickup';
   if(model.status==='accepted'&&model.order){
     const visible=q?.method==='delivery'?{...model.order,delivery:true,deliveryDate:model.order.pickupDate}:model.order;
     show(visible);
     const h=document.querySelector('#cp-order .cp-panel');
     h?.insertAdjacentHTML('beforeend','<p><strong>Product:</strong> '+safe(req.product)+' · '+safe(ageLabel)+'</p>');
     return;
   }
   node.innerHTML='<section class="cp-panel"><h1>Order / quotation request</h1>'+
     (model.status==='invited'?'<p>Choose the product and age you want, then request a quotation. This does not reserve chicks.</p>'+
      '<form id="cp-request" class="cp-form"><label>Your name<input name="customer" maxlength="100" minlength="2" required></label>'+
      '<label>Product<select name="product" required><option value="">Choose a product</option>'+model.products.map(x=>'<option>'+safe(x)+'</option>').join('')+'</select></label>'+
      '<label>Chick age<select name="age" required>'+ages.map(([x],i)=>'<option value="'+i+'">'+x+'</option>').join('')+'</select></label>'+
      '<div id="cp-exact-wrap" hidden><label>Exact age in days<input name="days" type="number" min="0" max="365" step="1" value="0"></label></div>'+
      '<label>Quantity<input name="quantity" type="number" min="1" max="99999" step="1" required></label>'+
      '<label>How will you receive the order?<select name="method"><option value="pickup">Farm pickup</option><option value="delivery">Delivery</option></select></label>'+
      '<button type="submit">Request quotation</button></form>':
      '<p><strong>'+safe(req?.product)+'</strong> · '+safe(ageLabel)+' · '+safe(req?.quantity)+' chicks</p>'+
      (model.status==='requested'?'<p>Request received. Technestus will check stock or supplier availability. Reopen this same link for the quote.</p>':
        '<h2>Quotation</h2><p>'+safe(modeLabel(q?.method))+' · '+safe(dates(q?.date))+'</p>'+
        '<p>Price per chick: '+safe(price(q?.price))+'<br><strong>Total: '+safe(price(q?.total))+'</strong>'+(q?.method==='delivery'?' (delivery included)':'')+'</p>'+
        (q?.instructions?'<p class="cp-note">'+safe(q.instructions)+'</p>':'')+
        (model.expired?'<p>This quotation expired. Ask Technestus to update it.</p>':'<p>Stock is held until '+safe(new Date(model.holdUntil).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'}))+' Kenya time.</p><button type="button" id="cp-accept">Confirm this order</button>')))+
     '<p id="cp-quote-error" role="status"></p><div class="cp-actions"><button type="button" id="cp-quote-refresh">Refresh quotation</button></div></section>';
   async function next(action,data,button){
     button.disabled=true;
     try{
       const response=await change(action,model.revision,data);
       if(response?.error){const target=document.getElementById('cp-quote-error');if(target)target.textContent=response.error;return;}
       if(!response){message(invalid);return;}
       quotation(response,change);
     }catch{const target=document.getElementById('cp-quote-error');if(target)target.textContent='Could not confirm the update. Refresh before retrying.';}
     finally{button.disabled=false;}
   }
   const f=document.getElementById('cp-request');
   if(f){
     f.elements.age.onchange=()=>{document.getElementById('cp-exact-wrap').hidden=f.elements.age.value!=='5';};
     f.onsubmit=e=>{e.preventDefault();const a=ages[Number(f.elements.age.value)], custom=Number(f.elements.days.value);
       void next('submit',{customer:f.elements.customer.value,product:f.elements.product.value,quantity:Number(f.elements.quantity.value),
         minAge:f.elements.age.value==='5'?custom:a[1],maxAge:f.elements.age.value==='5'?custom:a[2],method:f.elements.method.value},f.querySelector('button'));
     };
   }
   const accept=document.getElementById('cp-accept');if(accept)accept.onclick=()=>{if(confirm('Confirm this order at the quoted total and date?'))void next('accept',{},accept);};
   const refresh=document.getElementById('cp-quote-refresh');if(refresh)refresh.onclick=()=>void next('read',{},refresh);
 }
 async function call(method,body,signal){
   const c=window.TECHNESTUS_PORTAL_CONFIG,url=new URL('/rest/v1/rpc/'+method,c.url);
   if(url.protocol!=='https:'||!url.hostname.endsWith('.supabase.co'))throw Error();
   const res=await fetch(url,{method:'POST',headers:{apikey:c.key,'Content-Type':'application/json'},body:JSON.stringify(body),
     credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal});
   if(!res.ok)throw Error();
   return res.json();
 }
 async function quoteAction(action,revision,data){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
   try{return await call('technestus_customer_quote_guest',{p_token:token,p_action:action,p_revision:revision,p_data:data},controller.signal);}
   finally{clearTimeout(timer);}
 }
 async function load(){
   const c=window.TECHNESTUS_PORTAL_CONFIG;
   if(!token||!c?.url||!c?.key){message(invalid);return;}
   const shot=++generation, ctrl=new AbortController(), expires=setTimeout(()=>ctrl.abort(),10000);
   message('Loading your order…');
   try{
     const quote=await quoteAction('read',null,{});
     if(shot!==generation)return;
     if(quote){quotation(quote,quoteAction);return;}
     const order=await call('technestus_customer_order',{p_token:token},ctrl.signal);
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
   const trial=document.querySelector('[data-example="request"]');
   const mock={status:'invited',revision:0,products:['Improved Kienyeji','Sasso (sample)']};
   async function simulate(action,rev,body){
     if(action==='submit'){
       mock.status='requested';mock.request=body;mock.revision++;
       document.querySelector('[data-example="quote"]').disabled=false;
     }else if(action==='accept'&&mock.status==='quoted'){
       mock.status='accepted';mock.revision++;
       mock.order={...demoOrder,status:'booked',quantity:mock.request.quantity,total:mock.quote.total,deposit:0,received:0,balance:mock.quote.total,receipts:[]};
     }
     return mock;
   }
   if(trial)trial.onclick=()=>quotation(mock,simulate);
   const quote=document.querySelector('[data-example="quote"]');
   if(quote)quote.onclick=()=>{
     if(mock.status!=='requested')return;
     mock.status='quoted';mock.revision++;
     const price=145;
     mock.quote={date:'2026-12-19',price,total:mock.request.quantity*price,method:mock.request.method,instructions:'Sample only: pickup or delivery as selected.'};
     mock.holdUntil=new Date(Date.now()+86400000).toISOString();
     quote.disabled=true;quotation(mock,simulate);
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
