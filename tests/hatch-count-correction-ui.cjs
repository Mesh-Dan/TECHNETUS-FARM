const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('dist/hatch-count-correction-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync('dist/'+p,'utf8')+'</script>');
(async()=>{
 const d=new JSDOM(html,{runScripts:'dangerously',beforeParse(w){w.structuredClone=structuredClone;}});
 const q=s=>d.window.document.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,0));
 const correct=async(count,sync)=>{
  q('[data-hatch-action=correct]').click();
  q('#hc-count').value=String(count);q('#hc-reason').value='Physical recount';
  const x=q('[name=sync]');if(x)x.checked=sync;
  q('#hatch-correction-form').requestSubmit();await tick();
 };
 await tick();assert.match(q('#demo-brooder').textContent,/98 source.*98 live/);
 await correct(96,true);assert.match(q('#demo-brooder').textContent,/96 source.*96 live/);assert.match(q('#demo-modal').textContent,/brooder count was updated/);q('#hc-done').click();
 await correct(99,false);assert.match(q('#demo-brooder').textContent,/99 source.*96 live/);assert.match(q('#demo-modal').textContent,/live stock was not changed/);q('#hc-done').click();
 await correct(95,false);assert.match(q('#hc-status').textContent,/below the verified/);assert.match(q('#demo-brooder').textContent,/99 source.*96 live/);
 d.window.close();console.log('PASS: Hatchery button, audited correction form and visible linked-brooder refresh.');
})().catch(e=>{console.error(e);process.exitCode=1;});
