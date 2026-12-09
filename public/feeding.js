(()=>{
 'use strict';
 const format=new Intl.NumberFormat('en-KE',{maximumFractionDigits:3});
 const shillings=new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const escape=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const kg=x=>format.format(Number(x)||0);
 const money=x=>x==null?'—':'KSh '+shillings.format(Number(x));
 const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',dateStyle:'short'}).format(new Date());
 const safe=x=>escape(x);
 function table(title,head,rows,empty){
   return '<section class="feed-panel"><h3>'+title+'</h3>'+(!rows.length?'<p class="feed-muted">'+empty+'</p>':
     '<div class="feed-scroll"><table><thead><tr>'+head.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+
      rows.map(row=>'<tr>'+row.map(cell=>'<td>'+safe(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>')+'</section>';
 }
 function make(adapter){
   let epoch=0;
   function reset(){epoch++;}
   async function mount(main){
     const token=++epoch, current=()=>token===epoch&&adapter.active();
     main.innerHTML='<div class="feed-register"><h2>Feeding</h2><p role="status">Loading feed stock…</p></div>';
     try{
       const data=await adapter.read();
       if(!current())return;
       const {stock=[],batches=[],moves=[],totals=[],costs=false,canReceive=false,spending=null}=data||{};
       const scope='Track feed inventory, purchases and other feeding expenses. Link feed issued to a Brooding or Bird stock batch. Enter quantities in kilograms.';
       const input=(name,label,attrs)=>'<label>'+label+'<input name="'+name+'" '+attrs+'></label>';
       const qty=input('kg','Quantity (kg)','type="number" min="0.001" max="100000" step="0.001" inputmode="decimal" required');
       const date=input('date','Date','type="date" min="2000-01-01" max="'+day()+'" value="'+day()+'" required');
       const note=(label)=>input('note',label,'maxlength="200"');
       const option=(value,label)=>'<option value="'+safe(value)+'">'+safe(label)+'</option>';
       const disabled=adapter.online()?'':' disabled';
       const receive=canReceive?'<form data-feed-action="receive" class="feed-panel"><h3>Receive feed</h3><fieldset'+disabled+'>'+
         date+'<label>Feed name<input name="feed" list="feed-names" required minlength="2" maxlength="80" placeholder="Choose or type a feed name"></label>'+
         '<datalist id="feed-names">'+stock.map(x=>option(x.feed,x.feed)).join('')+'</datalist>'+qty+
         input('cost','Total purchase cost (KSh)','type="number" min="0" max="100000000" step="0.01" inputmode="decimal" required')+
         note('Supplier or reference (optional)')+'<button type="submit">Save received feed</button></fieldset></form>':'';
       const extras=canReceive?'<form data-feed-action="expense" class="feed-panel"><h3>Other feeding expense</h3><p class="feed-muted">Record transport, milling or other feed-related costs here only if they are not already included in a feed purchase.</p><fieldset'+disabled+'>'+
         date+input('cost','Expense amount (KSh)','type="number" min="0.01" max="100000000" step="0.01" inputmode="decimal" required')+
         input('note','Expense description','required minlength="2" maxlength="200" placeholder="e.g. Transport for chick mash"')+
         '<button type="submit">Save feeding expense</button></fieldset></form>':'';
       const reorder=canReceive&&stock.length?'<form data-feed-action="reorder" class="feed-panel"><h3>Set low-stock alert</h3><p class="feed-muted">A feed is flagged when stock reaches this level or falls below it.</p><fieldset'+disabled+'>'+
         '<label>Feed<select name="feed" required><option value="">Choose feed</option>'+stock.map(x=>option(x.feed,x.feed)).join('')+'</select></label>'+
         input('kg','Reorder level (kg)','type="number" min="0" max="100000" step="0.001" inputmode="decimal" required')+
         '<button type="submit">Save reorder level</button></fieldset></form>':'';
       const available=stock.filter(x=>Number(x.kg)>0);
       const issue=batches.length&&available.length?'<form data-feed-action="issue" class="feed-panel"><h3>Issue feed to a batch</h3><fieldset'+disabled+'>'+
         date+'<label>Feed<select name="feed" required><option value="">Choose feed</option>'+
         available.map(x=>option(x.feed,x.feed+' · '+kg(x.kg)+' kg available')).join('')+'</select></label>'+
         '<label>Batch<select name="batch" required><option value="">Choose batch</option>'+
         batches.map((x,i)=>option(String(i),x.label+(x.breed?' · '+x.breed:'')+' · '+(x.kind==='brooding'?'Brooding':'Bird stock')+' ('+x.id+')')).join('')+
         '</select></label>'+qty+note('Note (optional)')+'<button type="submit">Save feed issued</button></fieldset></form>':
         '<section class="feed-panel"><h3>Issue feed to a batch</h3><p class="feed-muted">You need feed in stock and an active batch you can edit.</p></section>';
       const low=stock.filter(x=>Number(x.kg)<=0||(x.reorder!=null&&Number(x.kg)<=Number(x.reorder)));
       main.innerHTML='<div class="feed-register"><header class="feed-heading"><div><h2>Feeding</h2><p>'+scope+'</p></div>'+
         '<button type="button" class="secondary" data-feed-refresh>Refresh stock</button></header>'+
         '<p class="feed-status" role="status"></p>'+
         (low.length?'<p class="feed-alert"><strong>Feed to buy:</strong> '+low.map(x=>safe(x.feed)+' ('+kg(x.kg)+' kg left)').join(', ')+'</p>':'')+
         table('Feed inventory',['Feed','On hand (kg)','Reorder level (kg)','Status',...(costs?['Stock value']:[])],
           stock.map(x=>[x.feed,kg(x.kg),x.reorder==null?'Not set':kg(x.reorder),Number(x.kg)<=0?'Out of stock':low.includes(x)?'Buy feed':'In stock',...(costs?[money(x.cost)]:[])]),'No feed received yet.')+
         (spending?table('Feeding spending to date',['Feed purchases','Other expenses','Total'],[
           [money(spending.purchases),money(spending.extras),money(Number(spending.purchases)+Number(spending.extras))]],''):'')+
         '<div class="feed-grid">'+receive+issue+reorder+extras+'</div>'+
         table('Feed used by batch',['Batch','Stage','Feed issued (kg)',...(costs?['Feed cost']:[])],
           totals.map(x=>[x.batch,x.kind==='brooding'?'Brooding':'Bird stock',kg(x.kg),...(costs?[money(x.cost)]:[])]),'No feed issued to a batch yet.')+
         table('Recent movements',['Date','Movement','Feed','Batch','kg',...(costs?['Cost']:[]),'Reference'],
           moves.map(x=>[x.day,x.kind==='receive'?'Received':x.kind==='expense'?'Expense':'Issued',x.feed||'—',x.batch||'—',x.kind==='expense'?'—':kg(x.kg),...(costs?[money(x.cost)]:[]),x.detail||'—']),'No movements yet.')+
         '<p class="feed-muted">Feed issued uses the weighted-average stock cost at posting. This register does not post to Accounting or change existing batch profit. Do not count the same cost twice.</p></div>';
       const status=main.querySelector('.feed-status');
       main.querySelector('[data-feed-refresh]').onclick=()=>mount(main);
       if(!adapter.online())status.textContent='Connect to the internet to save changes.';
       let posting=false;
       main.querySelectorAll('[data-feed-action]').forEach(form=>{
         let id,fingerprint;
         form.onsubmit=async e=>{
           e.preventDefault();
           if(posting||!current()||!adapter.online())return;
           const v=new FormData(form),kind=form.dataset.feedAction;
           const selected=v.get('batch'),batch=kind==='issue'&&selected!==''?batches[Number(selected)]:null;
           if(kind==='issue'&&!batch){status.textContent='Choose a batch.';return;}
           const p={p_kind:kind,p_day:v.get('date')||null,p_feed:v.get('feed')||null,p_kg:kind==='expense'?0:Number(v.get('kg')),
             p_cost:['receive','expense'].includes(kind)?Number(v.get('cost')):null,p_batch_kind:batch?.kind??null,p_batch_id:batch?.id??null,p_detail:v.get('note')};
           const sig=JSON.stringify(p);
           if(sig!==fingerprint){id=adapter.id();fingerprint=sig;}
           posting=true;
           main.querySelectorAll('fieldset,[data-feed-refresh]').forEach(b=>b.disabled=true);
           status.textContent='Saving…';
           try{
             await adapter.post({...p,p_id:id});
             if(!current())return;
             await mount(main);
             const next=main.querySelector('.feed-status');
             if(adapter.active()&&next)next.textContent=({receive:'Feed received. Stock updated.',issue:'Feed issued. Batch usage and stock updated.',reorder:'Reorder level saved.',expense:'Feeding expense recorded.'})[kind];
           }catch(err){
             if(current()){status.textContent=err.message||'Could not save feed. Try again.';main.querySelectorAll('fieldset,[data-feed-refresh]').forEach(b=>b.disabled=false);}
           }finally{posting=false;}
         };
       });
     }catch(err){
       if(!current())return;
       main.innerHTML='<div class="feed-register"><h2>Feeding</h2><p role="status">Could not load feeding records.</p><button type="button">Try again</button></div>';
       main.querySelector('button').onclick=()=>mount(main);
     }
   }
   return {mount,reset};
 }
 window.TechnestusFeeding={make};
})();
