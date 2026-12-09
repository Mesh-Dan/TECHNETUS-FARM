const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const prefix=path.join(__dirname,'../dist/');
const sampleHost='https://technetus-farm.vercel.app/';
const fixture=fs.readFileSync(path.join(__dirname,'pricing-budget-erp.cjs'),'utf8').split('const fixture=`')[1].split('`;')[0].replace("role:'employee'","role:'super_admin'")+`
let saved=null;
const actual=window.supabase.createClient;
window.supabase.createClient=(...args)=>{
  const c=actual(...args), rpc=c.rpc,from=c.from;
  c.rpc=async (name,p)=>{
   if(name==='apply_record_change'){saved={payload:{...p.p_payload,batch:'TCEG-001'},version:1};return {data:{status:'ok',version:1}};}
   if(name==='technestus_batch_number_settings')return {data:[{section:'eggs',prefix:'TCEG',next_no:2}]};
   if(name==='technestus_batch_number_config')return {data:{section:p.p_section,prefix:p.p_prefix,next_no:p.p_next}};
   if(name==='technestus_numbered_outside_lots')return {data:[{id:'7',batch:'TCOS-002',supplier:'Sample vendor'}]};
   return rpc(name,p);
  };
  c.from=name=>{
    const q=from(name);
    if(name==='app_records'){
     q.single=async()=>({data:saved});
     q.range=async()=>({data:saved?[{module:'eggs',record_id:String(saved.payload.id),payload:saved.payload,version:1}]:[]});
    }
    return q;
  };
  return c;
};
`;
class Local extends ResourceLoader{
 fetch(url){
 const u=new URL(url);if(u.hostname==='cdn.jsdelivr.net')return Promise.resolve(Buffer.from(fixture));
 if(!['technetus-farm.vercel.app','sample.invalid'].includes(u.hostname))return null;
 const file=path.join(prefix,u.pathname);return fs.existsSync(file)&&fs.statSync(file).isFile()?Promise.resolve(fs.readFileSync(file)):null;
 }
}
const wait=async f=>{for(let i=0;i<75;i++){const r=f();if(r)return r;await new Promise(r=>setTimeout(r,20));}throw Error('Timeout');};
const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
function open(pathname,host){
 return new JSDOM(fs.readFileSync(prefix+pathname,'utf8'),{url:host+pathname,resources:new Local(),runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,
 beforeParse(w){w.structuredClone=structuredClone;w.alert=s=>{throw Error(s);};}});
}
(async()=>{
 const demo=open('batch-numbering-preview.html','https://sample.invalid/');
 const dom=open('index.html',sampleHost);
 try{
  const sample=await wait(()=>demo.window.document.querySelector('code'));
  assert.equal(sample.textContent,'TCEG-001');
  const first=demo.window.document.querySelector('input');
  first.value='eggs'; first.dispatchEvent(new demo.window.Event('input',{bubbles:true}));assert.equal(sample.textContent,'EGGS-001');
  const w=dom.window,d=w.document;
  await wait(()=>d.readyState==='complete');
  const login=d.querySelector('#loginForm');
  login.elements.email.focus();login.elements.email.value='amina@example.test';login.elements.password.focus();login.elements.password.value='demo-only';
  login.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  (await wait(()=>d.querySelector('[data-erp-tab="eggs"]'))).click();
  (await wait(()=>d.querySelector('[data-hatch-action="new"]'))).click();
  const number=d.querySelector('#auto-batch-number');
  assert.equal(number.readOnly,true);assert.equal(number.value,'');
  const f=number.form;f.elements.quantity.value='30';f.elements.unitCost.value='28';f.elements.source.value='Sample';f.elements.breed.value='Sample';
  f.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
  await wait(()=>d.querySelector('#main')?.textContent.includes('TCEG-001'));
  (await wait(()=>d.querySelector('[data-erp-tab="settings"]'))).click();
  const pre=await wait(()=>d.querySelector('#batch-numbering input[data-prefix]'));pre.value='NEW';
  const next=d.querySelector('#batch-numbering input[data-next]');next.value='12';
  d.querySelector('#batch-numbering button[data-save]').click();
  await wait(()=>d.querySelector('#batch-numbering-status')?.textContent.includes('NEW-012'));
  (await wait(()=>d.querySelector('[data-erp-tab="mortality"]'))).click();
  (await wait(()=>d.querySelector('#main .toolbar button:not(.secondary)'))).click();
  const op=await wait(()=>d.querySelector('#mortality-batch-number option[value="outside:7"]'));
  assert.match(op.textContent,/TCOS-002/);
  assert.deepEqual(errors,[]);
  console.log('PASS: isolated preview, ERP save and refreshed assigned number, Super Admin control, and outsourced mortality choice.');
 }finally{dom.window.close();demo.window.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
