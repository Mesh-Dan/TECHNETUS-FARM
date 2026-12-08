(()=>{
 'use strict';
 const live=location.hostname==='technetus-farm.vercel.app'||
  (['localhost','127.0.0.1'].includes(location.hostname)&&window.TECHNESTUS_TEST_CUSTOMER_PORTAL===true);
 if(!live)return;
 const safe=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
 const time=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
 function baseURL(){
   try{
     const u=new URL(window.TECHNESTUS_CUSTOMER_PORTAL_URL);
     if(u.protocol==='https:'&&!u.username&&!u.password&&u.origin!==location.origin&&u.pathname==='/'&&!u.hash&&!u.search)return u;
   }catch{}
   return null;
 }
 const permitted=()=>Boolean(sessionUser&&userProfile?.active===true&&page==='sales'&&canView('sales')&&canWrite('sales')&&baseURL());
 window.technestusCanManageCustomerLink=permitted;
 window.technestusManageCustomerLink=function(b){
   if(!permitted()||!b||!/^\d{1,16}$/.test(b.id)||b.stage==='cancelled')return;
   const id=sessionUser.id, target=baseURL();
   openModal('Customer order link','<section id="cp-staff"><p>Only send this link to the customer for this reservation. Anyone with the link can view this one order until the link expires or is revoked.</p>'+
       '<p class="muted">A new link replaces the old one. The ERP doesn’t send it for you.</p><div id="cp-staff-body" role="status">Checking link…</div></section>');
   const area=document.getElementById('cp-staff');
   const body=area?.querySelector('#cp-staff-body');
   const active=()=>area?.isConnected&&id===sessionUser?.id&&page==='sales'&&document.getElementById('modal')?.classList.contains('show');
   let info=null,returnedLink='',busy=false;
   async function rpc(action,form=null){
     if(!active()||busy||!permitted())return;
     const days=form?Number(form.elements.days.value):14, note=form?form.elements.note.value.trim():null;
     const ready=Boolean(form?.elements.ready?.checked);
     if(note!==null&&note.length>300)return;
     if((action==='issue'||action==='revoke')&&info?.active){
       const question=action==='issue'?'Replace this private link? The current customer link will stop working.':'Revoke this order link? Anyone holding it will lose access.';
       if(!confirm(question))return;
     }
     busy=true;
     for(const b of body.querySelectorAll('button'))b.disabled=true;
     try{
       const {data,error}=await supabaseClient.rpc('technestus_manage_customer_link',{p_booking:b.id,p_action:action,p_days:days,p_note:note,p_ready:ready});
       if(!active())return;
       if(error||!data)throw Error();
       info=data;
       if(action==='issue'){
         if(!/^[0-9a-f]{64}$/.test(data.token||''))throw Error();
         const url=new URL(target);url.hash=data.token;returnedLink=url.href;
       }
       if(action==='revoke')returnedLink='';
       draw(action==='status'?'':action==='issue'?'Link created. Copy it before closing this box.':action==='update'?'Customer-facing pickup details updated.':'The previous link no longer works.');
     }catch{if(active())draw('Could not confirm the change. Close and reopen this box to check the link status.');}
     finally{busy=false;}
   }
   function draw(msg){
     if(!active())return;
     const ready=info?.ready===true, expires=info?.expires?time.format(new Date(info.expires)):'';
     body.innerHTML=(!info?'<p>Link status could not be checked.</p><button type="button" id="cp-staff-retry">Retry</button>':
       '<p><strong>'+safe(info.active?'Link active'+(expires?' until '+expires:''):'No active link')+'</strong></p>'+
       '<form id="cp-staff-form"><label for="cp-staff-note">Pickup instructions visible to the customer</label>'+
       '<textarea id="cp-staff-note" name="note" maxlength="300" rows="3" placeholder="Example: collect at the farm gate. Bring your order number.">'+safe(info.note||'')+'</textarea>'+
       (b.stage==='open'?'<p><label><input type="checkbox" name="ready" '+(ready?'checked':'')+'> Mark ready for pickup after verifying the chicks</label></p>':'')+
       '<p><label for="cp-staff-days">New link expires in (days)</label><input id="cp-staff-days" name="days" type="number" min="1" max="30" step="1" value="14" required></p>'+
       '<div class="toolbar"><button type="submit">'+(info.active?'Replace link':'Create private link')+'</button>'+
       (info.active?'<button type="button" class="secondary" id="cp-staff-update">Save pickup details</button><button type="button" class="secondary" id="cp-staff-revoke">Revoke link</button>':'')+'</div></form>'+
       (returnedLink?'<p><label for="cp-staff-url">Private order link (shown once)</label><input id="cp-staff-url" type="text" readonly autocomplete="off" spellcheck="false"><button type="button" class="secondary" id="cp-staff-copy">Copy link</button></p>':'')
       )+'<p id="cp-staff-status" role="status">'+safe(msg)+'</p>';
     const retry=body.querySelector('#cp-staff-retry');
     if(retry)retry.onclick=()=>void rpc('status');
     const f=body.querySelector('#cp-staff-form');
     if(!f)return;
     f.onsubmit=e=>{e.preventDefault();void rpc('issue',f);};
     const update=body.querySelector('#cp-staff-update'), revoke=body.querySelector('#cp-staff-revoke');
     if(update)update.onclick=()=>void rpc('update',f);
     if(revoke)revoke.onclick=()=>void rpc('revoke');
     const field=body.querySelector('#cp-staff-url'),copy=body.querySelector('#cp-staff-copy');
     if(field&&copy){
       field.value=returnedLink;
       copy.onclick=async()=>{
         try{await navigator.clipboard.writeText(field.value);if(active())body.querySelector('#cp-staff-status').textContent='Copied. Share it privately with this customer.';}
         catch{field.focus();field.select();body.querySelector('#cp-staff-status').textContent='Link selected. Use your device’s Copy command.';}
       };
     }
   }
   void rpc('status');
 };
})();
