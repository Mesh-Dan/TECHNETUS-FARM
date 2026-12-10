(function(root){
'use strict';
const saleName=r=>r.saleRef||'SALE-'+String(r.id);
const validSource=x=>x&&['farm','supplier'].includes(x.kind)&&/^\d+$/.test(String(x.id))&&Number(x.quantity)>0;
const links=r=>Array.isArray(r.saleSources)?r.saleSources.filter(validSource):[];
const resolved=r=>links(r).reduce((sum,x)=>sum+Number(x.quantity),0)===Number(r.quantity)&&links(r).length>0;
const channel=r=>r.saleChannel==='direct'?'Direct sale':r.reservation_id?'Reservation pickup':'Older sale';
root.TechnestusSaleLinks={saleName,links,resolved,channel};
if(typeof document==='undefined')return;
let pending=null;
const active=()=>sessionUser?.id;
const canDirect=()=>Boolean(active()&&canWrite('sales')&&canView('birds'));
const close=()=>closeModal();
const todayKE=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const num=(name,label,attr='')=>`<div class="field"><label for="tsl-${name}">${label}</label><input id="tsl-${name}" name="${name}" type="number" ${attr}></div>`;
const allowed=['Sale links:','Duplicate check:','Sales edit and Farm','Farm and Sales','Review the sale','Choose up to','Choose a Bird Stock','Enter an actual supplier','Enter at least','Record the batch unit cost','The stock batch','The batch needs','The assigned flock','Not enough','Choose a supplier lot','Use each supplier lot','The assigned supplier','Confirm the actual','Confirm that outsourced','Supplier stock was','Could not prepare','Could not link','Could not complete','This month is closed','The selected bird'];
function report(id){
 if(!canView('sales'))return;
 const row=(db.sales||[]).find(x=>String(x.id)===String(id));if(!row)return;
 const ss=links(row);
 const sourceMarkup=ss.length?`<div class="scroll"><table><thead><tr><th>Batch</th><th>Source</th><th>Breed</th><th>Birds</th><th>Age at sale</th></tr></thead><tbody>${ss.map(x=>`<tr><td>${esc(x.batch)}</td><td>${x.kind==='farm'?'Bird Stock':'Received supplier lot'}</td><td>${esc(x.breed||'Not recorded')}</td><td>${esc(x.quantity)}</td><td>${x.ageDays==null?'Not recorded':esc(x.ageDays)+' days'}</td></tr>`).join('')}</tbody></table></div>`:
   row.farmStockId?`<p>Earlier stock link: ${esc((db.birds||[]).find(x=>String(x.id)===String(row.farmStockId))?.batch||'Bird Stock #'+row.farmStockId)}. This sale predates detailed source records.</p>`:
   '<p>The source batch was not recorded on this older sale. Do not enter the sale again to add a link.</p>';
 openModal('Sale links',`<p><strong>${esc(saleName(row))}</strong> · ${channel(row)} · ${esc(row.date||'Date not recorded')}</p>
 <p>Customer: ${esc(row.customer||'Not recorded')} · ${esc(row.quantity)} birds · ${esc(cash(row.total))}</p>
 ${row.reservation_id&&row.saleChannel!=='direct'?`<p>Linked reservation: #${esc(row.reservation_id)}</p>`:''}
 ${row.invoice?`<p>Linked invoice: ${esc(row.invoice)}</p>`:''}
 ${sourceMarkup}
 <p>Accounting uses the same sale reference. Opening this view does not post another sale.</p>
 ${row.reservation_id&&row.saleChannel!=='direct'&&typeof root.openTechnestusSharedReservations==='function'?'<button type="button" class="secondary" id="tsl-open-res">Open linked reservation</button> ':''}
 <button type="button" class="secondary" id="tsl-close">Close</button>`);
 document.querySelector('#tsl-close').onclick=close;
 const b=document.querySelector('#tsl-open-res');
 if(b)b.onclick=()=>{close();root.openTechnestusSharedReservations(null,String(row.reservation_id));};
}
root.technestusViewSaleLinks=report;
function direct(){
 if(!canDirect())return alert('Sales edit and Farm view are required. Connect and refresh before saving.');
 const owner=active(), formId=String(uid());
 if(pending?.owner===owner)return alert('A direct sale save is running. Wait for confirmation before opening another.');
 const farm=canWrite('birds')?(db.birds||[]).filter(x=>Number(x.quantity)>0):[];
 const opt=farm.map(x=>`<option value="${esc(x.id)}">${esc(x.batch||'Bird Stock #'+x.id)} · ${esc(x.breed||'')} · ${esc(x.quantity)} on hand</option>`).join('');
 const customers=(db.customers||[]).map(x=>`<option value="${esc(x.name)}"></option>`).join('');
 openModal('Record direct sale',`<form id="tsl-direct">
  <p>Use this for a new walk-in sale only. If the customer already booked the birds, confirm pickup from Shared reservations instead.</p>
  <div class="fields">
   <div class="field"><label for="tsl-customer">Customer</label><input id="tsl-customer" name="customer" required maxlength="120" list="tsl-customers"><datalist id="tsl-customers">${customers}</datalist></div>
   <div class="field"><label for="tsl-date">Actual sale date</label><input id="tsl-date" name="date" type="date" required value="${todayKE()}" max="${todayKE()}"></div>
   <div class="field"><label for="tsl-stock">Bird Stock batch</label><select id="tsl-stock" name="stock"><option value="">No farm birds</option>${opt}</select></div>
   ${num('stockQty','Farm birds sold','min="0" step="1" max="1000000" value="0"')}
   ${num('price','Selling price per bird (KSh)','min="0.01" step="0.01" required')}
   ${num('paid','Amount received now (KSh)','min="0" step="0.01" value="0" required')}
   <div class="field"><label for="tsl-method">Payment method</label><select id="tsl-method" name="method"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option><option value="bank">Bank transfer</option></select></div>
   ${num('cost','Extra delivery or selling cost (KSh)','min="0" step="0.01" value="0" required')}
  </div>
  <div class="field"><label for="tsl-invoice">Existing invoice (optional)</label><select id="tsl-invoice" name="invoice"><option value="">No existing invoice</option></select>
   <small>If you already invoiced this customer for these birds, link that invoice instead of counting the sale twice.</small></div>
  <h4>Received supplier batches</h4><p id="tsl-lots-note" role="status">Loading supplier batches…</p>
  <div id="tsl-lots"></div><button type="button" id="tsl-add" class="secondary" disabled>Add supplier batch</button>
  <p id="tsl-total"></p><p id="tsl-result" role="alert"></p>
  <div class="toolbar"><button type="submit" id="tsl-save">Record sale</button><button type="button" class="secondary" id="tsl-cancel">Cancel</button></div>
  </form>`);
 const f=document.querySelector('#tsl-direct'), msg=f.querySelector('#tsl-result'), add=f.querySelector('#tsl-add');
 const box=f.querySelector('#tsl-lots'), save=f.querySelector('#tsl-save');
 const field=k=>f.elements.namedItem(k);
 let lots=[], next=0, requestId=formId, previousKey=null, uncertain=false;
 const rows=()=>[...box.querySelectorAll('[data-lot-line]')];
 const total=()=>Number(field('stockQty').value||0)+rows().reduce((sum,r)=>sum+Number(r.querySelector('input').value||0),0);
 const refreshTotal=()=>{const n=total();f.querySelector('#tsl-total').textContent=n+' birds · '+cash(n*Number(field('price').value||0));};
 f.addEventListener('input',refreshTotal);f.addEventListener('change',refreshTotal);refreshTotal();
 const refreshInvoices=()=>{
   const target=field('invoice'), prior=target.value, client=field('customer').value.trim().toLowerCase();
   const choices=client?(db.invoices||[]).filter(r=>String(r.customer||'').trim().toLowerCase()===client):[];
   target.innerHTML='<option value="">No existing invoice</option>'+choices.map(x=>`<option value="${esc(x.number)}">${esc(x.number)} · ${esc(cash(x.amount))}</option>`).join('');
   if(choices.some(x=>x.number===prior))target.value=prior;
 };
 field('customer').addEventListener('input',refreshInvoices);
 f.querySelector('#tsl-cancel').onclick=()=>{if(!pending)close();};
 add.onclick=()=>{
   if(!lots.length||rows().length>=10||pending)return;
   const el=document.createElement('div');el.className='fields';el.dataset.lotLine='';const k=++next;
   el.innerHTML=`<div class="field"><label for="tsl-lot-${k}">Supplier batch</label><select id="tsl-lot-${k}" required><option value="">Choose a received lot</option>${lots.map(x=>`<option value="${esc(x.id)}">${esc(x.batch)} · ${esc(x.breed||'')} · ${esc(x.available)} available</option>`).join('')}</select></div>
   <div class="field"><label for="tsl-lot-qty-${k}">Birds from this lot</label><input id="tsl-lot-qty-${k}" type="number" min="1" step="1" max="1000000" required></div><div class="field"><button type="button" class="secondary">Remove lot</button></div>`;
   el.querySelector('button').onclick=()=>{if(!pending){el.remove();refreshTotal();}};box.append(el);
 };
 void (async()=>{try{
    const {data,error}=await supabaseClient.rpc('technestus_direct_sale_lots');
    if(owner!==active()||!f.isConnected)return;
    if(error||!Array.isArray(data))throw Error('Could not load received lots.');
    lots=data;add.disabled=!lots.length;
    f.querySelector('#tsl-lots-note').textContent=lots.length?'Add each received batch and the quantity supplied.':'No supplier batches have birds available. Receive the supplier lot first in Batch Sales & Profit.';
 }catch{if(owner===active()&&f.isConnected)f.querySelector('#tsl-lots-note').textContent='Could not load supplier batches. Reopen this form to retry.';}})();
 f.onsubmit=async e=>{
   e.preventDefault();
   if(owner!==active()||!canDirect()||pending)return;
   const args={p_stock:field('stock').value||null,p_stock_qty:Number(field('stockQty').value||0),
     p_lots:rows().map(r=>({lot:r.querySelector('select').value,quantity:Number(r.querySelector('input').value)})),
     p_date:field('date').value,p_price:Number(field('price').value),p_customer:field('customer').value.trim(),
     p_paid:Number(field('paid').value||0),p_method:field('method').value,p_delivery_cost:Number(field('cost').value||0),p_invoice:field('invoice').value||null};
   const count=total(), amount=count*args.p_price;
   if(!args.p_customer||!args.p_date||count<=0||!Number.isInteger(count)||args.p_price<=0||args.p_paid<0||args.p_paid>amount||
      Boolean(args.p_stock)!==Boolean(args.p_stock_qty)||args.p_lots.some(x=>!x.lot||!Number.isInteger(x.quantity)||x.quantity<=0)||
      new Set(args.p_lots.map(x=>x.lot)).size!==args.p_lots.length)
     return msg.textContent='Choose the actual batches and whole quantities. Cash received cannot exceed the sale total.';
   const sig=root.TechnestusDuplicates?.sale;
   const candidate={customer:args.p_customer,date:args.p_date,quantity:count,total:Math.round(amount*100)/100};
   const fingerprint=JSON.stringify(args);
   const similar=sig&&sig(candidate)&&[...db.sales,...db.invoices].find(x=>sig(x)===sig(candidate)&&(!args.p_invoice||x.number!==args.p_invoice));
   if(fingerprint!==previousKey&&similar&&!confirm('A similar sale or invoice already exists for this customer. Check the existing record. Continue only if this is a separate sale.'))return;
   if(uncertain&&previousKey!==fingerprint)return msg.textContent='The previous save was not confirmed. Restore the original details to retry safely or refresh Sales before recording a different sale.';
   if(previousKey&&previousKey!==fingerprint)requestId=String(uid());
   previousKey=fingerprint;
   save.disabled=true;msg.textContent='Saving the sale and its batch links…';
   const token={owner};pending=token;
   try{
     const {data,error}=await supabaseClient.rpc('technestus_record_direct_sale',{p_id:requestId,...args});
     if(owner!==active()||!f.isConnected)return;
     if(data?.status==='conflict')return msg.textContent='This reference has other details. Refresh Sales and check before trying again.';
     if(error||data?.status!=='ok'){
       const validation=allowed.some(k=>error?.message?.startsWith(k));
       uncertain=!validation;
       msg.textContent=validation?error.message:'Save not confirmed. Check Sales before starting another entry. Retrying this form unchanged uses the same reference.';
       return;
     }
     close();
     const synced=await refreshFarmRecords(true);
     if(owner!==active())return;
     if(synced){go('sales');report(data.saleId);}
     else alert('Sale saved as SALE-'+data.saleId+'. Refresh Sales to see the batch links; do not enter it again.');
   }catch{uncertain=true;if(owner===active()&&f.isConnected)msg.textContent='Save not confirmed. Retry with the same details or refresh Sales before starting another entry.';}
   finally{if(pending===token)pending=null;save.disabled=false;}
 };
}
root.technestusOpenDirectSale=direct;
const newBefore=newRecord;
newRecord=function(module){if(module==='sales')return direct();return newBefore(module);};
const renderBefore=render;
render=function(){
 const out=renderBefore();
 if(page!=='sales'||!canView('sales'))return out;
 const main=document.getElementById('main');
 const add=main.querySelector('button[onclick="newRecord(\'sales\')"]'); // not the Shared reservations screen
 if(!add)return out;
 add.textContent='＋ Record direct sale';add.disabled=!canDirect();
 const grid=main.querySelector('table');if(!grid)return out;
 const note=document.createElement('p');note.className='note';note.textContent='Reserved birds: open Shared reservations and confirm the existing pickup. Direct birds: select the Bird Stock or received supplier batch.';
 grid.closest('.panel')?.before(note);
 const headings=grid.querySelector('thead tr');
 headings?.lastElementChild?.insertAdjacentHTML('beforebegin','<th>Batch linkage</th>');
 const empty=grid.querySelector('td.empty');if(empty)empty.colSpan++;
 for(const row of grid.querySelectorAll('tbody tr')){
   const action=row.querySelector('button[onclick^="editRecord"]');
   const id=action?.getAttribute('onclick')?.match(/,(\d+)\)$/)?.[1];
   if(!id)continue;
   const r=db.sales.find(x=>String(x.id)===id);if(!r)continue;
   const status=document.createElement('td');
   status.textContent=resolved(r)?links(r).map(x=>x.batch).join(', '):r.reservation_id?'Earlier linked sale':'Source not linked';
   const actions=row.lastElementChild;actions.before(status);
   if(r.reservation_id)actions.replaceChildren();
   const detail=document.createElement('button');detail.type='button';detail.className='secondary';
   detail.textContent='View sale links';detail.onclick=()=>report(id);actions.prepend(detail);
 }
 return out;
};
})(typeof window==='undefined'?globalThis:window);
