const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const src=p=>fs.readFileSync('dist/'+p,'utf8');
const setup=(html,scripts)=>new JSDOM(html+scripts.map(p=>'<script>'+src(p)+'</script>').join(''),{url:'https://technetus-farm.vercel.app/',runScripts:'dangerously'});
const scripts=['batch-sales-math.js','batch-sales-ui.js','batch-sales-erp.js'];
const fixture={eggs:[{id:'E1'}],hatches:[{id:'1',egg:'E1',label:'Linked'},{id:'2',egg:'deleted',label:'Missing source'},{id:'3',label:'Blank source'}],orders:[{id:'R1',stage:'closed',sale:'S1',farmQty:3}],brooding:[],stock:[],allocations:[],outside:[],expenses:[]};
(async()=>{
 const html=fs.readFileSync('dist/batch-link-review-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+src(p)+'</script>');
 const demo=new JSDOM(html,{url:'https://technetus-farm-test-technestus.vercel.app/batch-link-review-preview.html',runScripts:'dangerously'});
 await new Promise(r=>setTimeout(r,30));
 assert.match(demo.window.document.querySelector('.bst-review').textContent,/SALE-DEMO-1/);
 assert.match(demo.window.document.querySelector('.bst-review').textContent,/HATCH-DEMO-2/);
 demo.window.close();
 for(const status of ['ready','error','denied']){
   const boot=`<div id="nav"></div><main id="main"></main><script>
   const seen=[];var page='dashboard',sessionUser={id:'staff'},userProfile={active:true};
   function go(p){page=p;} function render(){} function nav(){} function uid(){return 1;}
   const canView=m=>${JSON.stringify(status)}!=='denied'||m!=='sales';const canWrite=()=>false;
   const api={rpc:async n=>{seen.push(['rpc',n]);return {data:${JSON.stringify(fixture)}}},from:t=>{
     seen.push(['from',t]); const b={}; for(const k of ['select','eq','is','order'])b[k]=(...a)=>{seen.push([k,...a]);return b;};
     b.limit=async n=>{seen.push(['limit',n]);return {error:${JSON.stringify(status)}==='error',data:[{record_id:'S1',item:'Reservation duplicate'},{record_id:'S2',item:'<img src=x onerror=alert(1)>',qty:'30',date:'2026-11-21'}]};};return b;
   }};const supabaseClient=api;window.seen=seen;</script>`;
   const d=setup(boot,scripts),w=d.window;w.technestusOpenBatchSales();
   await new Promise(r=>setTimeout(r,30));
   const panel=w.document.querySelector('.bst-review');
   if(status==='denied'){assert.equal(panel,null);assert.equal(w.seen.length,0);}
   else{
     assert.match(panel.textContent,/Linked egg record not found/);assert.match(panel.textContent,/No egg batch selected/);
     assert.ok(w.seen.some(a=>a[0]==='eq'&&a[1]==='deleted'&&a[2]===false));
     assert.ok(w.seen.some(a=>a[0]==='select'&&!/customer|paid|balance/.test(a[1])));
     if(status==='error')assert.match(panel.textContent,/check is unavailable/);
     else{assert.match(panel.textContent,/S2/);assert.doesNotMatch(panel.textContent,/Reservation duplicate/);assert.equal(panel.querySelector('img'),null);}
     assert.equal(panel.querySelector('input,button'),null);
   }
   w.close();
 }
 console.log('PASS: preview, authorized sales read, missing egg links, reservation dedupe, escaping, read failure and permission gate.');
})().catch(e=>{console.error(e);process.exitCode=1;});
