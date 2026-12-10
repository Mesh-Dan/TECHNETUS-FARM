const assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const root=__dirname+'/../dist/', fakeUrl='https://technetus-farm.vercel.app/';
const projectRef=fs.readFileSync(root+'cloud-config.js','utf8').match(/https:\/\/([a-z0-9]+)\.supabase\.co/)[1];
const legacyAuthKey='sb-'+projectRef+'-auth-token';
const fixture=`
  const mockUser={id:'dae76267-1b7e-47d7-98f9-2ebc57f9abe1',user_metadata:{name:'Not the authorized name'}};
  let checkedProfile=false, postedSale=null; window.directWrites=[];
  window.signInAttempts=0; window.startupAuthLookups=0; window.signOutScope=null;
  window.supabase={createClient:(_url,_key,options)=>{window.authOptions=options.auth;return ({
    auth:{
      async getUser(){window.startupAuthLookups++;return {data:{user:mockUser}}},
      async signInWithPassword({email,password}){window.signInAttempts++;if(email!=='amina@example.test'||password!=='demo-only')throw Error('Wrong fixture login');return {data:{user:mockUser}};},
      async signOut({scope}){window.signOutScope=scope;return {error:null};}
    },
    from(table){const q={select(cols){if(table==='profiles')checkedProfile=cols.includes('full_name');return q},eq(){return q},in(){return q},order(){return q},
      async range(){return {data:[
      {module:'birds',record_id:'41',version:1,payload:{batch:'TCBS-001',breed:'Sasso',quantity:30,unitCost:40,hatchDate:'2026-12-01'}},
      {module:'sales',record_id:'42',version:1,payload:{customer:'Earlier account',date:'2026-12-01',item:'Older sale',quantity:10,total:1000}},
      ...(postedSale?[{module:'sales',record_id:postedSale.id,version:1,payload:postedSale}]:[])]}},async single(){return {data:{id:mockUser.id,full_name:checkedProfile?'Amina Wekesa':undefined,active:true,role:'employee',permissions:{accounting:{read:true,write:true},farm:{read:true,write:true},sales:{read:true,write:true}}}}}};return q;},
    async rpc(method,args){
      if(method==='technestus_direct_sale_lots')return {data:[{id:'150',batch:'TCOS-150',breed:'Sasso',available:20}]};
      if(method==='technestus_record_direct_sale'){
         window.directWrites.push(args);
         postedSale={id:args.p_id,reservation_id:args.p_id,saleRef:'SALE-'+args.p_id,saleChannel:'direct',customer:args.p_customer,date:args.p_date,item:'Direct sale',
           quantity:args.p_stock_qty+args.p_lots[0].quantity,total:(args.p_stock_qty+args.p_lots[0].quantity)*args.p_price,
           saleSources:[{kind:'farm',id:args.p_stock,batch:'TCBS-001',breed:'Sasso',quantity:args.p_stock_qty,ageDays:10},
                        {kind:'supplier',id:args.p_lots[0].lot,batch:'TCOS-150',breed:'Sasso',quantity:args.p_lots[0].quantity,ageDays:8}]};
         return {data:{status:'ok',saleId:postedSale.id}};
      }if(method==='technestus_hatch_order_snapshot')return {data:{today:'2026-12-08',stock:[],brooding:[],hatches:[],bookings:[]}};if(method==='technestus_cash_plan_read')return {data:{version:0,body:null}};if(method==='team_chat_history')return {data:[{id:'c4c92ecc-02b8-4992-9c09-b77fc6d036b4',sender_id:mockUser.id,sender_name:'Amina Wekesa',message:'Test entry',created_at:new Date().toISOString()}]};return {data:[]};},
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
    w.go('sales');
    const newSale=[...d.querySelectorAll('#main button')].find(x=>x.textContent.includes('Record direct sale'));
    assert.ok(newSale);newSale.click();
    const form=await wait(()=>d.querySelector('#tsl-direct'));
    assert.match(form.textContent,/Shared reservations instead/);
    form.elements.customer.value='New buyer';form.elements.stock.value='41';form.elements.stockQty.value='10';form.elements.price.value='100';
    const add=await wait(()=>{const a=d.querySelector('#tsl-add');return a&&!a.disabled&&a;});add.click();
    const lot=form.querySelector('[data-lot-line]');lot.querySelector('select').value='150';lot.querySelector('input').value='5';
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
    const result=await wait(()=>d.querySelector('#tsl-close'));
    assert.equal(w.directWrites.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify(w.directWrites[0].p_lots)),[{lot:'150',quantity:5}]);
    assert.equal(w.directWrites[0].p_stock,'41');assert.equal(w.directWrites[0].p_stock_qty,10);
    assert.match(d.querySelector('#modal').textContent,/Direct sale/);
    assert.match(d.querySelector('#modal').textContent,/TCBS-001/);
    assert.match(d.querySelector('#modal').textContent,/TCOS-150/);
    result.click();
    const earlier=[...d.querySelectorAll('#main tbody tr')].find(x=>x.textContent.includes('Earlier account'));
    assert.match(earlier.textContent,/Source not linked/);earlier.querySelector('button').click();
    assert.match(d.querySelector('#modal').textContent,/Do not enter the sale again/);w.closeModal();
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
    console.log('Unified sale UI: built app login, mixed-source entry, one submission, sale trace modal, existing unlinked sale review and logout passed.');
  }finally{dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
