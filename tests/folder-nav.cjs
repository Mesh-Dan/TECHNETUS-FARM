const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const src=fs.readFileSync('dist/folder-nav.js','utf8');
const linked=fs.readFileSync('dist/index.html','utf8');
assert.ok(linked.includes('src="./folder-nav.js"'));
assert.ok(linked.lastIndexOf('folder-nav.js')<linked.lastIndexOf('<script>init();</script>'));
assert.match(fs.readFileSync('dist/folder-nav.css','utf8'),/FFD93D/i);
function wrapper(narrow){
 const fixture=`
   let sessionUser={id:'admin'},page='dashboard', role='admin', navigation=[];
   const links=[['settings','⚙ Data & settings'],['expenses','↘ Expenses'],['dashboard','▦ Dashboard'],
    ['birds','🐓 Bird stock'],['hatches','🐣 Hatchery'],['sales','🛒 Sales'],['reports','◫ Reports'],['reports','Financial reports'],
    ['cash-forecast','Weekly Cash Forecast'],['month-end','🔒 Month-End Close'],['communication','💬 Communication'],
    ['other','Future feature']];
   function nav(){
     const menu=document.getElementById('nav');menu.replaceChildren();
     const approved=role==='admin'?links:links.filter(([k])=>['dashboard','birds','communication'].includes(k));
     for(const [key,label] of approved){
       const b=document.createElement('button');b.textContent=label;
       if(key==='communication')b.id='communicationNav';
       if(key!=='other')b.dataset.route=key;
       if(key===page)b.classList.add('active');
       b.onclick=()=>{navigation.push(key);page=key;nav();};
       menu.append(b);
     }
   }
   window.renderNavigation=()=>nav();
   window.farmRole=()=>{sessionUser={id:'staff'};page='dashboard';role='employee';nav();};
   window.chooseRoute=r=>{page=r;nav();};
   window.visits=()=>navigation.slice();
 `;
 const html='<nav id="nav"></nav><script>'+fixture+'</script><script>'+src+'</script><script>nav()</script>';
 return new JSDOM(html,{runScripts:'dangerously',url:'https://technetus-farm.vercel.app/',pretendToBeVisual:true,beforeParse(w){w.matchMedia=()=>({matches:narrow});}});
}
(function desktop(){
 const d=wrapper(false),w=d.window,doc=w.document;
 try{
   const q=x=>doc.querySelector(x),all=x=>Array.from(doc.querySelectorAll(x));
   assert.equal(q('.erp-menu-contents').firstElementChild.textContent,'Dashboard');
   assert.deepEqual(all('[data-erp-folder]').map(x=>x.dataset.erpFolder),['farm','sales','money','reports','team','more']);
   assert.equal(all('[data-erp-tab=reports]').length,1);
   assert.equal(q('[data-erp-tab=reports]').textContent,'Reports');
   assert.match(q('[data-erp-folder=more]').textContent,/Future feature/);
   q('[data-erp-folder=farm]').open=true;
   q('[data-erp-folder=farm] summary').focus();
   w.renderNavigation();
   assert.equal(q('[data-erp-folder=farm]').open,true);
   assert.equal(q('[data-erp-folder=farm] summary'),doc.activeElement);
   q('[data-erp-tab=birds]').click();
   assert.deepEqual(Array.from(w.visits()),['birds']);
   assert.equal(q('[data-erp-tab=birds]').getAttribute('aria-current'),'page');
   w.chooseRoute('cash-forecast');
   assert.equal(q('[data-erp-folder=money]').open,true);
   assert.equal(q('.erp-menu-current').textContent,'Weekly Cash Forecast');
   assert.equal(q('#communicationNav').textContent,'Communication');
   const input=q('.erp-menu-search-input'),type=(value)=>{input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}));};
   type('bird');assert.equal(q('.erp-menu-contents').hidden,true);
   assert.deepEqual(all('.erp-menu-search-result').map(b=>b.firstChild.textContent),['Bird stock']);
   assert.equal(q('.erp-menu-search-path').textContent,'Farm & Hatchery');
   type('reports');assert.equal(all('.erp-menu-search-result').length,1);
   type('no-such-page');assert.match(q('[role=status]').textContent,/No pages found/);
   input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   assert.equal(q('.erp-menu-contents').hidden,false);
   type('chicks');input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
   assert.deepEqual(Array.from(w.visits()),['birds','birds']);
   w.farmRole();
   const staffInput=q('.erp-menu-search-input');staffInput.value='month-end';staffInput.dispatchEvent(new w.Event('input',{bubbles:true}));
   assert.equal(all('.erp-menu-search-result').length,0);
   assert.equal(q('[data-erp-folder=money]'),null);
   assert.equal(q('[data-erp-tab=month-end]'),null);
   assert.equal(q('[data-erp-folder=farm]').open,false);
   assert.deepEqual(all('[data-erp-tab]').map(x=>x.dataset.erpTab),['dashboard','birds','communication']);
 }finally{d.window.close();}
})();
(function phone(){
 const d=wrapper(true),w=d.window,doc=w.document,q=x=>doc.querySelector(x);
 try{
   assert.equal(q('.erp-menu-toggle').getAttribute('aria-expanded'),'false');
   q('.erp-menu-toggle').click();
   assert.equal(q('.erp-menu-toggle').getAttribute('aria-expanded'),'true');
   const input=q('.erp-menu-search-input');input.value='bookings';input.dispatchEvent(new w.Event('input',{bubbles:true}));
   q('.erp-menu-search-result').click();
   assert.equal(q('.erp-menu-toggle').getAttribute('aria-expanded'),'false');
   assert.equal(q('.erp-menu-current').textContent,'Sales');
   q('.erp-menu-toggle').click();
   q('[data-erp-folder=sales] summary').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
   assert.equal(q('.erp-menu-toggle').getAttribute('aria-expanded'),'false');
   assert.equal(q('.erp-menu-toggle'),doc.activeElement);
 }finally{d.window.close();}
})();
console.log('PASS folder menu: original route handlers, duplicate removal, role isolation, phone toggle and keyboard focus.');
