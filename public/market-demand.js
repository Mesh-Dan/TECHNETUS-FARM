(function(root,H,M){
'use strict';
if(!H||!M)return;
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=new Intl.NumberFormat('en-KE');
const date=new Intl.DateTimeFormat('en-KE',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const stamp=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
const fmt=x=>n.format(x);
const money=x=>'KSh '+new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2}).format(x/100);
const cell=x=>'<td>'+e(x)+'</td>';
const table=(caption,head,body,empty)=>'<div class="scroll"><table><caption class="md-sr">'+e(caption)+'</caption><thead><tr>'+head.map(x=>'<th scope="col">'+e(x)+'</th>').join('')+'</tr></thead><tbody>'+(body.join('')||'<tr><td colspan="'+head.length+'">'+e(empty)+'</td></tr>')+'</tbody></table></div>';
const card=(k,v)=>'<div class="card"><span>'+e(k)+'</span><strong>'+fmt(v)+'</strong></div>';
const input=(name,label,value,max,step='1')=>'<label>'+e(label)+'<input name="'+name+'" type="number" min="0" max="'+max+'" step="'+step+'" inputmode="'+(step==='1'?'numeric':'decimal')+'" value="'+e(value)+'"></label>';
const sample={units:'100',ready:'70',price:'110',own:'75',supplier:'95',delivery:'600'};
const blank=Object.fromEntries(Object.keys(sample).map(k=>[k,'']));
function mount(host,api){
 let serial=0,data=null,quotes=null,busy=false,problem=false,days=28,rate=80,draft={...blank};
 const active=()=>host.isConnected&&api.allowed();
 const draw=()=>{
  if(!active())return;
  const plan=data?M.coverage(H.plan(data,{rate,days})):null;
  const t=plan?.totals;
  const g=quotes?M.inquiries(quotes,Date.parse(data?.asOf)||Date.now()):[];
  host.innerHTML='<div class="md-root"><div class="head"><div><h2>Market Demand</h2><p>Review confirmed orders and customer interest before setting eggs or sourcing birds.</p></div></div>'+
   (api.sample?'<p class="note"><b>Sample data only.</b> The preview is not connected to your farm.</p>':'')+
   '<section class="panel"><h3>Confirmed pickups &amp; supply</h3>'+
   '<form class="md-controls" data-md-plan><label>Planning window<select name="days">'+[14,28,42,56,84].map(x=>'<option value="'+x+'" '+(x===days?'selected':'')+'>'+x+' days</option>').join('')+'</select></label>'+
   input('rate','Assumed hatch rate (%)',rate,100)+'<button type="submit" '+(busy?'disabled':'')+'>Refresh &amp; recalculate</button></form>'+
   (busy?'<p role="status">Checking orders and available stock…</p>':'')+
   (problem?'<p role="alert">Couldn’t verify farm supply. Refresh online before promising chicks.</p>':'')+
   (plan?'<div class="cards">'+card('Confirmed birds',t.confirmed)+card('Assigned / in hand',t.inHand)+card('Short with supply in hand',t.confirmed-t.inHand)+card('Still short after forecast',t.short)+'</div>'+
    '<p>Includes overdue orders. Quote holds are separate. Other stock, brooding and expected hatches are possible cover, not confirmed allocations. Check breed and age in Hatch-to-Orders before committing.</p>'+
    '<p class="muted">'+(Number.isFinite(Date.parse(data.asOf))?'Checked '+e(stamp.format(new Date(data.asOf)))+' (Kenya time).':'')+'</p>'+
    table('Supply by pickup date',['Pickup date','Confirmed','Quote holds','In hand','Other stock','Brooding','Expected hatch','Still short'],plan.days.map(d=>'<tr><th scope="row">'+e(date.format(new Date(d.date+'T00:00:00Z'))+(d.date<data.today?' • overdue':''))+'</th>'+['confirmed','held','inHand','otherStock','brooding','expected','short'].map(k=>cell(fmt(d[k]))).join('')+'</tr>'),'No dated orders or quote holds in this window.')+
    (plan.undated?'<p class="note">'+fmt(plan.undated)+' booked birds have no verified pickup date and are excluded from dated totals.</p>':'')+
    (api.openPlanner?'<button type="button" class="secondary" data-md-planner>Open Hatch-to-Orders</button>':''):'')+'</section>'+
   '<section class="panel"><h3>Customer interest by breed &amp; age</h3><p>Unconfirmed portal requests and quotes. These numbers are not orders, and accepting a quote moves it out of this list.</p>'+
   (!quotes?'<p role="status">'+(busy?'Checking customer requests…':'Customer requests could not be verified. Refresh to retry.')+'</p>':
   table('Unconfirmed portal requests',['Breed / product','Requested age','Awaiting quote (birds)','Quoted, awaiting acceptance (birds)','Requests'],g.map(x=>'<tr><th scope="row">'+e(x.name)+'</th>'+cell((x.lo===x.hi?x.lo:x.lo+'–'+x.hi)+' days')+cell(fmt(x.requests))+cell(fmt(x.quoted))+cell(fmt(x.tally))+'</tr>'),'No active portal inquiries in the latest records.')+
   (quotes.length>=200?'<p class="note">This view is limited to the latest 200 portal records.</p>':'')+
   '<p class="muted">Phone or WhatsApp interest is not included unless the buyer submits a portal request.</p>')+'</section>'+
   '<section class="panel"><h3>Test the margin before sourcing</h3><p>Enter the matching birds you can actually supply, then compare a supplier quote. Nothing is reserved or saved.</p>'+
   '<button class="secondary" type="button" data-md-sample>Try the 100-bird example</button>'+
   '<form class="md-controls md-scenario" data-md-scenario>'+
   input('units','Birds ordered',draft.units,99999)+input('ready','Matching birds available now',draft.ready,99999)+
   input('price','Selling price per bird (KSh)',draft.price,9999999,'0.01')+input('own','Farm cost per bird (KSh)',draft.own,9999999,'0.01')+
   input('supplier','Supplier cost per bird (KSh)',draft.supplier,9999999,'0.01')+
   input('delivery','Total transport and other direct costs (KSh)',draft.delivery,9999999,'0.01')+
   '<button type="submit">Calculate margin</button></form><div data-md-result aria-live="polite"></div></section></div>';
  const f=host.querySelector('[data-md-scenario]');
  f.oninput=()=>{draft=Object.fromEntries(new FormData(f));result();};
  f.onsubmit=ev=>{ev.preventDefault();draft=Object.fromEntries(new FormData(f));result();};
  host.querySelector('[data-md-sample]').onclick=()=>{draft={...sample};for(const k of Object.keys(draft))f.elements[k].value=draft[k];result();};
  const pf=host.querySelector('[data-md-plan]');
  pf.onchange=()=>{const v=new FormData(pf);if(pf.checkValidity()){days=Number(v.get('days'));if(v.get('rate')!=='')rate=Number(v.get('rate'));}};
  pf.onsubmit=ev=>{ev.preventDefault();if(pf.elements.rate.value==='')return;days=Number(pf.elements.days.value);rate=Number(pf.elements.rate.value);void load();};
  const planner=host.querySelector('[data-md-planner]');if(planner)planner.onclick=()=>api.openPlanner();
  result();
 };
 function result(){
  const box=host.querySelector('[data-md-result]'), r=M.estimate(draft);
  box.classList.remove('md-loss');
  if(!r){box.textContent='Enter a positive order quantity, available birds and the selling price.';return;}
  box.textContent=fmt(r.farm)+' from your farm · '+fmt(r.outside)+' to source.';
  if(r.margin===undefined){box.textContent+=' Enter the applicable bird costs and total extra costs. Use 0 only where there’s no cost.';return;}
  box.textContent+=' Sales '+money(r.revenue)+' · direct costs '+money(r.cost)+' · estimated direct margin '+money(r.margin)+(r.percent===null?'':' ('+r.percent.toFixed(1)+'%)')+' · break-even '+money(r.breakEven)+' per bird. Excludes overhead not entered.';
  box.classList.toggle('md-loss',r.margin<0);
 }
 async function load(){
  const ticket=++serial;busy=true;problem=false;data=null;quotes=null;draw();
  const [s,q]=await Promise.allSettled([Promise.resolve().then(api.snapshot),Promise.resolve().then(api.quotes)]);
  if(ticket!==serial||!active())return;
  const v=s.value;
  if(s.status==='fulfilled'&&v&&H.valid(v.today)&&['stock','brooding','hatches','bookings'].every(k=>Array.isArray(v[k])))data=v;
  else problem=true;
  if(q.status==='fulfilled'&&Array.isArray(q.value))quotes=q.value;
  busy=false;draw();
 }
 void load();
 return ()=>{serial++;};
}
root.TechnestusMarketDemand={mount};
})(window,window.TechnestusHatchOrders,window.TechnestusDemandMath);
