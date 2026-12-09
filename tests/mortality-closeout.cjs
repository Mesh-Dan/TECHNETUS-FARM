const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const M=require('../public/batch-sales-math.js');
const fixture={
 today:'2026-12-28',eggs:[{id:'1',count:100}],
 hatches:[{id:'2',egg:'1',born:'2026-12-01',saleable:80,moved:80,eggCost:2800,hatchCost:400,eggsSet:100}],
 brooding:[], stock:[{id:'4',hatch:'2',count:0,born:'2026-12-01'}], outside:[],allocations:[],expenses:[],
 movements:[{id:'4',hatch:'2',from:'hatches',source:'2',to:'birds',quantity:80,date:'2026-12-02'}],
 mortality:[{id:'7',hatch:'2',module:'birds',lot:'4',qty:5,date:'2026-12-03',label:'Test lot'}],
 orders:[{id:'21',stage:'closed',sale:'28',date:'2026-12-04',stock:'4',hatch:'2',quantity:75,farmQty:75,farmCost:3000,outside:0,price:100}]
};
const run=d=>M.report(d).farm[0];
(async()=>{
 assert.equal(run(fixture).final,true);
 assert.equal(run(fixture).finalMargin,430000);
 const allLoss=structuredClone(fixture);allLoss.orders=[];allLoss.mortality[0].qty=80;
 assert.equal(run(allLoss).final,true);assert.equal(run(allLoss).finalMargin,-320000);assert.equal(run(allLoss).sold,0);
 const duplicates=structuredClone(fixture);duplicates.mortality.push(duplicates.mortality[0]);
 assert.equal(run(duplicates).lost,5);
 const over=structuredClone(fixture);over.stock[0].count=5;assert.equal(run(over).remaining,5);assert.equal(run(over).final,false);
 const offset=structuredClone(fixture);
 offset.movements[0].quantity=78;offset.movements.push({...offset.movements[0],id:'5',quantity:2});offset.stock.push({...offset.stock[0],id:'5'});
 assert.equal(run(offset).difference,0);assert.equal(run(offset).final,false);
 const old=structuredClone(fixture);old.mortality[0].date='2026-11-28';assert.equal(run(old).lost,0);assert.equal(run(old).final,false);
 const html=fs.readFileSync('dist/batch-mortality-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync('dist/'+p,'utf8')+'</script>');
 const d=new JSDOM(html,{url:'https://technetus-farm-test-technestus.vercel.app/batch-mortality-preview.html',runScripts:'dangerously'});
 try{
   await new Promise(r=>setTimeout(r,50));
   const page=d.window.document.querySelector('.bst-report');
   assert.match(page.textContent,/Reconciled · final batch report/);
   assert.match(page.textContent,/Recorded deaths5/);
   assert.match(page.textContent,/Chicks sold75/);
   assert.match(page.textContent,/Remaining0/);
   assert.match(page.textContent,/4,000.00/);
 }finally{d.window.close();}
 console.log('PASS: death-only depletion, no duplicates, offset lot discrepancies blocked, and 75 sold / 5 deaths / zero stock rendered.');
})().catch(e=>{console.error(e);process.exitCode=1;});
