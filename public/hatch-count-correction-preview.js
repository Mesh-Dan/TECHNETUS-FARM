'use strict';
const sampleDay=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const db={eggs:[{id:1,batch:'TCEG-DEMO',source:'Sample supplier',breed:'Improved Kienyeji',quantity:440,date:sampleDay(-40),unitCost:30}],
 incubators:[{id:2,name:'Sample incubator',capacity:1056}],
 hatches:[{id:3,batch:'TCHT-DEMO',eggBatchId:1,machineId:2,setDate:sampleDay(-22),eggsSet:120,actualHatchDate:sampleDay(-1),hatched:98,rate:81.7}],
 brooding:[{id:4,batch:'TCBR-DEMO',chainHatchId:'3',quantity:98,current:98}]};
const ERP_AUTO_BATCH_NUMBERS=true,sessionUser={id:'demo'};
let page='hatches',serial=3;
function uid(){return ++serial;}
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const cash=n=>'KSh '+n;
const canView=()=>true,canWrite=()=>true,farmSame=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
async function refreshFarmRecords(){return true;}
async function save(){for(const r of db.hatches)if(!r.batch)r.batch='TCHT-DEMO-'+r.id;return true;}
let submitRecord=()=>{},removeRecord=()=>{alert('Deletion is disabled in this demo.');},render=()=>{};
const dialog=document.querySelector('#demo-modal');
function openModal(title,content){
 dialog.querySelector('h2').textContent=title;dialog.querySelector('div').innerHTML=content;
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
}
function closeModal(){if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');}
function nav(){}
function go(p){page=p;render();}
function exportCSV(){alert('Export is disabled in this demo.');}
function editRecord(){alert('Open Hatchery to try the example.');}
function newRecord(){alert('Use the sample egg batch.');}

window.TECHNESTUS_HATCH_CORRECTION_DEMO=async a=>{
 const h=db.hatches.find(x=>String(x.id)===a.p_id),b=db.brooding[0];
 if(!h)return {error:{message:'This hatch is not available.'}};
 if(a.p_sync&&(!a.p_count||b.current!==h.hatched||b.quantity!==h.hatched))return {error:{message:'The brooder cannot be adjusted automatically.'}};
 if(!a.p_sync&&a.p_count<b.quantity)return {error:{message:'The corrected hatch count is below the verified saleable count.'}};
 h.hatched=a.p_count;h.rate=Math.round(1000*a.p_count/h.eggsSet)/10;
 if(a.p_sync)b.current=b.quantity=a.p_count;
 return {data:{hatched:h.hatched,brooderAdjusted:a.p_sync,brooderId:String(b.id)}};
};
window.addEventListener('technestus-hatch-corrected',showBrooder);
document.addEventListener('DOMContentLoaded',showBrooder);
function showBrooder(){
 let e=document.getElementById('demo-brooder');
 if(!e){e=document.createElement('section');e.className='panel';e.id='demo-brooder';document.querySelector('main').after(e);}
 e.textContent='Linked Brooding batch TCBR-DEMO: '+db.hatches[0].hatched+' source chicks hatched · '+db.brooding[0].current+' live chicks in brooding.';
}
