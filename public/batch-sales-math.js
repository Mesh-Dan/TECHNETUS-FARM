(function(root){
 'use strict';
 const n=x=>{const v=Number(x);return Number.isFinite(v)&&v>=0?v:0;};
 const cents=x=>Math.round(n(x)*100);
 const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
 const good=d=>typeof d==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const age=(born,date)=>good(born)&&good(date)&&date>=born?(Date.parse(date)-Date.parse(born))/86400000:null;
 const eq=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
 const map=(arr,field)=>new Map(arr.map(r=>[String(r[field]),r]));
 function report(data){
   const stock=map(data.stock,'id'), hatches=map(data.hatches,'id'), eggs=map(data.eggs,'id');
   const outs=map(data.outside,'id');
   function salesRow(r,lot,hat,qty,cost,source){
     const date=r.date;
     const revenue=cents(r.price)*qty;
     const direct=n(r.quantity)>0?Math.round(cents(r.posted?.selling)*qty/n(r.quantity)):0;
     const paid=n(r.quantity)>0?Math.round(cents(r.paid??r.posted?.cash)*qty/n(r.quantity)):0;
     return {reference:r.sale||r.id,date,age:age(lot?.born||hat?.born,date),qty,price:cents(r.price),revenue,cost,direct,paid,source};
   }
   const farmSales=[], outsideSales=[], legacy=[];
   for(const o of data.orders){
     if(o.stage!=='closed')continue;
     const own=n(o.farmQty??o.posted?.own), ext=n(o.outside);
     const lot=stock.get(String(o.stock));
     const h=hatches.get(String(o.hatch||lot?.hatch));
     if(own&&h&&o.farmCost!=null){
       farmSales.push({...salesRow(o,lot,h,own,cents(o.farmCost),lot?.label||('Stock '+o.stock)),hatch:h.id});
     }else if(own)legacy.push({id:o.id,date:o.date,qty:own,kind:'Farm lot not linked'});
     const allocations=data.allocations.filter(a=>eq(a.booking,o.id));
     for(const a of allocations){
       const l=outs.get(String(a.lot));if(l)outsideSales.push({...salesRow(o,l,null,n(a.quantity),cents(a.cost),l.supplier),lot:l.id});
     }
     const missing=Math.max(0,ext-sum(allocations,a=>n(a.quantity)));
     if(missing)legacy.push({id:o.id,date:o.date,qty:missing,kind:'Supplier lot not linked'});
   }
   function summary(b,rows,expenses,base,capacity,remaining,unclear=0,completeInput=true){
     const extra=sum(expenses,e=>cents(e.amount)), sold=sum(rows,r=>r.qty);
     let costAssigned=0;
     const sales=[...rows].sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.reference).localeCompare(String(b.reference))).map(r=>{
       costAssigned+=r.qty;
       const split=capacity?Math.round(extra*Math.min(costAssigned,capacity)/capacity)-Math.round(extra*Math.min(costAssigned-r.qty,capacity)/capacity):0;
       return {...r,extra:split,margin:r.revenue-r.cost-r.direct-split};
     });
     const revenue=sum(sales,l=>l.revenue), carried=sum(sales,l=>l.cost), direct=sum(sales,l=>l.direct), paid=sum(sales,l=>l.paid);
     const final=completeInput&&capacity>0&&sold===capacity&&remaining===0&&unclear===0&&sales.every(r=>r.age!==null);
     const difference=capacity>0?capacity-remaining-sold:0;
     return {key:b.id,label:b.label,supplier:b.supplier,kind:b.kind,born:b.born,egg:b.egg,sales,expenses,
       capacity,remaining,sold,difference,revenue,carried,base,paid,direct,extra,margin:sum(sales,l=>l.margin),final,completeInput,
       finalMargin:final?revenue-base-direct-extra:null};
   }
   const farm=[];
   for(const h of data.hatches){
     const e=eggs.get(String(h.egg)), brood=data.brooding.filter(r=>eq(r.hatch,h.id)), lots=data.stock.filter(r=>eq(r.hatch,h.id));
     const base=cents(h.eggCost)+cents(h.hatchCost)+sum(brood,b=>cents(b.feed)+cents(b.med)+cents(b.other));
     const remaining=Math.max(0,n(h.saleable)-n(h.moved))+sum(brood,r=>n(r.count))+sum(lots,r=>n(r.count));
     const sales=farmSales.filter(r=>eq(r.hatch,h.id));
     const r=summary({...h,label:h.label||'Hatch '+h.id,kind:'hatch',supplier:e?.supplier,egg:e?.id},sales,data.expenses.filter(x=>eq(x.hatch,h.id)),base,n(h.saleable),remaining,e?0:1,good(h.born)&&n(h.saleable)>0);
     farm.push({...r,eggLabel:e?.label||null,eggsSet:n(h.eggsSet),hatched:n(h.hatched),eggCost:cents(h.eggCost),hatchCost:cents(h.hatchCost),broodCost:base-cents(h.eggCost)-cents(h.hatchCost),brood,lots,movements:(data.movements||[]).filter(m=>eq(m.hatch,h.id))});
   }
   const bought=data.outside.map(l=>{
     const sales=outsideSales.filter(r=>eq(r.lot,l.id)), remaining=Math.max(0,n(l.count)-sum(sales,r=>r.qty));
     return {...summary({...l,label:l.batchNumber||('Supplier lot '+l.reference),kind:'outside'},sales,data.expenses.filter(x=>eq(x.lot,l.id)),cents(l.cost),n(l.count),remaining,0,good(l.born)),
       held:n(l.held),breed:l.breed,received:l.received,supplierReference:l.reference};
   });
   const groups=data.eggs.map(e=>{
      const sets=farm.filter(r=>eq(r.egg,e.id)), set=sum(sets,h=>h.eggsSet), final=sets.length>0&&n(e.count)===set&&sets.every(h=>h.final);
      return {id:e.id,label:e.label||'Egg batch '+e.id,supplier:e.supplier,received:n(e.count),set,sets,final,
       revenue:sum(sets,r=>r.revenue),sold:sum(sets,r=>r.sold),remaining:sum(sets,r=>r.remaining),
       finalMargin:final?sum(sets,r=>r.finalMargin):null,margin:sum(sets,r=>r.margin)};
   });
   return {farm,bought,groups,legacy,openOutside:data.orders.filter(o=>o.stage==='open'&&n(o.outside)>0)};
 }
 const api={report,n,age,cents};
 if(typeof module!=='undefined')module.exports=api;else root.TechnestusBatchSalesMath=api;
})(typeof window==='undefined'?null:window);
