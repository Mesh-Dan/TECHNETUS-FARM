(()=>{
'use strict';
const sample=window.TECHNESTUS_HATCH_CORRECTION_DEMO;
if(!sample&&location.hostname!=='technetus-farm.vercel.app')return;
const can=()=>sessionUser&&canView('hatches')&&canView('brooding')&&canWrite('hatches');
window.technestusCorrectHatchAvailable=true;
const messages=['Hatchery edit','Brooding edit','Enter a','The hatch changed','This hatch','Record a valid','Chicks hatched','The hatch is','The brooder cannot','The brooder transfer','Brooder stock','The corrected hatch count'];
window.technestusOpenHatchCorrection=id=>{
 if(!can())return;
 const h=db.hatches.find(x=>x.id===id),b=db.brooding.filter(x=>String(x.chainHatchId)===String(id));
 if(!h||!h.actualHatchDate)return;
 const who=sessionUser.id,version=sample?1:farmVersions.get(farmRowKey('hatches',id));
 if(!version)return alert('Refresh farm records before correcting a hatch.');
 const one=b.length===1?b[0]:null,maySync=!!one&&canWrite('brooding')&&Number(one.current)===Number(h.hatched)&&Number(one.quantity)===Number(h.hatched);
 openModal('Correct hatch count','<form id="hatch-correction-form"><p><strong>'+esc(h.batch||String(id))+'</strong> · '+esc(h.actualHatchDate)+'</p>'+
  '<p>Recorded hatch total: '+esc(h.hatched)+' from '+esc(h.eggsSet)+' eggs set.</p>'+
  (one?'<p>Linked brooder: <strong>'+esc(one.batch||String(one.id))+'</strong> · '+esc(one.current)+' live chicks recorded.</p>':'')+
  '<div class="fields"><div class="field"><label for="hc-count">Corrected chicks hatched</label><input type="number" id="hc-count" name="count" min="0" max="'+esc(h.eggsSet)+'" step="1" value="'+esc(h.hatched)+'" required></div>'+
  '<div class="field"><label for="hc-reason">Reason for this correction</label><input id="hc-reason" name="reason" minlength="3" maxlength="250" required></div></div>'+
  (maySync?'<p><label><input type="checkbox" name="sync"> I recounted the whole batch and all these chicks are still in this one brooder. Correct its starting and live count too.</label></p>':'')+
  '<p class="muted">The brooder always shows the corrected source hatch total. Live stock changes only when the whole transfer can be safely corrected. Split movements, sales, logged losses and closed months are protected.</p>'+
  '<p id="hc-status" role="alert"></p><div class="toolbar"><button type="submit">Save audited correction</button><button type="button" class="secondary" id="hc-cancel">Cancel</button></div></form>');
 const form=document.getElementById('hatch-correction-form'), status=form.querySelector('#hc-status');
 form.querySelector('#hc-cancel').onclick=closeModal;
 form.onsubmit=async e=>{
   e.preventDefault();if(form.dataset.busy||sessionUser?.id!==who||!can())return;
   const f=new FormData(form),count=Number(f.get('count')),reason=String(f.get('reason')||'').trim();
   if(!Number.isSafeInteger(count)||count<0||count>Number(h.eggsSet)||count===Number(h.hatched)||reason.length<3){status.textContent='Enter a different valid quantity and a short reason.';return;}
   const submit=form.querySelector('[type=submit]');form.dataset.busy='1';submit.disabled=true;
   try{
     const args={p_id:String(id),p_version:version,p_count:count,p_reason:reason,p_sync:f.has('sync')};
     const {data,error}=sample?await sample(args):await supabaseClient.rpc('technestus_correct_hatch_count',args);
     if(sessionUser?.id!==who)return;
     if(error){status.textContent=messages.some(s=>String(error.message).startsWith(s))?error.message:'Correction not confirmed. Refresh and check before retrying.';return;}
     if(!data||Number(data.hatched)!==count){status.textContent='Correction not confirmed. Refresh and check before retrying.';return;}
     const refreshed=sample||await refreshFarmRecords(true);
     if(sessionUser?.id!==who)return;
     closeModal();if(refreshed)render();window.dispatchEvent(new Event('technestus-hatch-corrected'));
     openModal('Hatch count corrected','<p>Hatch total updated to '+esc(count)+'. '+(data.brooderAdjusted?'The linked brooder count was updated too.':'Brooder live stock was not changed.')+'</p>'+
       (!refreshed?'<p>Refresh farm records to see the saved figures.</p>':'')+'<div class="toolbar"><button type="button" id="hc-done">Done</button></div>');
     document.getElementById('hc-done').onclick=closeModal;
   }catch{if(sessionUser?.id===who)status.textContent='Could not verify the correction. Refresh before retrying.';}
   finally{delete form.dataset.busy;submit.disabled=false;}
 };
};
})();
