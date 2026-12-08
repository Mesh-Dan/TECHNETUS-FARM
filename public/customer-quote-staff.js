(()=>{
 'use strict';
 const live=location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_CUSTOMER_PORTAL===true);
 if(!live)return;
 const s=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const statuses={invited:'Link issued',requested:'Needs quotation',quoted:'Waiting for customer',accepted:'Customer confirmed',withdrawn:'Withdrawn'};
 function endpoint(){
   try{const u=new URL(window.TECHNESTUS_CUSTOMER_PORTAL_URL);
     if(u.protocol==='https:'&&u.origin!==location.origin&&u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password)return u;
   }catch{}
   return null;
 }
 const money=x=>'KSh '+Number(x).toLocaleString('en-KE',{maximumFractionDigits:2});
 const see=()=>Boolean(endpoint()&&sessionUser&&userProfile?.active===true&&page==='sales'&&canView('sales'));
 const edit=()=>see()&&canWrite('sales');
 window.technestusCanOpenQuotations=see;
 window.technestusOpenQuotations=function(){
   if(!see())return;
   const owner=sessionUser.id,url=endpoint();
   openModal('Customer requests & quotations','<section id="cq-staff"><p>Send a private request link. Quote only after checking the batch and confirming any outside supply. The customer confirms on the same link.</p><div id="cq-staff-body" role="status">Loading requests…</div></section>');
   const box=document.getElementById('cq-staff-body');
   const on=()=>box?.isConnected&&owner===sessionUser?.id&&see()&&document.getElementById('modal')?.classList.contains('show');
   let snapshot=null,selected=null,busy=false,privateLink='',note='';
   const errWords=['Enter up to','Enter a product','Check the date','Check the quote','Farm view','Choose a recorded','The stock batch','The batch needs','The assigned flock','Not enough unreserved'];
   async function rpc(name,args){const {data,error}=await supabaseClient.rpc(name,args);if(error)throw error;return data;}
   async function refresh(){if(!on())return;try{snapshot=await rpc('technestus_customer_quote_queue');}catch{note='Could not read customer requests.';}draw();}
   async function change(action,id,revision,data){
     if(!on()||!edit()||busy)return;
     busy=true;note='';
     for(const b of box.querySelectorAll('button'))b.disabled=true;
     try{
       const r=await rpc('technestus_customer_quote_staff',{p_action:action,p_id:id,p_revision:revision,p_data:data});
       if(!on())return;
       if(!r?.ok){note=r?.reason||'Update could not be confirmed.';return;}
       selected=null;
       if(action==='invite'&&/^[0-9a-f]{64}$/.test(r.token||'')){
          const out=new URL(url);out.hash=r.token;privateLink=out.href;
          note='Request link created. Copy it now; it is not sent automatically.';
       }else{privateLink='';note=action==='quote'?'Quotation ready on the customer’s link. Proposed farm stock is held until they confirm or it expires.':'Request link withdrawn.';}
       try{snapshot=await rpc('technestus_customer_quote_queue');}catch{}
     }catch(e){if(on())note=errWords.some(x=>e?.message?.startsWith(x))?e.message:'Update could not be confirmed. Refresh before retrying.';}
     finally{
       busy=false;if(on()){
         if(selected&&note){const feedback=box.querySelector('#cq-error');if(feedback)feedback.textContent=note;for(const b of box.querySelectorAll('button'))b.disabled=false;}
         else draw();
       }
     }
   }
   function draw(){
     if(!on())return;
     const rows=Array.isArray(snapshot?.rows)?snapshot.rows:[], stock=Array.isArray(snapshot?.stock)?snapshot.stock:[];
     const q=rows.find(r=>r.id===selected), request=q?.request;
     const usable=edit()&&!busy;
     box.innerHTML='<p id="cq-error" role="status">'+s(note)+'</p>'+
       '<button type="button" class="secondary" id="cq-refresh">Refresh requests</button>'+
       (usable?'<form id="cq-invite"><label>Products / breeds offered on this link (one per line; use the Bird Stock breed names)</label>'+
       '<textarea name="products" rows="3" maxlength="1000" required placeholder="Improved Kienyeji"></textarea><button type="submit">Create private request link</button></form>':'')+
       (privateLink?'<p><label for="cq-url">Private request link (shown once)</label><input id="cq-url" readonly spellcheck="false"><button id="cq-copy" type="button">Copy link</button></p>':'')+
       (q&&request&&usable?'<form class="panel" id="cq-offer"><h3>Quotation for '+s(request.customer)+'</h3>'+
        '<p>'+s(request.quantity)+' × '+s(request.product)+' · '+s(request.minAge)+'–'+s(request.maxAge)+' days at handover.</p>'+
        '<div class="fields"><label>Planned delivery / pickup date<input type="date" name="date" required value="'+s(q.offer?.date||'')+'"></label>'+
        '<label>Method<select name="method"><option value="pickup">Farm pickup</option><option value="delivery" '+((q.offer?.method||request.method)==='delivery'?'selected':'')+'>Delivery</option></select></label>'+
        '<label>Price per chick (KSh, include delivery if quoted)<input type="number" name="price" min=".01" max="9999999" step=".01" required value="'+s(q.offer?.price||'')+'"></label>'+
        '<label>Farm batch<select name="stock"><option value="">Choose if supplying from farm</option>'+stock.filter(b=>String(b.breed||'').trim().toLowerCase()===String(request.product).trim().toLowerCase()).map(b=>
        '<option value="'+s(b.id)+'" '+(b.id===q.stock?'selected':'')+'>'+s(b.label||b.id)+' · '+s(b.count)+' recorded on hand · hatched '+s(b.born||'unknown')+'</option>').join('')+'</select></label>'+
        '<label>Chicks sourced outside<input type="number" name="outside" min="0" max="'+s(request.quantity)+'" step="1" value="'+s(q.offer?.outside||0)+'" required></label>'+
        '<label>Outside cost per chick (KSh, internal)<input type="number" name="outPrice" min="0" step=".01" value="0"></label>'+
        '<label>Delivery cost estimate (KSh, internal only)<input type="number" name="deliveryEstimate" min="0" step=".01"></label>'+
        '<label>Instructions customer can see<textarea name="instructions" maxlength="300">'+s(q.offer?.instructions||'')+'</textarea></label></div>'+
        '<p><label><input name="supplierConfirmed" type="checkbox"> Supplier has confirmed the quantity if sourcing outside</label></p>'+
        '<p><label><input name="inHand" type="checkbox"> Outside birds are already in hand and the cost entered is final</label></p>'+
        '<p id="cq-list-price" role="status"></p><button type="button" class="secondary" id="cq-apply-list-price" hidden>Use list price</button>'+
        '<p id="cq-break-even" role="status"></p><p class="note" id="cq-total"></p><button type="submit">Make quotation available to buyer</button> '+
        '<button type="button" class="secondary" id="cq-back">Back to list</button></form>':'')+
       '<div class="scroll"><table><thead><tr><th>Customer / request</th><th>Product and age</th><th>Quantity</th><th>Status</th><th>Action</th></tr></thead>'+
       '<tbody>'+rows.map(r=>{
         const exp=r.expires&&Date.parse(r.expires)<=Date.now(), hold=r.hold&&Date.parse(r.hold)<=Date.now();
         const label=exp?'Link expired':(r.stage==='quoted'&&hold?'Quote expired':statuses[r.stage]||r.stage);
         return '<tr><td>'+s(r.request?.customer||'Request '+r.id)+'</td><td>'+s(r.request?.product||'—')+(r.request?' · '+s(r.request.minAge)+'–'+s(r.request.maxAge)+' days':'')+
          '</td><td>'+s(r.request?.quantity||'—')+'</td><td>'+s(label)+(r.booking?' · TN-'+s(r.booking):'')+
          '</td><td>'+(usable&&!exp&&['requested','quoted'].includes(r.stage)?'<button type="button" data-quote="'+s(r.id)+'">Prepare quotation</button> ':'')+
          (usable&&!exp&&!['accepted','withdrawn'].includes(r.stage)?'<button type="button" class="secondary" data-withdraw="'+s(r.id)+'">Withdraw</button>':'')+'</td></tr>';
       }).join('')+'</tbody></table></div>';
     box.querySelector('#cq-refresh').onclick=()=>{privateLink='';note='';void refresh();};
     const inv=box.querySelector('#cq-invite');
     if(inv)inv.onsubmit=e=>{e.preventDefault();const products=[...new Set(inv.elements.products.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean))];void change('invite',null,null,{products});};
     const field=box.querySelector('#cq-url'), copy=box.querySelector('#cq-copy');
     if(field&&copy){field.value=privateLink;copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);box.querySelector('#cq-error').textContent='Copied. Share it privately with the customer.';}catch{field.focus();field.select();}};}
     const form=box.querySelector('#cq-offer');
     if(form){
       const total=()=>{const p=Number(form.elements.price.value);box.querySelector('#cq-total').textContent=p>0?'Customer total: '+money(p*request.quantity):'Enter the price to see the total.';};
       form.elements.price.oninput=total;total();
       window.technestusPrepareBreedQuote?.(form,request);
       form.onsubmit=e=>{e.preventDefault();const d=new FormData(form);void change('quote',q.id,q.revision,{
        date:d.get('date'),method:d.get('method'),price:Number(d.get('price')),stock:d.get('stock'),outside:Number(d.get('outside')),
        outPrice:Number(d.get('outPrice')),instructions:d.get('instructions'),supplierConfirmed:form.elements.supplierConfirmed.checked,inHand:form.elements.inHand.checked});};
       box.querySelector('#cq-back').onclick=()=>{selected=null;draw();};
     }
     for(const b of box.querySelectorAll('[data-quote]'))b.onclick=()=>{selected=b.dataset.quote;privateLink='';note='';draw();};
     for(const b of box.querySelectorAll('[data-withdraw]'))b.onclick=()=>{const r=rows.find(x=>x.id===b.dataset.withdraw);if(r&&confirm('Withdraw the private link and release any quote hold?'))void change('withdraw',r.id,r.revision,{});};
   }
   void refresh();
 };
})();
