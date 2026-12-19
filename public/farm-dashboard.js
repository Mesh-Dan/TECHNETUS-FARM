(function(root){
'use strict';
const nf=new Intl.NumberFormat('en-KE',{maximumFractionDigits:0}), money=new Intl.NumberFormat('en-KE',{maximumFractionDigits:2});
const chars={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const e=x=>String(x??'').replace(/[&<>"']/g,c=>chars[c]);
const dayStyle=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',weekday:'long',day:'numeric',month:'long',year:'numeric'});
const kyStyle=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'});
const localDay=now=>{const p=Object.fromEntries(kyStyle.formatToParts(now).map(({type,value})=>[type,value]));return p.year+'-'+p.month+'-'+p.day;};
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const sum=(rows,key)=>rows.reduce((a,r)=>a+num(r[key]),0);
const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const addDays=(from,n)=>new Date(Date.parse(from+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const dayShort=new Intl.DateTimeFormat('en-KE',{weekday:'short',timeZone:'UTC'});
const dateShort=new Intl.DateTimeFormat('en-KE',{day:'numeric',month:'short',timeZone:'UTC'});
const ksh=x=>'KSh '+money.format(x);
function salesWeek(rows,today){
 const days=Array.from({length:7},(_,i)=>({on:addDays(today,i-6),amount:0,records:0}));
 const keys=new Map(days.map(x=>[x.on,x]));
 for(const r of rows){
  const day=keys.get(r.date);
  if(day){day.amount+=num(r.total);day.records++;}
 }
 for(const d of days)d.amount=Math.round(d.amount*100)/100;
 const total=Math.round(sum(days,'amount')*100)/100, records=sum(days,'records');
 return {days,total,records};
}
const symbol={
 hatches:'<ellipse cx="12" cy="13" rx="6.5" ry="8"/><path d="m8 12 3 2 2-3 3 2"/>',
 brooding:'<path d="M2 16h20M6 16v3m12-3v3M4 12l8-7 8 7v4H4z"/>',
 birds:'<path d="M5 15a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4V9a3 3 0 0 0-6 0v3H5zM19 10l3 1-3 2M9 19v2m6-2v2"/><path d="M16 9h.01"/>',
 layers:'<ellipse cx="9" cy="13" rx="4.5" ry="6"/><path d="M13 7c1-2 3-3 4-3 2 0 5 5 5 9a5 5 0 0 1-5 5h-1"/>',
 feeding:'<path d="M3 12h18l-2 6H5zM9 9l1-3 2 3m3-2h.01m2 3h.01"/>',
 sales:'<path d="M4 8h16v12H4zM8 8V6a4 4 0 0 1 8 0v2M8 12h.01m8 0h.01"/>',
 accounting:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h3m4 0h3m-10 4h3m4 0h3"/>',
 report:'<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7"/>',
 settings:'<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
 bullet:'<circle cx="12" cy="12" r="3"/>'
};
const icon=(k)=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(symbol[k]||symbol.report)+'</svg>';
function model(data,can,current,now=new Date()){
 const d=localDay(now), month=d.slice(0,7), rows=k=>can(k)&&Array.isArray(data?.[k])?data[k]:[];
 const mayHatch=can('hatches');
 const active=rows('hatches').filter(x=>current(x,d)||(iso(x.setDate)&&x.setDate<=d&&iso(x.actualTransferDate)&&x.actualTransferDate<=d&&!iso(x.actualHatchDate)&&num(x.hatched)===0)).sort((a,b)=>String(a.hatchDate||'9999').localeCompare(String(b.hatchDate||'9999')));
 const setting=active.filter(x=>current(x,d)); 
 const sales=rows('sales').filter(r=>iso(r.date)&&r.date.slice(0,7)===month&&r.date<=d);
 const cards=[];
 if(mayHatch)cards.push({icon:'hatches',title:'Eggs in setters',value:nf.format(sum(setting,'eggsSet')),caption:'Set quantity, not eggs in storage',route:'hatches'});
 if(can('birds'))cards.push({icon:'birds',title:'Bird stock on record',value:nf.format(sum(rows('birds'),'quantity')),caption:'Before reservations; excludes brooding and layers',route:'birds'});
 if(can('sales'))cards.push({icon:'sales',title:'Sales register this month',value:'KSh '+money.format(sum(sales,'total')),caption:'Sales register only; layer egg journals are separate',route:'sales'});
 if(can('sales'))cards.push({icon:'accounting',title:'Sales balances outstanding',value:'KSh '+money.format(rows('sales').reduce((a,r)=>a+Math.max(0,num(r.balance??(num(r.total)-num(r.paid)))),0)),caption:'Recorded sales only; not total farm receivables',route:'sales'});
 const tiles=[
  ['hatches','hatches','Hatchery','Transfers & hatch results'],['brooding','brooding','Brooding','Grow-out batches'],['birds','layers','Layers','Feed, eggs & tray sales'],['sales','sales','Sales','Orders & pickups'],['birds','feeding','Feed store','Stock & feed use'],
  ['accounting','accounting','Accounting','Ledger & cash']
 ].filter(([perm])=>can(perm));
 if(!can('birds')&&can('brooding'))tiles.splice(1,0,['brooding','feeding','Feed store','Stock & feed use']);
 const ongoing=rows('investments').filter(x=>num(x.outstanding)>0).sort((a,b)=>String(a.dueDate||'9999').localeCompare(String(b.dueDate||'9999'))).slice(0,6);
 const more=[];
 if(can('expenses'))more.push(['Operating expenses', 'KSh '+money.format(sum(rows('expenses'),'amount'))]);
 if(can('investments')){
  more.push(['Investor capital received','KSh '+money.format(sum(rows('investments'),'principal'))]);
  more.push(['Investor obligations','KSh '+money.format(sum(rows('investments'),'outstanding'))]);
 }
 if(can('mortality'))more.push(['Mortality records · birds lost',nf.format(sum(rows('mortality'),'quantity'))]);
 const visual={hatch:mayHatch?{
  setterEggs:sum(setting,'eggsSet'),setterBatches:setting.length,
  hatcherEggs:sum(active.filter(x=>!current(x,d)),'eggsSet'),hatcherBatches:active.length-setting.length
 }:null,sales:can('sales')?salesWeek(rows('sales'),d):null};
 return {d,stamp:dayStyle.format(now),visual,active,cards,tiles,ongoing,more,stock:['incubators','eggs','hatches','brooding','birds'].every(can),canBackup:can('settings'),mayHatch,mayFunding:can('investments'),alerts:can('birds')||can('brooding')};
}
const sectionTitle=(no,title,text)=>'<header class="fd-section-head"><span class="fd-no" aria-hidden="true">'+no+'</span><div><h3>'+title+'</h3><p>'+text+'</p></div></header>';
const eggArt='<svg class="fp-egg-art" viewBox="0 0 106 92" fill="none" aria-hidden="true">'+
 '<path d="M24 75C6 57 23 19 40 18c11 0 21 14 25 27" fill="#baddac" stroke="#477b4b" stroke-width="2"/>'+
 '<path d="M35 66c0-22 14-43 28-43 14 0 28 22 28 43a28 23 0 0 1-56 0Z" fill="#fcebab" stroke="#8b6321" stroke-width="2"/>'+
 '<path d="m39 58 12 4 6-10 8 8 8-12 13 7M12 25l7-5m-4 9-3-8m76 5 6-7m-3 9-5-8" stroke="#467a51" stroke-linecap="round" stroke-width="2"/>'+
 '<ellipse cx="63" cy="74" rx="14" ry="3" fill="#f5d36a"/><path d="M89 13h10m-5-5v10M8 66h8m-4-4v8" stroke="#96701b" stroke-linecap="round" stroke-width="2"/></svg>';
function hatchFigure(m,ready){
 const total=m.setterEggs+m.hatcherEggs, batches=m.setterBatches+m.hatcherBatches;
 const count=(value)=>ready?nf.format(value):'—', share=total>0?Math.max(0,Math.min(100,100*m.setterEggs/total)):0;
 return '<div class="fp-figure fp-hatch" id="fd-pulse-hatch" data-fp-panel="hatch"><div class="fp-title"><span class="fd-icon">'+icon('hatches')+'</span><div><h4>Eggs in the hatchery</h4><p>Open batches by recorded stage</p></div></div>'+eggArt+
 '<div class="fp-total"><strong>'+count(total)+'</strong><span>'+(ready?e(nf.format(batches))+' open '+(batches===1?'batch':'batches'):'Waiting for shared records')+'</span></div>'+
 '<div class="fp-meter '+(!ready||!total?'fp-empty':'')+'" aria-hidden="true">'+(ready&&total?'<span style="width:'+share.toFixed(3)+'%"></span><span style="width:'+(100-share).toFixed(3)+'%"></span>':'')+'</div>'+
 '<div class="fp-key"><span><i class="fp-swatch" aria-hidden="true"></i>Setters <b>'+count(m.setterEggs)+'</b></span><span><i class="fp-swatch fp-hatch-swatch" aria-hidden="true"></i>Transferred to hatcher <b>'+count(m.hatcherEggs)+'</b></span></div>'+
 '<p class="fp-note">Uses original set counts, not a physical egg count or machine capacity.</p></div>';
}
function chartSvg(m){
 const w=350,x0=12,h=83,lo=Math.min(0,...m.days.map(d=>d.amount)),hi=Math.max(0,...m.days.map(d=>d.amount));
 const scale=(amount)=>8+(hi-amount)/(hi-lo||1)*h, zero=hi===lo?91:scale(0);
 const tick=(i)=>x0+i*47;
 const bars=m.days.map((d,i)=>{
  const y=d.amount===0?zero:scale(d.amount),height=Math.abs(y-zero),day=new Date(d.on+'T00:00:00Z'),x=tick(i);
  const shape=height>0?'<rect class="'+(d.amount<0?'fp-bar-down':i===6?'fp-bar-today':'fp-bar')+'" x="'+(x+10)+'" y="'+Math.min(zero,y).toFixed(2)+'" width="25" height="'+height.toFixed(2)+'" rx="3"/>':'<line class="fp-flat" x1="'+(x+11)+'" x2="'+(x+32)+'" y1="'+zero.toFixed(2)+'" y2="'+zero.toFixed(2)+'"/>';
  return '<g><title>'+e(dateShort.format(day)+': '+ksh(d.amount))+'</title>'+shape+'<text x="'+(x+22)+'" y="110" text-anchor="middle">'+e(dayShort.format(day))+'</text></g>';
 }).join('');
 return '<svg class="fp-bars" viewBox="0 0 '+w+' 116" role="img" aria-label="Seven daily sales totals, oldest to newest. Exact values follow."><path class="fp-gridline" d="M9 13H341M9 49H341"/><line class="fp-axis" x1="9" x2="341" y1="'+zero+'" y2="'+zero+'"/>'+bars+'</svg>';
}
function salesFigure(m,ready){
 const earliest=m.days[0],latest=m.days.at(-1);
 const dates=dateShort.format(new Date(earliest.on+'T00:00:00Z'))+' to '+dateShort.format(new Date(latest.on+'T00:00:00Z'));
 return '<div class="fp-figure fp-sales" id="fd-pulse-sales" data-fp-panel="sales"><div class="fp-title"><span class="fd-icon">'+icon('sales')+'</span><div><h4>Sales over the last 7 days</h4><p>'+e(dates)+' · Kenya time</p></div></div>'+
 '<div class="fp-total"><strong>'+(ready?e(ksh(m.total)):'—')+'</strong><span>'+(ready?e(m.records?nf.format(m.records)+' recorded '+(m.records===1?'sale':'sales'):'No sales recorded'):'Waiting for shared records')+'</span></div>'+
 (ready?chartSvg(m):'<p class="fp-placeholder">The chart will show after shared records load.</p>')+
 '<p class="fp-note">Sales register values, not cash received. Layer egg journals are separate.</p>'+
 (ready?'<details class="fp-values"><summary>Daily values</summary><table><thead><tr><th scope="col">Date</th><th scope="col">Recorded sales</th></tr></thead><tbody>'+m.days.map(d=>'<tr><th scope="row"><time datetime="'+d.on+'">'+e(dateShort.format(new Date(d.on+'T00:00:00Z')))+'</time></th><td>'+e(ksh(d.amount))+'</td></tr>').join('')+'</tbody></table></details>':'')+'</div>';
}
function pulse(m,ready,last){
 const keys=[...(m.hatch?['hatch']:[]),...(m.sales?['sales']:[])];
 if(!keys.length)return '';
 const selected=keys.includes(last)?last:keys[0];
 const tab=(key,text)=>'<button type="button" aria-pressed="'+(selected===key)+'" aria-controls="fd-pulse-'+key+'" data-fp-choice="'+key+'">'+text+'</button>';
 return '<section id="fd-pulse" class="fd-pulse" tabindex="-1" aria-labelledby="fd-pulse-title"><div class="fp-head"><div><h3 id="fd-pulse-title">Farm pulse</h3><p>The hatchery and sales at a glance.</p></div>'+
 (keys.length>1?'<div class="fp-switch" aria-label="Choose chart">'+tab('hatch','Hatchery')+tab('sales','Sales')+'</div>':'')+'</div>'+
 '<div class="fp-charts" data-fp-active="'+selected+'">'+(m.hatch?hatchFigure(m.hatch,ready):'')+(m.sales?salesFigure(m.sales,ready):'')+'</div></section>';
}
function mount(host,opts){
 const last=host.querySelector('[data-fp-choice][aria-pressed="true"]')?.dataset.fpChoice;
 const can=opts.can,current=opts.current,m=model(opts.data,can,current,opts.now),initial=String(opts.name||'').trim().split(/\s+/)[0],ready=opts.ready===true;
 const state=!opts.online?'Offline · figures may be out of date':ready?'Shared records loaded':'Waiting for shared records';
 const button=(route,name,cls='')=>'<button type="button" class="'+cls+'" data-fd-route="'+route+'">'+name+'</button>';
 const tile=(iconName,title,text,route)=>button(route,'<span class="fd-icon">'+icon(iconName)+'</span><span><b>'+title+'</b><small>'+text+'</small></span><span class="fd-arrow">'+icon('arrow')+'</span>','fd-tile');
 const stat=c=>button(c.route,'<span class="fd-icon">'+icon(c.icon)+'</span><span class="fd-card-title">'+c.title+'</span><strong>'+(ready?e(c.value):'—')+'</strong><small>'+c.caption+'</small>','fd-stat');
 const inDate=x=>iso(x)?e(x):'Not recorded';
 const table=m.active.length?'<div class="fd-table"><table><thead><tr><th scope="col">Batch</th><th scope="col">Machine</th><th scope="col">Eggs set</th><th scope="col">Transfer date</th><th scope="col">Expected hatch</th></tr></thead><tbody>'+
 m.active.map(r=>'<tr><th scope="row">'+e(r.batch||'Unnamed batch')+'</th><td>'+e(r.machine||'—')+'</td><td>'+e(r.eggsSet??'—')+'</td><td>'+inDate(r.transferDate)+'</td><td>'+inDate(r.hatchDate)+'</td></tr>').join('')+'</tbody></table></div>':'<p>'+(ready?'No open hatch settings.':'Waiting for shared records.')+'</p>';
 const funding=m.ongoing.length?'<ul>'+m.ongoing.map(r=>'<li><b>'+e(r.agreementId||r.investorId)+'</b> · KSh '+e(money.format(num(r.outstanding)))+' remaining · '+(iso(r.dueDate)?'due '+e(r.dueDate):'due date not recorded')+'</li>').join('')+'</ul>':'<p>'+(ready?'No outstanding investment agreements in the register.':'Waiting for shared records.')+'</p>';
 host.innerHTML='<div class="fd-home"><div class="head fd-hero"><div class="fd-hero-copy"><span class="fd-eyebrow"><i></i>'+e(opts.farmName||'Technestus Investment Farm')+'</span><h2>Farm Desk</h2><p>'+(initial?'Welcome, '+e(initial)+'. ':'')+'Here’s what needs your attention on the farm.</p><div class="fd-hero-tags"><time datetime="'+m.d+'">'+e(m.stamp)+' · EAT</time><span class="fd-state">'+e(state)+'</span></div></div><div aria-hidden="true" class="fd-hero-picture"></div></div>'+
 (opts.sample?'<p class="fd-preview-note">Preview · Fictional records. Nothing you do here affects your farm.</p>':'')+
 '<div class="fd-jumps" aria-label="Jump to dashboard section">'+(m.visual.hatch||m.visual.sales?'<button type="button" data-fd-jump="fd-pulse">Charts</button>':'')+(m.cards.length?'<button type="button" data-fd-jump="fd-glance">At a glance</button>':'')+(m.alerts?'<button type="button" data-fd-jump="fd-alerts">Alerts</button>':'')+(m.tiles.length||m.stock?'<button type="button" data-fd-jump="fd-shortcuts">Shortcuts</button>':'')+'</div>'+pulse(m.visual,ready,last)+
 '<section class="fd-first" aria-label="Today’s work and farm status"><div data-fd-priorities></div>'+
 (m.alerts||m.cards.length?'<div class="fd-status-col">'+(m.alerts?'<div id="fd-alerts" tabindex="-1" data-fd-alerts></div>':'')+
 (m.cards.length?'<section id="fd-glance" tabindex="-1" class="fd-section">'+sectionTitle('01','Farm at a glance','Open a figure to see its source records.')+'<div class="fd-stats">'+m.cards.map(stat).join('')+'</div></section>':'')+'</div>':'')+'</section>'+
 (m.tiles.length||m.stock?'<section id="fd-shortcuts" tabindex="-1" class="fd-section">'+sectionTitle('02','Go to work','Jump straight to the sections you use most.')+'<div class="fd-tiles">'+m.tiles.map(([,route,title,text])=>tile(route,title,text,route)).join('')+(m.stock?tile('report','Farm Stock Summary','Print or download stock across the farm','farm-stock-summary'):'')+'</div></section>':'')+
 (m.mayHatch||m.mayFunding||m.canBackup||m.more.length?'<section class="fd-section">'+sectionTitle('03','Registers & backup','Open the details when you need them.')+'<div class="fd-registers">'+
 (m.mayHatch?'<details><summary>Open hatch register</summary>'+table+button('hatches','Open Hatchery','secondary')+'</details>':'')+
 (m.mayFunding?'<details><summary>Investor repayment reminders</summary>'+funding+button('investments','Open agreements','secondary')+'</details>':'')+
 (m.more.length?'<details><summary>Additional totals · all recorded dates</summary><ul>'+m.more.map(([key,value])=>'<li>'+e(key)+': <b>'+(ready?e(value):'—')+'</b></li>').join('')+'</ul></details>':'')+
 (m.canBackup?'<button type="button" class="secondary fd-backup" data-fd-backup>Download backup</button>':'')+'</div></section>':'')+
 '<footer class="fd-footer"><b>Possibilities ahead.</b><span>Reports use the shared records you have permission to see.</span></footer></div>';
 const available=new Set([...m.tiles.map(x=>x[1]),...m.cards.map(x=>x.route),...(m.mayHatch?['hatches']:[]),...(m.mayFunding?['investments']:[]),...(m.stock?['farm-stock-summary']:[])]);
 host.querySelectorAll('[data-fd-route]').forEach(b=>b.onclick=()=>{if(available.has(b.dataset.fdRoute))opts.open(b.dataset.fdRoute);});
 host.querySelectorAll('[data-fd-jump]').forEach(b=>b.onclick=()=>{
  const target=host.querySelector('#'+b.dataset.fdJump);
  if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
 });
 const charts=host.querySelector('[data-fp-active]');
 const switches=[...host.querySelectorAll('[data-fp-choice]')];
 for(const b of switches)b.onclick=()=>{
  if(!charts)return;
  charts.dataset.fpActive=b.dataset.fpChoice;
  switches.forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
 };
 const backup=host.querySelector('[data-fd-backup]');if(backup)backup.onclick=opts.backup;
 return m;
}
const api={model,mount,salesWeek};if(typeof module!=='undefined')module.exports=api;else root.TechnestusFarmDashboard=api;
})(typeof window==='undefined'?null:window);
