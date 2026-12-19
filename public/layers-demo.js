(()=>{
const today='2026-12-19';
const hatches=[{id:'101',ref:'HT-101',breed:'Improved Kienyeji',born:'2026-06-02',quantity:110,egg_ref:'EG-040'},{id:'105',ref:'HT-105',breed:'Improved Kienyeji',born:'2026-12-10',quantity:95,egg_ref:'EG-048'}];
const outside=[{id:'200',ref:'DEL-274',supplier:'Sample Poultry Supplier',breed:'ISA Brown',born:'2026-07-28',received:'2026-12-02',quantity:60},{id:'201',ref:'DEL-275',supplier:'Sample Kienyeji Supplier',breed:'Improved Kienyeji',born:'2026-11-03',received:'2026-12-01',quantity:42}];
const flocks=[
 {id:2,label:'House B · Improved Kienyeji',bird_type:'kienyeji',breed:'Improved Kienyeji',source_kind:'farm',source_id:'101',source_ref:'HT-101',entered_on:'2026-06-05',born_on:'2026-06-02',quantity:90,opening_cost:8000,opening_eggs:0,house:'B',intake_stage:'chicks',origin:{egg_ref:'EG-040',chicks_hatched:110}},
 {id:1,label:'House A · Commercial',bird_type:'commercial',breed:'ISA Brown',source_kind:'supplier',source_id:'200',source_ref:'DEL-274',entered_on:'2026-12-03',born_on:'2026-07-28',purchase_on:'2026-12-02',quantity:60,supplier:'Sample Poultry Supplier',opening_cost:30000,opening_eggs:0,house:'A',intake_stage:'pullets',origin:{lot_quantity:60}}
];
const sampleDays=new Map([[1,[{entry_on:'2026-12-18',phase:'laying',eggs:53,rejects:3,sold:30,other_eggs:2,deaths:1,removed:0,feed_kg:7,feed_cost:420,direct_cost:80,revenue:450,notes:'Sample flock count and egg collection.'}]],
 [2,[{entry_on:'2026-12-18',eggs:45,rejects:2,sold:30,other_eggs:0,deaths:0,removed:1,feed_kg:10,feed_cost:610,direct_cost:80,revenue:600}]]]);
const api={allowed:()=>true,write:()=>true,sample:true,
 async read(){return {today,flocks,hatches:hatches.filter(x=>!flocks.some(f=>f.source_kind==='farm'&&x.id===f.source_id)),outside:outside.filter(x=>!flocks.some(f=>f.source_kind==='supplier'&&x.id===f.source_id))};},
 async days(id){return sampleDays.get(Number(id))||[];},
 async create(k,data){
  const f={...data,id:flocks.length+1,quantity:Number(data.quantity),opening_eggs:Number(data.opening_eggs),opening_cost:data.opening_cost||null,origin:{}};
  const linked=(data.source_kind==='farm'?hatches:outside).find(x=>x.id===data.source_id);
  if(linked){
   if(f.quantity>linked.quantity)throw Error('Layer intake exceeds the original batch count');
   f.source_ref=linked.ref;f.born_on=linked.born;f.breed=linked.breed;
   if(data.source_kind==='farm')f.origin={egg_ref:linked.egg_ref,chicks_hatched:linked.quantity};
   else {f.supplier=linked.supplier;f.purchase_on=linked.received;f.origin={lot_quantity:linked.quantity};}
  }
  flocks.unshift(f);return f.id;
 },
 async addDay(id,k,d){
  const flock=flocks.find(x=>x.id===Number(id)), items=sampleDays.get(flock.id)||[];
  const t=window.TechnestusLayersMath.report(flock,items);
  if(d.entry_on<(flock.entered_on||'')||d.entry_on>today||(t.lastDay&&d.entry_on<=t.lastDay))throw Error('Use a new date after the last saved day');
  if(Number(d.rejects)>Number(d.eggs)||Number(d.sold)+Number(d.other_eggs)>t.eggs+Number(d.eggs)-Number(d.rejects))throw Error('Eggs sold or used exceed available good eggs');
  if(Number(d.deaths)+Number(d.removed)>t.birds)throw Error('Bird removals exceed the recorded flock');
  items.push(d);sampleDays.set(flock.id,items);return d.entry_on;
 }
};
window.TechnestusLayers.mount(document.querySelector('main'),api);
})();
