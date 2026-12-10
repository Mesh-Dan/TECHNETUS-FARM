(() => {
  'use strict';
  const enabled = location.hostname === 'technetus-farm.vercel.app' ||
    (location.hostname === '127.0.0.1' && window.TECHNESTUS_TEST_SHARED === true) ||
    (location.pathname.endsWith('/reservation-deletion-preview.html') && window.TECHNESTUS_DEMO_RESERVATIONS === true);
  if (!enabled) return;

  const ui = { open:false, owner:null, data:null, error:'', loading:false, writing:false, stockFilter:null };
  const day=()=>{const t=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return t.year+'-'+t.month+'-'+t.day;};
  const money=n=>n===null||n===undefined?'Not calculated':cash(n);
  const cashError=()=> 'The save was not confirmed. Refresh this list before retrying.';
  const linkedUnit=b=>{
    if(!canView('birds')||!b.stock)return null;
    const row=db.birds.find(x=>String(x.id)===String(b.stock)&&x.chainMovementId);
    return row&&Number.isFinite(Number(row.unitCost))?Number(row.unitCost):null;
  };
  const calc=b=>{
    const m=window.technestusReservationEstimate(b),unit=linkedUnit(b);
    if(!m||unit===null||m.own===0||b.stage==='closed')return m;
    const r=n=>Math.round((n+Number.EPSILON)*100)/100;
    const ownCost=r(m.own*unit),total=r(ownCost+m.outCost+m.selling),profit=r(m.revenue-total);
    return {...m,ownCost,total,profit,percentage:m.revenue>0?r(profit/m.revenue*100):null,compareOwn:r(m.revenue-r(b.quantity*unit)-m.selling)};
  };
  const safe=n=>esc(String(n??''));
  const td=v=>'<td>'+safe(v)+'</td>';
  const button=(name,event,id='')=>'<button type="button"'+(event==='remove'?' class="danger"':'')+' data-shared="'+event+'" data-id="'+safe(id)+'">'+safe(name)+'</button>';
  const table=(cols,rows)=>'<div class="scroll"><table><thead><tr>'+cols.map(c=>'<th scope="col">'+safe(c)+'</th>').join('')+'</tr></thead><tbody>'+(rows||'<tr><td colspan="'+cols.length+'" class="empty">No entries.</td></tr>')+'</tbody></table></div>';
  const write=()=>canWrite('sales');
  async function load(){
    if(ui.loading||!ui.open||!sessionUser||!canView('sales'))return;
    const owner=sessionUser.id;ui.loading=true;
    try{
      const {data,error}=await supabaseClient.rpc('technestus_reservations_read');
      if(owner!==sessionUser?.id)return;
      if(error||!Array.isArray(data?.bookings)||!Array.isArray(data?.stock)){
        ui.error=error?.code==='PGRST202'?'Shared reservations aren’t activated on the database yet. The trial does not upload records.':'Could not refresh shared reservations. Check your connection and try again.';
        return;
      }
      ui.data=data;ui.error='';
    }catch{if(owner===sessionUser?.id)ui.error='Could not refresh shared reservations.';}
    finally{if(owner===sessionUser?.id){ui.loading=false;if(ui.open&&page==='sales'&&!document.getElementById('modal')?.classList.contains('show'))render();}}
  }
  const errors=['Link received supplier batch','Supplier lot cost changed','Supplier stock was not yet','This month is closed','Not enough farm birds','Pickup using farm birds','Enter the actual hatch','This linked bird batch','Enter an actual pickup','Confirm that outsourced','Confirm the actual costs','Cash collected cannot','The selected bird batch','Review the quantities','Enter a customer','Choose the farm','Enter valid price','Enter valid expense','Enter valid whole','Advance deposits','Sale number conflict','Choose how the pickup payment','Choosing a farm batch','Record the deposit refund','The revised order amount','Pickup cannot be dated','Pickup payment plus deposits'];
  async function mutate(action,id,version,details,pickup){
    if(!write()||!ui.data||!sessionUser||ui.writing)return {message:'A write is already running or you cannot edit Sales.'};
    const owner=sessionUser.id;ui.writing=true;
    try{
      const {data,error}=await supabaseClient.rpc('technestus_reservation_change',{p_action:action,p_id:id,p_version:version??null,p_details:details??null,p_pickup:pickup??null});
      if(owner!==sessionUser?.id)return {message:'Your account changed.'};
      if(data?.status==='conflict')return {message:'This booking changed on another device. Close the form, refresh and reopen it.'};
      if(error||data?.status!=='ok')return {message:(errors.some(e=>error?.message?.startsWith(e))||error?.message?.startsWith('Duplicate check: ')||error?.message?.startsWith('Sale links: '))?error.message:cashError()};
      return data;
    }catch{return {message:cashError()};}
    finally{if(owner===sessionUser?.id)ui.writing=false;}
  }
  const input=(name,label,value,type='number',attrs='')=>'<div class="field"><label for="shr-'+name+'">'+safe(label)+'</label><input id="shr-'+name+'" name="'+name+'" type="'+type+'" value="'+safe(value)+'" '+attrs+'></div>';
  const whole=(n,l,v)=>input(n,l,v,'number','min="0" step="1"');
  const num=(n,l,v)=>input(n,l,v,'number','min="0" step="0.01"');
  const check=(n,l,v)=>'<label><input type="checkbox" name="'+n+'" style="width:auto" '+(v?'checked':'')+'> '+safe(l)+'</label>';
  function result(b,m){
    if(!m)return '<p class="muted">Fill in the quantity and the sourcing costs to see a margin.</p>';
    const row=(l,v)=>'<tr>'+td(l)+td(v)+'</tr>';
    return table(['Item','Amount'],
      row('Order value',money(m.revenue))+row(linkedUnit(b)!==null?'Farm bird cost carried from Bird Stock':'Farm bird cost',money(m.ownCost))+row('Outsourced bird cost',money(m.outCost))+
      row('Delivery and other direct selling costs',money(m.selling))+
      row(b.stage==='closed'?'Direct profit on sale':'Estimated direct profit',money(m.profit))+
      row('Profit margin',m.percentage===null?'—':m.percentage+'%')+
      (b.paymentSummary?row(b.stage==='closed'?'Deposit applied':'Deposit held (not a sale)',money(b.paymentSummary.deposits))+
      (b.stage==='closed'?row('Payment at pickup',money(b.paymentSummary.pickup))+row('Later payments',money(b.paymentSummary.later))+
        row('Total collected',money(b.paymentSummary.totalPaid))+row('Balance due',money(b.paymentSummary.balance)):row('Still to collect on order',money(b.paymentSummary.balance))):
      b.stage==='closed'?row('Cash collected at pickup',money(m.cash))+row('Balance due',money(m.revenue-m.cash)):'')+
      row('Comparison: hatch the whole order',money(m.compareOwn))+
      row('Comparison: outsource the whole order',money(m.compareOut)));
  }
  const canRemove=b=>!ui.error&&write()&&b?.canRemove===true;
  const deleteButton=b=>canRemove(b)?button('Delete reservation','remove',b.id):'';
  function removeBooking(b){
    if(!canRemove(b)||ui.writing)return;
    const owner=sessionUser.id;
    openModal('Delete reservation','<form id="shr-delete"><p>Remove <strong>'+safe(b.customer)+'</strong> from the reservations list? '+(b.stage==='open'?'Any birds reserved for this booking will be released. ':'')+'The audit trail will keep a record. No sale, payment or physical stock will change.</p>'+
      '<p role="alert" id="shr-deleteError"></p><div class="toolbar"><button class="danger" type="submit">Delete reservation</button><button type="button" id="shr-keep">Keep reservation</button></div></form>');
    const f=document.querySelector('#shr-delete'),submit=f.querySelector('button[type="submit"]'),keep=f.querySelector('#shr-keep'),err=f.querySelector('#shr-deleteError');
    keep.onclick=()=>closeModal();
    f.onsubmit=async e=>{
      e.preventDefault();if(owner!==sessionUser?.id||!canRemove(b)||ui.writing||submit.disabled)return;
      ui.writing=true;submit.disabled=keep.disabled=true;err.textContent='';
      let removed=false;
      try{
        const {data,error}=await supabaseClient.rpc('technestus_remove_reservation',{p_id:b.id,p_version:b.version});
        if(owner!==sessionUser?.id)return;
        if(data?.status==='conflict') {err.textContent='This reservation changed or was already removed. Close this form and refresh the list.';return;}
        if(error||data?.status!=='ok'){
          err.textContent=error?.message?.startsWith('Only unpaid bookings')?error.message:cashError();
          return;
        }
        removed=true;
      }catch{if(owner===sessionUser?.id)err.textContent=cashError();}
      finally{if(owner===sessionUser?.id){ui.writing=false;keep.disabled=false;submit.disabled=true;}}
      if(removed&&owner===sessionUser?.id){
        ui.data.bookings=ui.data.bookings.filter(x=>x.id!==b.id);
        if(f.isConnected)closeModal();
        if(ui.open&&page==='sales')render();
        await load();
      }
    };
  }
  function details(b){
    const m=calc(b);
    openModal('Reservation details','<p><strong>'+safe(b.customer)+'</strong> · '+safe(b.stage)+'</p><p>Pickup: '+safe(b.actualDate||b.date)+' · Last changed by '+safe(b.updatedBy||'—')+(b.updatedAt?' on '+safe(new Date(b.updatedAt).toLocaleString('en-KE',{timeZone:'Africa/Nairobi'})):'')+'</p>'+
      (b.saleId?'<p>Posted Sales record: '+safe(b.saleId)+'. No separate sale needs to be entered.</p>':'')+result(b,m&&b.posted?{...m,...b.posted}:m)+(ui.data?.paymentsEnabled?'<section class="panel"><h3>Deposit and balance history</h3><div id="shr-paymentHistory" role="status">Loading payment history…</div></section>':'')+deleteButton(b));
    const remove=document.querySelector('#modal [data-shared="remove"]');if(remove)remove.onclick=()=>removeBooking(b);
    if(ui.data?.paymentsEnabled)void history(b);
  }
  const paymentLabel={deposit:'Deposit received',refund:'Deposit refund recorded',balance:'Balance payment received'};
  const methodLabel={cash:'Cash',mpesa:'M-Pesa',bank:'Bank transfer'};
  const paymentErrors=['This month is closed','Enter a valid amount','This payment does not match','Payment date cannot','Deposit would exceed','Refund would exceed',
    'Balance payment cannot','Payment would exceed','That payment reference'];
  async function history(b){
    const box=document.querySelector('#shr-paymentHistory'), owner=sessionUser?.id;
    const active=()=>owner===sessionUser?.id&&canView('sales')&&page==='sales'&&box?.isConnected&&document.getElementById('modal')?.classList.contains('show');
    try {
      const {data,error}=await supabaseClient.rpc('technestus_reservation_payment_history',{p_booking:b.id});
      if(!active())return;
      if(error||!Array.isArray(data))throw Error('Unable to load payment history');
      box.innerHTML=data.length?table(['Date','Entry','Method','Reference','Amount'],
        data.map(r=>'<tr>'+td(r.received_on)+td(paymentLabel[r.kind]||r.kind)+td(methodLabel[r.method]||r.method)+td(r.reference)+td(money(r.amount))+'</tr>').join('')):
        '<p>No separate deposits, refunds or balance payments recorded.</p>';
    } catch {if(active())box.textContent='Could not load payment history. Reopen the booking to retry.';}
  }
  function payment(b,kind){
    if(!write()||!ui.data?.paymentsEnabled||ui.error)return;
    const owner=sessionUser.id, paymentId=String(uid()), summary=b.paymentSummary;
    if(!summary||!['deposit','refund','balance'].includes(kind))return;
    const maximum=kind==='refund'?summary.deposits:summary.balance;
    if(Number(maximum)<=0)return;
    const title=kind==='deposit'?'Record deposit':kind==='refund'?'Record deposit refund':'Record balance payment';
    openModal(title,'<form id="sharedPayment"><p><strong>'+safe(b.customer)+'</strong> · '+safe(title)+'</p>'+
      '<p>'+safe(kind==='refund'?'Record a refund you already made. This does not send money.':'Record money you actually received. This does not initiate a payment.')+'</p>'+
      '<p>Maximum now: <strong>'+safe(money(maximum))+'</strong></p><div class="fields">'+
      input('date','Actual payment or refund date',day(),'date','required')+
      input('amount','Amount (KSh)','','number','required min="0.01" step="0.01" max="'+safe(maximum)+'"')+
      '<div class="field"><label for="shr-paymethod">Method</label><select name="method" id="shr-paymethod" required><option value="">Select method</option>'+
      Object.entries(methodLabel).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></div>'+
      input('reference','M-Pesa code, bank reference or cash receipt number','','text','required maxlength="120"')+
      '</div><p role="alert" id="shr-paymentError"></p><button type="submit" id="shr-savePayment">'+safe(title)+'</button></form>');
    const f=document.querySelector('#sharedPayment');
    const button=f.querySelector('#shr-savePayment'), err=f.querySelector('#shr-paymentError');
    f.onsubmit=async e=>{
      e.preventDefault();if(owner!==sessionUser?.id||!write()||ui.writing)return;
      const amount=f.elements.amount.valueAsNumber, ref=f.elements.reference.value.trim(), method=f.elements.method.value,date=f.elements.date.value;
      if(!Number.isFinite(amount)||amount<=0||amount>Number(maximum)||!ref||!method||!date)return err.textContent='Enter an amount within the balance, plus the date, method and reference.';
      ui.writing=true;button.disabled=true;err.textContent='';
      let saved=false;
      try{
        const {data,error}=await supabaseClient.rpc('technestus_record_reservation_payment',{p_booking:b.id,p_id:paymentId,p_kind:kind,p_amount:amount,p_method:method,p_reference:ref,p_date:date,p_version:b.version});
        if(owner!==sessionUser?.id)return;
        if(data?.status==='conflict')return err.textContent='This booking changed on another device. Close the form, refresh, and check its payment history before retrying.';
        if(error||data?.status!=='ok')return err.textContent=paymentErrors.some(x=>error?.message?.startsWith(x))?error.message:cashError();
        saved=true;
      }catch{if(owner===sessionUser?.id)err.textContent=cashError();}
      finally{if(owner===sessionUser?.id){ui.writing=false;button.disabled=false;}}
      if(saved&&owner===sessionUser?.id){
        closeModal();await refreshFarmRecords(true);await load();
        const next=ui.data?.bookings.find(x=>x.id===b.id);if(next&&owner===sessionUser?.id)details(next);
      }
    };
  }
  function edit(b){
    if(!write())return;
    b??={id:String(uid()),stage:'open',date:day(),outside:0,eggs:0,eggPrice:0,expectedRate:0,hatchCosts:0,hatchTransport:0,outPrice:0,outTransport:0,outOther:0,selling:0,expenses:[]};
    const exists=!!b.version, owner=sessionUser.id;
    const stockOptions=ui.data.stock.map(s=>'<option value="'+safe(s.key)+'" '+(s.key===b.stock?'selected':'')+'>'+safe(s.label)+(s.breed?' · '+safe(s.breed):'')+' · '+safe(s.quantity)+' on hand</option>').join('');
    const formHtml='<form id="sharedBooking"><div class="fields">'+
      input('customer','Customer or booking reference',b.customer,'text','required maxlength="120"')+
      input('date','Planned pickup',b.date,'date','required')+whole('quantity','Chicks ordered',b.quantity)+num('price','Selling price per chick (KSh)',b.price)+
      '<div class="field"><label for="shr-stock">Farm bird batch</label><select name="stock" id="shr-stock"><option value="">Choose if using farm birds</option>'+stockOptions+'</select></div>'+
      whole('outside','Chicks sourced outside',b.outside)+'</div><p class="note" id="shr-stockHint"></p>'+
      '<details class="panel" open><summary><strong>Farm hatch costs</strong></summary><div class="fields">'+whole('eggs','Eggs set',b.eggs)+num('eggPrice','Price per egg (KSh)',b.eggPrice)+num('expectedRate','Expected hatch rate %',b.expectedRate)+
      whole('hatched','Actual chicks hatched (leave blank if unknown)',b.hatched)+whole('saleable','Actual saleable chicks',b.saleable)+num('hatchCosts','Hatch and rearing costs',b.hatchCosts)+num('hatchTransport','Hatch-lot transport',b.hatchTransport)+'</div></details>'+
      '<details class="panel" open><summary><strong>Outsourced chicks</strong></summary><div class="fields">'+num('outPrice','Purchase price per chick (KSh)',b.outPrice)+num('outTransport','Supplier pickup transport',b.outTransport)+num('outOther','Other direct acquisition costs',b.outOther)+'</div>'+check('outConfirmed','Outsourced chicks are physically in hand and have a final purchase price.',b.outConfirmed)+'</details>'+
      '<details class="panel" open><summary><strong>Order expenses</strong></summary>'+num('selling','Customer delivery cost',b.selling)+'<div id="shr-exps"></div>'+button('＋ Add expense','expense')+'</details>'+
      check('confirmCosts','I’ve checked that the selling price and cost figures are actual.',b.confirmCosts)+
      '<div id="shr-totals"></div><p role="alert" id="shr-error"></p><button type="submit">Save booking</button></form>';
    openModal(exists?'Edit shared booking':'New shared booking',formHtml);
    const f=document.querySelector('#sharedBooking'), expenses=f.querySelector('#shr-exps');
    let count=0;
    function addExpense(x={}){
      if(expenses.children.length>=30)return;
      const n=++count,div=document.createElement('div');div.className='fields';
      div.innerHTML=input('exName'+n,'Expense description',x.name,'text','required maxlength="120"')+num('exAmt'+n,'Expense amount (KSh)',x.amount)+button('Remove','remove-expense');
      expenses.append(div);
    }
    (b.expenses||[]).forEach(addExpense);
    function read(){
      const val=n=>f.elements.namedItem(n).value.trim();
      const nval=n=>val(n)===''?0:f.elements.namedItem(n).valueAsNumber;
      return {customer:val('customer'),date:val('date'),stock:val('stock'),pickupCash:0,deposit:0,target:null,
        ...Object.fromEntries(['quantity','price','outside','eggs','eggPrice','expectedRate','hatchCosts','hatchTransport','outPrice','outTransport','outOther','selling'].map(n=>[n,nval(n)])),
        hatched:val('hatched')===''?null:nval('hatched'),saleable:val('saleable')===''?null:nval('saleable'),
        confirmCosts:f.elements.confirmCosts.checked,outConfirmed:f.elements.outConfirmed.checked,
        expenses:[...expenses.children].map(r=>{const [name,n]=r.querySelectorAll('input');return {name:name.value.trim(),amount:n.value===''?0:n.valueAsNumber};})};
    }
    function show(){
      const x=read(),m=calc(x);
      const stock=ui.data.stock.find(s=>s.key===x.stock);
      const reserved=ui.data.bookings.filter(o=>o.id!==b.id&&o.stage==='open'&&o.stock===x.stock).reduce((n,o)=>n+o.quantity-o.outside,0);
      f.querySelector('#shr-stockHint').textContent=stock?stock.quantity+' on hand · '+reserved+' on other open bookings · '+Math.max(0,stock.quantity-reserved)+' available before this order'+(m&&m.own>stock.quantity-reserved?' · Check outsourcing shortfall.':'.'):'Use a farm batch for birds you plan to supply yourself.';
      f.querySelector('#shr-totals').innerHTML=(linkedUnit(x)!==null?'<p class="note">This linked batch carries a verified movement cost. The farm portion of the sale will use that cost; no need to re-enter the hatch figures.</p>':'')+result(x,m);
    }
    f.oninput=show;f.onclick=e=>{const k=e.target.closest('[data-shared]');if(k?.dataset.shared==='expense'){addExpense();show();}if(k?.dataset.shared==='remove-expense'){k.parentElement.remove();show();}};
    f.onsubmit=async e=>{
      e.preventDefault();if(owner!==sessionUser?.id)return;
      const x=read(),m=calc(x),err=f.querySelector('#shr-error');
      if(!x.customer||!x.date||!m||x.price<=0||m.own&&!x.stock)return err.textContent='Add a customer, pickup date, price, and valid chick quantities and costs.';
      const similar=window.TechnestusDuplicates?.bookingMatch(ui.data.bookings,x,b.id);
      if(!exists&&similar&&!confirm('Possible duplicate: an open reservation for the same customer, pickup date, quantity and price already exists (#'+similar.id+'). Continue only if it is a separate order.'))return;
      const r=await mutate(exists?'edit':'create',b.id,b.version,x);
      if(r.message)return err.textContent=r.message;
      closeModal();await load();
    };
    show();
  }
  function pickup(b){
    if(!write())return;
    const owner=sessionUser.id;
    const buyer=String(b.customer||'').trim().toLowerCase();
    const eligibleInvoices=(db.invoices||[]).filter(r=>String(r.customer||'').trim().toLowerCase()===buyer);
    const invoiceField=eligibleInvoices.length?'<div class="field"><label for="shr-existing-invoice">Existing invoice (optional)</label><select id="shr-existing-invoice" name="invoice"><option value="">No existing invoice</option>'+eligibleInvoices.map(r=>'<option value="'+safe(r.number)+'">'+safe(r.number)+' · '+safe(money(r.amount))+'</option>').join('')+'</select></div>':'';
    openModal('Confirm full pickup','<form id="sharedPickup"><p>Confirm the customer has collected all '+safe(b.quantity)+' chicks. The ERP will record one sale and deduct the farm-sourced chicks together. Before closing, check that the bird costs have been entered in inventory; delivery expenses are not automatically posted to Accounting.</p>'+
      (b.paymentSummary?'<p>Deposit held: <strong>'+safe(money(b.paymentSummary.deposits))+'</strong> · Still to collect before pickup payment: <strong>'+safe(money(b.paymentSummary.balance))+'</strong></p>':'')+input('picked','Actual pickup date',day(),'date','required')+num('collected','Cash collected at pickup (KSh; 0 if unpaid)',0)+'<div class="field"><label for="shr-method">Payment method</label><select id="shr-method" name="method"><option value="">Select if a payment was received</option><option value="mpesa">M-Pesa</option><option value="cash">Cash</option><option value="bank">Bank transfer</option></select></div>'+
      invoiceField+(ui.data.paymentsEnabled?'<p class="note">The recorded deposit is applied automatically. Enter only the new payment received at pickup.</p>':'<p class="note">Do not re-enter an earlier deposit here.</p>')+'<p id="shr-pickError" role="alert"></p><button>Confirm pickup and record sale</button></form>');
    const f=document.querySelector('#sharedPickup');
    f.onsubmit=async e=>{
      e.preventDefault();if(owner!==sessionUser?.id)return;
      const n=f.elements.collected.valueAsNumber,err=f.querySelector('#shr-pickError');
      if(!Number.isFinite(n)||n<0)return err.textContent='Enter the actual amount collected, including 0 if unpaid.';
      const signature=window.TechnestusDuplicates?.sale;
      const candidate={customer:b.customer,date:f.elements.picked.value,quantity:b.quantity,total:Number(b.quantity)*Number(b.price)};
      const related=signature&&signature(candidate)&&[...(db.sales||[]),...(db.invoices||[])] .find(x=>signature(x)===signature(candidate)&&(!f.elements.invoice?.value||x.number!==f.elements.invoice.value));
      if(related&&!confirm('Possible duplicate: a sale or invoice for this customer, pickup date, quantity and amount is already recorded. Continue only if it is a separate transaction.'))return;
      const r=await mutate('close',b.id,b.version,{pickupCash:n,paymentMethod:f.elements.method.value,invoice:f.elements.invoice?.value||null},f.elements.picked.value);
      if(r.message)return err.textContent=r.message;
      closeModal();
      await refreshFarmRecords(true);
      await load();
      const next=ui.data?.bookings.find(x=>x.id===b.id&&x.stage==='closed');
      if(next&&owner===sessionUser?.id)details(next);
    };
  }
  function display(main){
    const stale=!!ui.error;
    const d=ui.data;
    const directById=new Set((db.sales||[]).filter(s=>s.saleChannel==='direct').map(s=>String(s.reservation_id)));
    const bookings=d?.bookings.filter(b=>(!directById.has(String(b.id))||Number(b.paymentSummary?.balance)>0)&&
      (!ui.stockFilter||(b.stage==='open'&&String(b.stock)===ui.stockFilter&&Number(b.quantity)>Number(b.outside))));
    const rows=bookings?.map(b=>{
      const m=b.posted??calc(b);
      return '<tr>'+td(b.customer)+td(b.actualDate||b.date)+td(b.quantity)+td(b.outside)+td(directById.has(String(b.id))?'Direct sale balance':b.stage)+td(money(m?.profit))+td(money(b.paymentSummary?.totalPaid??m?.cash))+td(money(b.paymentSummary?.balance??(b.stage==='closed'&&m?m.revenue-m.cash:null)))+
        '<td class="toolbar">'+button('Details','details',b.id)+(!stale&&write()&&b.stage==='open'?button('Edit booking','edit',b.id)+button('Confirm pickup','pickup',b.id)+button('Cancel booking','cancel',b.id):'')+deleteButton(b)+
        (!stale&&write()&&d.paymentsEnabled&&b.stage==='open'&&Number(b.paymentSummary?.balance)>0?button('Record deposit','deposit',b.id):'')+
        (!stale&&write()&&d.paymentsEnabled&&b.stage==='open'&&Number(b.paymentSummary?.deposits)>0?button('Record refund','refund',b.id):'')+
        (!stale&&write()&&d.paymentsEnabled&&b.stage==='closed'&&Number(b.paymentSummary?.balance)>0?button('Record balance payment','balance',b.id):'')+
        (!stale&&['open','closed'].includes(b.stage)&&window.technestusCanManageCustomerLink?.()?button('Customer link','portal',b.id):'')+'</td></tr>';
    }).join('');
    const stocks=d?.stock.filter(s=>!ui.stockFilter||String(s.key)===ui.stockFilter).map(s=>{
      const held=d.bookings.filter(b=>b.stage==='open'&&b.stock===s.key).reduce((n,b)=>n+b.quantity-b.outside,0);
      return '<tr>'+td(s.label)+td(s.quantity)+td(held)+td(Math.max(0,s.quantity-held))+td(Math.max(0,held-s.quantity))+'</tr>';
    }).join('');
    main.innerHTML='<div class="head"><div><h2>Shared reservations &amp; profit</h2><p>Save bookings once and see them on your other devices.</p></div><div class="toolbar">'+button('Back to Sales','back')+button('Refresh','refresh')+(window.technestusCanOpenQuotations?.()?button('Customer quotations','quotations'):'')+(d&&write()&&!stale&&!ui.stockFilter?button('＋ New booking','new'):'')+'</div></div>'+
      (stale?'<p class="note" role="status">'+safe(ui.error)+'</p>':'')+(ui.stockFilter?'<p class="note">Open pickups for '+safe(d?.stock.find(s=>String(s.key)===ui.stockFilter)?.label||'the scanned bird batch')+'. '+button('Show all reservations','all')+'</p>':'')+(d?'<section class="panel"><h3>Farm stock available for bookings</h3>'+table(['Bird batch','Physically on hand','Reserved','Available','Shortfall'],stocks)+'</section>'+
      '<section class="panel"><h3>Open bookings and recent pickups</h3>'+table(['Customer','Pickup','Chicks','Outsourced','Status','Direct profit','Total collected','Still to collect','Actions'],rows)+'</section>':!stale?'<p role="status">Loading shared bookings…</p>':'');
    main.querySelectorAll('[data-shared]').forEach(el=>{el.onclick=async()=>{
      const a=el.dataset.shared,id=el.dataset.id;
      if(a==='back'){ui.open=false;ui.stockFilter=null;return render();}
      if(a==='all'){ui.stockFilter=null;return render();}
      if(a==='refresh')return load();
      if(a==='quotations')return window.technestusOpenQuotations?.();
      if(a==='new')return edit();
      const b=d?.bookings.find(x=>x.id===id);if(!b)return;
      if(a==='details')return details(b);
      if(a==='remove')return removeBooking(b);
      if(a==='portal')return window.technestusManageCustomerLink?.(b);
      if(['deposit','refund','balance'].includes(a))return payment(b,a);
      if(a==='edit')return edit(b);
      if(a==='pickup')return pickup(b);
      if(a==='cancel'&&Number(b.paymentSummary?.deposits)>0)return alert('Record the deposit refund before cancelling this booking.');
      if(a==='cancel'&&confirm('Cancel this booking and release its reserved birds?')){
        const r=await mutate('cancel',id,b.version);
        if(r.message)alert(r.message);else await load();
      }
    };});
  }
  window.openTechnestusSharedReservations=(stockId=null,bookingId=null)=>{
    if(!canView('sales'))return;
    if(ui.owner!==sessionUser.id)Object.assign(ui,{owner:sessionUser.id,data:null,error:'',loading:false,writing:false});
    ui.stockFilter=stockId!==null&&/^[1-9][0-9]{0,15}$/.test(String(stockId))?String(stockId):null;
    ui.open=true;
    go('sales');
    const owner=sessionUser.id;
    void load().then(()=>{
      if(!bookingId||owner!==sessionUser?.id||!ui.open||page!=='sales')return;
      const b=ui.data?.bookings?.find(x=>String(x.id)===String(bookingId));
      if(!b)return alert('The linked reservation could not be loaded.');
      details(b);
    });
  };
  const oldRender=render;
  render=function(){
    if(ui.owner!==sessionUser?.id)Object.assign(ui,{owner:sessionUser?.id,open:false,data:null,error:'',loading:false,writing:false,stockFilter:null});
    if(page!=='sales'||!canView('sales')){ui.open=false;ui.stockFilter=null;return oldRender();}
    const main=document.getElementById('main');
    if(ui.open){nav();return display(main);}
    const r=oldRender();
    const bar=main.querySelector('.head .toolbar');
    if(bar){
      const btn=document.createElement('button');btn.type='button';btn.textContent='Shared reservations';
      btn.onclick=()=>{ui.stockFilter=null;ui.open=true;render();load();};bar.prepend(btn);
    }
    return r;
  };
  setInterval(()=>{if(ui.open&&page==='sales'&&!ui.writing&&!document.getElementById('modal')?.classList.contains('show'))load();},12000);
  const oldEdit=editRecord,oldDelete=removeRecord;
  editRecord=function(module,id){if(module==='sales'&&db.sales.some(x=>x.id===id&&x.reservation_id))return alert('This sale was posted from Reservations. Do not enter it twice.');return oldEdit(module,id);};
  removeRecord=function(module,id){if(module==='sales'&&db.sales.some(x=>x.id===id&&x.reservation_id))return alert('A posted reservation sale cannot be deleted from Sales.');return oldDelete(module,id);};
})();
