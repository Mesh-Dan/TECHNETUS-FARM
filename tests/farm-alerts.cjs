'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../public/farm-alerts.js');
const f={label:'Flock A',house:'House 2',todayAge:205,age:204,latest:'2026-12-18',rate:68,phase:'laying',targets:[{age:150,pct:65},{age:200,pct:75}]};
const s={feed:'Layer mash',kg:20,reorder:5,issuedKg:100,issueDays:8,fullWindow:true};
const today='2026-12-19';
test('compare against the latest log age and label the affected house',()=>{
 assert.deepEqual(A.assessFlock(f,today),{level:'warning',label:'Flock A · House 2',message:'Recorded 68% vs 75% target at 204 days old (2026-12-18). Check the flock count and egg collection record.'});
 assert.equal(A.assessFlock({...f,age:199},today).level,'good');
 assert.equal(A.assessFlock({...f,rate:75},today).level,'good');
 assert.equal(A.assessFlock({...f,rate:0},today).level,'warning');
});
test('no laying warning from missing, stale, implausible or not-applicable records',()=>{
 for(const change of [{todayAge:null},{latest:null},{latest:'2026-12-16'},{latest:'2026-12-20'},{rate:105},{rate:null},{targets:[]}]){
  assert.equal(A.assessFlock({...f,...change},today).level,'review');
 }
 assert.equal(A.assessFlock({...f,phase:'pullets'},today).level,'none');
 assert.equal(A.assessFlock({...f,age:100},today).level,'none');
});
test('feed runout uses the full window; reorder level and zero still work independently',()=>{
 assert.equal(A.assessFeed(s,true).estimate,2.8);
 assert.equal(A.assessFeed(s,true).level,'warning');
 assert.equal(A.assessFeed({...s,kg:7},true).level,'urgent');
 assert.equal(A.assessFeed({...s,kg:5,issueDays:1},true).level,'warning');
 assert.equal(A.assessFeed({...s,kg:0,issueDays:0},false).level,'urgent');
 assert.equal(A.assessFeed({...s,kg:100},true).level,'good');
 for(const row of [{...s,issueDays:2},{...s,fullWindow:false},{...s,issuedKg:0}])assert.equal(A.assessFeed(row,true).estimate,null);
 assert.equal(A.assessFeed(s,false).estimate,null);
});
test('farm-edit target form handles clear, order, duplicates and malformed entries',()=>{
 assert.deepEqual(A.targetRows([]),[]);
 assert.deepEqual(A.targetRows([{age:'200',pct:'75.23'},{age:'',pct:''},{age:'150',pct:'57'}]),[{age:150,pct:57},{age:200,pct:75.23}]);
 for(const rows of [[{age:'200',pct:''}],[{age:'1.5',pct:'99'}],[{age:'10',pct:'101'}],[{age:'10',pct:'100'},{age:'10',pct:'99'}]])
  assert.throws(()=>A.targetRows(rows));
});
test('dashboard keeps allowed sections separate and orders urgent checks first',()=>{
 const r=A.evaluate({today,flocks:[f],feeds:[{...s,kg:0}],forecastAllowed:false});
 assert.deepEqual(r.actions.map(x=>x.status.level),['urgent','warning']);
 assert.equal(A.evaluate({today,feeds:[]}).layers,null);
 assert.doesNotMatch(A.status({level:'review',label:'<img src=x>',message:'<script>'}),/<img|<script/);
});
