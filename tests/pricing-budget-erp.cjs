const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const root=__dirname+'/../dist/', fakeUrl='https://technetus-farm.vercel.app/';
const projectRef=fs.readFileSync(root+'cloud-config.js','utf8').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)[1];
const legacyAuthKey='sb-'+projectRef+'-auth-token';
const fixture=`
  const mockUser={id:'dae76267-1b7e-47d7-98f9-2ebc57f9abe1',user_metadata:{name:'Not the authorized name'}};
  let checkedProfile=false;
  window.signInAttempts=0; window.startupAuthLookups=0; window.signOutScope=null;
  window.supabase={createClient:(_url,_key,options)=>{window.authOptions=options.auth;return ({
    auth:{
      async getUser(){window.startupAuthLookups++;return {data:{user:mockUser}}},
      async signInWithPassword({email,password}){window.signInAttempts++;if(email!=='amina@example.test'||password!=='demo-only')throw Error('Wrong fixture login');return {data:{user:mockUser}};},
      async signOut({scope}){window.signOutScope=scope;return {error:null};}
    },
    from(table){const q={select(cols){if(table==='profiles')checkedProfile=cols.includes('full_name');return q},eq(){return q},in(){return q},order(){return q},
      async range(){return {data:[]}},async single(){return {data:{id:mockUser.id,full_name:checkedProfile?'Amina Wekesa':undefined,active:true,role:'employee',permissions:{accounting:{read:true,write:true},farm:{read:true},sales:{read:true,write:true}}}}}};return q;},
    async rpc(method){if(method==='technestus_feeding_read')return {data:{stock:[{feed:'Test chick mash',kg:4,reorder:5,cost:null}],costs:false,canReceive:false,batches:[],moves:[],totals:[]}};if(method==='technestus_batch_trace_read')return {data:{hatches:[{id:'1',label:'Fixture hatch',saleable:80,eggCost:2800,hatchCost:400,moved:0}],outside:[],brooding:[],expenses:[]}};if(method==='technestus_batch_budgets_read')return {data:[]};if(method==='technestus_breed_prices_read')return {data:[{id:'1',breed:'Improved Kienyeji',min:1,max:3,price:100,revision:1}]};if(method==='technestus_hatch_order_snapshot')return {data:{today:'2026-12-08',stock:[],brooding:[],hatches:[],bookings:[]}};if(method==='technestus_cash_plan_read')return {data:{version:0,body:null}};if(method==='team_chat_history')return {data:[{id:'c4c92ecc-02b8-4992-9c09-b77fc6d036b4',sender_id:mockUser.id,sender_name:'Amina Wekesa',message:'Test entry',created_at:new Date().toISOString()}]};return {data:[]};},
    channel(){const q={on(){return q},subscribe(){return q}};return q;},removeChannel(){}
  });}};
`;
class LocalAssets extends ResourceLoader {
  fetch(url) {
    const u=new URL(url);
    if (u.hostname==='cdn.jsdelivr.net') return Promise.resolve(Buffer.from(fixture));
    if (u.hostname!=='technetus-farm.vercel.app') return null;
    const path=root+u.pathname.slice(1);
    return fs.existsSync(path)&&fs.statSync(path).isFile()?Promise.resolve(fs.readFileSync(path)):null;
  }
}
const wait=async fn=>{for(let i=0;i<45;i++){const r=fn();if(r)return r;await new Promise(r=>setTimeout(r,20));}throw Error('Timeout');};
(async()=>{
  const vc=new VirtualConsole();const errors=[];vc.on('jsdomError',e=>errors.push(e));
  const dom=new JSDOM(fs.readFileSync(root+'index.html','utf8'),{url:fakeUrl,resources:new LocalAssets(),runScripts:'dangerously',
    pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
      w.structuredClone=structuredClone;
      w.localStorage.setItem(legacyAuthKey,'stale fixture');
      w.localStorage.setItem(legacyAuthKey+'-code-verifier','stale fixture');
      w.localStorage.setItem('technestus_erp_v2','preserve');
      w.localStorage.setItem('sb-different-project-auth-token','preserve');
    }});
  const w=dom.window,d=w.document;
  try{
    await wait(()=>typeof w.init==='function'&&d.readyState==='complete');
    const login=d.querySelector('#loginForm');
    assert.equal(login.elements.email.value,'');
    assert.equal(login.elements.password.value,'');
    assert.equal(login.elements.email.readOnly,true);
    assert.equal(login.getAttribute('autocomplete'),'off');
    assert.equal(w.authOptions.persistSession,false);
    assert.equal(w.authOptions.detectSessionInUrl,false);
    assert.equal(w.authOptions.autoRefreshToken,true);
    assert.equal(w.startupAuthLookups,0);
    assert.equal(d.querySelector('#communicationNav'),null);
    assert.equal(d.querySelector('.erp-menu-search-input'),null);
    assert.equal(w.localStorage.getItem(legacyAuthKey),null);
    assert.equal(w.localStorage.getItem(legacyAuthKey+'-code-verifier'),null);
    assert.equal(w.localStorage.getItem('technestus_erp_v2'),'preserve');
    assert.equal(w.localStorage.getItem('sb-different-project-auth-token'),'preserve');
    login.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    assert.equal(w.signInAttempts,0);
    login.elements.email.focus();
    assert.equal(login.elements.email.readOnly,false);
    login.elements.email.value='amina@example.test';
    login.elements.password.focus();login.elements.password.value='demo-only';
    login.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    await wait(()=>d.querySelector('#communicationNav'));
    Array.from(d.querySelectorAll('#nav button')).find(b=>/Sales$/.test(b.textContent)).click();
    (await wait(()=>d.querySelector('#breed-prices-button'))).click();
    await wait(()=>d.querySelector('#breed-pricing-list')?.textContent.includes('Improved Kienyeji'));
    assert.ok(d.querySelector('#breed-price-form'));
    w.closeModal();
    const budget=Array.from(d.querySelectorAll('#nav button')).find(b=>/Batch Budget/i.test(b.textContent));
    assert.ok(budget);budget.click();
    await wait(()=>d.querySelector('#main')?.textContent.includes('Fixture hatch'));
    const findPage=(term)=>{
      const input=d.querySelector('.erp-menu-search-input');
      assert.ok(input);
      input.value=term;
      input.dispatchEvent(new w.Event('input',{bubbles:true}));
      return [...d.querySelectorAll('.erp-menu-search-result')];
    };
    assert.deepEqual(findPage('audit trail'),[]);
    const feeding=findPage('Feeding');
    assert.equal(feeding.length,1);
    feeding[0].click();
    assert.match((await wait(()=>d.querySelector('.feed-alert'))).textContent,/Test chick mash/);
    assert.equal(d.querySelector('[data-feed-action=receive]'),null);
    const forecast=findPage('cashflow');
    assert.equal(forecast.length,1);
    assert.equal(forecast[0].firstChild.textContent,'Weekly Cash Forecast');
    forecast[0].click();
    await wait(()=>d.querySelector('#wf-opening'));
    assert.match(d.querySelector('#main').textContent,/No entries yet/);
    const planner=Array.from(d.querySelectorAll('#nav button')).find(b=>b.textContent==='Hatch-to-Orders Planner');
    assert.ok(planner);
    planner.click();
    await wait(()=>d.querySelector('#hp-options'));
    assert.match(d.querySelector('#main').textContent,/No dated pickups/);
    d.querySelector('#communicationNav').click();
    const message=await wait(()=>d.querySelector('.tc-sender'));
    assert.match(message.textContent,/Amina Wekesa/);
    assert.doesNotMatch(message.textContent,/Not the authorized name/);
    assert.equal(d.querySelector('#tcComposer textarea').disabled,false);
    assert.equal(d.querySelector('.tc-check').textContent,'✓');
    assert.equal(w.signInAttempts,1);
    assert.equal(login.elements.email.value,'');
    assert.equal(login.elements.password.value,'');
    w.dispatchEvent(new w.PageTransitionEvent('pagehide',{persisted:true}));
    assert.equal(d.querySelector('#authGate').style.display,'flex');
    await w.logout();
    assert.equal(login.elements.email.value,'');
    assert.equal(w.signOutScope,'local');
    assert.equal(d.querySelector('#teamMessageHistory'),null);
    assert.equal(errors.length,0,errors.map(e=>String(e)).join('\n'));
    console.log('PASS staff entry: pricing, batch budget navigation, prior sign-in, cash forecast, hatch planner and team messaging');
  }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
