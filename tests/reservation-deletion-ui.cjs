const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('dist/reservation-deletion-preview.html','utf8').replace(/<script src="\.\/([^"]+)"><\/script>/g,(_,p)=>'<script>'+fs.readFileSync('dist/'+p,'utf8')+'</script>');
(async()=>{
  const d=new JSDOM(html,{runScripts:'dangerously',url:'https://sample.example/reservation-deletion-preview.html'});
  try{
    const q=s=>d.window.document.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,0));
    await tick();
    const stock=()=>Array.from(q('.scroll tbody tr').cells).map(x=>x.textContent);
    assert.deepEqual(stock(),['DEMO-22','100','60','40','0']);
    assert.ok(q('[data-shared=remove][data-id="101"]'));
    assert.ok(q('[data-shared=remove][data-id="102"]'));
    assert.equal(q('[data-shared=remove][data-id="103"]'),null);
    assert.equal(q('[data-shared=remove][data-id="104"]'),null);
    q('[data-shared=details][data-id="101"]').click();
    q('#modal [data-shared=remove]').click();
    assert.match(q('#shr-delete').textContent,/reserved for this booking will be released/);
    q('#shr-keep').click();
    assert.match(q('#main').textContent,/Sample duplicate booking/);
    q('[data-shared=remove][data-id="101"]').click();q('#shr-delete').requestSubmit();await tick();
    assert.equal(q('#modal').classList.contains('show'),false);
    assert.doesNotMatch(q('#main').textContent,/Sample duplicate booking/);
    assert.deepEqual(stock(),['DEMO-22','100','30','70','0']);
    q('[data-shared=remove][data-id="102"]').click();q('#shr-delete').requestSubmit();await tick();
    assert.doesNotMatch(q('#main').textContent,/Sample cancelled booking/);
    assert.match(q('#main').textContent,/Sample paid booking/);
    assert.match(q('#main').textContent,/Sample completed pickup/);
    assert.deepEqual(stock(),['DEMO-22','100','30','70','0']);
    console.log('Reservation deletion UI passed: row, details, keep, confirm, and released availability.');
  }finally{d.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
