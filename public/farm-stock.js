(function(root,M){
'use strict';
if(!M)return;
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=M.nfmt;
const value=x=>typeof x==='number'?fmt(x):e(x);
const stamp=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
const cols=(...keys)=>keys;
const table=(heads,rows,empty)=>'<div class="scroll fs-scroll"><table><thead><tr>'+heads.map(h=>'<th scope="col">'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+
 (rows.map(r=>'<tr>'+r.map((x,i)=>i===0?'<th scope="row">'+value(x)+'</th>':'<td>'+value(x)+'</td>').join('')+'</tr>').join('')||'<tr><td colspan="'+heads.length+'">'+e(empty)+'</td></tr>')+'</tbody></table></div>';
const make=(title,head,rows,keys,desc,empty='No current records in this section.')=>({title,head,rows:rows.map(r=>keys.map(k=>r[k])),desc,empty});
function describe(p){
 const t=p.totals;
 const metrics=[
 ['Hatching eggs in storage (book balance)',t.storage,'eggs'],
 ['In setters',t.setter,'eggs set'],
 ['Transferred to hatcher, result pending',t.hatcher,'eggs set'],
 ['Hatched and verified, still awaiting movement',t.pending,'chicks'],
 ['Live in Brooding',t.brooding,'birds'],
 ['On hand in Bird Stock',t.bird,'birds'],
 ['Unheld in Bird Stock, excluding flagged rows',p.sales?t.ready:'Not shown','birds'],
 ['At supplier lot stage (separate from Bird Stock)',p.supplier?t.outside:'Not shown','birds'],
 ['In layer flocks',t.layers,'birds'],
 ['In flocks marked laying (subset of layer flocks)',t.laying,'birds'],
 ['Good table eggs on hand',t.layerEggs,'eggs'],
 ['Feed inventory',p.feed?t.feed:'Not verified','kg']
 ];
 return {
  metrics,
  sections:[
   make('Hatching eggs in storage',['Egg batch','Breed','Received date','Received','Set¹','Book balance'],p.eggs,cols('ref','breed','date','received','used','count'),'¹ Linked eggs already set are subtracted from storage. This is a book balance, not a count after breakage or grading.'),
   make('Setter capacity',['Machine','Capacity','Eggs set','Spaces left','Status'],p.cap,cols('ref','capacity','count','space','status'),'Only batches with a verified setter link count toward that machine’s occupancy.'),
   make('Eggs in setters',['Batch','Breed','Setter','Date set','Eggs set','Transfer due','Hatch due'],p.machines,cols('ref','breed','machine','set','count','transfer','due'),'Due dates are plans. Eggs leave this section when the actual transfer or hatch is recorded.'),
   make('Eggs transferred to hatcher',['Batch','Breed','Original setter','Transferred','Eggs set','Hatch due'],p.hatcher,cols('ref','breed','machine','actual','count','due'),'Quantities are the original setting count; actual eggs remaining after candling are not inferred.'),
   make('Hatched chicks to review or move',['Batch','Breed','Actual hatch','Total hatched','Verified remaining'],p.hatchReview,cols('ref','breed','actual','hatched','count'),'Verified remaining excludes chicks already moved. A hatch count alone is not confirmed saleable stock.'),
   make('Brooding',['Batch','Breed','Age (days)','Live birds','House','Layer-origin check'],p.brooding.map(r=>({...r,overlap:r.overlap?'Review shared origin':'—'})),cols('ref','breed','age','count','house','overlap'),'Birds in Brooding are not included in Bird Stock availability.'),
   make('Bird Stock',['Batch','Breed','Age (days)','On hand','Reserved','Quote holds','Unheld'],p.bird,cols('ref','breed','age','count','confirmed','quoted','ready'),'Unheld excludes flagged layer-origin rows. Verify age and readiness before promising an order.'),
   make('Received supplier lots',['Batch','Breed','Received','Remaining','Held','Unheld'],p.outside,cols('ref','breed','received','count','held','ready'),'Only received lots are included, not promised suppliers. This is a separate stock section.',p.supplier?undefined:'Not shown with the current permissions.'),
   make('Layer flocks & table eggs',['Flock','Breed','Stage','Age (days)','Live birds','Good eggs','Source','Last log'],p.layer,cols('ref','breed','phase','age','count','eggs','origin','last'),'Layer numbers are reported separately. Reconcile matching origins before combining poultry groups. Table eggs are not incubation eggs.'),
   make('Feed inventory',['Feed','On hand (kg)','Reorder level (kg)','Status'],p.feeds,cols('ref','count','reorder','status'),'Based on the Feeding register, not an estimate of feed use.',p.feed?undefined:'Feed balances could not be verified.')
  ]
 };
}
function mount(host,api){
 let alive=true,busy=false,error=false,report=null,generation=0;
 const active=()=>alive&&host.isConnected&&api.allowed();
 function draw(){
  if(!active())return;
  const view=report&&describe(report);const pdfNote=report&&Number.isFinite(Date.parse(report.asOf))?stamp.format(new Date(report.asOf))+' Kenya time':report?.today;
  host.innerHTML='<div class="fs-root"><div class="fs-actions"><button type="button" class="secondary" data-fs-refresh '+(busy?'disabled':'')+'>Refresh report</button>'+
   (view?'<button type="button" data-fs-print>Print / Save as PDF</button><button type="button" class="secondary" data-fs-csv>Download CSV</button>'+
   '<label><input type="checkbox" data-fs-detail checked> Include batch details in print</label>':'')+'</div>'+
   (busy?'<p role="status">Checking current stock…</p>':'')+(error?'<p role="alert">Could not verify the stock report. Connect to the internet and refresh before printing.</p>':'')+
   '<article id="farm-stock-print"><div class="fs-letterhead"><img src="./images/technestus-logo.jpeg" alt="Technestus logo" width="60" height="60" decoding="sync"><div><strong>Technestus Investment Farm</strong><span>Possibilities Ahead · Kisii, Kenya</span></div></div>'+
   '<h2>Farm Stock Summary</h2>'+
   (api.sample?'<p class="note">SAMPLE DATA ONLY · No live farm records.</p>':'')+
   (view?'<p class="fs-meta">Stock snapshot: '+e(pdfNote)+'. Based on ERP records, not a physical stocktake.</p>'+
   '<section><h3>At a glance</h3><div class="fs-summary">'+view.metrics.map(([k,v,u])=>'<div><span>'+e(k)+'</span><strong>'+value(v)+(typeof v==='number'?' <small>'+e(u)+'</small>':'')+'</strong></div>').join('')+'</div></section>'+
   '<section class="fs-notes"><h3>Before acting on this report</h3><p>Do not add the bird sections together. Customer-owned stock in the separate service-contract register is excluded; that register does not verify current physical occupancy.</p>'+
   (report.warnings.length?'<ul>'+report.warnings.map(w=>'<li>'+e(w)+'</li>').join('')+'</ul>':'')+'</section>'+
   '<div class="fs-batches">'+view.sections.map((s,i)=>'<section><h3>'+(i+1)+'. '+e(s.title)+'</h3><p>'+e(s.desc)+'</p>'+table(s.head,s.rows,s.empty)+'</section>').join('')+'</div>':'')+'</article></div>';
  host.querySelector('[data-fs-refresh]').onclick=()=>void refresh();
  const print=host.querySelector('[data-fs-print]'),csv=host.querySelector('[data-fs-csv]');
  if(!print)return;
  print.onclick=()=>{
   if(!active()||!report)return;
   document.getElementById('farm-stock-print').classList.toggle('fs-only-summary',!host.querySelector('[data-fs-detail]').checked);
   const title=document.title;document.title='Technestus Farm Stock Summary '+report.today;
   try{root.print();}finally{document.title=title;}
  };
  csv.onclick=()=>{
   if(!active()||!report)return;
   const rows=[['Technestus Farm Stock Summary'],[api.sample?'Sample data':'Snapshot (Kenya time)',pdfNote],['Stock category','Quantity','Unit'],...view.metrics,[],
    ['Report notes'],['Do not total bird sections together. Customer-owned service-contract stock excluded.'],...report.warnings.map(x=>[x]),[]];
   for(const s of view.sections)rows.push([s.title],[s.desc],s.head,...(s.rows.length?s.rows:[[s.empty]]),[]);
   const a=document.createElement('a'), url=URL.createObjectURL(new Blob([M.csv(rows)],{type:'text/csv;charset=utf-8'}));
   a.download='Technestus-Farm-Stock-'+report.today+(api.sample?'-SAMPLE':'')+'.csv';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
 }
 async function refresh(){
  if(busy||!active())return;
  const g=++generation;busy=true;error=false;report=null;draw();
  try{
   const [result,feeding]=await Promise.allSettled([Promise.resolve().then(api.read),Promise.resolve().then(api.feed)]);
   if(!active()||g!==generation)return;
   if(result.status!=='fulfilled')throw Error();
   report=M.build(result.value,feeding.status==='fulfilled'&&Array.isArray(feeding.value)?feeding.value:null);
   if(!report)throw Error();
  }catch{if(g===generation)error=true;}
  finally{if(g===generation){busy=false;draw();}}
 }
 void refresh();
 return ()=>{alive=false;generation++;};
}
root.TechnestusFarmStock={mount,describe};
})(window,window.TechnestusFarmStockMath);
