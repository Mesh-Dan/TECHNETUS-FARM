'use strict';
(function(M){
  'use strict';
  const fmt=c=>cash(c/100);
  const notes=new Map(); let active=false,lastUser=null;
  let dates;
  const adjustments={
    depr:{title:'Incubator and equipment depreciation',note:'Straight-line estimate. Enter the months in use up to the reporting date, not the months since purchase. Review useful life, residual value and impairment separately.',fields:['Equipment cost (KSh)','Residual value (KSh)','Useful life (months)','Months in use to date','Accumulated depreciation already posted (KSh)']},
    bio:{title:'Live birds: fair-value remeasurement',note:'Use this for a flock already recorded in Biological assets. Use dated market evidence for the same class and age of birds. Fair value less costs to sell is required when readily determinable without undue cost or effort. This does not transfer birds into or out of inventory.',fields:['Live birds at reporting date','Market value per bird (KSh)','Total costs to sell (KSh)','Current carrying value for this flock (KSh)']},
    cost:{title:'Live birds: cost-model write-down',note:'Only when fair value is not readily determinable without undue cost or effort. Use supported cost less accumulated depreciation and impairment. This tool proposes a write-down only; it does not book initial cost or reverse past impairment.',fields:['Supported cost (KSh)','Total depreciation required (KSh)','Total impairment required (KSh)','Current carrying value for this flock (KSh)']},
    interest:{title:'Investor loan interest correction',note:'Use the agreement’s reviewed effective-interest schedule through the reporting date. Compare cumulative expense with cumulative expense already posted, not with interest still payable. For closed years, have your accountant decide whether to restate opening figures instead.',fields:['Cumulative interest expense per reviewed schedule (KSh)','Cumulative interest expense already posted (KSh)']}
  };
  function draftTransactions(){
    return [...operatingJournal(),...db.journals.flatMap(j=>{
      const lines=(j.lines||[]).filter(l=>M.cc(l.debit)>0||M.cc(l.credit)>0);
      const dr=lines.find(l=>M.cc(l.debit)>0&&M.cc(l.credit)===0);
      const cr=lines.find(l=>M.cc(l.credit)>0&&M.cc(l.debit)===0);
      return lines.length===2&&dr&&cr&&M.cc(dr.debit)===M.cc(cr.credit)?[{date:j.date,dr:dr.account,cr:cr.account,amount:dr.debit,source:'Manual journal'}]:[];
    })];
  }
  function summary(node,period){
    const t=draftTransactions(),all=ledger(),p=M.statements(ACCOUNT_LIST,all,t,period.from,period.to);
    const pf=M.prior(p.from),pt=M.prior(p.to),q=M.statements(ACCOUNT_LIST,all,t,pf,pt);
    const overlap=pf===p.from||pt>=p.from;
    const noPrior=!all.some(l=>M.cleanDate(l.date)&&l.date<=pt);
    const r=(label,a,b)=>`<tr><th scope="row">${esc(label)}</th><td>${fmt(a)}</td><td>${noPrior||overlap?'—':fmt(b)}</td></tr>`;
    const table=(title,body)=>`<section class="panel"><h3>${title}</h3><div class="scroll"><table><thead><tr><th>Item</th><th>Current</th><th>Comparative</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
    const lines=(type,periodOnly=false)=>ACCOUNT_LIST.filter(x=>x[2]===type).map(([code,name])=>{
      const sign=['Asset','Expense'].includes(type)?1:-1;
      const v=d=>sign*((d.end[code]||0)-(periodOnly?d.start[code]||0:0));
      return v(p)||v(q)?r(name,v(p),v(q)):'';
    }).join('');
    const c=(label,k)=>r(label,p[k],q[k]);
    const flow=(label,k)=>r(label,p.flows[k],q.flows[k]);
    const notesId=sessionUser?.id;
    const promptText=notes.get(notesId)||'';
    node.innerHTML=`<p><strong>Technestus Farm ERP • Draft • KSh</strong><br>Current: ${esc(p.from)} to ${esc(p.to)}. Comparative: ${esc(pf)} to ${esc(pt)}.</p>
    <div class="note">${noPrior?'No prior ledger data found: comparative values are not shown. ':''}${overlap?'Choose a period of up to one year for non-overlapping comparatives. ':''}${p.excluded?esc(p.excluded)+' ledger lines without valid dates or mapped accounts are excluded. ':''}${p.reviewCount||p.unreconciled?'Cash movements need classification or reconciliation. ':''}Reconcile cash, bank and M‑Pesa to source statements and review opening balances before relying on this draft.</div>
    ${table('Statement of profit or loss (draft)',lines('Income',true)+c('Total income','revenue')+lines('Expense',true)+c('Total expenses','expenses')+c('Profit / loss','profit'))}
    ${table('Statement of financial position (draft)',lines('Asset')+c('Total assets','assets')+lines('Liability')+c('Total liabilities','liabilities')+lines('Equity')+c('Cumulative earnings from posted records','closingResult')+c('Total equity','closingEquity')+r('Assets less liabilities and equity (check)',p.assets-p.liabilities-p.closingEquity,q.assets-q.liabilities-q.closingEquity))}
    ${table('Statement of changes in equity (draft)',c('Opening equity','openingEquity')+c('Owner capital movement','contributions')+r('Drawings (reduction)',-p.drawings,-q.drawings)+c('Period profit / loss','profit')+r('Other equity movements (review)',p.closingEquity-p.openingEquity-p.contributions+p.drawings-p.profit,q.closingEquity-q.openingEquity-q.contributions+q.drawings-q.profit)+c('Closing equity','closingEquity'))}
    ${table('Statement of cash flows (draft)',c('Opening cash and cash equivalents','openingCash')+flow('Net operating cash flow','operating')+flow('Net investing cash flow','investing')+flow('Net financing cash flow','financing')+flow('Unclassified cash movements','review')+c('Unreconciled ledger difference','unreconciled')+c('Closing cash and cash equivalents','closingCash'))}
    <section class="panel"><h3>Draft notes and year-end checks</h3>
      <p>Cash flows use a direct ledger-based classification. Transfers between cash accounts are excluded. Loan interest paid is included in operating cash flows. Verify classifications, balances and the policy before use. Figures are not bank-reconciled.</p>
      <p>Complete the accounting policies, livestock valuation evidence, equipment and debt schedules, current/non-current split, tax and other disclosures separately. Do not add an IFRS compliance statement until the complete accounts have been reviewed.</p>
      <label class="noprint" for="ifrsNotes">Working notes for this printout (not saved)</label><textarea class="noprint" id="ifrsNotes" rows="4" placeholder="Basis of preparation, significant estimates, measurement policies and disclosures to review">${esc(promptText)}</textarea><p id="ifrsPrintNotes" style="white-space:pre-wrap">${esc(promptText)}</p>
    </section>`;
    const box=node.querySelector('#ifrsNotes'), displayed=node.querySelector('#ifrsPrintNotes');
    displayed.hidden=true;
    box.oninput=()=>{notes.set(notesId,box.value);displayed.textContent=box.value;};
  }
  function calculate(form,output){
    const a=adjustments[form.elements.kind.value];
    const fields=[...form.querySelectorAll('[data-ifrs-amount]')].map(x=>x.valueAsNumber);
    const vals=[0,0,0,0,0]; fields.forEach((n,i)=>vals[i]=n);
    const m=M.adjustment(form.elements.kind.value,...vals);
    output.replaceChildren();
    if(!m){output.textContent='Check the amounts. The inputs do not support this adjustment.';return;}
    if(m.delta===0){output.textContent='No adjustment needed for these inputs.';return;}
    const text=document.createElement('p');
    text.textContent='Suggested entry: Debit '+acctMap[m.debit][1]+'; credit '+acctMap[m.credit][1]+'; '+fmt(Math.abs(m.delta))+'. Nothing has been posted.';
    output.append(text);
    if(!canWrite('journals'))return;
    const b=document.createElement('button');b.type='button';b.textContent='Review in journal';
    const date=form.elements.adjDate.value, ref=form.elements.adjRef.value.trim();
    const kind=form.elements.kind.value, reviewer=sessionUser?.id;
    b.onclick=()=>{
      if(sessionUser?.id!==reviewer||!canWrite('journals'))return;
      const key='IFRS-'+kind.toUpperCase()+'-'+date+'-'+ref;
      if(!ref||!M.cleanDate(date))return alert('Enter a posting date and a source reference.');
      if(db.journals.some(j=>j.reference===key))return alert('This adjustment reference and date already exist. Review the original entry first.');
      newJournal();
      const j=document.querySelector('#mbody form');
      if(!j)return;
      const f=j.elements;
      f.date.value=date;f.reference.value=key;f.description.value=a.title+' | '+ref;
      f.debitAccount.value=m.debit;f.creditAccount.value=m.credit;
      f.amount.value=(Math.abs(m.delta)/100).toFixed(2);
    };
    output.append(b);
  }
  function workspace(){
    const main=document.getElementById('main');
    const now=today();
    dates??={from:now.slice(0,4)+'-01-01',to:now};
    main.innerHTML=`<div class="head noprint"><div><h2>IFRS for SMEs</h2><p>Draft statements and reviewed year-end adjustments</p></div><div class="toolbar"><button id="ifrsBack" type="button" class="secondary">Back to Accounting</button><button id="ifrsPrint" type="button">Print draft statements</button></div></div>
      <style>@media print{#ifrsPrintNotes[hidden]{display:block!important}#ifrsStatements table{min-width:0}#ifrsStatements .scroll{overflow:visible}#ifrsStatements h3{break-after:avoid}#ifrsStatements tr{break-inside:avoid}}</style>
      <form id="ifrsDates" class="panel noprint"><div class="fields"><div class="field"><label for="ifrsFrom">Period start</label><input id="ifrsFrom" name="from" type="date" required value="${esc(dates.from)}"></div><div class="field"><label for="ifrsTo">Period end</label><input id="ifrsTo" name="to" type="date" required value="${esc(dates.to)}"></div></div><p><button>Update statements</button></p><div id="ifrsDateError" role="status"></div></form>
      <details class="panel noprint"><summary><strong>Year-end adjustment workbench</strong></summary><p>Calculations only. Review the proposed entry before posting it, and keep the source record. These tools do not change your existing records automatically.</p>
      <form id="ifrsAdjust"><label for="ifrsKind">Adjustment</label><select id="ifrsKind" name="kind">${Object.entries(adjustments).map(([k,d])=>`<option value="${k}">${esc(d.title)}</option>`).join('')}</select>
      <p id="ifrsExplain"></p><div id="ifrsInputs" class="fields"></div>
      <div class="fields"><div><label for="ifrsAdjDate">Posting date</label><input type="date" name="adjDate" id="ifrsAdjDate" value="${esc(dates.to)}" required></div><div><label for="ifrsAdjRef">Source reference (asset, flock or agreement ID)</label><input name="adjRef" id="ifrsAdjRef" maxlength="80" required></div></div>
      <p><button>Calculate adjustment</button></p></form><div id="ifrsSuggestion" role="status"></div></details>
      <div id="ifrsStatements"></div>`;
    const statement=main.querySelector('#ifrsStatements'), form=main.querySelector('#ifrsDates');
    main.querySelector('#ifrsBack').onclick=()=>{active=false;render();};
    main.querySelector('#ifrsPrint').onclick=()=>window.print();
    form.onsubmit=e=>{
      e.preventDefault();
      const {from,to}=form.elements;
      const bad=!M.cleanDate(from.value)||!M.cleanDate(to.value)||from.value>to.value||Number(from.value.slice(0,4))<1901;
      main.querySelector('#ifrsDateError').textContent=bad?'Enter valid dates, with the start on or before the end.':'';
      if(bad)return;
      dates={from:from.value,to:to.value};summary(statement,dates);
      main.querySelector('#ifrsAdjDate').value=dates.to;
      output.replaceChildren();
    };
    const adjust=main.querySelector('#ifrsAdjust'), output=main.querySelector('#ifrsSuggestion');
    const update=()=>{
      const a=adjustments[adjust.elements.kind.value];
      main.querySelector('#ifrsExplain').textContent=a.note;
      main.querySelector('#ifrsInputs').innerHTML=a.fields.map((l,i)=>`<div><label for="ifrsNumber${i}">${esc(l)}</label><input id="ifrsNumber${i}" data-ifrs-amount type="number" min="0" step="${adjust.elements.kind.value==='bio'&&i===0?'1':'0.01'}" required></div>`).join('');
      output.replaceChildren();
    };
    adjust.elements.kind.onchange=update;
    adjust.oninput=()=>output.replaceChildren();
    adjust.onsubmit=e=>{e.preventDefault();calculate(adjust,output);};
    update();summary(statement,dates);
  }
  const previous=accountingPage;
  accountingPage=function(){
    if(!canView('accounting'))return;
    if(lastUser!==sessionUser?.id){lastUser=sessionUser?.id;active=false;dates=undefined;notes.clear();}
    if(active)return workspace();
    previous();
    const toolbar=document.querySelector('#main .head .toolbar');
    if(!toolbar)return;
    const b=document.createElement('button');b.type='button';b.textContent='IFRS for SMEs';b.onclick=()=>{if(canView('accounting')){active=true;render();}};
    toolbar.prepend(b);
  };
})((function(){
  const cc=x=>Math.round(Number(x)*100)||0;
  const empty=()=>({operating:0,investing:0,financing:0,review:0});
  const cashCode=a=>a==='1000'||a==='1010';
  const cleanDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
  function prior(d){
    const [y,m,day]=d.split('-').map(Number);
    const last=new Date(Date.UTC(y-1,m,0)).getUTCDate();
    return String(y-1).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0');
  }
  function statements(accounts,entries,transactions,from,to) {
    const start={},end={},flows=empty();let excluded=0,reviewCount=0;
    const known=new Set(accounts.map(a=>a[0]));
    for(const row of entries){
      if(!cleanDate(row.date)||!known.has(row.account)){excluded++;continue;}
      if(row.date>to)continue;
      const val=cc(row.debit)-cc(row.credit);
      end[row.account]=(end[row.account]||0)+val;
      if(row.date<from)start[row.account]=(start[row.account]||0)+val;
    }
    const sum=(b,t)=>accounts.filter(x=>x[2]===t).reduce((s,x)=>s+(b[x[0]]||0),0);
    const period=t=>sum(end,t)-sum(start,t);
    const profit=-period('Income')-period('Expense');
    const equity=b=>-sum(b,'Equity')-sum(b,'Income')-sum(b,'Expense');
    const bank=b=>(b['1000']||0)+(b['1010']||0);
    for(const t of transactions){
      if(!cleanDate(t.date)||t.date<from||t.date>to)continue;
      const dr=cashCode(t.dr),cr=cashCode(t.cr);
      if(dr===cr)continue;
      const offset=dr?t.cr:t.dr;
      const group=offset==='1300'?'investing':
        ['2100','2200','3000','3100'].includes(offset)?'financing':
        ['1100','1200','1400','4000','4100','5000','5100','5200','5300','5400','5500','5600','5800','2110','2160'].includes(offset)||t.source==='Expense'?'operating':'review';
      flows[group]+=(dr?1:-1)*cc(t.amount);
      if(group==='review')reviewCount++;
    }
    const openingCash=bank(start),closingCash=bank(end);
    const classified=Object.values(flows).reduce((a,b)=>a+b,0);
    return {start,end,from,to,openingCash,closingCash,flows,reviewCount,excluded,
      unreconciled:closingCash-openingCash-classified,
      assets:sum(end,'Asset'),liabilities:-sum(end,'Liability'),
      revenue:-period('Income'),expenses:period('Expense'),profit,
      openingEquity:equity(start),closingEquity:equity(end),
      contributions:-(end['3000']||0)+(start['3000']||0),
      drawings:(end['3100']||0)-(start['3100']||0),
      closingResult:-sum(end,'Income')-sum(end,'Expense')};
  }
  function adjustment(kind,a,b,c,d,e=0){
    if([a,b,c,d,e].some(n=>!Number.isFinite(n)||n<0))return null;
    let net, pos;
    if(kind==='depr'){if(!c||b>a)return null;net=Math.round((cc(a)-cc(b))*Math.min(d,c)/c);pos=['5900','1310'];}
    else if(kind==='bio'){if(!Number.isInteger(a)||cc(c)>a*cc(b))return null;net=a*cc(b)-cc(c);pos=['1210','4200'];}
    else if(kind==='cost'){if(cc(b)+cc(c)>cc(a))return null;net=cc(a)-cc(b)-cc(c);pos=['1210','5910'];if(net>cc(d))return null;}
    else if(kind==='interest'){net=cc(a);pos=['5800','2110'];}
    else return null;
    const delta=net-cc(kind==='interest'?b:kind==='depr'?e:d);
    if(!Number.isSafeInteger(net)||!Number.isSafeInteger(delta))return null;
    return {target:net,delta,debit:pos[delta>=0?0:1],credit:pos[delta>=0?1:0]};
  }
  return {cc,cleanDate,prior,statements,adjustment};
})());

