(()=>{
const H=window.TechnestusHatchOrders, now=H.today(), asOf=new Date().toISOString(), day=n=>H.add(now,n);
const snapshot={today:now,asOf,stock:[{key:'stock1',breed:'Improved Kienyeji',born:day(-2),count:70},{key:'stock2',breed:'Sasso',born:day(-9),count:20}],brooding:[],hatches:[{key:'hatch1',breed:'Improved Kienyeji',set:day(-10),due:day(11),eggs:100}],bookings:[
 {key:'order1',stock:'stock1',date:day(1),count:100,outside:30},
 {key:'quote-1',stock:'stock2',date:day(3),count:12,quoteHold:true}
]};
const quotes=[
 {id:'1',stage:'quoted',expires:day(12),hold:day(7),request:{product:'Sasso',minAge:8,maxAge:14,quantity:12}},
 {id:'2',stage:'requested',expires:day(20),request:{product:'Improved Kienyeji',minAge:0,maxAge:3,quantity:45}},
 {id:'3',stage:'requested',expires:day(20),request:{product:'Improved Kienyeji',minAge:15,maxAge:21,quantity:28}}
];
window.TechnestusMarketDemand.mount(document.querySelector('main'),{allowed:()=>true,snapshot:async()=>snapshot,quotes:async()=>quotes,sample:true});
})();
