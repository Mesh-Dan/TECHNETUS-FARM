(()=>{
 'use strict';
 const P=window.TechnestusBreedPricing;
 const rows=[[1,3,100],[21,21,200],[30,30,250]].map(([min,max,price])=>({breed:'Sample Kienyeji',min,max,price}));
 const form=document.getElementById('trial'),f=form.elements;
 const result=document.getElementById('estimate'),suggestion=document.getElementById('suggestion'),button=document.getElementById('apply');
 const saved=()=>P.suggest(rows,'Sample Kienyeji',+f.age.value,f.age.value==='1'?3:+f.age.value);
 function draw(){
   const list=saved();button.disabled=list===null;
   suggestion.textContent=list===null?'No matching saved price. Enter this quotation manually.':'Saved list price: '+P.money(list)+' per chick.';
   const r=P.estimate({quantity:f.quantity.value,outside:f.outside.value,farmCost:f.farmCost.value,
     outPrice:f.outPrice.value,supplier:f.supplier.checked,method:'delivery',delivery:f.delivery.value,price:f.price.value});
   result.className=r.below?'warning':'';
   result.textContent=r.missing?'Estimate incomplete: '+r.missing.join('; ')+'.':
     (r.below?'Below estimated break-even. ':'')+'Break-even: '+P.money(r.breakEven)+' per chick.'+
     (r.margin===null?'':' Estimated direct margin: '+P.money(r.margin)+'.');
 }
 form.addEventListener('input',draw);
 form.onsubmit=e=>e.preventDefault();
 button.onclick=()=>{f.price.value=saved();draw();};
 draw();
})();
