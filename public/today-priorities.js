(() => {
  'use strict';
  const US = new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'});
  const pretty = new Intl.DateTimeFormat('en-KE',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
  const number = new Intl.NumberFormat('en-KE');
  const day=()=>{const p=Object.fromEntries(US.formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
  const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  const add=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
  const displayDate=d=>valid(d)?pretty.format(new Date(d+'T00:00:00Z')):'Date not recorded';
  const n=x=>{const v=Number(x);return Number.isFinite(v)?v:0;};
  const count=x=>Math.max(0,Math.trunc(n(x)));
  const birds=x=>number.format(x)+(x===1?' chick':' chicks');
  const escText=x=>esc(String(x??''));
  const compare=(a,b)=>a.date.localeCompare(b.date)||String(a.name??a.customer??"").localeCompare(String(b.name??b.customer??""));
  const total=a=>a.reduce((acc,x)=>acc+n(x),0);
  const cache={uid:null,nonce:0,loading:false,data:null,error:false,at:0};
  function reset(id){
    if(cache.uid!==id)Object.assign(cache,{uid:id,nonce:cache.nonce+1,loading:false,data:null,error:false,at:0});
  }

  function bookingPriorities(snapshot,today,horizon,stockVisible){
    const open=snapshot.bookings.filter(b=>b.stage==='open'&&valid(b.date)).sort(compare);
    const stock=new Map(stockVisible?snapshot.stock.map(s=>[String(s.key),count(s.quantity)]):[]);
    const pickups=[],sourcing=[];
    for(const b of open){
      if(b.date>horizon)break;
      const qty=count(b.quantity), outside=Math.min(qty,count(b.outside)), own=qty-outside;
      const label=b.customer||'Unnamed booking';
      if(b.date<=today)pickups.push({date:b.date,name:label,detail:birds(qty)+' booked for pickup'});
      const stockId=String(b.stock??''), available=stock.get(stockId)??0;
      const ownGap=stockVisible?Math.max(0,own-available):0;
      if(stockVisible&&stockId)stock.set(stockId,Math.max(0,available-own));
      const outsideGap=b.outConfirmed===true?0:outside;
      if(ownGap||outsideGap)sourcing.push({date:b.date,name:label,detail:[
        ownGap?birds(ownGap)+' short from farm stock':'',outsideGap?birds(outsideGap)+' outsourced but not confirmed':''
      ].filter(Boolean).join(' · ')});
    }
    return {pickups,sourcing};
  }
  function paymentPriorities(today){
    const rows=[];
    const append=(date,name,amount,label,module)=>{
      if(valid(date)&&date<=today&&n(amount)>0.004)rows.push({date,name,detail:label+' '+cash(amount),module});
    };
    if(canView('invoices')&&canView('sales')&&canView('receipts')){
      const salesBy=new Map(),receivedBy=new Map(),numberCounts=new Map();
      for(const s of db.sales)if(s.invoice)salesBy.set(s.invoice,(salesBy.get(s.invoice)||0)+Math.max(0,n(s.balance??(n(s.total)-n(s.paid)))));
      for(const r of db.receipts)if(r.invoice)receivedBy.set(r.invoice,(receivedBy.get(r.invoice)||0)+n(r.amount));
      for(const i of db.invoices)if(i.number)numberCounts.set(i.number,(numberCounts.get(i.number)||0)+1);
      for(const i of db.invoices){
        if(!i.number||numberCounts.get(i.number)!==1)continue;
        // Match the ledger: linked sales carry their own collections; do not subtract invoice receipts a second time.
        const balance=salesBy.has(i.number)?salesBy.get(i.number):Math.max(0,n(i.amount)-(receivedBy.get(i.number)||0));
        append(i.dueDate,(i.customer||'Customer')+' · '+i.number,balance,'Collect','invoices');
      }
    }
    if(canView('payables'))for(const b of db.payables){
      const paid=Math.max(n(b.paid),total((Array.isArray(b.payments)?b.payments:[]).map(p=>p.amount)));
      append(b.dueDate,(b.supplier||'Supplier')+(b.billId?' · '+b.billId:''),Math.max(0,n(b.amount)-paid),'Pay supplier','payables');
    }
    if(canView('investments'))for(const a of db.investments){
      append(a.dueDate,a.agreementId||a.investorId||'Investment agreement',Math.max(0,n(a.outstanding)),'Pay investor','investments');
    }
    return rows.sort(compare);
  }
  function hatchPriorities(today,horizon){
    const rows=[];
    for(const b of db.hatches){
      if(!valid(b.setDate)||b.setDate>today||valid(b.actualHatchDate)||count(b.hatched)>0)continue;
      const transfer=valid(b.transferDate)?b.transferDate:add(b.setDate,18);
      const hatch=valid(b.hatchDate)?b.hatchDate:add(b.setDate,21);
      const name=b.batch||'Unnamed setting';
      if(!valid(b.actualTransferDate)&&transfer<=horizon&&hatch>=today)
        rows.push({date:transfer,name,detail:'Day 18 · Review transfer'});
      if(hatch<=horizon)
        rows.push({date:hatch,name,detail:hatch<today?'Record or check hatch result':'Expected hatch'});
    }
    return rows.sort(compare);
  }
  function box(title,list,empty,today,route,button, foot=''){
    const status=d=>d<today?'<span class="tp-badge tp-late">Overdue</span>':d===today?'<span class="tp-badge tp-today">Today</span>':'';
    const rows=list.slice(0,4).map(x=>
      '<li><div><strong>'+escText(x.name)+'</strong> '+status(x.date)+'<small>'+escText(x.detail)+'</small></div>'+
      '<div class="tp-date"><time datetime="'+escText(x.date)+'">'+escText(displayDate(x.date))+'</time>'+
      (x.module?'<button type="button" class="secondary" data-tp-route="'+x.module+'" aria-label="Open '+escText(x.module)+'">Open</button>':'')+'</div></li>'
    ).join('');
    return '<article class="tp-card"><h4>'+title+(list.length?' <span class="tp-count">'+list.length+'</span>':'')+'</h4>'+
      (list.length?'<ul>'+rows+'</ul>':'<p class="muted">'+escText(empty)+'</p>')+
      (foot?'<p class="tp-caption">'+escText(foot)+'</p>':'')+
      (list.length>4?'<p class="tp-caption">Showing 4 of '+list.length+'.</p>':'')+
      (route?'<button type="button" class="secondary" data-tp-route="'+route+'">'+button+'</button>':'')+'</article>';
  }
  function dashboard(){
    const wrapper=document.querySelector('#main .head');
    if(!wrapper||!sessionUser)return;
    let panel=document.getElementById('todayPriorities');
    if(!panel){panel=document.createElement('section');panel.id='todayPriorities';panel.className='panel noprint';panel.setAttribute('aria-labelledby','tp-title');const slot=document.querySelector('[data-fd-priorities]');if(slot)slot.append(panel);else wrapper.after(panel);}
    const today=day(),horizon=add(today,7), sales=canView('sales'), farm=canView('birds'), hatch=canView('hatches');
    const payments=(canView('invoices')&&sales&&canView('receipts'))||canView('payables')||canView('investments');
    const farmReady=!!farmSnapshot;
    const notReady=farmReady?'No items due.':'Waiting for shared farm records.';
    const queue=sales&&cache.data?bookingPriorities(cache.data,today,horizon,farm):null;
    const waiting=cache.error?'Bookings couldn’t be loaded. Try Refresh priorities.':'Loading shared bookings…';
    const note=cache.error&&cache.data?'Bookings could not be refreshed; showing the last successful check.':
      !navigator.onLine?'You’re offline. Shown records may be out of date.':'';
    const sections=[
      sales?box('Pickups due',queue?.pickups??[],queue?'No overdue pickups or pickups due today.':waiting,today,'shared','Open reservations','Overdue and due today.'): '',
      sales?box('Sourcing shortfalls',queue?.sourcing??[],queue?'No recorded shortages for the next 7 days.':waiting,today,'shared','Review sourcing',
        farm?'Upcoming orders use recorded stock in pickup-date order.':'Outsourcing only. Farm stock is hidden by your permissions.'): '',
      payments?box('Payments due',farmReady?paymentPriorities(today):[],farmReady?'No payments are due or overdue.':notReady,today,null,null,
        'Uses recorded due dates only. Paid or undated balances aren’t shown.'): '',
      hatch?box('Hatchery next',farmReady?hatchPriorities(today,horizon):[],farmReady?'No recorded transfer or hatch tasks in the next 7 days.':notReady,today,'hatches','Open Hatchery',
        'Next 7 days and overdue hatch results. Capacity remains under Incubators.'): ''
    ].filter(Boolean);
    panel.innerHTML='<div class="tp-head"><div><h3 id="tp-title">Today’s Priorities</h3><p class="muted">'+escText(displayDate(today))+' · Kenya time</p></div>'+
      '<button type="button" class="secondary" id="tp-refresh">Refresh priorities</button></div>'+
      (note?'<p class="note" role="status">'+escText(note)+'</p>':'')+
      (sections.length?'<div class="tp-grid">'+sections.join('')+'</div>':'<p class="muted">No priority sections are available with your current permissions.</p>');
    panel.querySelector('#tp-refresh').onclick=async()=>{await refreshFarmRecords(true);if(page==='dashboard'){dashboard();await refreshBookings(true);}};
    panel.querySelectorAll('button[data-tp-route]').forEach(el=>{el.onclick=()=>{
      const route=el.dataset.tpRoute;
      if(route==='shared'){if(canView('sales')){if(typeof window.openTechnestusSharedReservations==='function')window.openTechnestusSharedReservations();else go('sales');}return;}
      if(['invoices','payables','investments','hatches'].includes(route)&&canView(route))go(route);
    };});
  }
  async function refreshBookings(force=false){
    if(!sessionUser||page!=='dashboard'||!canView('sales')||cache.loading||(!force&&Date.now()-cache.at<25000))return;
    if(!supabaseClient||!navigator.onLine){cache.error=true;dashboard();return;}
    cache.loading=true;cache.at=Date.now();
    const id=sessionUser.id,epoch=cache.nonce;
    try{
      const {data,error}=await supabaseClient.rpc('technestus_reservations_read');
      if(sessionUser?.id!==id||cache.nonce!==epoch)return;
      if(error||!Array.isArray(data?.bookings)||!Array.isArray(data?.stock)){cache.error=true;return;}
      cache.data={bookings:data.bookings.filter(b=>b.stage==='open').map(({stage,date,quantity,outside,outConfirmed,stock,customer})=>({stage,date,quantity,outside,outConfirmed,stock,customer})),
        stock:data.stock.map(({key,quantity})=>({key,quantity}))};
      cache.error=false;
    }catch{if(sessionUser?.id===id&&cache.nonce===epoch)cache.error=true;}
    finally{if(sessionUser?.id===id&&cache.nonce===epoch){cache.loading=false;if(page==='dashboard')dashboard();}}
  }

  const previous=render;
  render=function(){
    reset(sessionUser?.id??null);
    const out=previous();
    if(sessionUser&&page==='dashboard'){dashboard();void refreshBookings();}
    return out;
  };
  setInterval(()=>{
    if(sessionUser&&page==='dashboard'&&!document.hidden){
      void refreshBookings();
    }
  },30000);
})();
