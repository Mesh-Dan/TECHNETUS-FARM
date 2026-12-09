(()=>{
 'use strict';
 const live=location.hostname==='technetus-farm.vercel.app'||(location.hostname==='localhost'&&window.TECHNESTUS_TEST_NUMBERING);
 if(!live)return;
 const labels={eggs:'Egg Batches',hatches:'Hatchery',brooding:'Brooding',birds:'Bird Stock',outside:'Outsourced batches'};
 const isAdmin=()=>Boolean(sessionUser&&userProfile?.active===true&&userProfile.role==='super_admin');
 const canOutside=()=>Boolean(sessionUser&&canView('birds')&&canView('sales'));
 let outside=[],owner=null,activeLoad;
 window.technestusMortalityOutside=()=>canOutside()&&owner===sessionUser?.id?outside:[];
 function control(panel,rows){
   panel.innerHTML='<h3>Batch numbering</h3><p>New numbers are assigned when the batch is saved. Existing numbers do not change. Set the prefix and the next sequence number for each section. The sequence can move forward, not backward.</p>'+
    '<div class="scroll"><table><thead><tr><th>Section</th><th>Prefix</th><th>Next number</th><th>Example</th><th>Action</th></tr></thead><tbody>'+
    rows.map(r=>'<tr data-numbering-section="'+esc(r.section)+'"><th scope="row">'+esc(labels[r.section])+'</th>'+
      '<td><input data-prefix pattern="[A-Z][A-Z0-9]{1,9}" maxlength="10" value="'+esc(r.prefix)+'" aria-label="'+esc(labels[r.section]+' prefix')+'" required></td>'+
      '<td><input data-next type="number" min="'+esc(r.next_no)+'" max="999999999" step="1" value="'+esc(r.next_no)+'" aria-label="'+esc(labels[r.section]+' next number')+'" required></td>'+
      '<td data-ex>'+esc(r.prefix+'-'+String(r.next_no).padStart(3,'0'))+'</td>'+
      '<td><button type="button" class="secondary" data-save>Save</button></td></tr>').join('')+
    '</tbody></table></div><p role="status" id="batch-numbering-status"></p>';
   for(const tr of panel.querySelectorAll('[data-numbering-section]')){
     const prefix=tr.querySelector('[data-prefix]'),next=tr.querySelector('[data-next]'),b=tr.querySelector('[data-save]');
     const hint=panel.querySelector('#batch-numbering-status');
     function example(){prefix.value=prefix.value.trim().toUpperCase();tr.querySelector('[data-ex]').textContent=prefix.value+'-'+String(next.value).padStart(3,'0');}
     prefix.oninput=next.oninput=example;
     b.onclick=async()=>{
       if(!isAdmin()||!panel.isConnected||!prefix.reportValidity()||!next.reportValidity())return;
       const who=sessionUser?.id; b.disabled=true;hint.textContent='Saving…';
       try{
         const r=await supabaseClient.rpc('technestus_batch_number_config',{p_section:tr.dataset.numberingSection,p_prefix:prefix.value.trim().toUpperCase(),p_next:Number(next.value)});
         if(who!==sessionUser?.id||!panel.isConnected)return;
         if(r.error)throw Error(r.error.message);
         prefix.value=r.data.prefix;next.value=next.min=r.data.next_no;example();
         hint.textContent='Saved. Next available '+labels[r.data.section]+' number: '+tr.querySelector('[data-ex]').textContent+'.';
       }catch(e){
         if(panel.isConnected)hint.textContent=/^(The next|That prefix|Enter a valid)/.test(e.message)?e.message:'Batch numbering could not be confirmed. Reopen Settings to check.';
       }finally{b.disabled=false;}
     };
   }
 }
 const oldRender=render;
 render=function(){
   const result=oldRender.apply(this,arguments);
   if(page==='settings'&&isAdmin()){
     const main=document.getElementById('main');if(!main?.querySelector('#batch-numbering')){
       const div=document.createElement('section');div.id='batch-numbering';div.className='panel';div.innerHTML='<h3>Batch numbering</h3><p role="status">Loading numbering settings…</p>';main.append(div);
       const who=sessionUser?.id;
       void (async()=>{
         try {const r=await supabaseClient.rpc('technestus_batch_number_settings');
           if(who===sessionUser?.id&&div.isConnected&&isAdmin()){
             if(r.error||!Array.isArray(r.data))throw Error('Unavailable');control(div,r.data);
           }
         } catch {if(div.isConnected)div.querySelector('[role=status]').textContent='Could not load batch numbering. Reopen Settings to try again.';}
       })();
     }
   }
   return result;
 };
 const baseForm=form;
 form=function(module,record){
   const who=sessionUser?.id;
   if(who!==owner){owner=who;outside=[];}
   const result=baseForm.apply(this,arguments);
   if(module!=='mortality'||!canOutside())return result;
   const sel=document.getElementById('mortality-batch-number');
   if(!sel)return result;
   const id=Symbol();activeLoad=id;
   void (async()=>{
     try{
       const r=await supabaseClient.rpc('technestus_numbered_outside_lots');
       if(r.error||!Array.isArray(r.data)||!sel.isConnected||!canOutside()||who!==sessionUser?.id||activeLoad!==id)return;
       outside=r.data;
       const chosen=sel.value, original=record?mortalitySavedBatchKey(record):'';
       const temp=document.createElement('div');temp.innerHTML=mortalityBatchField(record);
       const replacement=temp.querySelector('select');
       if(chosen!==original && [...replacement.options].some(o=>o.value===chosen))replacement.value=chosen;
       const wrap=sel.closest('.field');if(wrap)wrap.replaceWith(temp.firstElementChild);
     }catch{/* Farm stage options remain usable. */}
   })();
   return result;
 };
})();
