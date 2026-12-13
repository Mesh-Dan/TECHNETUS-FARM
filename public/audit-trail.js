(() => {
  'use strict';
  const limit=30;
  const modules={incubators:'Incubators',eggs:'Egg batches',hatches:'Hatchery',brooding:'Brooding',birds:'Bird stock',month_end:'Month-end close',batch_movements:'Chick movements',mortality:'Mortality',customers:'Customers',sales:'Sales',reservations:'Reservations',expenses:'Expenses',investors:'Investors',investments:'Agreements',repayments:'Repayments',invoices:'Invoices',receipts:'Receipts',journals:'Journal entries',payables:'Supplier bills'};
  const actions={create:'Created',update:'Edited',delete:'Deleted'};
  const dateFormatter=new Intl.DateTimeFormat('en-KE',{timeZone:'Africa/Nairobi',dateStyle:'medium',timeStyle:'short'});
  const blank=()=>({module:'',action:'',from:'',to:'',record:''});
  const state={uid:null,ticket:0,filters:blank(),rows:[],busy:false,error:'',started:false,more:false,detail:0};
  const canAudit=()=>!!sessionUser&&userProfile?.active===true&&['super_admin','admin'].includes(userProfile.role);
  const secure=v=>esc(String(v??''));
  const simpleDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const tomorrow=v=>new Date(Date.parse(v)+86400000).toISOString().slice(0,10);
  const toNairobi=v=>isNaN(Date.parse(v))?'Time not recorded':dateFormatter.format(new Date(v));
  const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const secret=k=>/^(password|temp_?password|access_?token|refresh_?token|secret|service_?role_?key|api_?key|authorization|private_?key)$/i.test(k);
  const labels={unitPrice:'Selling price per unit',unitCost:'Unit cost',total:'Sale total',paid:'Amount paid',balance:'Balance due',quantity:'Quantity',eggsSet:'Eggs set',hatched:'Chicks hatched',stage:'Booking status',actualHatchDate:'Actual hatch date',updated_at:'Updated at'};
  const label=k=>labels[k]||String(k).replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
  function canonical(v){
    if(Array.isArray(v))return v.map(canonical);
    if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
    return v;
  }
  function showValue(v){
    if(v===undefined||v===null)return '—';
    if(v==='')return '(empty)';
    if(typeof v==='boolean')return v?'Yes':'No';
    if(typeof v==='object')return JSON.stringify(v,(k,x)=>secret(k)?'[Hidden]':x,2);
    return String(v);
  }
  function displayChange(oldValue,newValue,action){
    const before=obj(oldValue)?oldValue:{},after=action==='delete'?{}:obj(newValue)?newValue:{};
    const keys=[...new Set([...Object.keys(before),...Object.keys(after)])];
    const differences=keys.filter(k=>!secret(k)&&JSON.stringify(canonical(before[k]))!==JSON.stringify(canonical(after[k])));
    if(!differences.length)return '<p class="muted">No visible field differences were recorded for this entry.</p>';
    return '<div class="scroll"><table class="audit-diff"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>'+
      differences.map(k=>'<tr><th scope="row">'+secure(label(k))+'</th><td><pre>'+secure(showValue(before[k]))+'</pre></td><td><pre>'+secure(showValue(after[k]))+'</pre></td></tr>').join('')+'</tbody></table></div>';
  }
  function clearFor(uid){
    if(state.uid===uid)return;
    const detail=state.detail+1,ticket=state.ticket+1;
    Object.assign(state,{uid,detail,ticket,filters:blank(),rows:[],busy:false,error:'',started:false,more:false});
    if(document.querySelector('#auditDetail'))closeModal();
  }
  const present=()=>canAudit()&&page==='audit';
  async function readPage(append){
    if(!present()||!supabaseClient||state.busy)return;
    const user=sessionUser.id, ticket=++state.ticket;
    const keep=()=>present()&&sessionUser.id===user&&ticket===state.ticket;
    state.started=true;state.busy=true;state.error='';
    if(!append){state.rows=[];state.more=false;}
    draw();
    try{
      const f=state.filters;
      let query=supabaseClient.from('audit_log').select('id,actor,module,record_id,action,occurred_at').order('id',{ascending:false}).limit(limit+1);
      if(append&&state.rows.length)query=query.lt('id',state.rows.at(-1).id);
      if(f.module)query=query.eq('module',f.module);
      if(f.action)query=query.eq('action',f.action);
      if(f.record)query=query.eq('record_id',f.record);
      if(f.from)query=query.gte('occurred_at',f.from+'T00:00:00+03:00');
      if(f.to)query=query.lt('occurred_at',tomorrow(f.to)+'T00:00:00+03:00');
      const {data,error}=await query;
      if(!keep())return;
      if(error||!Array.isArray(data))throw Error('load failed');
      const fetched=data.slice(0,limit);
      const actorIds=[...new Set(fetched.map(x=>x.actor).filter(x=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x)))];
      let names=new Map();
      if(actorIds.length){
        try{
          const p=await supabaseClient.from('profiles').select('id,full_name,role').in('id',actorIds);
          if(!p.error&&Array.isArray(p.data))names=new Map(p.data.map(row=>[row.id,row.full_name||row.role]));
        }catch{/* Keep already loaded events even when names are unavailable. */}
      }
      if(!keep())return;
      state.rows=[...state.rows,...fetched.map(row=>({...row,actorName:names.get(row.actor)||(row.actor?'User '+String(row.actor).slice(-8):'Not recorded')}))];
      state.more=data.length>limit;
    }catch{if(keep())state.error='Audit history couldn’t load. Check your connection and refresh.';}
    finally{
      if(ticket===state.ticket&&state.uid===user){
        state.busy=false;
        if(present()){if(!keep())return;draw();}
      }
    }
  }
  async function view(id){
    const row=state.rows.find(r=>String(r.id)===String(id));
    if(!present()||!row)return;
    const stamp=++state.detail,owner=sessionUser.id;
    openModal('Audit details','<div id="auditDetail"><p role="status">Loading the original change…</p></div>');
    const detail=document.querySelector('#auditDetail');
    const active=()=>present()&&sessionUser.id===owner&&stamp===state.detail&&detail.isConnected&&document.querySelector('#modal')?.classList.contains('show');
    try{
      const {data,error}=await supabaseClient.from('audit_log').select('old_value,new_value').eq('id',row.id).maybeSingle();
      if(!active())return;
      if(error||!data)throw Error('detail unavailable');
      const status=data.new_value?.stage??data.new_value?.status;
      const prior=data.old_value?.stage??data.old_value?.status;
      const cleanup=data.new_value?.testCleanup?.reason;
      const summary=row.action==='delete'?(typeof cleanup==='string'?'Test entry removed. Reason: '+cleanup:'Deleted from active records; the previous values are retained in this history.'):
        status==='cancelled'&&prior!==status?'Cancelled. This record stays visible in the audit trail.':'';
      detail.innerHTML='<p><strong>'+secure(modules[row.module]||row.module)+'</strong> · '+secure(row.record_id)+'</p><p>'+secure(actions[row.action]||row.action)+' by '+secure(row.actorName)+' · '+secure(toNairobi(row.occurred_at))+' EAT</p>'+
        (summary?'<p class="note">'+secure(summary)+'</p>':'')+displayChange(data.old_value,data.new_value,row.action)+
        '<p><button type="button" class="secondary" id="auditSameRecord">Show history for this record</button></p>';
      detail.querySelector('#auditSameRecord').onclick=()=>{
        if(!active())return;closeModal();state.filters={...blank(),module:modules[row.module]?row.module:'',record:String(row.record_id)};void readPage(false);
      };
    }catch{if(active())detail.textContent='Could not load the details. Close this window and try again.';}
  }
  const option=(k,v,current)=>'<option value="'+secure(k)+'" '+(current===k?'selected':'')+'>'+secure(v)+'</option>';
  function draw(){
    if(!present())return;
    const main=document.getElementById('main'),f=state.filters;
    const rows=state.rows.map(r=>'<tr><td>'+secure(toNairobi(r.occurred_at))+'</td><td>'+secure(r.actorName)+'</td><td>'+secure(modules[r.module]||r.module)+'</td><td>'+secure(r.record_id)+'</td><td>'+secure(actions[r.action]||r.action)+'</td><td><button type="button" class="secondary" data-audit-id="'+secure(r.id)+'">See change</button></td></tr>').join('');
    main.innerHTML='<div class="head"><div><h2>Audit Trail</h2><p class="muted">Who changed what and when · Kenya time</p></div><button type="button" class="secondary" id="auditRefresh">Refresh audit trail</button></div>'+
      '<p class="note">Read-only history of changes logged by the ERP. Corrections and deletions recorded here stay visible. Older device-only records and activity not captured by logging cannot be reconstructed.</p>'+
      '<form id="auditFilter" class="panel"><div class="fields"><div><label for="auditModule">Section</label><select name="module" id="auditModule">'+option('','All sections',f.module)+Object.entries(modules).map(([k,v])=>option(k,v,f.module)).join('')+'</select></div>'+
      '<div><label for="auditAction">Action</label><select name="action" id="auditAction">'+option('','All actions',f.action)+Object.entries(actions).map(([k,v])=>option(k,v,f.action)).join('')+'</select></div>'+
      '<div><label for="auditFrom">From date</label><input type="date" id="auditFrom" name="from" value="'+secure(f.from)+'"></div><div><label for="auditTo">To date</label><input type="date" id="auditTo" name="to" value="'+secure(f.to)+'"></div>'+
      '<div class="field wide"><label for="auditRecord">Exact record ID (optional)</label><input name="record" id="auditRecord" maxlength="120" value="'+secure(f.record)+'"></div></div><p class="toolbar"><button>Apply filters</button><button type="button" class="secondary" id="auditClear">Clear filters</button></p><p id="auditFormError" role="alert"></p></form>'+
      '<div id="auditStatus" role="status">'+(state.busy?'Loading audit history…':state.error?secure(state.error):state.rows.length?state.rows.length+' event(s) loaded.':'No audit events match.')+'</div>'+
      (rows?'<section class="panel scroll"><table><thead><tr><th>When</th><th>Changed by</th><th>Section</th><th>Record ID</th><th>Action</th><th>Details</th></tr></thead><tbody>'+rows+'</tbody></table></section>':'')+
      (state.more&&!state.busy?'<button type="button" class="secondary" id="auditMore">Load older changes</button>':'');
    const form=main.querySelector('#auditFilter');
    form.onsubmit=e=>{
      e.preventDefault();if(state.busy||!present())return;
      const next=Object.fromEntries(new FormData(form));
      next.record=next.record.trim();
      if((next.from&&!simpleDate(next.from))||(next.to&&!simpleDate(next.to))||(next.from&&next.to&&next.from>next.to)){
        main.querySelector('#auditFormError').textContent='Choose a valid date range.';return;
      }
      state.filters=next;void readPage(false);
    };
    main.querySelector('#auditClear').onclick=()=>{if(!state.busy){state.filters=blank();void readPage(false);}};
    main.querySelector('#auditRefresh').onclick=()=>void readPage(false);
    main.querySelector('#auditMore')?.addEventListener('click',()=>void readPage(true));
    main.querySelectorAll('[data-audit-id]').forEach(e=>{e.onclick=()=>void view(e.dataset.auditId);});
  }
  const baseGo=go,baseRender=render,baseNav=nav;
  go=function(route){
    if(route!=='audit'){if(page==='audit'){state.ticket++;state.detail++;state.busy=false;state.started=false;}return baseGo(route);}
    if(!canAudit())return alert('Only an administrator can view the audit trail.');
    page='audit';render();
  };
  nav=function(){
    baseNav();
    if(!canAudit())return;
    const el=document.createElement('button');el.type='button';el.textContent='🧾 Audit Trail';
    if(page==='audit')el.className='active';
    el.onclick=()=>go('audit');
    document.getElementById('nav')?.append(el);
  };
  render=function(){
    clearFor(sessionUser?.id??null);
    if(page!=='audit')return baseRender();
    if(!canAudit()){page='dashboard';return baseRender();}
    nav();draw();
    if(!state.started)void readPage(false);
  };
})();
