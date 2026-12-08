(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('bb-demo').textContent='The fictional batch report is available only in preview.';return;
 }
 const snapshot={
   hatches:[{id:'47',label:'DEC-KEN-01 (sample)',breed:'Improved Kienyeji',saleable:82,moved:82,eggCost:2900,hatchCost:550},
     {id:'48',label:'DEC-KEN-02 (sample, before hatch)',breed:'Improved Kienyeji',saleable:null,moved:0,eggCost:null,hatchCost:null}],
   brooding:[{id:'99',hatch:'47',count:0,feed:580,med:70,other:0}],
   outside:[{id:'20',reference:'SUP-204 (sample)',supplier:'Sample Farm',count:25,cost:2000}],
   expenses:[{id:'63',hatch:'47',amount:120},{id:'64',lot:'20',amount:100}]
 };
 let budgets=[{kind:'hatch',id:'47',version:1,firstSavedAt:'2026-12-02T08:40:00Z',updatedAt:'2026-12-02T08:40:00Z',
    body:{eggs:280000,hatch:40000,brooding:50000,other:15000,units:85,note:'Fictional initial plan.'}},
   {kind:'outside',id:'20',version:1,firstSavedAt:'2026-12-02T08:40:00Z',updatedAt:'2026-12-02T08:40:00Z',
    body:{landed:185000,other:12000,units:25}}];
 window.TechnestusBatchBudgetUI.make({
   view:()=>true,edit:()=>true,async read(){return {snapshot,budgets};},
   async save(t,version,body){
     const saved=budgets.find(b=>b.kind===t.kind&&b.id===t.id);
     if((saved?.version||0)!==version)return {status:'conflict'};
     const now=new Date().toISOString(), res={status:'ok',kind:t.kind,id:t.id,version:version+1,body,firstSavedAt:saved?.firstSavedAt||now,updatedAt:now};
     budgets=[...budgets.filter(b=>b.kind!==t.kind||b.id!==t.id),res];return res;
   }
 }).mount(document.getElementById('bb-main'));
})();
