(function(D){
'use strict';
window.technestusReservationEstimate=D.estimate;
const EMPTY=()=>({stock:[],bookings:[]});
const money=x=>x===null||x===undefined?'Not calculated':cash(x);
const day=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const sign=x=>x===null||x===undefined?'—':x+'%';
let visible=false, lastId=null, workFailed=false;
const key=()=>`technestus.booking-preview.v1.${sessionUser?.id}`;
function data(){
  try{const raw=localStorage.getItem(key());const o=raw?JSON.parse(raw):EMPTY();
  if(!Array.isArray(o.stock)||!Array.isArray(o.bookings))throw Error('format');
  workFailed=false;return o;}
  catch{workFailed=true;return EMPTY();}
}
function commit(next,identity){
  if(!canWrite('sales')||sessionUser?.id!==identity||workFailed)return false;
  try{localStorage.setItem(key(),JSON.stringify(next));return true;}catch{alert('Could not save in this browser. No update was made.');return false;}
}
const th=(title)=>`<th scope="col">${esc(title)}</th>`;
const td=(value)=>`<td>${esc(value)}</td>`;
const table=(cols,rows)=>`<div class="scroll"><table><thead><tr>${cols.map(th).join('')}</tr></thead><tbody>${rows||`<tr><td colspan="${cols.length}" class="empty">No entries yet.</td></tr>`}</tbody></table></div>`;
const action=(label,run,id='',kind='secondary')=>`<button type="button" class="${kind}" data-rv="${run}" data-id="${esc(id)}">${esc(label)}</button>`;
const field=(name,label,type,value,more='')=>`<div class="field"><label for="rv-${name}">${esc(label)}</label><input id="rv-${name}" name="${name}" type="${type}" value="${esc(value??'')}" ${more}></div>`;
const num=(n,l,v)=>field(n,l,'number',v,'min="0" step="0.01"');
const int=(n,l,v,more='')=>field(n,l,'number',v,`min="0" step="1" ${more}`);
const check=(n,l,v)=>`<label><input type="checkbox" name="${n}" style="width:auto" ${v?'checked':''}> ${esc(l)}</label>`;
function result(m,b){
 if(!m)return '<p>Check the quantities, hatch counts and costs above.</p>';
 const row=(label,value)=>`<tr>${td(label)}${td(value)}</tr>`;
 const hatchedActual=b.hatched===null?`${m.viable} estimated saleable chicks`:`${m.viable} saleable chicks`;
 const open=b.stage!=='closed';
 return `<h3>${open?'Estimated order margin':'Completed sale margin'}</h3>
 ${table(['Item','Value'],
 row('Farm chicks / outsourced chicks',m.own+' / '+b.outside)+
 row('Order revenue',money(m.revenue))+
 row('Eggs cost for hatch lot',money(m.amountSet))+
 row('Hatch lot cost including hatch expenses and transport',money(m.lot))+
 row('Hatch rate / saleable birds',sign(m.rate)+' · '+hatchedActual)+
 row('Cost per saleable farm chick',money(m.unit===null?null:D.round(m.unit)))+
 row('Farm chick cost allocated to this order',money(m.ownCost))+
 row('Outsourced purchase, transport and sourcing expenses',money(m.outCost))+
 row('Delivery and other order expenses',money(m.selling))+
 row('Total direct order cost',money(m.total))+
 row(open?'Estimated profit / margin':'Profit / margin at pickup',money(m.profit)+' · '+sign(m.percentage))+
 (b.target!==null?row('Price per chick to reach '+sign(b.target)+' margin',money(m.targetPrice)):'')+
 row('Confirmed cash received',money(m.cash))+
 row(open?'Order amount not yet paid':'Sale amount not yet paid',money(Math.max(0,D.round(m.revenue-m.cash)))))}
 <h3 style="margin-top:15px">Same order: hatch vs outsource</h3>
 ${table(['If the whole order was filled by…','Comparable profit'],
 row('Farm hatch (same breed and age)',money(m.compareOwn))+row('Outsourcing (same breed and age)',money(m.compareOut)))}
 <p class="muted">For comparison, each scenario uses the entered sourcing and transport costs. Adjust quotes if transport would change for a full order. This is direct order profit before farm overhead, financing and tax unless you include an attributable expense.</p>`;
}
function booking(existing){
 if(!canWrite('sales'))return;
 const identity=sessionUser.id, original=existing?JSON.stringify(existing):null, outdated=()=>alert('This booking changed. Close and reopen it before editing.');
 const b=existing??{customer:'',stock:'',date:day(),quantity:'',price:'',outside:0,deposit:0,pickupCash:0,eggs:0,eggPrice:0,expectedRate:0,hatched:null,saleable:null,hatchCosts:0,hatchTransport:0,outPrice:0,outTransport:0,outOther:0,selling:0,expenses:[],confirmCosts:false,outConfirmed:false,target:null};
 const stockOptions=data().stock.map(x=>`<option value="${esc(x.label)}"></option>`).join('');
 openModal(existing?'Edit reservation':'New chick reservation',`<form id="reservationForm">
 <div class="fields">
 ${field('customer','Customer or booking reference','text',b.customer,'required maxlength="120"')}
 ${field('stock','Farm stock group (e.g. Kienyeji · 3 days)','text',b.stock,'list="rv-stockList" maxlength="120"')}<datalist id="rv-stockList">${stockOptions}</datalist>
 ${field('date','Planned pickup date','date',b.date,'required')}
 ${int('quantity','Chicks ordered',b.quantity,'required')}
 ${num('price','Selling price per chick (KSh)',b.price)}
 ${num('target','Target profit margin % (optional)',b.target)}
 ${int('outside','Chicks to source outside',b.outside)}
 ${num('deposit','Deposit actually received (KSh)',b.deposit)}
 ${num('pickupCash','Additional payment actually received (KSh)',b.pickupCash)}
 </div>
 <p id="rv-stockhint" class="note"></p>
 <details class="panel" open><summary><strong>Farm hatch costs</strong></summary><div class="fields">
 ${int('eggs','Eggs set for this hatch lot',b.eggs)}
 ${num('eggPrice','Purchase cost per egg (KSh)',b.eggPrice)}
 ${num('expectedRate','Expected hatch rate % (if actual unknown)',b.expectedRate)}
 ${int('hatched','Actual chicks hatched (blank if unknown)',b.hatched)}
 ${int('saleable','Actual saleable chicks at this age (blank if unknown)',b.saleable)}
 ${num('hatchCosts','Incubation, feed and other lot costs (KSh)',b.hatchCosts)}
 ${num('hatchTransport','Transport for this hatch lot (KSh)',b.hatchTransport)}
 </div></details>
 <details class="panel" open><summary><strong>Outsourced chicks</strong></summary><div class="fields">
 ${num('outPrice','Purchase price per outsourced chick (KSh)',b.outPrice)}
 ${num('outTransport','Transport to buy outsourced chicks (KSh)',b.outTransport)}
 ${num('outOther','Other sourcing costs (KSh)',b.outOther)}
 </div>${check('outConfirmed','The outsourced chicks are physically in hand and the purchase price is final.',b.outConfirmed)}</details>
 <details class="panel" open><summary><strong>Delivery and other order expenses</strong></summary><div class="fields">
 ${num('selling','Delivery transport for this order (KSh)',b.selling)}
 </div><p class="muted">Use the list for packaging, handling or other order expenses. Do not re-enter transport or hatch costs here.</p>
 <div id="rv-expenses"></div>${action('＋ Add expense','expense')}</details>
 ${check('confirmCosts','Selling price and costs entered are actual, ready to confirm at pickup.',b.confirmCosts)}
 <div id="rv-totals"></div><p id="rv-error" role="alert"></p>
 <div class="toolbar"><button type="submit">Save reservation</button><button type="button" id="rv-close" class="secondary">Cancel</button></div></form>`);
 const f=document.querySelector('#reservationForm');
 const g=n=>f.querySelector('[name="'+n+'"]'), v=n=>g(n).value.trim(), amount=n=>v(n)===''?0:g(n).valueAsNumber, maybe=n=>v(n)===''?null:amount(n);
 const exp=f.querySelector('#rv-expenses'),err=f.querySelector('#rv-error');
 let seq=0;
 function addExpense(x={name:'',amount:''}){
   if(exp.children.length>=30)return;
   const row=document.createElement('div'),i=++seq;
   row.className='fields';row.dataset.expense='1';
   row.innerHTML=field('exName'+i,'Expense description','text',x.name,'required maxlength="120"')+num('exAmount'+i,'Amount (KSh)',x.amount)+action('Remove expense','remove-expense');
   exp.append(row);
 }
 b.expenses.forEach(addExpense);
 const read=()=>({
   id:b.id||'new',stage:'open',customer:v('customer'),stock:v('stock'),date:v('date'),
   ...Object.fromEntries(['quantity','price','outside','deposit','pickupCash','eggs','eggPrice','expectedRate','hatchCosts','hatchTransport','outPrice','outTransport','outOther','selling'].map(n=>[n,amount(n)])),
   hatched:maybe('hatched'),saleable:maybe('saleable'),target:maybe('target'),outConfirmed:g('outConfirmed').checked,confirmCosts:g('confirmCosts').checked,
   expenses:[...exp.children].map(r=>{const [name,n]=r.querySelectorAll('input');return {name:name.value.trim(),amount:n.value===''?0:n.valueAsNumber};})
 });
 const update=()=>{
   const x=read(),m=D.estimate(x),k=D.flock(x.stock),d=data(),stock=D.onHand(d,k),held=D.count(d,k,b.id);
   const remaining=Math.max(0,stock-held),gap=m?Math.max(0,m.own-remaining):0;
   f.querySelector('#rv-stockhint').textContent=k?`${stock} farm birds on hand; ${held} reserved on other open orders. ${remaining} available before this booking.${gap?' Short by '+gap+' for this booking. Update the outsourced quantity or the booking before pickup.':''}`:'Enter the stock group for farm-sourced birds.';
   f.querySelector('#rv-totals').innerHTML=result(m,x);
 };
 f.onclick=e=>{
   const btn=e.target.closest('[data-rv]');
   if(btn?.dataset.rv==='expense'){addExpense();update();}
   if(btn?.dataset.rv==='remove-expense'){btn.closest('[data-expense]')?.remove();update();}
 };
 f.oninput=update;f.querySelector('#rv-close').onclick=closeModal;
 f.onsubmit=e=>{
   e.preventDefault();
   if(sessionUser?.id!==identity||!canWrite('sales'))return;
   const x=read(), m=D.estimate(x);
   if(!x.customer||!D.iso(x.date)||!m||x.price<=0||m.cash>m.revenue||m.own&&!D.flock(x.stock)){
     err.textContent='Enter a customer, pickup date, positive selling price and valid quantities. Farm-sourced birds need a stock group, and cash cannot exceed the order total.';return;
   }
   const d=data();if(!existing)x.id=String(uid());const current=d.bookings.find(i=>i.id===x.id);
   if(existing&&JSON.stringify(current)!==original)return outdated();
   if(commit({...d,bookings:existing?d.bookings.map(i=>i.id===x.id?x:i):[...d.bookings,x]},identity)){closeModal();render();}
 };
 update();
}
function setStock(label=''){
 if(!canWrite('sales'))return;
 const identity=sessionUser.id;
 const current=data().stock.find(s=>s.key===D.flock(label));
 openModal('Update preview stock',`<form id="rvStockForm"><div class="fields">${field('stockName','Stock group','text',current?.label||label,'required maxlength="120"')}${int('stockCount','Own birds physically on hand',current?.quantity??0,'required')}</div><p class="muted">Use the exact same group on reservations. This preview count is separate from the ERP’s live Birds inventory.</p><p><button>Save count</button></p></form>`);
 const f=document.querySelector('#rvStockForm');
 f.onsubmit=e=>{
   e.preventDefault();
   if(sessionUser?.id!==identity||!canWrite('sales'))return;
   const n=f.elements.stockCount.valueAsNumber,l=f.elements.stockName.value.trim(),k=D.flock(l);
   if(!k||!D.qty(n))return alert('Enter a stock group and a whole number of birds.');
   const d=data(),entry={label:l,key:k,quantity:n};
   if(commit({...d,stock:d.stock.some(x=>x.key===k)?d.stock.map(x=>x.key===k?entry:x):[...d.stock,entry]},identity)){closeModal();render();}
 };
}
function viewOrder(b){
 const m=b.closedTotals??D.estimate(b);
 openModal(b.stage==='closed'?'Completed sale':'Reservation details',`<p><strong>${esc(b.customer)}</strong> · ${esc(b.actualDate||b.date)}</p><p>${esc(b.stage==='cancelled'?'Cancelled reservation. No sale was recorded.':'Preview only. No sale, receipt or inventory entry goes to the live ERP.')}</p>${result(m,b)}`);
}
function closeOrder(b){
 if(!canWrite('sales'))return;
 const identity=sessionUser.id, snapshot=JSON.stringify(b);
 openModal('Confirm pickup',`<form id="rvPickupForm"><p>Confirm the customer picked up the full order of <strong>${esc(b.quantity)}</strong> chicks. This closes the booking and deducts the farm birds from preview stock. It does not send anything to live accounting.</p>
 ${field('actualDate','Actual pickup date','date',day(),'required')}<p id="rvPickupError" role="alert"></p><div class="toolbar"><button>Confirm pickup and show profit</button></div></form>`);
 const f=document.querySelector('#rvPickupForm');
 f.onsubmit=e=>{
   e.preventDefault();
   if(sessionUser?.id!==identity||!canWrite('sales'))return;
   const d=data(),latest=d.bookings.find(x=>x.id===b.id);
   const err=f.querySelector('#rvPickupError'),date=f.elements.actualDate.value;
   if(JSON.stringify(latest)!==snapshot)return err.textContent='This reservation changed. Reopen it before confirming pickup.';
   if(date>day())return err.textContent='The pickup date cannot be in the future.';
   const out=D.pickup(d,b.id,date);
   if(out.error)return err.textContent=out.error;
   if(commit(out.next,identity)){closeModal();render();viewOrder(out.next.bookings.find(x=>x.id===b.id));}
 };
}
function renderBookings(main){
 const d=data(),write=canWrite('sales'),closed=d.bookings.filter(x=>x.stage==='closed'),open=d.bookings.filter(x=>x.stage==='open');
 const groups=new Map(d.stock.map(g=>[g.key,g]));
 for(const b of open){const k=D.flock(b.stock);if(k&&!groups.has(k))groups.set(k,{key:k,label:b.stock,quantity:0});}
 const stock=[...groups.values()].map(g=>{
   const held=D.count(d,g.key);
   return `<tr>${td(g.label)}${td(g.quantity)}${td(held)}${td(Math.max(0,g.quantity-held))}${td(Math.max(0,held-g.quantity))}<td>${write?action('Update','stock-row',g.label):''}</td></tr>`;
 }).join('');
 const rows=[...d.bookings].reverse().map(b=>{
   const m=b.closedTotals??D.estimate(b);
   const state={open:'Open',closed:'Picked up',cancelled:'Cancelled'}[b.stage];
   const buttons=write&&b.stage==='open'?action('Edit booking','edit',b.id)+action('Confirm pickup','pickup',b.id,'')+action('Cancel booking','cancel',b.id,'danger'):action('View details','view',b.id);
   return `<tr>${td(b.customer)}${td(b.actualDate||b.date)}${td(b.quantity)}${td(b.outside)}${td(state)}${td(money(m?.revenue))}${td(money(m?.cash))}${td(b.stage==='cancelled'?'No sale':money(m?.profit))}<td class="toolbar">${buttons}</td></tr>`;
 }).join('');
 const results=closed.reduce((a,b)=>a+(b.closedTotals?.profit||0),0);
 main.innerHTML=`<div class="head"><div><h2>Chick reservations</h2><p>Book, source and confirm pickup from Sales.</p></div><div class="toolbar">${action('Back to Sales','back')}${write?action('＋ New reservation','new','',''):''}</div></div>
 <div class="note"><strong>Preview only.</strong> Use sample entries. This preview stores them in this browser only. It does not change live stock, sales, customer accounts or IFRS reports.${workFailed?' Browser storage is unavailable. Saving is disabled.':''}</div>
 <div class="cards"><div class="card"><small>Open bookings</small><strong>${open.length}</strong></div><div class="card"><small>Completed pickups</small><strong>${closed.length}</strong></div><div class="card"><small>Direct profit on completed pickups</small><strong>${esc(money(D.round(results)))}</strong></div></div>
 <section class="panel"><div class="toolbar"><h3>Farm stock and reservations</h3>${write?action('Set physical stock','stock'):''}</div>${table(['Stock group','On hand','Reserved from farm','Available to sell','Shortfall','Actions'],stock)}<p class="muted">Reservations hold stock. Only completed pickups reduce the physical count. Outsourced chicks are assigned to their individual orders in this preview.</p></section>
 <section class="panel"><h3>Bookings and pickups</h3>${table(['Customer','Pickup date','Chicks','Outsourced','Status','Order value','Cash received','Estimated / completed profit','Actions'],rows)}</section>`;
 listener=e=>{
   const x=e.target.closest('[data-rv]');if(!x)return;
   const which=x.dataset.rv, id=x.dataset.id;
   if(which==='back'){visible=false;return render();}
   if(which==='new')return booking();
   if(which==='stock'||which==='stock-row')return setStock(id);
   const b=data().bookings.find(i=>i.id===id);
   if(!b)return;
   if(which==='view')return viewOrder(b);
   if(!canWrite('sales')||b.stage!=='open')return;
   if(which==='edit')return booking(b);
   if(which==='pickup')return closeOrder(b);
   if(which==='cancel'&&confirm('Cancel this booking and release its reserved stock? This does not refund any payments.')){
     const identity=sessionUser.id,current=data();
     if(commit({...current,bookings:current.bookings.map(o=>o.id===id?{...o,stage:'cancelled'}:o)},identity))render();
   }
 };
 main.addEventListener('click',listener);
}
const base=render;let listener=null;
render=function(){
 const main=document.getElementById('main');
 if(listener){main?.removeEventListener('click',listener);listener=null;}
 if(lastId!==sessionUser?.id){visible=false;lastId=sessionUser?.id;}
 if(page!=='sales'||!canView('sales')){visible=false;return base();}
 if(visible){nav();return renderBookings(main);}
 const v=base(),bar=main.querySelector('.head .toolbar')||main.querySelector('.head');
 if(bar){const b=document.createElement('button');b.type='button';b.textContent='Reservations & profit';b.onclick=()=>{if(canView('sales')){visible=true;render();}};bar.prepend(b);}
 return v;
};
})((function(){
 const round=x=>Math.round((Number(x)+Number.EPSILON)*100)/100;
 const qty=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000;
 const amount=x=>Number.isFinite(x)&&x>=0&&x<=100000000;
 const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00Z').toISOString().slice(0,10)===s;
 const flock=s=>String(s??'').trim().toLowerCase();
 const id=s=>typeof s==='string'&&s.trim().length>0&&s.length<=120;
 const estimate=(b)=>{
   if(!b||![b.quantity,b.outside,b.eggs].every(qty)||b.outside>b.quantity||!b.quantity||
     ![b.price,b.eggPrice,b.hatchCosts,b.hatchTransport,b.expectedRate,b.outPrice,b.outTransport,b.outOther,b.selling,b.deposit,b.pickupCash].every(amount)
     ||b.expectedRate>100||(b.target!==null&&(!amount(b.target)||b.target>=100))||!Array.isArray(b.expenses)||b.expenses.length>30||b.expenses.some(r=>!id(r.name)||!amount(r.amount)))return null;
   const actual=b.hatched!==null;
   if(actual&&(!qty(b.hatched)||b.hatched>b.eggs||!b.eggs))return null;
   if(b.saleable!==null&&(!actual||!qty(b.saleable)||b.saleable>b.hatched))return null;
   const viable=actual?(b.saleable??b.hatched):Math.floor(b.eggs*b.expectedRate/100);
   const amountSet=round(b.eggs*b.eggPrice),lot=round(amountSet+b.hatchCosts+b.hatchTransport);
   const unit=viable>0?lot/viable:null,rate=actual?round(b.hatched/b.eggs*100):b.expectedRate;
   const own=b.quantity-b.outside, revenue=round(b.quantity*b.price);
   const ownCost=own===0?0:unit===null?null:round(own*unit);
   const outCost=b.outside===0?0:round(b.outside*b.outPrice+b.outTransport+b.outOther);
   const selling=round(b.selling+b.expenses.reduce((a,c)=>a+c.amount,0));
   const total=ownCost===null?null:round(ownCost+outCost+selling);
   const profit=total===null?null:round(revenue-total);
   const percentage=profit===null||revenue===0?null:round(profit/revenue*100);
   const cash=round(b.deposit+b.pickupCash);
   const targetPrice=b.target===null||total===null?null:Math.ceil((total/b.quantity/(1-b.target/100))*100)/100;
   const compareOwn=unit===null?null:round(revenue-round(b.quantity*unit)-selling);
   const compareOut=b.outPrice===0?null:round(revenue-round(b.quantity*b.outPrice+b.outTransport+b.outOther)-selling);
   return {own,cash,revenue,amountSet,lot,unit,rate,viable,ownCost,outCost,selling,total,profit,percentage,compareOwn,compareOut,targetPrice,actual};
 };
 const count=(data,key,exclude)=>data.bookings.filter(x=>x.stage==='open'&&x.id!==exclude&&flock(x.stock)===key).reduce((n,x)=>n+(x.quantity-x.outside),0);
 const onHand=(data,key)=>data.stock.find(x=>x.key===key)?.quantity??0;
 function pickup(data,idValue,date){
   const b=data.bookings.find(x=>x.id===idValue),m=estimate(b);
   if(!b||b.stage!=='open'||!m)return {error:'This booking is no longer open or valid.'};
   if(!iso(date))return {error:'Enter the actual pickup date.'};
   if(!b.confirmCosts)return {error:'Confirm that the selling price and expenses entered are actual amounts.'};
   if(m.cash>m.revenue)return {error:'Cash received is greater than the sale amount. Correct the payment entries.'};
   if(m.own&&(!m.actual||m.unit===null||b.saleable===null||m.viable<m.own))return {error:'Enter the actual hatch and saleable chick counts for the farm-sourced birds.'};
   if(b.outside&&(!b.outConfirmed||b.outPrice<=0))return {error:'Confirm the outsourced birds are in hand and enter what you paid per chick.'};
   const key=flock(b.stock);
   if(m.own&&onHand(data,key)<m.own)return {error:'Not enough farm birds are physically on hand. Update stock or the outsourced quantity first.'};
   const next={...data,stock:data.stock.map(x=>x.key===key?{...x,quantity:x.quantity-m.own}:x),bookings:data.bookings.map(x=>x.id===idValue?{...x,stage:'closed',actualDate:date,closedTotals:m}:x)};
   return {next};
 }
 return {round,qty,amount,iso,flock,estimate,count,onHand,pickup};
})());
