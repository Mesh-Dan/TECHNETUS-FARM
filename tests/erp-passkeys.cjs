const assert=require('node:assert/strict'), fs=require('node:fs');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const root=__dirname+'/../dist/', live='https://technetus-farm.vercel.app/';
const mocked=`
  const fixtureUser={id:'1145ca37-4481-49da-94bc-6776eab059d8'};
  window.calls={password:0,passkey:0,signout:0,profile:0,add:0};
  window.profileActive=true;
  let keys=[], authMode='ready';
  window.setFixtureMode=m=>{authMode=m;};
  window.supabase={createClient:(_u,_k,options)=>{
    window.authOptions=options.auth;
    return ({
      auth:{
        async signInWithPassword(){calls.password++;return {data:{user:fixtureUser}};},
        async signInWithPasskey({options}){
          calls.passkey++;if(!(options.signal instanceof AbortSignal))throw Error('Missing abort signal');
          if(authMode==='cancel')return {error:{name:'NotAllowedError'}};
          if(authMode==='off')return {error:{code:'passkey_disabled'}};
          return {data:{user:fixtureUser,session:{access_token:'not-a-real-token'}}};
        },
        async registerPasskey(){
          calls.add++;
          const key={id:'test-key',friendly_name:'<img src=x onerror=alert(1)>'};keys.push(key);
          return {data:key};
        },
        passkey:{async list(){return {data:[...keys]};},async delete({passkeyId}){keys=keys.filter(x=>x.id!==passkeyId);return {error:null};}},
        async signOut({scope}){calls.signout++;return {error:null};}
      },
      from(){const q={select(){return q},eq(){return q},order(){return q},range(){return {data:[]}},single(){calls.profile++;return {data:{id:fixtureUser.id,active:window.profileActive,role:'super_admin',permissions:{}}};}};return q;},
      rpc(){return Promise.resolve({data:[]});}
    });
  }};
`;
class LocalAssets extends ResourceLoader{
  fetch(url){
    const u=new URL(url);
    if(u.hostname==='cdn.jsdelivr.net')return Promise.resolve(Buffer.from(mocked));
    const p=root+u.pathname.slice(1);
    return fs.existsSync(p)&&fs.statSync(p).isFile()?Promise.resolve(fs.readFileSync(p)):null;
  }
}
const wait=async test=>{for(let i=0;i<60;i++){if(test())return;await new Promise(r=>setTimeout(r,15));}throw Error('Timed out waiting for ERP');};
function boot(url,device){
  const vc=new VirtualConsole(), errors=[];vc.on('jsdomError',e=>errors.push(e));
  const html=fs.readFileSync(root+'index.html','utf8');
  const dom=new JSDOM(html,{url,resources:new LocalAssets(),runScripts:'dangerously',virtualConsole:vc,beforeParse(w){
    w.structuredClone=structuredClone;
    if(device){
      Object.defineProperty(w,'isSecureContext',{value:true});
      w.PublicKeyCredential=function(){};
      Object.defineProperty(w.navigator,'credentials',{value:{get(){},create(){}}});
    }
    w.confirm=()=>true;
  }});
  return {dom,w:dom.window,d:dom.window.document,errors};
}
(async()=>{
 const {dom,w,d,errors}=boot(live,true); const i=id=>d.getElementById(id);
 try{
  await wait(()=>w.authOptions&&d.readyState==='complete');
  assert.equal(w.authOptions.persistSession,false);
  assert.equal(w.authOptions.detectSessionInUrl,false);
  assert.equal(w.authOptions.experimental.passkey,true);
  const form=i('loginForm'),passkey=i('erpPasskeyLogin');
  assert.equal(passkey.hidden,false); assert.equal(i('erpPasskeySettings').hidden,true);
  assert.equal(form.elements.email.value,'');assert.equal(w.calls.passkey,0);assert.equal(w.calls.profile,0);
  w.setFixtureMode('cancel');passkey.click();await wait(()=>/device did not finish/.test(i('authError').textContent));
  assert.equal(form.querySelector('button[type=submit]').disabled,false);
  w.setFixtureMode('off');passkey.click();await wait(()=>/not enabled yet/.test(i('authError').textContent));
  assert.equal(form.querySelector('button[type=submit]').disabled,false);
  w.setFixtureMode('ready');w.profileActive=false;passkey.click();
  await wait(()=>/account is disabled/.test(i('authError').textContent));assert.equal(w.calls.signout,1);
  w.profileActive=true;passkey.click();await wait(()=>i('authGate').style.display==='none');
  i('erpPasskeySettings').click();assert.equal(i('erpPasskeyAdd').hidden,true);
  await w.logout();assert.equal(i('erpPasskeySettings').hidden,true);
  form.elements.email.focus();form.elements.email.value='staff@example.test';
  form.elements.password.focus();form.elements.password.value='fixture';
  form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  await wait(()=>i('authGate').style.display==='none');
  assert.equal(form.elements.email.value,'');assert.equal(w.calls.password,1);
  i('erpPasskeySettings').click();assert.equal(i('erpPasskeyAdd').hidden,false);
  i('erpPasskeyAdd').click();await wait(()=>i('erpPasskeyList').querySelector('li button'));
  assert.match(i('erpPasskeyStatus').textContent,/Passkey added/);assert.equal(i('erpPasskeyList').querySelector('img'),null);
  assert.equal(w.calls.add,1);
  i('erpPasskeyList').querySelector('li button').click();await wait(()=>/No passkeys set up/.test(i('erpPasskeyList').textContent));
  assert.match(i('erpPasskeyStatus').textContent,/Passkey removed/);
  await w.logout();assert.equal(form.elements.email.value,'');
  assert.equal(errors.length,0,errors.map(e=>String(e)).join('\n'));
 }finally{dom.window.close();}
 for(const [url,supported] of [[live,false],['https://unapproved-preview.vercel.app/',true]]){
  const x=boot(url,supported);try{await wait(()=>x.w.authOptions&&x.d.readyState==='complete');
   assert.equal(x.w.authOptions.experimental,undefined);assert.equal(x.d.getElementById('erpPasskeyLogin').hidden,true);
  }finally{x.dom.window.close();}
 }
 console.log('PASS: manual login, fallback, disabled accounts, explicit enrollment, removal, origin and browser gating.');
})().catch(e=>{console.error(e);process.exitCode=1;});
