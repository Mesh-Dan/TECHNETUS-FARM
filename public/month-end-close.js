(() => {
 'use strict';
 const access=()=>!!sessionUser&&userProfile?.active===true&&userProfile.role==='super_admin';
 const active=()=>access()&&page==='month-end';
 const enabled=location.hostname==='technetus-farm.vercel.app'||(location.hostname==='127.0.0.1'&&window.TECHNESTUS_TEST_CLOSE===true);
 const escText=v=>esc(String(v??''));
 const monthEnd=m=>{
   if(typeof m!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(m))return null;
   const [y,n]=m.split('-').map(Number);return new Date(Date.UTC(y,n,0)).toISOString().slice(0,10);
 };
 const fmt=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
 const state={owner:null,ticket:0,data:null,review:null,error:'',busy:false,post:false,month:''};
 function reset(){
   const id=sessionUser?.id??null;
   if(state.owner!==id)Object.assign(state,{owner:id,ticket:state.ticket+1,data:null,review:null,error:'',busy:false,post:false,month:''});
 }
 function showError(e){return typeof e==='string'?e:'Could not verify the month-end update. Refresh and check closing history before retrying.';}
 const words=['Choose a finished month','Finish the cash and stock','Correct undated financial records','Statement and cash-count totals','Choose the latest closed period'];
 async function read(date=null){
   if(!active()||state.busy||!supabaseClient)return;
   const owner=sessionUser.id,ticket=++state.ticket;
   state.busy=true;state.error='';draw();
   try{
     const {data,error}=await supabaseClient.rpc('technestus_month_end_read',{p_end:date});
     if(!active()||owner!==sessionUser?.id||ticket!==state.ticket)return;
     if(error||!Array.isArray(data?.history)){
       state.error=error?.code==='PGRST202'?'Month-end closing is not activated on this database.':'Could not load the month-end checks.';state.review=null;return;
     }
     state.data=data;
     if(!state.month)state.month=data.lastFinishedMonthEnd?.slice(0,7)||'';
     state.review=date&&data.cashCheck?{end:date,book:data.cashCheck,cutoff:data.cutoff??null}:null;
   }catch{if(active()&&owner===sessionUser?.id)state.error='Could not load the month-end checks.';}
   finally{if(owner===sessionUser?.id&&ticket===state.ticket){state.busy=false;if(active())draw();}}
 }
 async function change(payload,errorNode,button){
   if(!active()||!enabled||state.post)return;
   const owner=sessionUser.id;state.post=true;if(button)button.disabled=true;
   errorNode.textContent='';
   let ok=false;
   try{
     const {data,error}=await supabaseClient.rpc('technestus_month_end_change',payload);
     if(owner!==sessionUser?.id)return;
     if(data?.status==='conflict')return errorNode.textContent='The closing cutoff changed on another device. Refresh before continuing.';
     if(error||data?.status!=='ok')return errorNode.textContent=words.some(w=>error?.message?.startsWith(w))?error.message:showError();
     ok=true;
   }catch{if(owner===sessionUser?.id)errorNode.textContent=showError();}
   finally{if(owner===sessionUser?.id){state.post=false;if(button)button.disabled=false;}}
   if(ok&&owner===sessionUser?.id&&active()){
     closeModal();state.review=null;await read();
   }
 }
 const field=(n,l,type,attrs='')=>'<div class="field"><label for="me-'+n+'">'+escText(l)+'</label><input type="'+type+'" name="'+n+'" id="me-'+n+'" '+attrs+'></div>';
 const td=x=>'<td>'+escText(x)+'</td>';
 function evidence(x){
   if(!active())return;
   const ev=x.evidence, rows=ev&&x.event_kind==='close'
     ?[['ERP cash on hand',cash(ev.cash)],['Cash counted',cash(ev.actualCash)],['ERP bank / M-Pesa',cash(ev.bankMobile)],
       ['Reconciled bank / M-Pesa',cash(ev.actualBankMobile)],['Birds in month-end records',ev.birdsPerRecords],['Physical birds at month end',ev.physicalBirds],
       ['Evidence reference',ev.reference]]:[['Remaining cutoff',ev?.remainingCutoff||'None']];
   openModal(x.event_kind==='close'?'Close record':'Reopen record',
     '<p><strong>'+escText(x.month_end)+'</strong> · '+escText(x.actor_name)+'</p><p>'+escText(x.note)+'</p>'+
     '<div class="scroll"><table><tbody>'+rows.map(([l,v])=>'<tr><th>'+escText(l)+'</th>'+td(v)+'</tr>').join('')+'</tbody></table></div>');
 }
 function reopen(cutoff){
   if(!active()||!enabled||!cutoff)return;
   openModal('Reopen the latest period','<form id="meReopen"><p>Reopening releases the latest lock through <strong>'+escText(cutoff)+
     '</strong>. Any earlier cutoff remains. Your reason will be kept in the Audit Trail.</p><div><label for="me-reason">Why are you reopening it?</label><textarea name="reason" id="me-reason" minlength="8" maxlength="1000" required></textarea></div>'+
     '<p><button type="submit">Reopen latest close</button></p><p role="alert" id="me-reopen-error"></p></form>');
   const f=document.querySelector('#meReopen');
   f.onsubmit=e=>{e.preventDefault();const reason=f.elements.reason.value.trim();if(reason.length<8)return;
     void change({p_action:'reopen',p_end:cutoff,p_expected:cutoff,p_note:reason},f.querySelector('#me-reopen-error'),f.querySelector('button'));};
 }
 function draw(){
   if(!active())return;
   const main=document.getElementById('main'),data=state.data,r=state.review,cutoff=data?.cutoff;
   const rows=(data?.history||[]).map(x=>'<tr>'+td(x.month_end)+td(x.event_kind==='close'?'Closed':'Reopened')+
     td(x.actor_name)+td(x.occurred_at?fmt.format(new Date(x.occurred_at)):'')+td(x.note)+
     '<td><button class="secondary" type="button" data-me-event="'+escText(x.id)+'">View record</button></td></tr>').join('');
   const ready=r&&!state.busy&&!state.error&&num(r.book.undated)===0&&r.end<=data.lastFinishedMonthEnd&&(!cutoff||r.end>cutoff);
   function num(n){return Number(n)||0;}
   main.innerHTML='<div class="head"><div><h2>Month-End Close</h2><p class="muted">Cash reconciliation, stock sign-off and a dated accounting lock</p></div><button id="meRefresh" class="secondary" type="button">Refresh</button></div>'+
     (state.error?'<p class="note" role="alert">'+escText(state.error)+'</p>':'')+
     (!enabled?'<p class="note">Preview is read-only. You cannot lock or reopen a live month here.</p>':'')+
     '<section class="panel"><h3>Closing cutoff</h3><p>'+ (!data?(state.busy?'Loading…':'Closing status unavailable.'):cutoff?'Financial postings are locked through <strong>'+escText(cutoff)+'</strong>.':'No months have been closed.')+
     '</p><p class="muted">A close locks all postings through the selected month-end. Future entries stay open. Only the Super Admin can reopen the latest close.</p>'+
     (cutoff&&enabled?'<button type="button" class="secondary" id="meReopenButton">Reopen latest close</button>':'')+'</section>'+
     '<form class="panel" id="meReview"><h3>1. Review the books</h3><div class="fields">'+field('month','Finished month','month','required value="'+escText(state.month)+'"'+(data?.lastFinishedMonthEnd?' max="'+escText(data.lastFinishedMonthEnd.slice(0,7))+'"':''))+
     '</div><p><button>Check month-end balances</button></p></form>'+
     (r?'<section class="panel"><h3>2. Reconcile as of '+escText(r.end)+'</h3><div class="cards"><div class="card"><small>ERP cash on hand</small><strong>'+escText(cash(r.book.cash))+'</strong></div>'+
       '<div class="card"><small>ERP bank / M-Pesa combined</small><strong>'+escText(cash(r.book.bankMobile))+'</strong></div></div>'+
       (num(r.book.undated)>0?'<p class="note">'+escText(r.book.undated)+' financial entry or entries lack a valid posting date. Correct them before closing.</p>':'')+
       '<p class="muted">Enter actual cash and statement balances for that date. For stock, use the recorded and physical bird counts from month-end, not the numbers on today’s dashboard.</p>'+
       (ready&&enabled?'<form id="meClose"><div class="fields">'+
        field('cash','Actual cash counted (KSh)','number','required min="0" step="0.01"')+
        field('bank','Reconciled bank + M-Pesa (KSh)','number','required step="0.01"')+
        field('stockRecords','Live bird count per month-end records','number','required min="0" step="1"')+
        field('stockCount','Physical bird count at month-end','number','required min="0" step="1"')+
        field('reference','Statement and stock count references','text','required minlength="3" maxlength="240"')+
        '<div class="wide"><label for="me-note">Closing note</label><textarea id="me-note" name="note" minlength="8" maxlength="1000" required></textarea></div></div>'+
        '<label><input name="reviewed" type="checkbox" style="width:auto" required> I reviewed the month-end cash, stock, unpaid balances and necessary adjustments.</label>'+
        '<p role="alert" id="me-close-error"></p><button>Close through '+escText(r.end)+'</button></form>':'')+'</section>':'')+
     '<section class="panel scroll"><h3>Close and reopen history</h3><table><thead><tr><th>Month-end</th><th>Action</th><th>By</th><th>Time (Kenya)</th><th>Note</th><th>Evidence</th></tr></thead><tbody>'+
     (rows||'<tr><td colspan="6" class="empty">No close or reopen actions recorded.</td></tr>')+'</tbody></table></section>';
   main.querySelector('#meRefresh').onclick=()=>void read();
   main.querySelector('#meReopenButton')?.addEventListener('click',()=>reopen(cutoff));
   const form=main.querySelector('#meReview');
   form.onsubmit=e=>{e.preventDefault();const month=form.elements.month.value,end=monthEnd(month);if(end){state.month=month;void read(end);}};
   const c=main.querySelector('#meClose');
   if(c)c.onsubmit=e=>{
     e.preventDefault();
     const f=c.elements, n=k=>f.namedItem(k).valueAsNumber;
     const cashValue=n('cash'),bank=n('bank'),s1=n('stockRecords'),s2=n('stockCount');
     const note=f.note.value.trim(),ref=f.reference.value.trim(),error=c.querySelector('#me-close-error');
     if(!f.reviewed.checked||note.length<8||ref.length<3||!Number.isSafeInteger(s1)||s1<0||s1!==s2)
       return error.textContent='Complete matching stock counts, evidence references and the closing checklist.';
     if(cashValue!==Number(r.book.cash)||bank!==Number(r.book.bankMobile))
       return error.textContent='Cash and bank/M-Pesa balances must match the ERP totals first.';
     if(!confirm('Close through '+r.end+'? This locks financial postings dated on or before that day.'))return;
     void change({p_action:'close',p_end:r.end,p_expected:r.cutoff,p_actual_cash:cashValue,p_actual_bank:bank,
       p_record_birds:s1,p_counted_birds:s2,p_reference:ref,p_note:note,p_reviewed:true},error,c.querySelector('button'));
   };
   main.querySelectorAll('[data-me-event]').forEach(b=>b.onclick=()=>{const x=data?.history.find(v=>String(v.id)===b.dataset.meEvent);if(x)evidence(x);});
 }
 const previousRender=render,previousGo=go,previousNav=nav;
 go=function(path){
   if(path!=='month-end'){if(page==='month-end'){state.ticket++;state.busy=false;}return previousGo(path);}
   if(!access())return alert('Only the Super Admin can close or reopen months.');
   page='month-end';render();
   if(state.data||state.error)void read();
 };
 nav=function(){
   previousNav();if(!access())return;
   const button=document.createElement('button');button.type='button';button.textContent='🔒 Month-End Close';
   if(page==='month-end')button.className='active';button.onclick=()=>go('month-end');document.getElementById('nav').append(button);
 };
 render=function(){
   reset();
   if(page==='month-end'){
     if(!access()){page='dashboard';return previousRender();}
     nav();draw();if(!state.data&&!state.error&&!state.busy)void read();return;
   }
   const out=previousRender();
   if(page==='accounting'&&access()){
     const bar=document.querySelector('#main .head .toolbar');
     if(bar){const b=document.createElement('button');b.type='button';b.textContent='Month-End Close';b.onclick=()=>go('month-end');bar.append(b);}
   }
   return out;
 };
})();
