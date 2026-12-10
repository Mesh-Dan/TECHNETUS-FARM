(()=>{
'use strict';
const A=window.TechnestusServiceContracts,host=document.querySelector('#main');
let serial=0;const records=[{id:'TCHC-DEMO-CANCEL',batch:'TCHS-DEMO-CANCEL',kind:'hatch',source:'customer_eggs',
 customer:'Sample Customer',contact:'sample only',breed:'Sample breed',sourceRef:'',quantity:20,eggPrice:0,servicePrice:20,transport:0,eggTotal:0,serviceTotal:400,total:400,upfront:400,
 startDate:A.today(),terms:'Full amount before start.',notes:'',paid:0,balance:400,stage:'cancelled',version:2,payments:[]}];
const fail=s=>{throw Error(s);};
const pad=n=>String(n).padStart(6,'0');
const eq=(a,b)=>String(a??'').trim().toLowerCase()===String(b??'').trim().toLowerCase();
const read=()=>records.filter(r=>!r.removed).map(r=>({...r,availableForBrood:(r.saleable||0)-records.filter(b=>b.linkedHatch===r.id&&!b.removed&&b.stage!=='cancelled').reduce((s,b)=>s+b.quantity,0)}));
function change(a,row,d){
 const r=row&&records.find(r=>r.id===row.id);
 if(a==='create'){
   if(d.source==='linked_hatch'){
     const h=read().find(x=>x.id===d.linkedHatch&&x.kind==='hatch'&&x.stage==='completed');
     if(!h||!eq(h.customer,d.customer)||!eq(h.contact,d.contact)||h.availableForBrood<d.quantity)fail('Choose the same customer and do not exceed the verified saleable chicks available.');
   }
   const hatch=d.kind==='hatch',id=pad(++serial),eggTotal=d.quantity*d.eggPrice,serviceTotal=d.quantity*d.servicePrice,total=Math.round((eggTotal+serviceTotal+d.transport)*100)/100;
   const item={...d,id:(hatch?'TCHC-':'TCBC-')+id,batch:(hatch?'TCHS-':'TCBSV-')+id,
     eggTotal,serviceTotal,total,balance:total,paid:0,payments:[],stage:'draft',version:1};records.unshift(item);return read().find(x=>x.id===item.id);
 }
 if(!r||r.version!==row.version)fail('Refresh the register first.');
 if(!['draft','signed','active','completed'].includes(r.stage))fail('This contract is closed.');
 const stage=(s)=>{if(r.stage!==s)fail('This action is not available yet.');};
 const chron=(day,min)=>{if(!day||day>A.today()||(min&&day<min))fail('Check the actual date.');};
 if(a==='sign'){stage('draft');chron(d.date);r.signedDate=d.date;r.stage='signed';}
 else if(a==='cancel'){stage('draft');if(r.paid||batches.some(b=>b.contractId===r.id))fail('Only unpaid drafts without a linked customer batch can be cancelled.');r.stage='cancelled';}
 else if(a==='payment'){
   chron(d.date);
   if(!Number.isFinite(d.amount)||d.amount<=0||d.amount>r.balance||!d.reference?.trim()||r.payments.some(p=>eq(p.reference,d.reference)))fail('Check the payment amount and use a unique reference.');
   r.payments.push({...d});r.paid=Math.round((r.paid+d.amount)*100)/100;r.balance=Math.round((r.total-r.paid)*100)/100;
 }
 else if(a==='start'){stage('signed');chron(d.date,r.signedDate);if(Math.round(r.payments.filter(p=>p.date<=d.date).reduce((s,p)=>s+p.amount,0)*100)<Math.round(r.upfront*100))fail('The upfront amount has not been fully received.');r.actualStart=d.date;r.stage='active';}
 else if(a==='transfer'){stage('active');chron(d.date,r.actualStart);if(r.kind!=='hatch'||r.actualTransfer)fail('This transfer cannot be recorded.');r.actualTransfer=d.date;}
 else if(a==='finish'){
   stage('active');chron(d.date,r.actualTransfer||r.actualStart);if(!Number.isSafeInteger(d.count)||d.count<0||d.count>r.quantity||d.saleable<0||d.saleable>d.count)fail('Check the count.');
   r.actualEnd=d.date;r.result=d.count;r.saleable=r.kind==='hatch'?(d.saleable||0):0;r.stage='completed';
 }
 r.version++;return read().find(x=>x.id===r.id);
}
const batches=[];
let batchSerial=0;
const readBatches=()=>batches.map(b=>({...b}));
function batchChange(action,d){
 const states=['draft','signed','active'];
 if(action==='register'){
   if(!d.reference?.trim()||!d.customer?.trim()||!d.contact?.trim()||!d.date||d.date>A.today()||!Number.isSafeInteger(d.quantity)||d.quantity<1||d.quantity>100000)
      fail('Check the customer, reference, quantity and date.');
   if(batches.some(b=>b.kind===d.kind&&eq(b.reference,d.reference)))fail('This batch reference is already registered.');
   const b={...d,id:(d.kind==='hatch'?'TCSH-':'TCSB-')+pad(++batchSerial),contractId:null,version:1};
   batches.unshift(b);return {...b};
 }
 if(action==='remove_contract'){
   const c=records.find(x=>x.id===d.id&&!x.removed);
   if(!c||c.version!==d.version||!['draft','cancelled'].includes(c.stage)||c.signedDate||c.actualStart||c.paid||c.linkedHatch||batches.some(b=>b.contractId===d.id))fail('Only an unsigned, unpaid and unlinked draft or cancelled contract can be deleted.');
   c.removed=true;c.version++;return {id:d.id,removed:true};
 }
 const b=batches.find(x=>x.id===d.id&&x.version===d.version);
 if(!b)fail('Refresh the batch before trying again.');
 if(action==='link'){
   const c=records.find(c=>c.id===d.contractId&&!c.removed&&states.includes(c.stage));
   if(!c||b.contractId||batches.some(x=>x.contractId===c.id)||b.kind!==c.kind||b.quantity!==c.quantity||!eq(b.contact,c.contact)||!eq(b.customer,c.customer))fail('Choose an unlinked contract for the same customer and quantity.');
   b.contractId=c.id;
 }else if(action==='unlink'){
   const c=records.find(c=>c.id===b.contractId&&!c.removed);
   if(!c||c.stage!=='draft'||c.paid)fail('Only a batch linked to an unpaid draft can be unlinked.');
   b.contractId=null;
 }else fail('Unknown action.');
 b.version++;return {...b};
}
A.mount(host,{view:()=>true,write:()=>true,read:async()=>read(),change:async(a,r,d)=>change(a,r,d),readBatches:async()=>readBatches(),batchChange:async(a,d)=>batchChange(a,d),print:A.print});
})();
