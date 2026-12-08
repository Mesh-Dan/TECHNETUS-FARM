((root)=>{
 'use strict';
 const canon=x=>String(x??'').trim().toLowerCase();
 const finite=x=>x!==''&&x!==null&&x!==undefined&&Number.isFinite(Number(x));
 const money=x=>'KSh '+Number(x).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 function suggest(rows,breed,min,max){
  if(!finite(min)||!finite(max)||+min>+max)return null;
  const found=rows.filter(r=>canon(r.breed)===canon(breed)&&+r.min<=+min&&+r.max>=+max&&finite(r.price)&&+r.price>0);
  return found.length===1?+found[0].price:null;
 }
 function estimate({quantity,outside,farmCost,outPrice,supplier,method,delivery,price}){
  if(!finite(quantity)||!finite(outside)||!Number.isInteger(+quantity)||!Number.isInteger(+outside)||+quantity<1||+outside<0||+outside>+quantity)
    return {missing:['valid quantities']};
  const own=+quantity-+outside, missing=[];
  if(own&&(!finite(farmCost)||+farmCost<0))missing.push('linked farm-batch cost');
  if(+outside&&(!supplier||!finite(outPrice)||+outPrice<=0))missing.push('confirmed supplier and outside cost per chick');
  if((method==='delivery'&&!finite(delivery))||(finite(delivery)&&+delivery<0))missing.push('your delivery cost (enter 0 only if none)');
  if(missing.length)return {missing};
  const cost=own*(+farmCost||0)+ +outside*(+outPrice||0)+(Number(delivery)||0);
  const breakEven=Math.ceil((cost/+quantity)*100-1e-8)/100;
  const margin=finite(price)&&+price>0?Math.round((+price*+quantity-cost)*100)/100:null;
  return {cost,breakEven,margin,below:finite(price)&&+price>0&&+price<breakEven};
 }
 const api={suggest,estimate,money};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TechnestusBreedPricing=api;
})(typeof window==='undefined'?globalThis:window);
