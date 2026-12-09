const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const prefix=path.join(__dirname,'../dist/');
const demoId='00000000-0000-4000-8000-000000000123';
const baseFixture=fs.readFileSync(path.join(__dirname,'pricing-budget-erp.cjs'),'utf8').split('const fixture=`')[1].split('`;')[0];
const assetMock=`
 let curr={today:'2026-12-09',targets:[],plans:[],events:[]};
 const actual=window.supabase.createClient;
 window.supabase.createClient=(...args)=>{
  const c=actual(...args), rpc=c.rpc;
  c.rpc=async (name,p)=>{
   if(name==='technestus_asset_targets_read')return {data:curr};
   if(name==='technestus_asset_target_write'){
    const {p_action:act,p_body:body}=p;
    if(act==='create')curr.targets=[{id:'${demoId}',...body,paid:0}];
    if(act==='payment'){
     curr.targets[0].paid=Number(body.amount);curr.events=[{id:'posting',target:'${demoId}',day:body.date,kind:'payment',reference:body.reference,amount:body.amount}];
    }
    return {data:'${demoId}'};
   }
   return rpc(name,p);
  };return c;
 };
`;
class Loader extends ResourceLoader{
 fetch(url){const u=new URL(url);if(u.hostname==='cdn.jsdelivr.net')return Promise.resolve(Buffer.from(baseFixture+assetMock));
  if(u.hostname!=='technetus-farm.vercel.app'&&u.hostname!=='demo.invalid')return null;
  const file=path.join(prefix,u.pathname);return fs.existsSync(file)&&fs.statSync(file).isFile()?Promise.resolve(fs.readFileSync(file)):null;
 }
}
const errors=[], vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
function open(page,host){return new JSDOM(fs.readFileSync(prefix+page,'utf8'),{url:'https://'+host+'/'+page,runScripts:'dangerously',resources:new Loader(),virtualConsole:vc,
 pretendToBeVisual:true,beforeParse(w){w.structuredClone=structuredClone;w.confirm=()=>true;}});}
const wait=async fn=>{for(let i=0;i<75;i++){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,20));}throw Error('Timeout');};
(async()=>{
 const preview=open('asset-targets-preview.html','demo.invalid');
 const dom=open('index.html','technetus-farm.vercel.app');
 try{
  await wait(()=>preview.window.document.querySelector('.at-metrics'));
  const sample=preview.window.document.querySelector('.at-metrics').textContent;
  assert.match(sample,/Remaining to payKSh 90,000.00/);
  assert.match(sample,/Gap after projectionsKSh 70,000.00/);
  const d=dom.window.document,w=dom.window;
  await wait(()=>d.readyState==='complete');
  assert.equal(d.querySelector('#nav [data-erp-tab="asset-targets"]'),null);
  const login=d.querySelector('#loginForm');login.elements.email.focus();login.elements.email.value='amina@example.test';
  login.elements.password.focus();login.elements.password.value='demo-only';
  login.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
  (await wait(()=>d.querySelector('#nav [data-erp-tab="asset-targets"]'))).click();
  (await wait(()=>d.querySelector('button[data-at="create"]'))).click();
  const fill=f=>Object.entries(f).forEach(([k,v])=>d.querySelector('#at-form').elements[k].value=v);
  const submit=()=>d.querySelector('#at-form').dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
  fill({name:'Incubator test',supplier:'Fixture seller',cost:'100000'});submit();
  (await wait(()=>d.querySelector('button[data-at="payment"]'))).click();
  fill({amount:'10000',method:'mpesa',reference:'MOCK-DEP'});submit();
  await wait(()=>d.querySelector('.at-metrics')?.textContent.includes('90,000.00'));
  assert.match(d.querySelector('main').textContent,/MOCK-DEP/);
  assert.deepEqual(errors,[]);
  console.log('PASS: read-only preview and real ERP sign-in, Finance menu, target form and payment workflow with mock RPC.');
 }finally{preview.window.close();dom.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
