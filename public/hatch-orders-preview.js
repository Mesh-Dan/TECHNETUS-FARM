(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('hp-demo').textContent='The sample planner is available only on the preview deployment.';return;
 }
 const m=window.TechnestusHatchOrders,today=m.today(),on=n=>m.add(today,n);
 const fixture={today,asOf:new Date().toISOString(),
   stock:[{key:'1',label:'Ken-A (sample)',breed:'Improved Kienyeji',born:today,count:0},
          {key:'2',label:'Ken-B (sample)',breed:'Improved Kienyeji',born:on(-5),count:50},
          {key:'3',label:'Sasso-A (sample)',breed:'Sasso',born:on(-2),count:35}],
   brooding:[{key:'4',label:'Sasso-B (sample)',breed:'Sasso',born:on(-5),count:70}],
   hatches:[{key:'5',label:'Incubator A hatch (sample)',breed:'Improved Kienyeji',set:on(-19),due:on(2),eggs:300},
            {key:'8',label:'Incubator B hatch (sample)',breed:'Sasso',set:on(-12),due:on(9),eggs:200},
            {key:'9',label:'Awaiting hatch result (sample)',breed:'Sasso',set:on(-22),due:on(-1),eggs:100}],
   bookings:[{key:'6',customer:'Pickup A (sample)',date:on(2),stock:'1',count:300},
             {key:'7',customer:'Pickup B (sample)',date:on(1),stock:'2',count:60,outside:10,outsideConfirmed:true}]
 };
 window.TechnestusHatchOrdersUI.create({canView:()=>true,read:async()=>JSON.parse(JSON.stringify(fixture))}).mount(document.getElementById('main'));
})();
