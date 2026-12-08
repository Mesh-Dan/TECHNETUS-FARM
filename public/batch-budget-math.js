(function(root){
 'use strict';
 const validNumber=x=>typeof x==='number'||(typeof x==='string'&&x.trim()!=='');
 const positive=(x,max=999999999999)=>{const n=validNumber(x)?Number(x):NaN;return Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;};
 const money=x=>{const n=validNumber(x)?Number(x):NaN;return Number.isFinite(n)&&n>=0&&n<=9999999999.99?Math.round(n*100):null;};
 function input(value){
   const t=String(value??'').trim();
   if(!t)return null;
   if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(t))return NaN;
   const [whole,fraction='']=t.split('.');
   return Number(whole)*100+Number(fraction.padEnd(2,'0'));
 }
 const add=values=>values.reduce((s,n)=>s+(n??0),0);
 const labels={eggs:'Eggs',hatch:'Hatching',brooding:'Brooding',other:'Separate linked expenses',landed:'Supplier landed cost'};
 const keys=kind=>kind==='outside'?['landed','other']:['eggs','hatch','brooding','other'];
 const pick=(data,k)=>Array.isArray(data?.[k])?data[k]:[];
 const equal=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
 const record=(value,coverage='recorded')=>({value,coverage:value===null?'missing':coverage});
 function compare(snapshot,kind,id,body={}){
   const outside=kind==='outside';
   const lot=pick(snapshot,outside?'outside':'hatches').find(r=>equal(r.id,id));
   if(!lot)return null;
   const units=outside?positive(lot.count):positive(lot.saleable);
   const actual={};
   if(outside){actual.landed=record(money(lot.cost));}
   else{
     actual.eggs=record(money(lot.eggCost));
     actual.hatch=record(money(lot.hatchCost));
     const brooding=pick(snapshot,'brooding').filter(b=>equal(b.hatch,id));
     const types=['feed','med','other'], totals=brooding.flatMap(b=>types.map(k=>money(b[k])));
     const known=totals.filter(x=>x!==null);
     const transferred=units>0&&(positive(lot.moved)??0)>=units;
     const haveAll=brooding.every(b=>positive(b.count)===0&&types.every(k=>money(b[k])!==null));
     if((known.length&&add(known)>0)||(transferred&&haveAll)){
       actual.brooding=record(add(known),transferred&&haveAll?'recorded':'partial');
     }else actual.brooding=record(null);
   }
   const expenses=pick(snapshot,'expenses').filter(e=>equal(e[outside?'lot':'hatch'],id));
   const extra=expenses.map(e=>money(e.amount)).filter(n=>n!==null);
   actual.other=record(extra.length?add(extra):null,extra.length===expenses.length?'recorded':'partial');
   const lines=keys(kind).map(k=>{
     const planned=positive(body[k]); const a=actual[k];
     return {key:k,label:labels[k],planned,actual:a.value,coverage:a.coverage,
       variance:planned!==null&&a.value!==null?a.value-planned:null};
   });
   const matched=lines.filter(x=>x.variance!==null);
   const plannedUnits=positive(body.units);
   return {id:String(id),kind,label:outside?'Supplier lot '+(lot.reference||id):lot.label||'Hatch '+id,
     description:outside?lot.supplier:lot.breed,lines,plannedUnits,actualUnits:units,
     unitsLabel:outside?'Chicks received':'Saleable chicks',complete:matched.length===lines.length&&matched.every(r=>r.coverage==='recorded'),
     plannedTotal:lines.some(r=>r.planned!==null)?add(lines.map(r=>r.planned)):null,
     actualTotal:lines.some(r=>r.actual!==null)?add(lines.map(r=>r.actual)):null,
     matchedPlanned:matched.length?add(matched.map(r=>r.planned)):null,
     matchedActual:matched.length?add(matched.map(r=>r.actual)):null,
     variance:matched.length?add(matched.map(r=>r.variance)):null};
 }
 const api={compare,keys,labels,input,positive};
 if(typeof module!=='undefined')module.exports=api; else root.TechnestusBatchBudgetMath=api;
})(typeof window==='undefined'?null:window);
