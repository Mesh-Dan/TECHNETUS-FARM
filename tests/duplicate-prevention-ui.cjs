const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const script=fs.readFileSync('public/duplicate-review.js','utf8');
const win=new JSDOM('<main></main>',{runScripts:'outside-only'}).window;
const host=win.document.querySelector('main');
let modal, access=new Set(['investors','hatches','eggs']);
win.reports=m=>{m.innerHTML='<div class="head"></div>'};
win.canView=m=>access.has(m);
win.esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
win.openModal=(_,html)=>modal=html;
win.db={
 investors:[{id:1,name:'First <script>',phone:'0722 000 000'},{id:2,name:'Second',phone:'+254722000000'}],
 customers:[{id:1,name:'First',phone:'0722000000'}],
 hatches:[{id:4,batch:'TG004',eggsSet:120}],
 eggs:[{id:5,batch:'TCEG-001',date:'2026-12-01',source:'Example',breed:'Sasso',quantity:100,unitCost:30}],
 sales:[{id:6,customer:'Demo',date:'2026-12-01',quantity:10,total:1000,invoice:'TINV-01'}],
 invoices:[{id:7,customer:'Demo',date:'2026-12-01',quantity:10,amount:1000,number:'TINV-01'}]
};
win.eval(script);
const model=win.TechnestusDuplicates;
win.reports(host);
host.querySelector('#tn-duplicate-review').click();
assert.match(modal,/Same contact phone/);assert.match(modal,/TG004/);assert.match(modal,/&lt;script&gt;/);
assert.doesNotMatch(modal,/TINV-01/); // only authorized loaded sections
assert.equal(model.groups(win.db).filter(r=>r.label.includes('quantity and amount')).length,0,'linked invoice and sale are not duplicates');
const egg2={...win.db.eggs[0],batch:'',id:6};
let asked=''; const decline=x=>{asked=x;return false;};
assert.equal(model.confirmSave(win.db,'eggs',egg2,null,decline),false);assert.match(asked,/TCEG-001/);
asked='';assert.equal(model.confirmSave(win.db,'eggs',{...egg2,quantity:101},null,decline),true);assert.equal(asked,'');
assert.equal(model.confirmSave(win.db,'birds',{id:11},null,decline),false);assert.match(asked,/use Move chicks/);
const separate={...win.db.sales[0],id:19,invoice:''};
assert.equal(model.confirmSave(win.db,'sales',separate,null,decline),false);assert.match(asked,/choose its invoice/);
const booking={id:'B101',stage:'open',customer:'Demo',date:'2026-12-01',quantity:10,price:100};
assert.equal(model.bookingMatch([booking],{...booking,customer:' Demo '},'B102').id,'B101');
assert.equal(model.bookingMatch([booking],booking,'B101'),undefined);
assert.equal(model.bookingMatch([{...booking,stage:'cancelled'}],booking,'B102'),undefined);
win.close();
console.log('Duplicate review UI: exact/near matching, linked transactions excluded, authorized sections, safe rendering, and confirmation before new birds.');
