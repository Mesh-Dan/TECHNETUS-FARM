(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('bst-demo').textContent='This sample is available only on the preview deployment.';return;
 }
 const data={today:'2026-12-28',
  eggs:[{id:'1',label:'DEMO Eggs 01',supplier:'Sample egg farm',count:100}],
  hatches:[{id:'2',egg:'1',label:'DEMO Hatch 01',breed:'Improved Kienyeji',born:'2026-12-01',eggsSet:100,hatched:82,saleable:80,eggCost:2800,hatchCost:400,moved:80}],
  brooding:[{id:'3',hatch:'2',count:0,feed:600,med:100,other:100}],
  stock:[{id:'4',hatch:'2',label:'Day-old lot',born:'2026-12-01',count:0,unit:40,free:0},{id:'5',hatch:'2',label:'Brooded lot',born:'2026-12-01',count:0,unit:60,free:0}],
  outside:[{id:'20',supplier:'Sample outside supplier',breed:'Sasso',born:'2026-12-10',received:'2026-12-11',count:20,cost:1600,reference:'DEMO-R20',held:0}],
  allocations:[{booking:'12',lot:'20',quantity:20,cost:1600}],
  orders:[{id:'10',stage:'closed',sale:'S-10',date:'2026-12-02',stock:'4',hatch:'2',quantity:40,farmQty:40,farmCost:1600,outside:0,price:100,paid:4000,posted:{selling:100}},
          {id:'11',stage:'closed',sale:'S-11',date:'2026-12-22',stock:'5',hatch:'2',quantity:40,farmQty:40,farmCost:2400,outside:0,price:200,paid:8000,posted:{selling:200}},
          {id:'12',stage:'closed',sale:'S-12',date:'2026-12-13',quantity:20,outside:20,price:110,paid:1700,posted:{selling:100}}],
  expenses:[{id:'31',date:'2026-12-22',amount:200,category:'Other',label:'Sample separate batch expense',hatch:'2'}]};
 window.TechnestusBatchSalesUI.make({view:()=>true,read:async()=>data,can:()=>false}).mount(document.getElementById('main'));
})();
