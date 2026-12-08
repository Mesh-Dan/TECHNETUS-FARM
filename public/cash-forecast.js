(function(root,M){
 'use strict';
 const labels={eggs:'Egg purchase',customer:'Customer payment',other_in:'Other cash in',feed:'Feed',utilities:'Electricity / utilities',transport:'Transport',repayment:'Debt / investor repayment',labour:'Labour',medicine:'Medication',outside_chicks:'Outsourced chicks',other_out:'Other cash out'};
 const esc=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
 const number=x=>Number(x).toLocaleString('en-KE');
 const decimal=x=>(Number(x)/100).toFixed(2);
 const date=x=>new Intl.DateTimeFormat('en-KE',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(x+'T00:00:00Z'));
 const td=(v,c='')=>'<td class="'+c+'">'+esc(v)+'</td>';
 const amt=(n,c='')=>td(M.money(n),c+(n<0?' wf-negative':''));
 const byDate=(a,b)=>a.date.localeCompare(b.date)||a.label.localeCompare(b.label);
 const currency=(n,label,value='')=>'<label>'+esc(label)+'<input name="'+n+'" type="number" min="0" step="0.01" inputmode="decimal" value="'+esc(value)+'" required></label>';
 const button=(label,action,data='')=>'<button type="button" class="secondary" data-wf-action="'+action+'" data-wf-id="'+esc(data)+'">'+esc(label)+'</button>';
 function create(api){
   let version=0,plan=null,dirty=false,busy=false,err='',notice='',editor=null,host=null,request=0,updatedAt=null;
   let ready=false,loadFailed=false;
   const writable=()=>!!api.canWrite();
   function changed(){dirty=true;notice='Unsaved forecast changes.';err='';}
   function reset(){request++;host=null;version=0;plan=null;dirty=false;busy=false;err='';notice='';editor=null;updatedAt=null;ready=false;loadFailed=false;}
   async function read(force=false){
     if(busy||!host||!api.canView())return;
     if(dirty&&force&&!confirm('Discard your unsaved forecast changes and load the shared plan?'))return;
     const ticket=++request;
     busy=true;err='';draw();
     try{
       const result=await api.read();
       if(ticket!==request)return;
       if(!result||!Number.isSafeInteger(Number(result.version)))throw Error();
       version=Number(result.version);plan=result.body||M.initial();
       updatedAt=result.updatedAt;dirty=false;notice='';editor=null;ready=true;loadFailed=false;
     }catch{
       if(ticket!==request)return;
       err='Could not load the shared plan. Reconnect and try Reload. No data was changed.';
       loadFailed=true;
     }finally{if(ticket===request){busy=false;draw();}}
   }
   async function save(){
     if(!dirty||busy||!ready||!writable())return;
     if(editor){err='Finish adding or cancel the open entry before saving.';const status=host.querySelector('.wf-status');status.textContent=err;status.classList.add('wf-negative');return;}
     const ticket=++request;
     busy=true;err='';draw();
     try{
       const answer=await api.save(version,plan);
       if(ticket!==request)return;
       if(answer?.status==='conflict'){err='The shared plan changed on another device. Your edits are still here. Reload to review the latest saved plan.';return;}
       if(answer?.status!=='ok')throw Error();
       version=Number(answer.version);plan=answer.body;updatedAt=answer.updatedAt;dirty=false;notice='Forecast saved. No accounting entries were posted.';
     }catch{if(ticket===request)err='Save was not confirmed. Your draft is still here. Check the connection before retrying.';}
     finally{if(ticket===request){busy=false;draw();}}
   }
   function rowForm(f){
     const r=editor, editing=Boolean(r.id);
     const repeats=!editing&&r.kind==='eggs';
     return '<form class="wf-editor" id="wf-editor"><h3>'+(editing?'Edit planned entry':'Add planned entry')+'</h3>'+
       '<div class="wf-fields">'+
       '<label>Type<select name="kind"'+(r.source?' disabled':'')+'>'+Object.entries(labels).map(([k,v])=>'<option value="'+k+'"'+(k===r.kind?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
       '<label>'+(r.kind==='eggs'?'Farm / supplier name':'Description or reference')+'<input name="label" maxlength="120" value="'+esc(r.label||'')+'" required></label>'+
       '<label>'+(r.kind==='eggs'?'Date you expect to pay':'Expected cash date')+'<input type="date" name="date" min="2000-01-01" max="2099-12-31" value="'+esc(r.date??plan.start)+'" required></label>'+
       (r.kind==='eggs'?'<label>Number of eggs<input name="eggs" type="number" min="1" max="999999" step="1" value="'+esc(r.eggs??'')+'" required></label>'+
         currency('unit','Price per egg (KSh)',r.unit?decimal(r.unit):'')+currency('delivery','Delivery for this farm (KSh)',decimal(r.delivery||0)):
         currency('amount','Expected amount (KSh)',r.amount?decimal(r.amount):''))+
       (repeats?'<label>Repeat weekly (number of purchases)<input name="repeat" type="number" value="'+esc(r.repeat||1)+'" min="1" max="8" step="1" required></label>':'')+
       '</div><p class="wf-help">'+(r.kind==='eggs'?'Plan each farm separately. Enter delivery once per pickup, or use a separate Transport entry for a shared trip.':'Use the date the money will actually move, not just the invoice or sale date.')+'</p>'+
       '<p><button type="submit">'+(editing?'Update entry':'Add to draft')+'</button> '+button('Cancel','cancel')+'</p></form>';
   }
   function invoicePanel(){
     const invoices=api.invoices?.();
     if(!Array.isArray(invoices))return '<p class="wf-help">People with Sales access can also view open invoice references here.</p>';
     const total=invoices.reduce((sum,r)=>sum+r.amount,0);
     return '<details><summary>Open invoices to review ('+invoices.length+' · '+M.money(total)+')</summary>'+
       '<p>Dated customer receipts only enter the forecast when you plan them. Invoice due dates are a starting point, not proof of payment. Duplicate invoice numbers are omitted. Bookings without an invoice can be added manually.</p>'+
       (invoices.length?'<ul class="wf-invoices">'+invoices.map(r=>{
         const planned=plan.rows.some(l=>l.source===r.source);
         return '<li>'+esc(r.label)+' · '+M.money(r.amount)+(r.date?' · due '+date(r.date):' · no due date')+' '+
           (planned?'<span>Linked in plan</span>':writable()&&!busy?button('Plan receipt','invoice',r.source):'')+'</li>';
       }).join('')+'</ul>':'<p>No verified open invoice balances available.</p>')+'</details>';
   }
   function draw(){
     if(!host?.isConnected||!api.canView())return;
     const f=plan?M.forecast(plan):null,edit=writable()&&!busy&&!loadFailed, fStatus=err||notice||
       (busy?'Working…':updatedAt?'Shared plan loaded.':'No shared forecast has been saved.');
     host.innerHTML='<div class="head"><div><h2>Weekly Cash Forecast</h2><p class="wf-sub">Plan cash by payment date before you commit to eggs, feed or repayments.</p></div>'+
       '<div class="toolbar">'+button('Reload saved plan','reload')+(writable()?' <button type="button" data-wf-action="save"'+(!dirty||busy||loadFailed?' disabled':'')+'>Save shared forecast</button>':'')+'</div></div>'+
       '<p role="status" class="wf-status'+(err?' wf-negative':'')+'">'+esc(fStatus)+'</p>'+
       (!f?'':`<section class="panel wf-panel" aria-label="Available cash">
       <h3>Opening cash</h3><p>Use balances available before the first planned payment. If you move the start date forward, update the balances and exclude anything already paid or received.</p>
       ${edit?'<form id="wf-opening"><div class="wf-fields"><label>Start date (Kenya)<input name="start" type="date" min="2000-01-01" max="2099-11-01" required value="'+esc(plan.start)+'"></label>'+
         currency('cash','Cash in hand (KSh)',decimal(plan.cash))+currency('mpesa','M-Pesa (KSh)',decimal(plan.mpesa))+currency('bank','Bank (KSh)',decimal(plan.bank))+
         '</div><p><button class="secondary" type="submit">Apply opening cash</button></p></form>':''}
       <div class="wf-cards"><div><span>Opening cash · ${esc(date(plan.start))}</span><strong>${M.money(f.weeks[0].opening)}</strong></div>
       <div><span>First date cash falls short</span><strong class="${f.firstGap?'wf-negative':''}">${f.firstGap?date(f.firstGap.date)+' · '+M.money(f.firstGap.amount):'No shortfall in plan'}</strong></div>
       <div><span>Largest cash shortfall</span><strong class="${f.peakShortfall?'wf-negative':''}">${M.money(f.peakShortfall)}</strong></div>
       <div><span>Projected cash · ${esc(date(f.horizon))}</span><strong class="${f.balance<0?'wf-negative':''}">${M.money(f.balance)}</strong></div></div></section>
       <section class="panel wf-panel"><h3>Eight-week outlook</h3>
       <p class="wf-help">Weeks are seven days from your start date. If cash comes in on the same date as an expense, the forecast assumes the expense comes first.</p>
       <div class="scroll"><table class="wf-table"><thead><tr><th>Week</th><th>Opening</th><th>Eggs</th><th>Eggs + delivery</th><th>Expected in</th><th>All cash out</th><th>Closing</th><th>Largest gap</th></tr></thead><tbody>
       ${f.weeks.map((w,i)=>'<tr><th scope="row">'+(i+1)+'. '+date(w.from)+' to '+date(w.to)+'</th>'+amt(w.opening)+td(number(w.eggQty),'wf-num')+amt(w.eggCost)+amt(w.receipts)+amt(w.payments)+amt(w.closing)+amt(Math.max(0,-w.low),w.low<0?'wf-negative':'')+'</tr>').join('')}
       </tbody></table></div>
       <details><summary>See daily cash timing</summary><div class="scroll"><table class="wf-table"><thead><tr><th>Kenya date</th><th>Payments</th><th>Cash before receipts</th><th>Expected receipts</th><th>Cash at day end</th></tr></thead><tbody>
       ${f.weeks.flatMap(w=>w.days).map(d=>'<tr><th scope="row">'+date(d.date)+'</th>'+amt(d.moneyOut)+amt(d.beforeReceipts)+amt(d.moneyIn)+amt(d.closing)+'</tr>').join('')||'<tr><td colspan="5">No dated entries in this forecast window.</td></tr>'}</tbody></table></div></details></section>
       <section class="panel wf-panel"><h3>Planned payments and receipts</h3>
       ${edit?button('Add egg purchase','new','eggs')+' '+button('Add other payment or receipt','new','feed'):''}
       ${edit&&editor?rowForm(f):''}
       <p class="wf-help">Planning only. No purchase, receipt, payment or journal entry is created. Exclude cleared items once reflected in opening cash.</p>
       <div class="scroll"><table class="wf-table"><thead><tr><th>Date</th><th>Farm / reference</th><th>Type</th><th>Details</th><th>Cash impact</th><th>Status</th>${edit?'<th>Actions</th>':''}</tr></thead><tbody>
       ${[...plan.rows].sort(byDate).map(r=>{
         const status=r.excluded?'Excluded':r.date<plan.start||r.date>f.horizon?'Outside 8 weeks':'Planned';
         return '<tr><th scope="row">'+date(r.date)+'</th>'+td(r.label)+td(labels[r.kind])+td(r.kind==='eggs'?number(r.eggs)+' × '+M.money(r.unit)+' + '+M.money(r.delivery)+' delivery':'—')+
           amt((M.incoming(r.kind)?1:-1)*M.amount(r))+td(status)+(edit?'<td>'+button('Edit','edit',r.id)+' '+button(r.excluded?'Include':'Exclude','toggle',r.id)+' '+button('Remove','remove',r.id)+'</td>':'')+'</tr>';
       }).join('')||'<tr><td colspan="7">No entries yet. Start with this week’s egg purchases.</td></tr>'}
       </tbody></table></div>${invoicePanel()}</section>`);
     host.querySelectorAll('[data-wf-action]').forEach(b=>{b.onclick=()=>act(b.dataset.wfAction,b.dataset.wfId);});
     const form=host.querySelector('#wf-opening');
     if(form)form.onsubmit=e=>{
       e.preventDefault();const formData=new FormData(form),start=String(formData.get('start'));
       const values=['cash','mpesa','bank'].map(k=>M.cents(formData.get(k)));
       if(!M.dateKey(start)||start>'2099-11-01'||values.some(v=>!Number.isSafeInteger(v))){err='Check the start date and opening balances.';draw();return;}
       if(start!==plan.start||values.some((v,i)=>v!==[plan.cash,plan.mpesa,plan.bank][i])){[plan.cash,plan.mpesa,plan.bank]=values;plan.start=start;changed();}
       draw();
     };
     const ef=host.querySelector('#wf-editor');
     if(ef){
       ef.elements.kind.onchange=()=>{const data=new FormData(ef);editor={...editor,kind:data.get('kind'),label:data.get('label'),date:data.get('date')};draw();host.querySelector('#wf-editor select')?.focus();};
       ef.onsubmit=e=>{
         e.preventDefault();const fields=new FormData(ef),r={...editor,label:String(fields.get('label')||'').trim(),date:String(fields.get('date'))};
         const repeat=Number(fields.get('repeat')||1);
         if(!M.dateKey(r.date)||!r.label||r.label.length>120||repeat<1||repeat>8||!Number.isInteger(repeat)){err='Enter a name, valid cash date and weekly repeat count.';draw();return;}
         if(M.add(r.date,(repeat-1)*7)>'2099-12-31'){err='The last repeated purchase is outside the valid date range.';draw();return;}
         if(r.kind==='eggs'){
           r.eggs=Number(fields.get('eggs'));r.unit=M.cents(fields.get('unit'));r.delivery=M.cents(fields.get('delivery'));
           if(!Number.isInteger(r.eggs)||r.eggs<1||r.eggs>999999||!(r.unit>0)||r.unit>=100000000||!Number.isSafeInteger(r.delivery)||r.delivery>=10000000000||M.amount(r)>=1000000000000){err='Check the egg quantity, unit price and delivery amount.';draw();return;}
         }else{
           r.amount=M.cents(fields.get('amount'));if(!(r.amount>0)||r.amount>=1000000000000){err='Enter a positive planned amount.';draw();return;}
         }
         if(!r.id&&plan.rows.length+repeat>240){err='The plan can hold 240 entries. Remove old entries first.';draw();return;}
         const row={id:r.id||crypto.randomUUID(),kind:r.kind,date:r.date,label:r.label,excluded:r.excluded===true,
           ...(r.kind==='eggs'?{eggs:r.eggs,unit:r.unit,delivery:r.delivery}:{amount:r.amount}),...(r.source?{source:r.source}:{})};
         if(r.id)plan.rows=plan.rows.map(l=>l.id===r.id?row:l);
         else for(let i=0;i<repeat;i++)plan.rows.push({...row,id:i?crypto.randomUUID():row.id,date:M.add(row.date,7*i)});
         editor=null;changed();draw();host.querySelector('.wf-status')?.scrollIntoView?.({block:'nearest'});
       };
     }
   }
   function act(action,value){
     if(action==='reload'){void read(true);return;}
     if(action==='save'){void save();return;}
     if(!plan||!writable()||busy||loadFailed)return;
     const row=plan.rows.find(r=>r.id===value);
     if(action==='new'&&Object.hasOwn(labels,value))editor={kind:value,date:plan.start,excluded:false};
     if(action==='cancel')editor=null;
     if(action==='invoice'){
       const inv=api.invoices?.().find(r=>r.source===value);
       if(inv&&!plan.rows.some(r=>r.source===value))editor={...inv,kind:'customer',date:inv.date>=plan.start?inv.date:'',excluded:false};
     }
     if(action==='edit'&&row)editor={...row};
     if(action==='toggle'&&row){row.excluded=!row.excluded;changed();}
     if(action==='remove'&&row&&confirm('Remove this entry from the forecast draft?')){
       plan.rows=plan.rows.filter(r=>r.id!==row.id);if(editor?.id===row.id)editor=null;changed();
     }
     draw();
     if(['new','edit','invoice'].includes(action))host.querySelector('#wf-editor')?.scrollIntoView?.({block:'nearest'});
   }
   return {mount(node){host=node;draw();if(!ready&&!busy&&!loadFailed)void read();},reset};
 }
 root.TechnestusCashForecastUI={create};
})(window,window.TechnestusCashForecast);
