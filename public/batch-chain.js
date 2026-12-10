(() => {
'use strict';
const stageNames={hatches:'Hatchery',brooding:'Brooding',birds:'Bird Stock'};
const area=()=>Object.hasOwn(stageNames,page);
const canSee=()=>!!sessionUser&&['hatches','brooding','birds'].every(m=>canView(m));
const enabled=location.hostname==='technetus-farm.vercel.app'||(location.hostname==='127.0.0.1'&&window.TECHNESTUS_TEST_CHAIN===true);
const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const day=()=>{const t=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Nairobi',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return t.year+'-'+t.month+'-'+t.day;};
const num=x=>Number.isFinite(Number(x))?Number(x):0;
const pos=x=>Number.isSafeInteger(x)&&x>0;
const fmt=x=>num(x).toLocaleString('en-KE');
const text=x=>esc(String(x??''));
const state={owner:null,result:null,ready:false,busy:false,error:'',time:0,generation:0};
const valueField=(k,l,type,v,attrs='')=>'<div class="field"><label for="bc-'+k+'">'+text(l)+'</label><input type="'+type+'" name="'+k+'" id="bc-'+k+'" value="'+text(v)+'" '+attrs+'></div>';
const action=(label,name,id='')=>'<button type="button" class="secondary" data-chain="'+name+'" data-id="'+text(id)+'">'+text(label)+'</button>';
const th=x=>'<th scope="col">'+text(x)+'</th>',td=x=>'<td>'+text(x)+'</td>';
const list=(headers,body)=>'<div class="scroll"><table><thead><tr>'+headers.map(th).join('')+'</tr></thead><tbody>'+(body||'<tr><td colspan="'+headers.length+'" class="empty">No linked records to show yet.</td></tr>')+'</tbody></table></div>';
const find=(m,id)=>db[m].find(r=>String(r.id)===String(id));
const basisFor=id=>state.result?.basis.find(b=>String(b.id)===String(id));
function eggCost(h){
  const e=find('eggs',h.eggBatchId);
  return e&&num(e.unitCost)>0&&pos(num(h.eggsSet))?num(h.eggsSet)*num(e.unitCost):null;
}
function limits(r,m){
  if(m==='brooding')return num(r.current);
  const b=basisFor(r.id);
  return b?Math.max(0,num(b.saleable)-num(b.moved)):num(r.hatched);
}
function writeAble(m){return enabled&&state.ready&&canWrite(m)&&(canWrite('birds')||(m==='hatches'&&canWrite('brooding')));}
async function load(force=false){
  if(!supabaseClient||!canSee()||!area()||state.busy||(!force&&Date.now()-state.time<25000))return;
  const uid=sessionUser.id, token=state.generation;
  state.busy=true;state.time=Date.now();
  try {
    const {data,error}=await supabaseClient.rpc('technestus_batch_chain_read');
    if(state.generation!==token||sessionUser?.id!==uid)return;
    if(error||!Array.isArray(data?.basis)||!Array.isArray(data?.recent)){
      state.ready=false;state.error=error?.code==='PGRST202'?'The linked transfer workflow has not been activated on this database.':'Could not load linked batch movements.';
      return;
    }
    state.ready=true;state.result=data;state.error='';
  } catch {if(state.generation===token&&sessionUser?.id===uid){state.ready=false;state.error='Could not refresh linked batch movements.';}}
  finally {if(state.generation===token&&sessionUser?.id===uid){state.busy=false;if(area()&&canSee())draw();}}
}
function goMove(m,id){
  if(!writeAble(m))return;
  const r=find(m,id);if(!r)return;
  const loadedBasis=m==='hatches'?basisFor(id):null, max=limits(r,m), owner=sessionUser.id, moveId=String(uid());
  if(max<1)return;
  const hatch=m==='hatches', fixedEggs=hatch?(loadedBasis?.eggCost??eggCost(r)):null;
  const harvestDate=hatch?r.actualHatchDate:r.hatchDate;
  if(!valid(harvestDate))return alert('Record the actual hatch date before moving chicks.');
  const options=[hatch&&canWrite('brooding')?'<option value="brooding">Brooding</option>':'',canWrite('birds')?'<option value="birds">Bird Stock</option>':''].join('');
  openModal('Move chicks from '+stageNames[m],'<form id="batchChainMove"><p><strong>'+text(r.batch||r.id)+'</strong> · Actual hatch '+text(harvestDate)+'</p>'+
    (hatch&&!loadedBasis?'<p class="note">First move for this hatch. Confirm the whole setting’s saleable count and cost so later moves use the same starting cost.</p>':
      '<p class="note">'+text(fmt(max))+' chicks remain available in this source.</p>')+
    '<div class="fields"><div><label for="bc-target">Move to</label><select name="target" id="bc-target">'+options+'</select></div>'+
    valueField('place','Brooder or stock location','text','','required maxlength="120"')+
    valueField('date','Actual movement date','date',day(),'required')+
    valueField('quantity','Chicks moving now','number',max,'required min="1" step="1"')+
    (hatch&&!loadedBasis?
      valueField('saleable','Saleable chicks from this whole setting','number',max,'required min="1" max="'+text(max)+'" step="1"')+
      (fixedEggs===null?valueField('egg','Verified egg cost for this whole setting (KSh)','number','','required min="0" step="0.01"'):
        '<div><label>Egg cost from linked batch</label><p>'+text(cash(fixedEggs))+'</p></div>')+
      valueField('other','Other hatch costs for the whole setting (KSh)','number',0,'min="0" step="0.01" required'):'')+
    '</div><p class="muted">'+(hatch?'Enter the number you are moving, not the whole hatch count if splitting the batch.':'Update live count and cumulative feed, medication and other costs in Brooding before moving these birds.')+
    '</p><label><input name="confirmMove" type="checkbox" style="width:auto" required> These chicks have not already been entered at the destination.</label><p id="bc-error" role="alert"></p><button type="submit">Record movement</button></form>');
  const f=document.querySelector('#batchChainMove'), out=f.querySelector('#bc-error'), button=f.querySelector('button[type=submit]');
  f.onsubmit=async e=>{
    e.preventDefault();
    if(owner!==sessionUser?.id||!writeAble(m)||button.disabled)return;
    const el=k=>f.elements.namedItem(k);
    const to=el('target').value,qty=el('quantity').valueAsNumber,date=el('date').value,place=el('place').value.trim();
    const saleable=el('saleable')?.valueAsNumber??null,egg=el('egg')?.valueAsNumber??null,other=el('other')?.valueAsNumber??null;
    if(!el('confirmMove').checked)return out.textContent='Confirm that the chicks are not already recorded at the destination.';
    if(!canWrite(to)||!pos(qty)||qty>max||!place||!valid(date)||date>day()||date<harvestDate||
       (saleable!==null&&(!pos(saleable)||qty>saleable||saleable>max))||
       (el('egg')&&(!Number.isFinite(egg)||egg<0))||(el('other')&&(!Number.isFinite(other)||other<0))){
       out.textContent='Check the location, date, costs and the number of chicks available.';return;
    }
    button.disabled=true;out.textContent='';
    try{
      const {data,error}=await supabaseClient.rpc('technestus_move_chicks',{p_id:moveId,p_from:m,p_source:String(id),p_to:to,p_quantity:qty,p_date:date,p_place:place,p_saleable:saleable,p_egg_cost:egg,p_other_cost:other});
      if(owner!==sessionUser?.id)return;
      if(data?.status==='conflict')return out.textContent='The movement could not be confirmed. Refresh and check the movement history.';
      if(error||data?.status!=='ok'){
        const messages=['This month is closed','Not enough saleable','Source batch','Record the actual hatch','Enter the total saleable','Enter a verified egg','Move chicks into Brooding','Brooding count','Correct the cumulative','Recorded cost','Movement cannot','Movement ID'];
        return out.textContent=messages.some(x=>error?.message?.startsWith(x))?error.message:'The move was not confirmed. Refresh and check the movement history before entering it again.';
      }
      closeModal();
      await refreshFarmRecords(true);await load(true);
      if(owner!==sessionUser?.id)return;
      openModal('Movement recorded','<p>'+text(fmt(qty))+' chicks moved to '+text(stageNames[to])+'. Allocated cost: '+text(cash(data.cost))+'.</p>'+
        '<p><button id="batchDestination" type="button">Open '+text(stageNames[to])+'</button></p>');
      document.querySelector('#batchDestination').onclick=()=>{closeModal();go(to);};
    }catch{if(owner===sessionUser?.id)out.textContent='The move was not confirmed; check history before trying again.';}
    finally{button.disabled=false;}
  };
}
function draw(){
  if(!area()||!canSee())return;
  const header=document.querySelector('#main .head');
  if(!header)return;
  let panel=document.getElementById('batchChainPanel');
  if(!panel){panel=document.createElement('section');panel.id='batchChainPanel';panel.className='panel';header.after(panel);}
  const m=page;
  let contents='',caption='';
  if(m==='hatches'){
    const rows=[...db.hatches].reverse().filter(r=>valid(r.actualHatchDate)&&num(r.hatched)>0).map(r=>{
      const b=basisFor(r.id), available=limits(r,m);
      return '<tr>'+td(r.batch)+td(r.actualHatchDate)+td(fmt(r.hatched))+td(b?fmt(b.saleable):'Confirm on first move')+
        td(b?fmt(b.moved):'0')+td(b?fmt(available):'—')+
        '<td>'+(available>0&&writeAble(m)?action('Move chicks','move',r.id):'')+'</td></tr>';
    }).join('');
    contents=list(['Hatch batch','Actual hatch','Chicks hatched','Saleable total','Moved','Remaining','Action'],rows);
    caption='Record an actual hatch and chick count, then move saleable chicks to Brooding or directly to Bird Stock. Existing stock is not imported or duplicated.';
  } else if(m==='brooding'){
    const rows=[...db.brooding].reverse().filter(r=>r.chainHatchId).map(r=>{
      const from=find('hatches',r.chainHatchId);
      return '<tr>'+td(r.batch)+td(from?.batch||r.chainHatchId)+td(valid(from?.actualHatchDate)?fmt(from.hatched):'—')+td(r.location)+td(fmt(r.current))+td(cash(r.chainInitialCost))+
        '<td>'+(num(r.current)>0&&writeAble(m)?action('Move to Bird Stock','move',r.id):'')+'</td></tr>';
    }).join('');
    contents=list(['Brooding batch','Hatch batch','Source chicks hatched','Location','Live in brooding','Cost carried in','Action'],rows);
    caption='Record feed, medication, other costs and live count in the Brooding record before moving chicks.';
  } else {
    const salesAllowed=canView('sales'), salesBy=new Map();
    if(salesAllowed)for(const sale of db.sales){
      if(!sale.farmStockId||!num(sale.farmChicksSold))continue;
      const key=String(sale.farmStockId),a=salesBy.get(key)||{sold:0,margin:0};
      a.sold+=num(sale.farmChicksSold);a.margin+=num(sale.farmChicksSold)*num(sale.unitPrice)-num(sale.farmBirdCost);
      salesBy.set(key,a);
    }
    const rows=[...db.birds].reverse().filter(r=>r.chainHatchId).map(r=>{
      const h=find('hatches',r.chainHatchId), sold=salesBy.get(String(r.id));
      return '<tr>'+td(r.batch)+td(h?.batch||r.chainHatchId)+td(r.hatchDate)+td(r.location)+td(fmt(r.quantity))+td(cash(r.unitCost))+
        (salesAllowed?td(fmt(sold?.sold))+td(sold?cash(sold.margin):'—'):'')+'</tr>';
    }).join('');
    contents=list(['Bird batch','Hatch batch','Actual hatch','Location','On hand','Cost per chick',...(salesAllowed?['Sold from batch','Farm gross margin']:[])],rows);
    caption='Linked stock carries its original hatch date and unit cost. Farm gross margin uses linked farm birds sold, before delivery and other order expenses.';
  }
  const summaries=(state.result?.recent??[]).filter(x=>x.from_module===m||x.to_module===m).slice(0,8).map(x=>{
    const h=find('hatches',x.hatch_id);
    return '<tr>'+td(h?.batch||x.hatch_id)+td(stageNames[x.from_module]+' → '+stageNames[x.to_module])+td(x.moved_on)+td(fmt(x.quantity))+td(cash(x.value))+td(x.destination)+'</tr>';
  }).join('');
  panel.innerHTML='<div class="toolbar"><h3>Linked chick batches</h3>'+action('Refresh movements','refresh')+'</div><p class="muted">'+text(caption)+'</p>'+
    (!enabled?'<p class="note">Preview is read-only. No live chick movements can be recorded here.</p>':'')+
    (state.error?'<p class="note" role="status">'+text(state.error)+'</p>':state.busy&&!state.result?'<p role="status">Loading movement records…</p>':'')+
    contents+(summaries?'<details style="margin-top:.8rem"><summary>Recent related movements</summary>'+list(['Hatch batch','Movement','Date','Chicks','Cost moved','Location'],summaries)+'</details>':'');
  panel.querySelectorAll('[data-chain]').forEach(b=>{b.onclick=()=>b.dataset.chain==='move'?goMove(m,b.dataset.id):load(true);});
}
const oldRender=render;
render=function(){
  const id=sessionUser?.id??null;
  if(state.owner!==id)Object.assign(state,{owner:id,result:null,ready:false,busy:false,error:'',time:0,generation:state.generation+1});
  const out=oldRender();
  if(area()&&canSee()){draw();void load();}
  return out;
};
window.addEventListener('technestus-hatch-corrected',()=>{state.time=0;state.generation++;state.busy=false;state.result=null;state.ready=false;if(area()&&canSee()){draw();void load(true);}});
setInterval(()=>{if(area()&&canSee()&&!document.hidden&&!document.querySelector('#modal.show'))void load();},30000);
})();
