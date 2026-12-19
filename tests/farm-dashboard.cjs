const assert=require('node:assert/strict');
const {model}=require('../public/farm-dashboard.js');
const now=new Date('2026-12-31T22:30:00Z'), current=(b,d)=>b.setDate<=d&&!b.actualTransferDate&&!b.actualHatchDate;
const data={hatches:[{setDate:'2026-12-13',eggsSet:440},{setDate:'2026-12-11',actualTransferDate:'2026-12-29',eggsSet:200}],birds:[{quantity:285}],
 sales:[{date:'2027-01-01',total:500,paid:300},{date:'2026-12-31',total:900,paid:900}],investments:[{principal:1000,outstanding:250}],expenses:[{amount:30}]};
const owner=model(data,()=>true,current,now);
assert.equal(owner.d,'2027-01-01');assert.equal(owner.cards[0].value,'440');assert.equal(owner.active.length,2);
assert.equal(owner.cards[2].value,'KSh 500');assert.equal(owner.cards[3].value,'KSh 200');assert(owner.stock);assert(owner.canBackup);
const hatch=model(data,k=>k==='hatches',current,now);
assert.equal(hatch.cards.length,1);assert(!hatch.stock);assert(!hatch.canBackup);assert.equal(hatch.ongoing.length,0);assert.equal(hatch.more.length,0);
console.log('Dashboard metrics, Kenya rollover, transfer distinction and scoped permissions passed');
const {salesWeek}=require('../public/farm-dashboard.js');
const w=salesWeek([{date:'2026-12-28',total:100},{date:'2026-12-28',total:30.54},{date:'2027-01-01',total:-20},{date:'2027-01-02',total:500}],owner.d);
assert.equal(w.days.length,7);assert.equal(w.days[0].on,'2026-12-26');assert.equal(w.total,110.54);assert.equal(w.records,3);
assert.equal(owner.visual.hatch.hatcherEggs,200);assert.equal(owner.visual.hatch.setterEggs,440);assert(!hatch.visual.sales);
console.log('Seven-day chart and hatch stages: exact values, negatives, period limits and permissions passed');
