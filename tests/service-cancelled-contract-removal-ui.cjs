const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('dist/service-contracts-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync('dist/'+p,'utf8')+'</script>');
(async()=>{
 const d=new JSDOM(html,{runScripts:'dangerously',url:'https://sample.example'});
 const q=s=>d.window.document.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,0));
 await tick();q('[data-id="TCHC-DEMO-CANCEL"]').click();
 const b=q('[data-tsvc="remove_contract"]');assert.equal(b.textContent,'Delete contract');
 assert.equal(b.previousElementSibling.dataset.tsvc,'print');
 b.click();assert.match(q('#main').textContent,/audit history is retained/);
 q('form').requestSubmit();await tick();assert.ok(q('input[type="checkbox"]'));
 q('input[type="checkbox"]').checked=true;q('form').requestSubmit();await tick();
 assert.doesNotMatch(q('#main').textContent,/TCHC-DEMO-CANCEL/);
 d.window.close();console.log('PASS: Delete contract is beside Print agreement and needs confirmation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
