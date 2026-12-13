const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
for(const [i,x] of scripts.entries())new vm.Script(x,{filename:'inline-'+i+'.js'});
const app = scripts.find(x=>x.includes('function recalculate()'));
const page = {classList:{add(){},remove(){}},innerHTML:''}, alerts=[], writes=[];
const w={console,structuredClone,location:{hostname:"localhost"},sessionUser:{},userProfile:{role:"super_admin"},crypto:require("node:crypto").webcrypto,alert:m=>alerts.push(m),confirm:()=>true,document:{getElementById:()=>page},
  FormData:class {constructor(el){return Object.entries(el.values)}},
  today:()=> '2026-12-13'};
w.window = w;
vm.createContext(w);
const run=x=>vm.runInContext(x,w);
run(fs.readFileSync(require('node:path').join(__dirname,'../public/investor-repayments.js'),'utf8'));
run(app.slice(0,app.indexOf('function settings(')));
run(`db.investors=[{id:11,investorId:'I-01',name:'Sample Investor'}];
db.investments=[{id:21,investorId:'I-01',agreementId:'AG-01',totalPayable:11000,dueDate:'2027-12-01'},
{id:22,investorId:'I-01',agreementId:'AG-02',totalPayable:5000,dueDate:'2027-12-01'}];
db.repayments=[{id:31,agreementId:'AG-01',paymentId:'OLD-01',amount:2000,principalPaid:1800,interestPaid:200,date:'2026-02-01'},
{id:32,agreementId:'unknown',paymentId:'LEGACY',amount:450,date:'2026-02-02'}];recalculate();`);
w.writeRecord=(x)=>writes.push(x);
run(`canWrite=()=>true; canView=()=>true; userProfile={role:'super_admin'}; nav=()=>{};
page='investors';render();`.replace("userProfile={role:'super_admin'};", ""));
assert.match(page.innerHTML,/14,000.00/);
assert.match(page.innerHTML,/Agreements &amp; balances/);
run("viewInvestorFunding(11)");
assert.match(page.innerHTML,/AG-01/);
assert.match(page.innerHTML,/AG-02/);
assert.match(page.innerHTML,/9,000.00/);
run("viewInvestorAgreement(21)");
assert.match(page.innerHTML,/OLD-01/);
assert.doesNotMatch(page.innerHTML,/LEGACY/);
const makeEvent=(overpay=false)=>({preventDefault(){},target:{dataset:{},querySelector(){return null;},values:{
  agreementId:'AG-01',paymentId:'NEW-01',date:'2026-02-03',method:'M-Pesa',principalPaid:overpay?'9500':'3500',interestPaid:'500'
}}});
run("save=async()=>{writeRecord(structuredClone(db.repayments.at(-1)));await Promise.resolve();return true;};");
async function test(){
  await w.submitRecord(makeEvent(true),'repayments',0);
  assert.match(alerts.at(-1),/more than the remaining balance/);
  assert.equal(writes.length,0);
  const event=makeEvent();
  await Promise.all([w.submitRecord(event,'repayments',0),w.submitRecord(event,'repayments',0)]);
  assert.equal(writes.length,1);
  assert.equal(writes[0].amount,4000);
  assert.equal(writes[0].agreementId,'AG-01');
  assert.equal(writes[0].investorId,'I-01');
  assert.match(page.innerHTML,/Remaining balance: <strong>KSh 5,000.00/);
  assert.match(page.innerHTML,/NEW-01/);
  assert.equal(run("db.investments[1].outstanding"),5000);
  run("page='repayments';render()");
  assert.match(page.innerHTML,/Agreement not linked/);
  const L=w.TechnestusInvestorRepayments;
  const db={investments:[{id:1,agreementId:'A',totalPayable:.3}],repayments:[
    {id:1,agreementId:'A',amount:.1,date:'2026-01-01'},{id:2,agreementId:'A',amount:.2,date:'2026-01-02'}]};
  assert.equal(L.statement(db,db.investments[0]).balance,0);
  assert.equal(L.statement(db,db.investments[0]).paid,.3);
  L.recalculate(db,'2026-12-13');
  assert.equal(db.investments[0].status,'Repaid');
  run("userProfile={role:'employee',permissions:{investors:{read:true,write:false}}};viewInvestorAgreement(21)");
  assert.doesNotMatch(page.innerHTML,/Record repayment/);
  console.log('Investor repayment UI and save regression passed');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
