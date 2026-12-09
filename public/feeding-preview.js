(()=>{
 'use strict';
 if(!['localhost','127.0.0.1'].includes(location.hostname)&&!/^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)){
   document.getElementById('feed-demo').textContent='This sample is available only on the preview deployment.';return;
 }
 const round=(x,n)=>Number(x.toFixed(n));
 const data={costs:true,canReceive:true,spending:{purchases:5200,extras:0},
   stock:[{feed:'Chick mash',key:'chick mash',kg:50,cost:3600,reorder:10},{feed:'Growers mash',key:'growers mash',kg:25,cost:1600,reorder:25}],
   batches:[{kind:'brooding',id:'demo-01',label:'DEMO-B01',breed:'Improved Kienyeji'},{kind:'birds',id:'demo-02',label:'DEMO-B02',breed:'Sasso'}],moves:[],totals:[]};
 const adapter={active:()=>true,online:()=>true,id:()=>crypto.randomUUID(),read:async()=>structuredClone(data),
   async post(p){
     const name=String(p.p_feed??'').trim().replace(/\s+/g,' '),key=name.toLowerCase();
     let feed=data.stock.find(x=>x.key===key);
     const amount=p.p_kg;
     let batch, value;
     if(p.p_kind==='expense'){data.spending.extras=round(data.spending.extras+p.p_cost,2);
       data.moves.unshift({day:p.p_day,kind:'expense',cost:p.p_cost,detail:p.p_detail});return true;}
     if(p.p_kind==='reorder'){if(!feed)throw Error('Choose a feed already in inventory.');feed.reorder=amount;return true;}
     if(!Number.isFinite(amount)||amount<=0||!name)throw Error('Check feed name and kilograms.');
     if(p.p_kind==='receive'){
       value=p.p_cost;data.spending.purchases=round(data.spending.purchases+value,2);
       if(!feed){feed={feed:name,key,kg:0,cost:0};data.stock.push(feed);}
       feed.kg=round(feed.kg+amount,3);feed.cost=round(feed.cost+value,2);
     }else{
       if(!feed||amount>feed.kg)throw Error('Not enough feed in stock.');
       batch=data.batches.find(x=>x.kind===p.p_batch_kind&&x.id===p.p_batch_id);
       if(!batch)throw Error('Choose a batch.');
       value=amount===feed.kg?feed.cost:round(feed.cost*amount/feed.kg,2);
       feed.kg=round(feed.kg-amount,3);feed.cost=round(feed.cost-value,2);
       let t=data.totals.find(x=>x.kind===batch.kind&&x.id===batch.id);
       if(!t){t={kind:batch.kind,id:batch.id,batch:batch.label,kg:0,cost:0};data.totals.push(t);}
       t.kg=round(t.kg+amount,3);t.cost=round(t.cost+value,2);
     }
     data.moves.unshift({day:p.p_day,kind:p.p_kind,feed:feed.feed,kg:amount,cost:value,batch:batch?.label,detail:p.p_detail});
     return true;
   }
 };
 window.TechnestusFeeding.make(adapter).mount(document.getElementById('feed-demo-main'));
})();
