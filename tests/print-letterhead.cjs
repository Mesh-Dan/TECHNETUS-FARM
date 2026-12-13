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
  ledger: () => [{debit: 1234567890.12, credit: 1234567890.12}],
  balances: () => ({
    '1100': {debit: 1234567890.12}, '4000': {credit: 1234567890.12}
  }),
  ACCOUNT_LIST: [
    ['1100', 'Long accounts receivable name for line wrapping', 'Current asset'],
    ['4000', 'Sales from hatchery operations and chick orders', 'Operating income']
  ],
  cash: n => 'KSh ' + n,
  esc: s => String(s),
  openModal: (_, s) => captures.push(s),
});
vm.runInContext(fs.readFileSync(root + 'print-letterhead.js', 'utf8'), ctx);
const {window: w} = ctx;
vm.runInContext(fs.readFileSync(root + 'investor-repayments.js', 'utf8'), ctx);
ctx.TechnestusInvestorRepayments = w.TechnestusInvestorRepayments;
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
  investments: [{id:1, agreementId:'AGR-TEST', investorId:'TEST', totalPayable:11000, outstanding:1000}],
  repayments: [{id:1, agreementId:'AGR-TEST', paymentId:'REPAY-TEST', amount:2000, date:'2026-12-08'},
    {id:2, agreementId:'AGR-TEST', paymentId:'REPAY-LATER', amount:8000, date:'2026-12-09'}],
  investors: [{investorId:'TEST', name:'Fixture Investor'}],
  eggs: [{id:12,batch:'EGG-TEST'}],
  hatches: [{id:1,batch:'BATCH-TEST',eggBatchId:12,eggsSet:100,hatched:85}],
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
  if (key === 'printRepaymentAcknowledgement') {
    assert.match(output, /Balance after this payment[\s\S]*?KSh 9,000.00/);
    assert.match(output, /Current Agreement Balance[\s\S]*?KSh 1,000.00/);
  }
  if (key === 'printHatchReport') assert.match(output,/EGG-TEST/);
  if (key === 'printFarmFinancialReport') {
    assert.match(output, /<col class="tb-money"><col class="tb-money">/);
    assert.match(output, /\.trial-balance \.tb-money \{ width: 22%; \}/);
    assert.match(output, /<thead>[\s\S]*?<th scope="col">Debit<\/th>[\s\S]*?<th scope="col">Credit<\/th>[\s\S]*?<\/thead>/);
    const amount = new Intl.NumberFormat('en-KE', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(1234567890.12);
    assert.equal(output.split('KSh '+amount).length - 1, 4);
  }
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
