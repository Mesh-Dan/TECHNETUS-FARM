(function(root){
  'use strict';
  const DAY=86400000;
  const cents=input=>{
    const str=String(input??'').trim();
    if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(str))return NaN;
    const [whole,fraction='']=str.split('.');
    return Number(whole)*100+Number(fraction.padEnd(2,'0'));
  };
  const fmt=new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
  const money=n=>(n<0?'−':'')+'KSh '+fmt.format(Math.abs(n)/100);
  const dateKey=d=>typeof d==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  const add=(d,days)=>new Date(Date.parse(d)+DAY*days).toISOString().slice(0,10);
  const kenyaDate=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));return [parts.year,parts.month,parts.day].join('-');};
  const incoming=k=>k==='customer'||k==='other_in';
  const amount=r=>r.kind==='eggs'?Number(r.eggs)*Number(r.unit)+Number(r.delivery):Number(r.amount);
  const initial=()=>({start:kenyaDate(),cash:0,mpesa:0,bank:0,rows:[]});
  function forecast(plan){
    const start=plan.start, horizon=add(start,55);
    let balance=Number(plan.cash)+Number(plan.mpesa)+Number(plan.bank),firstGap=null,lowest=balance;
    const rows=plan.rows.filter(r=>!r.excluded&&dateKey(r.date)&&r.date>=start&&r.date<=horizon&&amount(r)>0);
    const byDate=new Map();
    for(const r of rows){
      if(!byDate.has(r.date))byDate.set(r.date,[]);
      byDate.get(r.date).push(r);
    }
    const weeks=Array.from({length:8},(_,w)=>{
      const from=add(start,w*7),to=add(from,6),opening=balance;
      let receipts=0,payments=0,eggQty=0,eggCost=0,weekLow=balance;
      const days=[];
      for(let i=0;i<7;i++){
        const date=add(from,i),day=byDate.get(date)||[],dayOpen=balance;
        let moneyIn=0,moneyOut=0;
        for(const l of day){
          const value=amount(l);
          if(incoming(l.kind))moneyIn+=value;
          else moneyOut+=value;
          if(l.kind==='eggs'){eggQty+=Number(l.eggs);eggCost+=value;}
        }
        // A promised receipt on the same date is not available before paying bills.
        const beforeReceipts=balance-moneyOut;
        weekLow=Math.min(weekLow,beforeReceipts);
        lowest=Math.min(lowest,beforeReceipts);
        if(!firstGap&&beforeReceipts<0)firstGap={date,amount:-beforeReceipts};
        receipts+=moneyIn;payments+=moneyOut;balance=beforeReceipts+moneyIn;
        if(day.length)days.push({date,moneyIn,moneyOut,opening:dayOpen,beforeReceipts,closing:balance});
      }
      return {from,to,opening,receipts,payments,eggQty,eggCost,closing:balance,low:weekLow,days};
    });
    return {weeks,rows,balance,lowest,firstGap,peakShortfall:Math.max(0,-lowest),horizon};
  }
  function invoiceBalances(invoices,sales,receipts){
    const sale=new Map(),cash=new Map(),counts=new Map();
    for(const s of sales)if(s.invoice)sale.set(s.invoice,(sale.get(s.invoice)||0)+Math.max(0,Number(s.balance??(Number(s.total)-Number(s.paid)))||0));
    for(const r of receipts)if(r.invoice)cash.set(r.invoice,(cash.get(r.invoice)||0)+(Number(r.amount)||0));
    for(const i of invoices)if(i.number)counts.set(i.number,(counts.get(i.number)||0)+1);
    return invoices.filter(i=>i.number&&counts.get(i.number)===1&&Number.isSafeInteger(Number(i.id))&&Number(i.id)>0).map(i=>{
      const pending=sale.has(i.number)?sale.get(i.number):Math.max(0,(Number(i.amount)||0)-(cash.get(i.number)||0));
      return {source:'invoice:'+i.id,label:'Invoice '+i.number,date:dateKey(i.dueDate)?i.dueDate:'',amount:Math.round(pending*100)};
    }).filter(i=>i.amount>0);
  }
  const api={cents,money,dateKey,add,kenyaDate,incoming,amount,initial,forecast,invoiceBalances};
  if(typeof module!=='undefined')module.exports=api;
  else root.TechnestusCashForecast=api;
})(typeof window==='undefined'?null:window);
