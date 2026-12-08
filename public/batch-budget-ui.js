(function(root,M){
 'use strict';
 const blank='—';
 const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
 const fmt=new Intl.NumberFormat('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const qty=new Intl.NumberFormat('en-KE');
 const money=x=>x===null?blank:(x<0?'−':'')+'KSh '+fmt.format(Math.abs(x)/100);
 const showCount=x=>x===null?blank:qty.format(x);
 const stamp=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
 const date=x=>x&&!isNaN(Date.parse(x))?stamp.format(new Date(x)):null;
 const attr=x=>x===null||x===undefined?'':(x/100).toFixed(2);
 const metric=(l,v)=>'<div><span>'+esc(l)+'</span><strong>'+esc(v)+'</strong></div>';
 function make(api){
   let host, key='',data=null,plans=new Map(),draft=null,dirty=false,busy=false,status='',error=false,epoch=0;
   const on=()=>host?.isConnected&&api.view();
   const planKey=p=>p.kind+':'+String(p.id);
   const clean=()=>{epoch++;host=null;key='';data=null;plans=new Map();draft=null;dirty=false;busy=false;status='';error=false;};
   function targets(){
     if(!data)return [];
     return [...data.hatches.map(h=>({key:'hatch:'+h.id,title:h.label||'Hatch '+h.id,kind:'hatch',id:h.id})),
       ...data.outside.map(l=>({key:'outside:'+l.id,title:'Supplier lot '+(l.reference||l.id)+(l.supplier?' · '+l.supplier:''),kind:'outside',id:l.id}))];
   }
   const cp=p=>({...p?.body});
   const target=()=>targets().find(x=>x.key===key);
   async function read(){
     if(!on()||busy)return;
     const t=++epoch;busy=true;status='';error=false;draw();
     try{
       const r=await api.read();if(t!==epoch)return;
       if(!r?.snapshot||!Array.isArray(r.snapshot.hatches)||!Array.isArray(r.snapshot.outside)||!Array.isArray(r.budgets)) throw Error();
       data=r.snapshot;plans=new Map(r.budgets.map(b=>[planKey(b),b]));
       if(!target())key=targets()[0]?.key||'';
       draft=cp(plans.get(key));dirty=false;
     }catch{if(t!==epoch)return;
       status='Could not refresh batch costs and budgets. Reconnect and try Reload.';error=true;
     }finally{if(t===epoch){busy=false;draw();}}
   }
   async function save(){
     if(!on()||busy||!dirty||!api.edit())return;
     const row=target();if(!row)return;
     const t=++epoch, which=key; busy=true;status='';error=false;const captured={...draft};
     draw();
     try{
       const result=await api.save(row,plans.get(which)?.version??0,captured);
       if(t!==epoch)return;
       if(result?.status==='conflict'){status='Another device changed this budget. Reload before replacing it. Your draft is still shown.';error=true;return;}
       if(result?.status!=='ok')throw Error();
       plans.set(which,result);draft=cp(result);dirty=false;
       status='Budget saved. No expense or accounting entry was created.';
     }catch{if(t===epoch){status='The save wasn’t confirmed. Your draft is still shown.';error=true;}}
     finally{if(t===epoch){busy=false;draw();}}
   }
   function tracker(x){
     const source=x.kind==='outside'?'Landed purchase cost comes from the supplier lot.':'Egg and hatch costs come from the confirmed hatch costs; Brooding shows recorded feed, medicine and other brooding costs.';
     return '<section class="panel bb-panel"><h3>'+esc(x.label)+'</h3>'+
      '<div class="bb-metrics">'+metric('Total budget entered',money(x.plannedTotal))+metric('Recorded costs so far',money(x.actualTotal))+
       metric(x.complete?'Cost variance':'Variance on comparable lines',money(x.variance))+
       metric(x.unitsLabel+' (planned / actual)',showCount(x.plannedUnits)+' / '+showCount(x.actualUnits))+'</div>'+
      '<p>'+esc(source)+' Extra costs come only from expenses already linked to the batch. Sold inventory costs are not added again. Direct selling expenses and revenue are outside this comparison.</p>'+
      '<div class="scroll"><table class="bb-table"><thead><tr><th>Cost category</th><th>Budget</th><th>Recorded actual</th><th>Variance (actual − plan)</th></tr></thead><tbody>'+
       x.lines.map(l=>'<tr><th scope="row">'+esc(l.label)+'</th><td>'+esc(money(l.planned))+'</td><td>'+esc(money(l.actual))+
        (l.coverage==='partial'?' <span class="bb-small">(partial)</span>':l.coverage==='missing'?' <span class="bb-small">(not recorded)</span>':'')+
        '</td><td'+(l.variance>0?' class="bb-warn"':'')+'>'+esc(money(l.variance))+'</td></tr>').join('')+
      '</tbody></table></div>'+
      '<p class="bb-small">Positive variance means recorded costs are over budget. A dash is unknown or not entered, not zero. Incomplete costs can change; figures are not ledger balances.</p>'+
       (x.complete&&x.plannedUnits>0&&x.actualUnits>0?
        '<p><strong>Cost per chick on this basis:</strong> '+esc(money(Math.round(x.plannedTotal/x.plannedUnits)))+' budgeted vs '+esc(money(Math.round(x.actualTotal/x.actualUnits)))+' recorded.</p>':'')+'</section>';
   }
   function draw(){
     if(!on())return;
     const item=target(), p=plans.get(key), report=item?M.compare(data,item.kind,item.id,draft||{}):null, editable=api.edit()&&!busy;
     const first=date(p?.firstSavedAt), latest=date(p?.updatedAt);
     host.innerHTML='<div class="head"><div><h2>Batch Budget vs Actual</h2><p>Compare planned cost with what you’ve recorded for each hatch setting or supplier lot.</p></div>'+
       '<button id="bb-refresh" type="button" class="secondary" '+(busy?'disabled':'')+'>Reload</button></div>'+
       '<p role="status" id="bb-status"'+(error?' class="bb-warn"':'')+'>'+esc(status||(busy?'Working…':dirty?'Unsaved changes.':''))+'</p>'+
       (!data?'':targets().length?'<section class="panel bb-panel"><label for="bb-target">Batch to review</label>'+
       '<select id="bb-target" '+(busy?'disabled':'')+' aria-label="Batch to review">'+targets().map(x=>'<option value="'+esc(x.key)+'"'+(x.key===key?' selected':'')+'>'+esc((x.kind==='outside'?'Outsourced · ':'Hatchery · ')+x.title)+'</option>').join('')+
       '</select></section>'+tracker(report)+(editable?
        '<form class="panel bb-panel" id="bb-form"><h3>Save planned costs</h3><p>Enter your plan in KSh. Leave unplanned categories blank; enter <strong>0</strong> only when your budget really has no cost.</p>'+
        '<div class="bb-fields">'+M.keys(item.kind).map(k=>'<label>'+esc(M.labels[k])+' (KSh)<input name="'+k+'" type="number" inputmode="decimal" min="0" max="9999999999.99" step=".01" value="'+attr(draft?.[k])+'"></label>').join('')+
        '<label>Planned '+esc(report.unitsLabel.toLowerCase())+'<input name="units" type="number" inputmode="numeric" min="1" max="1000000" step="1" value="'+esc(draft?.units??'')+'"></label></div>'+
        '<label>Planning note (optional)<textarea name="note" rows="2" maxlength="400">'+esc(draft?.note??'')+'</textarea></label>'+
        '<div class="bb-actions"><button type="submit">Save budget</button><p class="bb-small">'+esc(first?'First saved '+first+(latest&&latest!==first?' · Updated '+latest:'')+' (Kenya time).':'No saved budget for this batch yet.')+'</p></div></form>':
        '<p class="bb-small">'+esc(p?(first?'First saved '+first+'. ':'')+(draft?.note?'Planning note: '+draft.note:''):'No saved budget for this batch.')+'</p>'):
        '<p>No hatch settings or supplier lots available. Create a batch before planning its costs.</p>');
     host.querySelector('#bb-refresh').onclick=()=>{if(!dirty||confirm('Discard unsaved budget changes and reload?'))void read();};
     const select=host.querySelector('#bb-target');
     if(select)select.onchange=()=>{
       if(dirty&&!confirm('Discard this budget draft and switch batches?')){select.value=key;return;}
       key=select.value;draft=cp(plans.get(key));dirty=false;error=false;status='';draw();
     };
     const form=host.querySelector('#bb-form');
     function capture(){
       if(!form||!report)return false;
       const next={};
       for(const k of M.keys(item.kind)){const v=M.input(form.elements[k].value);if(Number.isNaN(v))return false;next[k]=v;}
       next.units=form.elements.units.value===''?null:M.positive(form.elements.units.value,1000000);
       if(form.elements.units.value!==''&&!(next.units>0))return false;
       next.note=form.elements.note.value.trim();
       draft=next;dirty=true;return true;
     }
     if(form){
       form.oninput=()=>{const ok=capture();dirty=true;
         if(ok){const old=host.querySelector('.bb-panel h3')?.closest('.bb-panel');
           if(old&&!old.contains(form)) old.outerHTML=tracker(M.compare(data,item.kind,item.id,draft));
         }
         host.querySelector('#bb-status').textContent='Unsaved changes.';
       };
       form.onsubmit=e=>{e.preventDefault();if(!capture()){host.querySelector('#bb-status').textContent='Check the cost amounts and planned chicks.';return;}void save();};
     }
   }
   return {mount(node){host=node;draw();if(!data&&!busy&&!status)void read();},reset:clean};
 }
 root.TechnestusBatchBudgetUI={make};
})(window,window.TechnestusBatchBudgetMath);
