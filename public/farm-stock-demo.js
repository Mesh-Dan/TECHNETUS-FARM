(()=>{
const today='2026-12-19';
const snapshot={today,asOf:'2026-12-19T09:00:00Z',
 machines:[{id:'M1',name:'Incubator 1',capacity:1056,status:'Running'}],
 eggs:[{id:'E1',batch:'TCEG-001',breed:'Improved Kienyeji',date:'2026-11-28',quantity:850}],
 hatches:[{id:'H1',batch:'H-007',egg:'E1',machineId:'M1',breed:'Improved Kienyeji',set:'2026-12-13',transferDue:'2026-12-31',due:'2027-01-03',eggs:440},
  {id:'H2',batch:'H-006',egg:'E1',machineId:'M1',breed:'Improved Kienyeji',set:'2026-12-01',transferDue:today,due:'2026-12-22',transferred:today,eggs:120},
  {id:'H3',batch:'H-005',egg:'E1',machineId:'M1',breed:'Improved Kienyeji',set:'2026-11-28',actual:today,eggs:150,hatched:123,saleable:110,moved:105}],
 brooding:[{id:'B1',batch:'TCBR-001',breed:'Improved Kienyeji',count:75,born:today,origin:'H3',house:'Brooder A'}],
 birds:[{id:'F1',batch:'TCST-001',breed:'Improved Kienyeji',count:30,born:today,origin:'H3'}],
 holds:[{id:'F1',confirmed:10,quoted:4}],
 outside:[{id:'S1',batch:'TCSU-001',breed:'Sasso',received:today,count:32,held:8}],
 layers:[{id:'3',label:'House A commercial layers',breed:'ISA Brown',born:'2026-07-28',originKind:'supplier',originRef:'PUR-027',birds:59,eggs:18,phase:'laying',last:today},
 {id:'4',label:'House B Kienyeji growers',breed:'Improved Kienyeji',born:'2026-10-01',originKind:'farm',originId:'H0',originRef:'H-001',birds:64,eggs:0,phase:'pullets',last:'2026-12-18'}]
};
const feed=[{feed:'Chick mash',kg:31,reorder:15},{feed:'Layer mash',kg:18.5,reorder:20}];
window.TechnestusFarmStock.mount(document.querySelector('main'),{allowed:()=>true,sample:true,read:async()=>snapshot,feed:async()=>feed});
})();
