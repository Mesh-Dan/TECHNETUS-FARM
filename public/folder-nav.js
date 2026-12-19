(function(root){
 'use strict';
 const folders=[
  {key:'farm',title:'Farm & Hatchery',items:['incubators','eggs','hatches','brooding','birds','layers','feeding','farm-alerts','mortality','hatch-orders']},
  {key:'sales',title:'Sales & Customers',items:['customers','sales','market-demand','invoices','receipts']},
  {key:'money',title:'Accounting & Cash',items:['accounting','expenses','payables','journals','cash-forecast','sacco-growth','asset-targets','month-end']},
  {key:'funding',title:'Investors & Funding',items:['investors','investments','repayments']},
  {key:'reports',title:'Reports & Analysis',items:['farm-stock-summary','reports','analytics','batch-sales','batch-budget']},
  {key:'team',title:'Team & Settings',items:['communication','users','audit','settings']}
 ];
 const labels={'sacco-growth':'SACCO & Growth',
  dashboard:'Dashboard',incubators:'Incubators',eggs:'Egg batches',hatches:'Hatchery',brooding:'Brooding',birds:'Bird stock',layers:'Layers','farm-alerts':'Farm Alerts',feeding:'Feeding',mortality:'Mortality','hatch-orders':'Hatch-to-Orders Planner',
  customers:'Customers',sales:'Sales','market-demand':'Market Demand',invoices:'Invoices',receipts:'Receipts',accounting:'Accounting',expenses:'Expenses',payables:'Supplier bills',journals:'Journal entries',
  'asset-targets':'Asset Purchase Targets','cash-forecast':'Weekly Cash Forecast','month-end':'Month-End Close',investors:'Investors',investments:'Agreements',repayments:'Repayments',reports:'Reports','farm-stock-summary':'Farm Stock Summary',
  analytics:'Monthly analytics','batch-sales':'Batch Sales & Profit','batch-budget':'Batch Budget vs Actual',communication:'Communication',users:'Users & permissions',audit:'Audit Trail',settings:'Data & settings'
 };
 const clean=x=>String(x??'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const aliases=new Map(Object.entries(labels).map(([key,v])=>[clean(v),key]));
 for(const [alias,key] of [['bird inventory','birds'],['incubation hatching','hatches'],['data settings','settings'],['users permissions','users'],['financial reports','reports']])if(!aliases.has(alias))aliases.set(alias,key);
 const searchWords={'sacco-growth':'savings contributions loan review',
  birds:'chicks broilers inventory live birds','farm-alerts':'feed reorder runout laying targets',layers:'laying hens eggs egg production layer flock pullets supplier hatch','farm-stock-summary':'inventory stock print download eggs hatchery layers report pdf csv',feeding:'feed stock purchases usage chick mash growers mash',eggs:'fertile eggs egg purchases',hatches:'hatching incubation',
  sales:'reservations bookings orders pickups payments quotations','market-demand':'market demand forecast sales shortages sourcing margin age breed',customers:'customer list',invoices:'billing',
  'batch-sales':'batch traceability chick sales batch profit margins', 'batch-budget':'budgets costs expenses variance',
  'asset-targets':'asset purchases machine incubator equipment instalments capital reinvestment targets','cash-forecast':'cashflow cash flow weekly forecast', 'month-end':'close period',
  'hatch-orders':'hatch planner order planning',communication:'chat messages',users:'staff roles access',
  audit:'change history',payables:'accounts payable supplier invoices'
 };
 const groups=new Map(folders.flatMap(f=>f.items.map((key,i)=>[key,[f.key,i]])));
 const groupTitles=new Map(folders.map(f=>[f.key,f.title]));
 function findPages(entries,query){
   const phrase=clean(query),terms=phrase.split(' ').filter(Boolean);
   if(!terms.length)return [];
   return entries.map(e=>{
     const title=labels[e.key]||e.label, label=clean(title);
     const folder=groupTitles.get(groups.get(e.key)?.[0])||(e.key==='dashboard'?'':'More');
     const name=clean(title+' '+e.label+' '+e.key+' '+(searchWords[e.key]||''));
     return {entry:e,title,folder,name,label,rank:label===phrase?0:label.startsWith(phrase)?1:label.includes(phrase)?2:3};
   }).filter(x=>terms.every(t=>x.name.includes(t))).sort((a,b)=>a.rank-b.rank||a.title.localeCompare(b.title));
 }
 const mobile=root.matchMedia?.('(max-width: 850px)');
 const isMobile=()=>mobile?.matches===true;
 const createState=owner=>({owner,route:null,open:new Set(),mobileOpen:false});
 const labelOf=b=>b.getAttribute('aria-label')||b.textContent.trim();
 function describe(b,i){
   const known=b.getAttribute('data-route')||(b.getAttribute('onclick')||'').match(/^\s*go\(['"]([a-z\-]+)['"]\)\s*;?$/)?.[1];
   const label=labelOf(b), slug=clean(label);
   // A semantic route, when available, takes precedence over a translated/aliased label.
   const key=known||aliases.get(slug)||(slug?'extra:'+slug:b.getAttribute('href')||'extra:'+i);
   return {button:b,key,label,
     active:b.classList.contains('active')||b.getAttribute('aria-current')==='page'};
 }
 function dedup(nodes,current){
   const selected=new Map();
   for(const [i,b] of nodes.entries()){
     const e=describe(b,i),old=selected.get(e.key);
     if(!old||(!old.active&&e.active))selected.set(e.key,e);
   }
   return [...selected.values()].map(e=>({...e,active:e.active||e.key===current}));
 }
 function focusTarget(menu){
   const e=document.activeElement;
   if(!menu.contains(e))return null;
   return e.matches('.erp-menu-search-input, .erp-menu-search-result')?{kind:'search'}:e.dataset.erpTab?{kind:'tab',value:e.dataset.erpTab}:e.matches('summary')?{kind:'folder',value:e.parentElement.dataset.erpFolder}:
    e.matches('.erp-menu-toggle')?{kind:'toggle'}:null;
 }
 function restore(menu,target){
   if(!target)return;
   const e=target.kind==='toggle'?menu.querySelector('.erp-menu-toggle'):target.kind==='search'?menu.querySelector('.erp-menu-search-input'):target.kind==='tab'?
     [...menu.querySelectorAll('[data-erp-tab]')].find(x=>x.dataset.erpTab===target.value):
     [...menu.querySelectorAll('[data-erp-folder]')].find(x=>x.dataset.erpFolder===target.value)?.querySelector('summary');
   if(e&&(!isMobile()||menu.dataset.menuOpen==='true'||target.kind==='toggle'))e.focus({preventScroll:true});
 }
 function mount(menu,nodes,state,route,priorFocus=null){
   const entries=dedup(nodes,route);
   if(!entries.length){menu.replaceChildren();menu.classList.remove('erp-folder-menu');return;}
   const active=entries.find(e=>e.key===route)||entries.find(e=>e.active);
   const group=active?groups.get(active.key)?.[0]||(active.key==='dashboard'?null:'more'):null;
   if(state.route!==route&&group)state.open.add(group);
   state.route=route;
   menu.classList.add('erp-folder-menu');menu.setAttribute('aria-label','ERP sections');
   const quick=document.createElement('div');quick.className='erp-menu-bar';
   const toggle=document.createElement('button');toggle.type='button';toggle.className='erp-menu-toggle';
   toggle.setAttribute('aria-controls','erp-folder-list');
   toggle.textContent='ERP menu';
   const now=document.createElement('span');now.className='erp-menu-current';
   now.textContent=active?(labels[active.key]||active.label):'';
   quick.append(toggle,now);
   const list=document.createElement('div');list.id='erp-folder-list';list.className='erp-folder-list';
   const search=document.createElement('div');search.className='erp-menu-search';
   const field=document.createElement('label');field.className='erp-menu-search-label';field.textContent='Find a page';
   const input=document.createElement('input');input.type='search';input.className='erp-menu-search-input';
   input.placeholder='Search ERP pages';input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-controls','erp-menu-results');
   field.append(input);
   const results=document.createElement('div');results.id='erp-menu-results';results.className='erp-menu-search-results';results.hidden=true;
   const status=document.createElement('div');status.className='erp-menu-search-status';status.setAttribute('role','status');
   const matches=document.createElement('ul');matches.className='erp-menu-search-matches';
   results.append(status,matches);search.append(field,results);list.append(search);
   const contents=document.createElement('div');contents.className='erp-menu-contents';list.append(contents);
   function paint(){
     const searching=input.value.trim().length>0;
     contents.hidden=searching;results.hidden=!searching;matches.replaceChildren();
     if(!searching){status.textContent='';return;}
     const pages=findPages(entries,input.value);
     status.textContent=pages.length?pages.length+(pages.length===1?' page found':' pages found'):'No pages found. Try a page name.';
     for(const {entry,title,folder} of pages){
       const li=document.createElement('li');
       const button=document.createElement('button');button.type='button';button.className='erp-menu-tab erp-menu-search-result';
       button.textContent=title;
       if(folder){const path=document.createElement('span');path.className='erp-menu-search-path';path.textContent=folder;button.append(path);}
       if(entry.active)button.setAttribute('aria-current','page');
       button.addEventListener('click',()=>{input.value='';paint();if(!isMobile())input.focus({preventScroll:true});entry.button.click();});
       li.append(button);matches.append(li);
     }
   }
   input.addEventListener('input',paint);
   search.addEventListener('keydown',e=>{
     if(e.key==='Escape'&&input.value){e.preventDefault();e.stopPropagation();input.value='';paint();input.focus();}
     if(e.key==='Enter'&&e.target===input&&matches.children.length===1){e.preventDefault();matches.firstElementChild.firstElementChild.click();}
   });
   function setMobile(open){
     state.mobileOpen=open;toggle.setAttribute('aria-expanded',String(open));menu.dataset.menuOpen=String(open);
   }
   toggle.onclick=()=>setMobile(!state.mobileOpen);
   menu.onkeydown=e=>{
     if(e.key==='Escape'&&isMobile()&&state.mobileOpen){e.preventDefault();setMobile(false);toggle.focus();}
   };
   setMobile(state.mobileOpen);
   function tab(e){
     const b=e.button;
     b.dataset.erpTab=e.key;b.classList.add('erp-menu-tab');
     if(b.tagName==='BUTTON')b.type='button';
     if(e.active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
     // Moving original elements keeps their route handlers and role checks.
     // Remove decorative legacy glyphs from known labels, not their meaning.
     if(labels[e.key]&&b.childElementCount===0){b.textContent=labels[e.key];if(b.hasAttribute('aria-label'))b.setAttribute('aria-label',labels[e.key]);}
     b.addEventListener('click',()=>{
       if(!isMobile())return;
       // Close before the original handler rerenders the page (capture phase).
       setMobile(false);toggle.focus({preventScroll:true});
     },{capture:true,once:true});
     return b;
   }
   const dashboard=entries.find(e=>e.key==='dashboard');
   if(dashboard)contents.append(tab(dashboard));
   const known=entries.filter(e=>groups.has(e.key));
   const ungrouped=entries.filter(e=>e.key!=='dashboard'&&!groups.has(e.key));
   for(const f of [...folders,{key:'more',title:'More'}]){
     const items=f.key==='more'?ungrouped:known.filter(e=>groups.get(e.key)[0]===f.key).sort((a,b)=>groups.get(a.key)[1]-groups.get(b.key)[1]);
     if(!items.length)continue;
     const panel=document.createElement('details');panel.className='erp-menu-folder';panel.dataset.erpFolder=f.key;
     panel.open=state.open.has(f.key);
     if(group===f.key)panel.classList.add('erp-menu-active-folder');
     const summary=document.createElement('summary');
     const text=document.createElement('span');text.textContent=f.title;
     summary.append(text);
     panel.append(summary);
     const inner=document.createElement('div');inner.className='erp-menu-folder-items';
     for(const e of items)inner.append(tab(e));
     panel.append(inner);contents.append(panel);
     panel.addEventListener('toggle',()=>{if(panel.isConnected){if(panel.open)state.open.add(f.key);else state.open.delete(f.key);}});
   }
   menu.replaceChildren(quick,list);
   restore(menu,priorFocus);
 }
 root.TechnestusFolderNav={mount,createState,focusTarget,findPages};
 if(typeof nav!=='function'||typeof sessionUser==='undefined')return;
 const previous=nav;
 let state=createState(null);
 nav=function(){
   const menu=document.getElementById('nav');
   if(!menu)return previous.apply(this,arguments);
   const owner=sessionUser?.id??null;
   let focus=focusTarget(menu);
   if(owner!==state.owner){state=createState(owner);focus=null;}
   else for(const panel of menu.querySelectorAll('[data-erp-folder]')){if(panel.open)state.open.add(panel.dataset.erpFolder);else state.open.delete(panel.dataset.erpFolder);}
   const result=previous.apply(this,arguments);
   const nodes=[...menu.children].filter(b=>b.matches('button,a[href]'));
   if(owner)mount(menu,nodes,state,page,focus);
   return result;
 };
})(window);
