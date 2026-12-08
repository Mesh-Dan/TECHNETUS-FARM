(()=>{
 'use strict';
 const P=window.TechnestusBreedPricing;
 if(!P||!(location.hostname==='technetus-farm.vercel.app'||(['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_CUSTOMER_PORTAL===true)))return;
 const s=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const see=()=>Boolean(sessionUser&&userProfile?.active===true&&page==='sales'&&canView('sales'));
 const edit=()=>see()&&canWrite('sales');
 async function rpc(n,p){const {data,error}=await supabaseClient.rpc(n,p);if(error)throw error;return data;}
 const oldRender=render;
 render=function(){
  const r=oldRender();
  if(see()){
   const bar=document.querySelector('.head .toolbar');
   if(bar&&!bar.querySelector('#breed-prices-button')){
    const b=document.createElement('button');b.type='button';b.id='breed-prices-button';b.textContent='Breed & age prices';b.onclick=open;
    bar.append(b);
   }
  }
  return r;
 };
 function open(){
  if(!see())return;
  const user=sessionUser.id;
  openModal('Breed & age price list','<div id="breed-pricing-list">Loading price list…</div>');
  const host=document.getElementById('breed-pricing-list');
  const alive=()=>host?.isConnected&&sessionUser?.id===user&&see()&&document.getElementById('modal')?.classList.contains('show');
  let rows=[], selected=null, message='', isBusy=false;
  async function refresh(){
   try{const data=await rpc('technestus_breed_prices_read'); if(alive()){rows=Array.isArray(data)?data:[];draw();}}
   catch{if(alive())host.textContent='Could not load the price list.';}
  }
  async function change(action, fields){
   if(isBusy||!alive()||!edit())return;
   isBusy=true;
   const controls=Array.from(host.querySelectorAll('button'));controls.forEach(b=>b.disabled=true);
   try{
    const o=await rpc('technestus_breed_prices_change',{p_action:action,p_id:selected?.id??null,p_revision:selected?.revision??null,...fields});
    message=o?.status==='ok'?'Price list updated. Existing quotations were not changed.':'The price changed on another device. The list has been refreshed.';
    selected=null;await refresh();
   }catch(e){
    const error=e?.message||'';
    message=/^(Age ranges overlap|Enter a breed)/.test(error)?error:'Could not verify the update.';
    if(alive())host.querySelector('[role=status]').textContent=message;
   }finally{isBusy=false;controls.forEach(b=>b.disabled=false);}
  }
  function draw(){
   if(!alive())return;
   host.innerHTML='<p>Enter the exact breed name used for stock or customer requests. Age ranges are inclusive and cannot overlap for the same breed. No prices are preset.</p>'+
    '<p role="status">'+s(message)+'</p>'+
    (edit()?'<form id="breed-price-form"><h3>'+(selected?'Edit price':'Add price')+'</h3><div class="fields">'+
    '<label>Breed<input name="breed" maxlength="80" required value="'+s(selected?.breed)+'"></label>'+
    '<label>From age (days)<input type="number" name="min" min="0" max="365" step="1" required value="'+s(selected?.min)+'"></label>'+
    '<label>Through age (days)<input type="number" name="max" min="0" max="365" step="1" required value="'+s(selected?.max)+'"></label>'+
    '<label>Price per chick (KSh)<input type="number" name="price" min=".01" max="9999999.99" step=".01" required value="'+s(selected?.price)+'"></label></div>'+
    '<p><button type="submit">Save price</button> '+(selected?'<button type="button" id="breed-price-reset">Cancel edit</button> <button type="button" id="breed-price-remove">Remove price</button>':'')+'</p></form>':'')+
    (rows.length?'<div class="scroll"><table><thead><tr><th>Breed</th><th>Age in days</th><th>Per chick</th>'+(edit()?'<th></th>':'')+'</tr></thead><tbody>'+
    rows.map(r=>'<tr><td>'+s(r.breed)+'</td><td>'+s(r.min)+(r.min===r.max?'':'–'+s(r.max))+'</td><td>'+s(P.money(r.price))+'</td>'+
     (edit()?'<td><button type="button" data-breed-price="'+s(r.id)+'">Edit</button></td>':'')+'</tr>').join('')+'</tbody></table></div>':'<p>No prices have been added.</p>');
   const form=host.querySelector('#breed-price-form');
   if(form)form.onsubmit=e=>{
    e.preventDefault();const d=new FormData(form);
    void change(selected?'update':'add',{p_breed:d.get('breed'),p_min:Number(d.get('min')),p_max:Number(d.get('max')),p_price:Number(d.get('price'))});
   };
   host.querySelectorAll('[data-breed-price]').forEach(b=>b.onclick=()=>{selected=rows.find(r=>r.id===b.dataset.breedPrice);draw();});
   const reset=host.querySelector('#breed-price-reset');if(reset)reset.onclick=()=>{selected=null;draw();};
   const remove=host.querySelector('#breed-price-remove');if(remove)remove.onclick=()=>{if(confirm('Remove this price suggestion? Existing quotations are not changed.'))void change('remove',{});};
  }
  void refresh();
 }
 window.technestusOpenBreedPriceList=open;
 window.technestusPrepareBreedQuote=function(form,request){
   if(!see()||!form||!request)return;
   const price=form.elements.price,outside=form.elements.outside,outPrice=form.elements.outPrice,stock=form.elements.stock,
     delivery=form.elements.deliveryEstimate,method=form.elements.method,supplier=form.elements.supplierConfirmed;
   if(!delivery)return;
   const hint=form.querySelector('#cq-list-price'), status=form.querySelector('#cq-break-even'), apply=form.querySelector('#cq-apply-list-price');
   const user=sessionUser.id,alive=()=>form.isConnected&&sessionUser?.id===user&&see();
   let saved=null, farmCost=null, sequence=0, priceDirty=false;
   function draw(){
    if(!alive())return;
    const e=P.estimate({quantity:request.quantity,outside:outside.value,farmCost,outPrice:outPrice.value,
       supplier:supplier.checked,method:method.value,delivery:delivery.value,price:price.value});
    status.classList.toggle('note',true);
    status.style.fontWeight=e.below?'bold':'';
    status.textContent=e.missing?'Break-even estimate incomplete: '+e.missing.join('; ')+'.':
       (e.below?'Warning: price is below estimated break-even. ':'')+'Estimated direct break-even: '+P.money(e.breakEven)+'/chick'+
       (e.margin!==null?' · Estimated direct margin: '+P.money(e.margin):'')+'. No overheads or accounting entries included.';
   }
   async function farm(){
    const version=++sequence;farmCost=null;draw();
    if(!stock.value)return;
    try{const value=await rpc('technestus_quote_farm_unit_cost',{p_stock:stock.value});if(alive()&&version===sequence){farmCost=value;draw();}}
    catch{if(alive()&&version===sequence)draw();}
   }
   form.addEventListener('input',e=>{if(e.target===price)priceDirty=true;draw();});
   form.addEventListener('change',e=>{if(e.target===stock)void farm();else draw();});
   apply.onclick=()=>{if(saved!==null){price.value=String(saved);price.dispatchEvent(new Event('input',{bubbles:true}));}draw();};
   void rpc('technestus_breed_prices_read').then(rows=>{
    if(!alive())return;
    saved=P.suggest(Array.isArray(rows)?rows:[],request.product,request.minAge,request.maxAge);
    hint.textContent=saved===null?'No single saved price covers the full requested age range. Enter the quote price manually.':
      'Saved list price: '+P.money(saved)+' per chick. The final quote price is editable.';
    apply.hidden=saved===null;
    if(saved!==null&&!price.value&&!priceDirty){price.value=String(saved);price.dispatchEvent(new Event('input',{bubbles:true}));}draw();
   }).catch(()=>{if(alive())hint.textContent='Price list unavailable. The quote can still be entered manually.';});
   void farm();
 };
})();
