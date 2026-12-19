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
