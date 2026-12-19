const assert=require('node:assert/strict');
const H=require('../public/hatch-orders-math.js');
const M=require('../public/market-demand-math.js');
const snapshot={today:'2026-12-19',asOf:'2026-12-19T09:00:00Z',stock:[{key:'stock',breed:'Kienyeji',born:'2026-12-18',count:70}],brooding:[],hatches:[],bookings:[
 {key:'order',date:'2026-12-20',stock:'stock',count:100,outside:30},
 {key:'quote-1',date:'2026-12-21',stock:'other',count:12,quoteHold:true},
 {key:'undated',count:5},
]};
const q=M.coverage(H.plan(snapshot));
assert.deepEqual(q.totals,{confirmed:100,held:12,inHand:70,otherStock:0,brooding:0,expected:0,short:30});
assert.equal(q.undated,5);
assert.equal(q.days[1].short,0);
const expected=structuredClone(snapshot);expected.hatches.push({key:'forecast',set:'2026-12-01',due:'2026-12-20',eggs:100,breed:'Kienyeji'});expected.bookings[0].outside=0;
const p=M.coverage(H.plan(expected));
assert.equal(p.totals.expected,30);
assert.equal(p.totals.short,0);
assert.equal(p.totals.inHand,70);
const base={units:'100',ready:'70',price:'110',own:'75',supplier:'95',delivery:'600'};
assert.deepEqual(M.estimate(base),{farm:70,outside:30,revenue:1100000,cost:870000,margin:230000,breakEven:8700,percent:230/11});
assert.deepEqual(M.estimate({...base,delivery:''}),{farm:70,outside:30});
assert.equal(M.estimate({...base,price:'20'}).margin,-670000);
assert.equal(M.estimate({...base,ready:'111',supplier:''}).outside,0);
assert.equal(M.estimate({...base,units:'101abc'}),null);
assert.equal(M.estimate({...base,ready:'0',own:''}).cost,1010000);
const req={product:'Improved Kienyeji',minAge:1,maxAge:3,quantity:12};
const rows=[
 {id:'1',stage:'requested',expires:'2026-12-21',request:req},
 {id:'2',stage:'quoted',expires:'2026-12-21',hold:'2026-12-20',request:req},
 {id:'3',stage:'quoted',expires:'2026-12-21',hold:'2026-12-18',request:req},
 {id:'4',stage:'accepted',expires:'2026-12-21',request:req},
 {id:'5',stage:'requested',expires:'2026-12-17',request:req},
 {id:'6',stage:'withdrawn',expires:'2026-12-21',request:req},
 {id:'2',stage:'requested',expires:'2026-12-21',request:req}
];
assert.deepEqual(M.inquiries(rows,Date.parse(snapshot.asOf)),[{name:'Improved Kienyeji',lo:1,hi:3,requests:24,quoted:12,tally:3}]);
console.log('Market Demand math passed: confirmed vs holds, forecast, shortages, incomplete costs, margins and inquiry status.');
