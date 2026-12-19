'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require(process.env.JSDOM_MODULE||'jsdom');
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const script=name=>fs.readFileSync(path.join(__dirname,'../public',name),'utf8');
test('dashboard and alerts route: show warnings, edit a shared age target, hide after permission loss',async()=>{
 const dom=new JSDOM('<!doctype html><nav id=nav></nav><main id=main></main>',{runScripts:'outside-only',url:'https://pilot.example.invalid/'});
 const w=dom.window;
 w.sessionUser={id:'owner'};w.userProfile={active:true};w.page='dashboard';
 w.canView=()=>true;w.canWrite=()=>true;
 w.nav=()=>{w.document.getElementById('nav').innerHTML='';};
 w.go=p=>{w.page=p;w.render();};w.render=()=>{w.nav();w.document.getElementById('main').innerHTML='<div class=head>Dashboard</div>';};
 const calls=[]; const testData={today:'2026-12-19',flocks:[{id:1,label:'Flock 1',house:'House A',age:201,todayAge:202,rate:70,phase:'laying',latest:'2026-12-18',targets:[{age:200,pct:80}],revision:1}],feeds:[{feed:'Layer mash',kg:20,reorder:5,issueDays:3,issuedKg:100,fullWindow:true}],forecastAllowed:true,canEditTargets:true};
 w.supabaseClient={rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='technestus_set_layer_alert_targets'){testData.flocks[0].targets=args.p_targets;testData.flocks[0].revision++;return {data:testData.flocks[0].revision,error:null};}
  return {data:JSON.parse(JSON.stringify(testData)),error:null};
 }};
 try{
  w.eval(script('farm-alerts.js'));w.eval(script('farm-alerts-erp.js'));w.render();
  await tick();
  assert.match(w.document.querySelector('#tfa-dashboard').textContent,/House A/);
  assert.match(w.document.querySelector('#tfa-dashboard').textContent,/2.8 days/);
  w.document.querySelector('#tfa-dashboard button').click();
  assert.match(w.document.querySelector('main h2').textContent,/Farm Alerts/);
  const form=w.document.querySelector('[data-tfa-form]');form.querySelector('[name=pct]').value='65';
  form.dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));await tick();
  const write=calls.find(x=>x.name==='technestus_set_layer_alert_targets');
  assert.equal(write.args.p_revision,1);assert.equal(write.args.p_targets[0].pct,65);
  assert.match(w.document.querySelector('main').textContent,/70% vs 65%/);
  w.canView=()=>false;w.render();await tick();
  assert.equal(w.page,'dashboard');assert.equal(w.document.querySelector('#tfa-dashboard'),null);
  assert.equal(w.document.querySelector('[data-route=farm-alerts]'),null);
 }finally{w.close();}
});
