(() => {
  'use strict';
  const fields={investors:'investorId',investments:'agreementId',repayments:'paymentId'};
  const title={investors:'Investor profile',investments:'Agreement',repayments:'Repayment'};
  const key=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
  const ref=(m,r)=>String(r[fields[m]]??'').trim()||('#'+r.id);
  function blocked(m,r) {
    const match=(row,k,v)=>key(v)&&key(row[k])===key(v);
    if(m==='investors' && [...db.investments,...db.repayments].some(x=>match(x,'investorId',r.investorId)))return 'Has linked agreements or repayments';
    if(m==='investments' && db.repayments.some(x=>match(x,'agreementId',r.agreementId)))return 'Has linked repayments';
    if(m==='repayments' && db.investments.some(x=>match(x,'agreementId',r.agreementId)))return 'Linked to an agreement';
    return '';
  }
  window.investmentTestCleanupAction = () => canManageStaff()
    ? '<button type="button" class="secondary" onclick="openInvestmentTestCleanup()">Remove test records</button>' : '';
  window.openInvestmentTestCleanup = () => {
    if(!canManageStaff()||!canView('investments'))return;
    const html=Object.keys(fields).flatMap(m=>db[m].map(r=>{
      const problem=blocked(m,r);
      const detail=m==='investments'?[r.receivedDate,cash(r.totalPayable)]:m==='repayments'?[r.date,cash(r.amount)]:[r.name];
      return `<tr><td>${title[m]}</td><td>${esc(ref(m,r))}</td><td>${detail.filter(Boolean).map(esc).join(' · ')}</td><td>${problem?esc(problem):`<button type="button" class="secondary" onclick="reviewInvestmentTestEntry('${m}',${r.id})">Review</button>`}</td></tr>`;
    })).join('');
    openModal('Remove investment test records',`<div class="note">Only remove an entry if you know it was used for testing and no real money moved. Work one record at a time. Linked entries stay protected. Removing a test agreement or payment removes its amounts from reports, but keeps a copy in the audit trail.</div>
      <div class="scroll"><table><thead><tr><th>Type</th><th>Reference</th><th>Details</th><th>Action</th></tr></thead><tbody>${html||'<tr><td colspan="4">No investment entries.</td></tr>'}</tbody></table></div>`);
  };
  window.reviewInvestmentTestEntry = (m,id) => {
    if(!Object.hasOwn(fields,m)||!canManageStaff()||!canWrite(m))return alert('Connect and refresh investment records before reviewing.');
    const row=db[m].find(x=>x.id===id), expected=farmVersions.get(farmRowKey(m,id));
    if(!row||!expected||blocked(m,row))return alert('This record is unavailable or protected. Refresh and review.');
    const phrase='REMOVE '+ref(m,row);
    openModal('Confirm a test entry',`<div class="note"><strong>${esc(title[m])} · ${esc(ref(m,row))}</strong><br>Only confirm if it was entered for testing and did not represent real money.</div>
      <form id="tn-investment-cleanup"><div class="field"><label for="tn-cleanup-reason">Why is this a test entry?</label><input id="tn-cleanup-reason" name="reason" required minlength="8" maxlength="240"></div>
      <div class="field"><label for="tn-cleanup-phrase">Type <strong>${esc(phrase)}</strong> to confirm</label><input id="tn-cleanup-phrase" name="confirmation" autocomplete="off" spellcheck="false" required></div>
      <p class="note" id="tn-cleanup-status" role="status" aria-live="polite"></p>
      <div class="toolbar"><button type="submit" class="danger">Remove this test entry</button><button type="button" class="secondary" onclick="openInvestmentTestCleanup()">Back</button></div></form>`);
    const f=document.getElementById('tn-investment-cleanup'), status=document.getElementById('tn-cleanup-status');
    f.addEventListener('submit',async e=>{
      e.preventDefault();
      if(f.dataset.busy)return;
      if(!canManageStaff()||!canWrite(m)||farmVersions.get(farmRowKey(m,id))!==expected){
        status.textContent='Refresh and review this entry again.';return;
      }
      const confirmation=f.elements.confirmation.value, reason=f.elements.reason.value.trim();
      if(confirmation!==phrase||reason.length<8){status.textContent='Enter the exact confirmation and a reason of at least 8 characters.';return;}
      const button=f.querySelector('button[type=submit]'), epoch=farmEpoch;
      f.dataset.busy='1';button.disabled=true;farmBusy=true;
      let saved=false;
      try{
        const {data,error}=await supabaseClient.rpc('technestus_remove_investment_test',{p_module:m,p_record_id:String(id),p_expected_version:expected,p_confirmation:confirmation,p_reason:reason});
        if(epoch!==farmEpoch||!sessionUser)return;
        if(error&&(error.message?.startsWith('Investment clean-up: ')||error.message?.startsWith('This month is closed')||error.message?.startsWith('Use a valid posting date'))){
          status.textContent=error.message.replace(/^Investment clean-up: /,'');return;
        }
        if(error||data?.status!=='ok'||data.version!==expected+1)throw Error('Unconfirmed');
        farmNeedsReview=true;saved=true;
      }catch{
        if(epoch!==farmEpoch||!sessionUser)return;
        farmNeedsReview=true;
        status.textContent='Removal wasn’t confirmed. Close this form, refresh shared records, and check before trying again.';
      }finally{
        if(epoch===farmEpoch)farmBusy=false;
        delete f.dataset.busy;button.disabled=farmNeedsReview;
      }
      if(saved){
        const refreshed=await refreshFarmRecords(true);
        if(epoch!==farmEpoch||!sessionUser)return;
        if(!refreshed){status.textContent='Removed. Refresh shared records to update this view.';return;}
        openInvestmentTestCleanup();
        const note=document.querySelector('#mbody .note');
        if(note)note.prepend('Test entry removed. ');
      }
    });
  };
})();
