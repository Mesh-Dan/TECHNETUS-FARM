const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../dist/');
const html = fs.readFileSync(root + 'index.html', 'utf8');
const asset = '/images/technestus-logo.jpeg';
const logo = 'https://erp-preview.example.test' + asset;
const captures = [], slot = {};
const ctx = vm.createContext({
  location: {href: 'https://erp-preview.example.test/?batch=hatches.1'},
  alert(msg) { throw Error(msg); },
  document: {
    head: {append(style) { this.css = style.textContent; }},
    createElement: () => ({}),
    getElementById: id => id === 'tn-standard-letterhead' ? slot : null,
  },
  URL, render() {},
  window: {open: () => ({document: {open() {}, write: s => captures.push(s), close() {}}})},
  db: {},
  ledger: () => [],
  balances: () => ({}),
  cash: n => 'KSh ' + n,
  esc: s => String(s),
  openModal: (_, s) => captures.push(s),
});
vm.runInContext(fs.readFileSync(root + 'print-letterhead.js', 'utf8'), ctx);
const {window: w} = ctx;
const expectSingleLogo = content => {
  assert.equal(content.split(logo).length - 1, 1);
  assert.match(content, /Technestus Investment Farm/);
  assert.match(content, /Possibilities Ahead/);
  assert.doesNotMatch(content, /dova-logo/);
};
assert.match(html, /<div id="tn-standard-letterhead"><\/div><main id="main">/);
expectSingleLogo(slot.innerHTML);
expectSingleLogo(w.TechnestusLetterhead.markup('compact'));
assert.match(w.TechnestusLetterhead.markup('compact'), /width="27"/);
assert.doesNotMatch(w.TechnestusLetterhead.markup('compact'), /Tel:/);
assert.match(ctx.document.head.css, /body:has\(#modal\.show \.doc\) > \.layout/);
assert.match(ctx.document.head.css, /@media print/);

ctx.db = {
  investments: [{id:1, agreementId:'AGR-TEST', investorId:'TEST'}],
  repayments: [{id:1, agreementId:'AGR-TEST', paymentId:'REPAY-TEST'}],
  investors: [{investorId:'TEST', name:'Fixture Investor'}],
  hatches: [{id:1,batch:'BATCH-TEST',eggsSet:100,hatched:85}],
  invoices: [{id:1, number:'INV-TEST', customer:'Fixture Buyer', date:'2026-12-09', item:'Chicks', quantity:12, unitPrice:100, amount:1200}],
  receipts: [{id:1, number:'RCT-TEST', customer:'Fixture Buyer', date:'2026-12-09', invoice:'INV-TEST', amount:1200}]
};
const driver = html.match(/<!-- TECHNESTUS AUTOMATIC DOCUMENT PRINTING -->\s*<script>([\s\S]*?)<\/script>/)[1];
vm.runInContext(driver, ctx);
for (const [key, marker] of [
  ['printInvestmentAgreement','AGR-TEST'], ['printRepaymentAcknowledgement','REPAY-TEST'],
  ['printHatchReport','BATCH-TEST'], ['printFarmInvoice','INV-TEST'],
  ['printFarmReceipt','RCT-TEST'], ['printFarmFinancialReport','General Ledger Summary']
]) {
  w[key](1);
  const output = captures.pop();
  expectSingleLogo(output);
  assert.ok(output.indexOf(logo) < output.indexOf(marker));
}
vm.runInContext(html.match(/function printDoc\(p,id\)\{[^\n]+/)[0], ctx);
for(const recordType of ['invoices','receipts','repayments']){
  ctx.printDoc(recordType,1);
  expectSingleLogo(captures.pop());
}
assert.match(fs.readFileSync(root + 'batch-sales-ui.js','utf8'),/TechnestusLetterhead\?\.markup\(\)/);
assert.match(fs.readFileSync(root + 'qr-batches.js','utf8'),/TechnestusLetterhead\?\.markup\('compact'\)/);
assert.match(fs.readFileSync(root + 'ifrs-smes.js','utf8'),/window\.print\(\)/);
assert.ok(fs.existsSync(root + asset));
assert.ok(fs.readFileSync(root+"service-worker.js","utf8").includes("'."+asset+"'"));
console.log('PASS: six popup print templates, three on-page document types, and the shared report and QR letterhead paths.');
