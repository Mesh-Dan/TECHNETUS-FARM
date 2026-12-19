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
 return {d,stamp:dayStyle.format(now),active,cards,tiles,ongoing,more,stock:['incubators','eggs','hatches','brooding','birds'].every(can),canBackup:can('settings'),mayHatch,mayFunding:can('investments'),alerts:can('birds')||can('brooding')};
}
const sectionTitle=(no,title,text)=>'<header class="fd-section-head"><span class="fd-no" aria-hidden="true">'+no+'</span><div><h3>'+title+'</h3><p>'+text+'</p></div></header>';
function mount(host,opts){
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
 '<div class="fd-jumps" aria-label="Jump to dashboard section">'+(m.cards.length?'<button type="button" data-fd-jump="fd-glance">At a glance</button>':'')+(m.alerts?'<button type="button" data-fd-jump="fd-alerts">Alerts</button>':'')+(m.tiles.length||m.stock?'<button type="button" data-fd-jump="fd-shortcuts">Shortcuts</button>':'')+'</div>'+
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
 const backup=host.querySelector('[data-fd-backup]');if(backup)backup.onclick=opts.backup;
 return m;
}
const api={model,mount};if(typeof module!=='undefined')module.exports=api;else root.TechnestusFarmDashboard=api;
})(typeof window==='undefined'?null:window);
