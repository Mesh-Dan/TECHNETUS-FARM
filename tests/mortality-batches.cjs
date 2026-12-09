const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(require('node:path').join(__dirname, '../dist/index.html'), 'utf8');
const source = html.slice(html.indexOf('function mortalityBatchChoices()'), html.indexOf('function recalculate()'));
const db = {
  brooding: [{id:21,batch:'B-010',breed:'Local <grade>',current:14}],
  birds: [{id:21,batch:'B-010',quantity:17},{id:22,batch:'B-010',quantity:4},{id:23,batch:'',quantity:2}],
  hatches: [{id:31,batch:'H-031',hatched:4},{id:32,batch:'H-032',hatched:0}],
  mortality: [{id:55,batch:'Old paper record',quantity:1},{id:56,batch:'Removed lot',batchSource:'birds',batchRecordId:5656,quantity:2}]
};
let modal='', alerts=[], writes=0, canWrite=true, canSee=()=>true;
const ctx=vm.createContext({
  db, schemas:{mortality:{title:'Mortality',fields:[['batch','Batch number','mortalityBatch'],['quantity','Birds lost','number']]}},
  canView: m=>canSee(m), canWrite: ()=>canWrite, alert: x=>alerts.push(x),
  esc: x=>String(x??'').replace(/[<&>"']/g,m=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[m])),
  openModal: (_,html)=>{modal=html;},closeModal(){},render(){},recalculate(){},
  save: async()=>{writes++;return true;},uid:()=>99, FormData: class{constructor(v){return Object.entries(v);}}
});
vm.runInContext(source,ctx);
(async()=>{
  const previousBirds=JSON.stringify([db.birds,db.brooding,db.hatches]);
  const submit=(id,batch,quantity=3)=>ctx.submitRecord({preventDefault(){},target:{batch,quantity}},'mortality',id);
  ctx.newRecord('mortality');
  assert.match(modal, /<select name="batch".*?required>/);
  assert.match(modal, /Brooding[\s\S]*brooding:21[\s\S]*Bird Stock[\s\S]*birds:21[\s\S]*birds:22[\s\S]*Hatchery[\s\S]*hatches:31/);
  assert.match(modal,/Local &lt;grade&gt;/);
  assert.match(modal,/birds:21">B-010 · Ref 21/);
  assert.doesNotMatch(modal,/birds:23|hatches:32/);
  canSee=m=>m==='brooding';
  ctx.newRecord('mortality');assert.doesNotMatch(modal,/Bird Stock|Hatchery<\/optgroup/);
  await submit(0,'birds:21');assert.equal(writes,0);
  canSee=()=>true;
  await submit(0,'');await submit(0,'fake');assert.equal(writes,0);
  await submit(0,'birds:22');assert.equal(writes,1);
  assert.deepEqual({...db.mortality.at(-1)},{id:99,batch:'B-010',batchSource:'birds',batchRecordId:22,quantity:3});
  ctx.editRecord('mortality',99);assert.match(modal,/value="birds:22" selected/);
  ctx.editRecord('mortality',55);assert.match(modal,/Previously entered \(not linked\)/);
  await submit(55,'legacy',2);assert.equal(db.mortality[0].batch,'Old paper record');
  await submit(55,'brooding:21',2);assert.equal(db.mortality[0].batchRecordId,21);
  ctx.editRecord('mortality',56);assert.match(modal,/Saved batch \(not in current list\)/);
  await submit(56,'birds:5656',4);assert.equal(db.mortality[1].batchRecordId,5656);
  assert.equal(JSON.stringify([db.birds,db.brooding,db.hatches]),previousBirds);
  canWrite=false;
  await submit(99,'hatches:31');assert.equal(db.mortality.at(-1).batchSource,'birds');
  canSee=()=>false;ctx.form('mortality');assert.match(modal,/No batch numbers are available/);
  console.log('PASS: real mortality form and save handler, permissions, duplicate names, legacy records, and unchanged stock.');
})().catch(e=>{console.error(e);process.exitCode=1;});
