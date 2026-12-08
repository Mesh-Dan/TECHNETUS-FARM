const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const root=__dirname+'/../dist/';
const read=name=>fs.readFileSync(root+name,'utf8');
const delay=()=>new Promise(resolve=>setTimeout(resolve,25));
async function wait(check) {
  for (let i=0;i<30;i++) { const val=check();if (val)return val;await delay(); }
  throw Error('Timed out waiting for chat UI');
}
(async()=>{
  assert.ok(read('index.html').includes('src="./team-chat.js"'));
  assert.ok(read('index.html').includes('href="./team-chat.css"'));
  assert.ok(read('cloud.js').includes('id, full_name, role'));
  const html=read('chat-preview.html').replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>'<script>'+read(file)+'</script>');
  const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/chat-preview.html',pretendToBeVisual:true,
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
      w.HTMLDialogElement.prototype.close=function(){this.open=false;};
      w.URL.createObjectURL=()=> 'blob:fake';
      w.URL.revokeObjectURL=()=>{};
      w.Image=class { constructor(){this.naturalWidth=400;this.naturalHeight=240;} set src(_){this.onload();} };
      w.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});
      w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,/9j/AAAAAAAAAAAAAAAAAAAA';
    }});
  try {
    const d=dom.window.document, select=s=>d.querySelector(s), all=s=>Array.from(d.querySelectorAll(s));
    const switchTo=i=>select(`[data-demo-index="${i}"]`).click();
    await wait(()=>select('.tc-row'));
    assert.match(select('#teamMessageHistory').textContent,/Kevin Otieno/);
    assert.match(select('#teamMessageHistory').textContent,/Amina Wekesa/);
    assert.equal(select('.tc-check').textContent,'✓');
    const first = select('[data-reply]'); first.click();
    assert.match(select('#tcReplyDraft').textContent,/Replying to Kevin Otieno/);
    const input=select('#tcComposer textarea'); input.value='<b>Ready at noon</b>';
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    select('#tcComposer').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
    await wait(()=>all('.tc-text').find(m=>m.textContent==='<b>Ready at noon</b>'));
    assert.equal(select('.tc-text b'),null);
    assert.ok(select('#tcReplyDraft').hidden);
    assert.equal(all('.tc-check').at(-1).textContent,'✓');
    assert.match(all('.tc-row').at(-1).querySelector('.tc-quote').textContent,/Can we get the labels ready/);
    switchTo(1);
    await wait(()=>all('.tc-text').length===3);
    await delay();
    switchTo(0);
    await wait(()=>all('.tc-check').at(-1)?.textContent==='✓✓');
    select('#tcOpenProfile').click();
    assert.ok(select('#tcProfile').open);
    assert.equal(select('#tcProfileName').value,'Amina Wekesa');
    assert.ok(select('#tcProfileName').disabled);
    const file=new dom.window.File(['fake'],'avatar.png',{type:'image/png'});
    Object.defineProperty(select('#tcPhotoFile'),'files',{configurable:true,value:[file]});
    select('#tcProfileForm').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
    await wait(()=>select('.tc-row--own img'));
    switchTo(1);
    await wait(()=>select('.tc-row:not(.tc-row--own) img'));
    select('[data-chat-channel="announcements"]').click();
    assert.match(select('.tc-locked').textContent,/Only administrators/);
    assert.equal(select('#tcComposer'),null);
    console.log('PASS built UI: source assets, named staff, quoted reply, HTML escaping, simulated two-user ticks, resize/upload trigger, shared photo, admin-only posting');
  } finally { dom.window.technestusResetChat?.(); await delay(); dom.window.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
