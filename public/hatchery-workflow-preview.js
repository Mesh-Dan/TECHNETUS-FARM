'use strict';
const sampleDay=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const db={eggs:[{id:1,batch:'TCEG-DEMO',source:'Sample supplier',breed:'Improved Kienyeji',quantity:440,date:sampleDay(-40),unitCost:30}],
 incubators:[{id:2,name:'Sample incubator',capacity:1056}],
 hatches:[{id:3,batch:'TCHT-DEMO',eggBatchId:1,machineId:2,setDate:sampleDay(-22),eggsSet:120,hatched:0,rate:0}]};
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
