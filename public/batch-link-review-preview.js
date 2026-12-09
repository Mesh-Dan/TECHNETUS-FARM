(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname))return;
 document.getElementById('bst-demo').textContent='Preview with fictional data: one older sale and one hatch need their source batch checked. No live records are shown or changed.';
 const data={today:'2026-12-28',saleLinkReview:{rows:[{record_id:'SALE-DEMO-1',date:'2026-11-21',item:'Sample chicks',qty:'30'}],limited:false},
  eggs:[{id:'1',label:'TCEG-DEMO',supplier:'Sample egg farm',count:100}],
  hatches:[{id:'2',egg:'1',label:'TCHT-DEMO',breed:'Improved Kienyeji',born:'2026-12-01',eggsSet:100,hatched:82,saleable:80,eggCost:2800,hatchCost:400,moved:80},{id:'3',label:'HATCH-DEMO-2',set:'2026-12-15',eggsSet:120}],
  brooding:[],
  stock:[{id:'4',hatch:'2',label:'TCBS-DEMO',born:'2026-12-01',count:0,unit:40,free:0}],
  outside:[],allocations:[],
  movements:[{id:'4',hatch:'2',from:'hatches',source:'2',to:'birds',quantity:80,cost:3200,date:'2026-12-02'}],
  mortality:[{id:'M-DEMO',hatch:'2',module:'birds',lot:'4',label:'TCBS-DEMO',qty:5,date:'2026-12-03'}],
  orders:[{id:'10',stage:'closed',sale:'S-10',date:'2026-12-04',stock:'4',hatch:'2',quantity:75,farmQty:75,farmCost:3000,outside:0,price:100,paid:7500,posted:{selling:100}}],
  expenses:[{id:'31',date:'2026-12-04',amount:200,category:'Other',label:'Sample separate batch expense',hatch:'2'}]};
 const main=document.getElementById('main');
 window.TechnestusBatchSalesUI.make({view:()=>true,read:async()=>data,can:()=>false}).mount(main);
})();
