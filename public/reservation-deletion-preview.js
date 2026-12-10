window.TECHNESTUS_DEMO_RESERVATIONS=true;
const sessionUser={id:'demo-reservations-owner'};
const canView=m=>['sales','birds'].includes(m),canWrite=m=>m==='sales';
const cash=n=>'KSh '+Number(n).toLocaleString('en-KE',{minimumFractionDigits:2});
const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const db={birds:[],sales:[]};
let page='sales';
const nav=()=>{};
const go=p=>{page=p;render();};
const renderHome=()=>{document.querySelector('#main').innerHTML='<div class="head"><h2>Sales &amp; Customers</h2><div class="toolbar"></div></div>';};
let render=renderHome,editRecord=()=>{},removeRecord=()=>{};
const openModal=(title,html)=>{document.querySelector('#mtitle').textContent=title;document.querySelector('#mbody').innerHTML=html;document.querySelector('#modal').classList.add('show');};
const closeModal=()=>document.querySelector('#modal').classList.remove('show');
document.querySelector('#demo-close').onclick=closeModal;
window.technestusReservationEstimate=()=>null;
const sampleBase={date:'2026-12-15',stock:'22',quantity:30,outside:0,version:1,price:100,updatedBy:'Demo administrator'};
const demoRows=[
  {...sampleBase,id:'101',customer:'Sample duplicate booking',stage:'open',canRemove:true,paymentSummary:{deposits:0,totalPaid:0,balance:3000}},
  {...sampleBase,id:'102',customer:'Sample cancelled booking',stage:'cancelled',canRemove:true,paymentSummary:{deposits:0,totalPaid:0,balance:3000}},
  {...sampleBase,id:'103',customer:'Sample paid booking',stage:'open',canRemove:false,paymentSummary:{deposits:1000,totalPaid:1000,balance:2000}},
  {...sampleBase,id:'104',customer:'Sample completed pickup',stage:'closed',canRemove:false,saleId:'104',paymentSummary:{deposits:0,totalPaid:3000,balance:0}}
];
const supabaseClient={rpc:async(name,args)=>{
  if(name==='technestus_reservations_read')return {data:{bookings:demoRows.map(b=>({...b})),stock:[{key:'22',label:'DEMO-22',quantity:100}],paymentsEnabled:true}};
  if(name==='technestus_reservation_payment_history')return {data:[]};
  if(name==='technestus_remove_reservation'){
    const i=demoRows.findIndex(b=>b.id===args.p_id&&b.version===args.p_version&&b.canRemove);
    if(i<0)return {data:{status:'conflict'}};
    demoRows.splice(i,1);return {data:{status:'ok'}};
  }
  return {error:{message:'This operation is not available in the demo.'}};
}};
