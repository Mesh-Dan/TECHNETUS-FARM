(() => {
 'use strict';
 const names={hatches:'Hatchery',brooding:'Brooding',birds:'Bird Stock'};
 const isModule=m=>Object.hasOwn(names,m);
 const goodId=x=>/^[1-9][0-9]{0,15}$/.test(String(x))&&Number.isSafeInteger(Number(x));
 const find=(m,id)=>isModule(m)&&goodId(id)?db[m]?.find(x=>String(x.id)===String(id)):null;
 const safe=x=>esc(String(x??''));
 const dateOK=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const ql=(m,id)=>{const u=new URL('/',location.origin);u.searchParams.set('batch',m+'.'+id);return u.href;};
 const onHand=x=>{const n=Number(x);return Number.isSafeInteger(n)&&n>=0?n.toLocaleString('en-KE'):'Not recorded';};
 const isInModal=()=>document.getElementById('modal')?.classList.contains('show');
 let pending=null,selected={},notice='',owner=null;
 const param=new URLSearchParams(location.search).get('batch');
 if(param){
   const parts=param.split('.'),[m,id]=parts;
   pending=parts.length===2&&isModule(m)&&goodId(id)?{module:m,id}:null;
   if(!pending)notice='This is not a valid Technestus batch link.';
 }
 function labelData(m,row){
   const hatchDate=m==='hatches'?row.actualHatchDate:row.hatchDate;
   return {batch:row.batch||'Unnamed batch',breed:row.breed||'Breed not recorded',
    hatchDate:dateOK(hatchDate)?hatchDate:'Actual hatch not recorded',section:names[m],id:row.id};
 }
 function svgFor(url){
   if(typeof window.qrcode!=='function')return '';
   try{
     const q=window.qrcode(0,'M');
     q.addData(url,'Byte');q.make();
     return q.createSvgTag({cellSize:4,margin:16,scalable:true});
   }catch{return '';}
 }
 function printable(m,row,svg){
   const d=labelData(m,row);
   return '<div class="qr-label">'+(window.TechnestusLetterhead?.markup('compact')||'<div class="qr-brand">TECHNESTUS FARM</div>')+'<div class="qr-label-body"><div class="qr-label-copy">'+
    '<div class="qr-section">'+safe(d.section)+'</div><strong class="qr-batch-name">'+safe(d.batch)+'</strong><div>'+safe(d.breed)+'</div>'+
    '<div>Hat<wbr>ch: '+safe(d.hatchDate)+'</div><div class="qr-ref">Record '+safe(d.id)+'</div></div>'+
    '<div class="qr-art" role="img" aria-label="Scan to open this private batch in Technestus ERP">'+svg+'</div></div><small>ERP sign-in required</small></div>';
 }
 function cleanPrint(){
   document.body.classList.remove('qr-printing');
   document.getElementById('qrPrintSheet')?.remove();
 }
 function printLabel(m,id){
   if(!canView(m))return;
   const row=find(m,id);
   if(!row)return alert('This batch is no longer available.');
   const svg=svgFor(ql(m,id));
   if(!svg)return alert('The QR code did not load. Refresh and try again.');
   cleanPrint();
   const page=document.createElement('section');
   page.id='qrPrintSheet';page.innerHTML=printable(m,row,svg);
   document.body.append(page);document.body.classList.add('qr-printing');
   window.addEventListener('afterprint',cleanPrint,{once:true});
   setTimeout(cleanPrint,120000);
   window.print();
 }
 function showLabel(m,id){
   if(!canView(m))return;
   const row=find(m,id);
   if(!row)return alert('Choose an available batch first.');
   const link=ql(m,id),svg=svgFor(link);
   if(!svg)return alert('The QR code did not load. Refresh and try again.');
   const preview=location.hostname!=='technetus-farm.vercel.app';
   openModal('Batch QR label','<div id="qrLabelDialog">'+printable(m,row,svg)+
    '<p class="muted">Scan with a phone camera. The person scanning must be signed in with access to this batch.'+
    (preview?' This label opens the current preview site. Print your permanent labels from the live ERP.':'')+'</p>'+
    '<div class="toolbar"><button type="button" id="qrPrintBatch">Print label</button><button type="button" id="qrCopy" class="secondary">Copy batch link</button></div>'+
    '<div class="field"><label for="qrLink">Batch link</label><input id="qrLink" type="url" readonly value="'+safe(link)+'"></div><p role="status" id="qrCopyStatus"></p></div>');
   document.getElementById('qrPrintBatch').onclick=()=>printLabel(m,id);
   document.getElementById('qrCopy').onclick=async()=>{
      if(!canView(m)||!isInModal())return;
      const status=document.getElementById('qrCopyStatus'),field=document.getElementById('qrLink');
      try {if(!navigator.clipboard)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(link);
          if(status.isConnected)status.textContent='Link copied.';}
      catch {if(field.isConnected){field.focus();field.select();status.textContent='Link selected. Press Ctrl+C or tap Copy.';}}
   };
 }
 function batchDetails(m,row){
   const d=labelData(m,row);
   const count=m==='birds'?['On hand',onHand(row.quantity)]:m==='brooding'?['Live in brooding',onHand(row.current)]:['Chicks hatched',
    dateOK(row.actualHatchDate)?onHand(row.hatched):'Outcome not recorded'];
   const origin=row.chainHatchId&&canView('hatches')?find('hatches',row.chainHatchId):null;
   const showPickup=m==='birds'&&canView('sales')&&typeof window.openTechnestusSharedReservations==='function';
   return '<div class="qr-detail" tabindex="-1" id="qrBatchDetails"><div><h4>'+safe(d.batch)+'</h4>'+
    '<p>'+safe(d.breed)+' · '+safe(d.section)+' · Record '+safe(d.id)+'</p>'+
    '<p><strong>Actual hatch:</strong> '+safe(d.hatchDate)+(dateOK(d.hatchDate)?' · '+safe(birdAge(d.hatchDate)):'')+
    (row.location?' · <strong>Location:</strong> '+safe(row.location):'')+'</p>'+
    (origin?'<p><strong>Source hatch:</strong> '+safe(origin.batch||origin.id)+'</p>':'')+
    '<p><strong>'+safe(count[0])+':</strong> '+safe(count[1])+'</p></div><div class="toolbar">'+
    '<button type="button" id="qrOpenLabel">View QR label</button>'+
    (showPickup?'<button type="button" id="qrPickups" class="secondary">Open linked pickups</button>':'')+
    '</div></div>';
 }
 function showPanel(){
   const root=document.getElementById('main');
   if(!root||!sessionUser)return;
   const h=root.querySelector('.head');
   if(notice&&h&&!root.querySelector('#qrAlert')){
      const p=document.createElement('p');p.className='note';p.id='qrAlert';p.setAttribute('role','status');p.textContent=notice;
      h.after(p);
   }
   if(!isModule(page)||!canView(page)||!h)return;
   const m=page,rows=[...(db[m]||[])].reverse();
   let panel=root.querySelector('#qrBatches');
   if(!panel){panel=document.createElement('section');panel.className='panel';panel.id='qrBatches';h.after(panel);}
   const row=selected[m]?find(m,selected[m]):null;
   const opts=rows.map(r=>'<option value="'+safe(r.id)+'" '+(String(r.id)===String(row?.id)?'selected':'')+'>'+
     safe(r.batch||'Unnamed batch')+' · '+safe(r.breed||names[m])+' · #'+safe(r.id)+'</option>').join('');
   panel.innerHTML='<h3>QR batch labels</h3><p class="muted">Choose a batch to print its label. On a phone, scan the label with the camera to open that exact record after sign-in.</p>'+
    '<div class="qr-select"><label for="qrBatchSelect">Choose batch</label><select id="qrBatchSelect"><option value="">Select a batch</option>'+opts+'</select></div>'+
    (row?batchDetails(m,row):'<p class="muted">'+(rows.length?'Select a batch to see its label.':'No batches are available in this section.')+'</p>');
   panel.querySelector('#qrBatchSelect').onchange=e=>{
     selected[m]=e.target.value;notice='';root.querySelector('#qrAlert')?.remove();showPanel();
     document.querySelector('#qrBatchSelect')?.focus();
   };
   if(row){
     panel.querySelector('#qrOpenLabel').onclick=()=>showLabel(m,row.id);
     panel.querySelector('#qrPickups')?.addEventListener('click',()=>{if(canView(m)&&canView('sales'))window.openTechnestusSharedReservations(String(row.id));});
   }
 }
 const previous=render;
 render=function(){
   const uid=sessionUser?.id??null;
   if(uid!==owner){owner=uid;selected={};cleanPrint();if(isInModal()&&document.getElementById('qrLabelDialog'))closeModal();}
   if(pending&&sessionUser&&userProfile?.active===true){
     if(!canView(pending.module)){
       notice='This batch is not available to your account.';pending=null;
     } else if(farmSnapshot){
       const target=pending;pending=null;
       if(find(target.module,target.id)){
         selected[target.module]=target.id;notice='';
         if(page!==target.module){go(target.module);document.getElementById('qrBatchDetails')?.focus();return;}
       }else notice='This batch is unavailable. It may have been deleted or you may not have access.';
     }
   }
   const result=previous();showPanel();
   return result;
 };
})();
