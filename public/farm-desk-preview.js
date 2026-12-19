// Isolated interactive fixture. No credentials, writes or production requests.
let sessionUser={id:'sample-owner'},userProfile={active:true},page='dashboard', farmSnapshot={};
let isStaff=false;
const dateParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
const sampleDate=(d=0)=>new Date(Date.parse(dateParts.year+'-'+dateParts.month+'-'+dateParts.day)+86400000*d).toISOString().slice(0,10);
const db={
 incubators:[],eggs:[],brooding:[],
 hatches:[
  {batch:'TCEG-028',machine:'Setter A',eggsSet:440,setDate:sampleDate(-18),transferDate:sampleDate(),hatchDate:sampleDate(3)},
  {batch:'TCEG-026',machine:'Hatcher B',eggsSet:200,setDate:sampleDate(-21),transferDate:sampleDate(-3),actualTransferDate:sampleDate(-3),hatchDate:sampleDate()},
  {batch:'TCEG-031',machine:'Setter A',eggsSet:220,setDate:sampleDate(-7),transferDate:sampleDate(11),hatchDate:sampleDate(14)}
 ],
 birds:[{quantity:285}],sales:[{date:sampleDate(),total:14700,paid:11200,invoice:'INV-DEMO-008',balance:3500},...[[6,2800],[5,5600],[3,4800],[2,7300],[1,10900]].map(([ago,total])=>({date:sampleDate(-ago),total,paid:total,balance:0}))],
 expenses:[{amount:8100}],mortality:[{quantity:7}],receipts:[],
 payables:[{amount:2050,paid:0,dueDate:sampleDate(),supplier:'Example Feed Supplier'}],
 invoices:[{number:'INV-DEMO-008',customer:'Sample order',amount:14700,dueDate:sampleDate()}],
 investments:[{outstanding:10000,principal:25000,dueDate:sampleDate(4),agreementId:'DEMO-01'}]
};
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash=x=>'KSh '+Number(x).toLocaleString('en-KE',{maximumFractionDigits:2});
const canView=k=>!isStaff||['hatches','brooding','birds','eggs','incubators','mortality','dashboard'].includes(k);
const canWrite=canView;
const refreshFarmRecords=async()=>true;
const supabaseClient={async rpc(name){
 if(name==='technestus_reservations_read')return {data:{bookings:[
  {stage:'open',date:sampleDate(),quantity:80,outside:0,stock:'sample-flock',customer:'Reservation TC-017'},
  {stage:'open',date:sampleDate(2),quantity:130,outside:30,stock:'sample-flock',customer:'Reservation TC-021'}
 ],stock:[{key:'sample-flock',quantity:285}]}};
 if(name==='technestus_farm_alerts_read')return {data:{today:sampleDate(),forecastAllowed:true,canEditTargets:!isStaff,
  feeds:[{feed:'Layer mash',kg:32,reorder:15,issuedKg:140,issueDays:14,fullWindow:true}],
  flocks:[{id:9,label:'Layer flock L09',house:'House 2',latest:sampleDate(-1),age:211,todayAge:212,phase:'laying',rate:74,targets:[{age:190,pct:82}]}]}};
 return {error:{message:'Sample-only action'}};
}};
let nav=()=>{};
function go(route){
 page=route;document.getElementById('preview-home').hidden=route==='dashboard';render();
}
function render(){
 const m=document.getElementById('main');
 if(page==='dashboard')return window.TechnestusFarmDashboard.mount(m,{data:db,can:canView,name:isStaff?'Sam':'Daniel',ready:true,online:true,sample:true,
  current:(x,d)=>x.setDate<=d&&!x.actualTransferDate,noCosts:isStaff,
  open:route=>route==='farm-alerts'?go(route):sampleOpen(route),backup:()=>sampleOpen('download backup')});
 if(page==='farm-alerts')return;
 sampleOpen(page);
}
function sampleOpen(route){
 document.getElementById('preview-home').hidden=false;
 const m=document.getElementById('main');
 const names={hatches:'Hatchery',brooding:'Brooding',birds:'Bird stock',layers:'Layers',feeding:'Feed store',sales:'Sales',shared:'Shared reservations',payables:'Supplier bills',invoices:'Invoices',accounting:'Accounting',investments:'Investment agreements','farm-stock-summary':'Farm Stock Summary','download backup':'Download backup'};
 m.innerHTML='<section class="preview-target"><button type="button" class="secondary" data-preview-back>Back to Farm Desk</button><h2>'+esc(names[route]||route)+'</h2><p>The live shortcut opens this section. Here you’re viewing the dashboard demo only.</p></section>';
 m.querySelector('button').onclick=()=>go('dashboard');
}
window.openTechnestusSharedReservations=()=>sampleOpen('shared');
