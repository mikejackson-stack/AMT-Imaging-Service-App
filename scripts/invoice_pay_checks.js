#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = ['index.html', 'AMT-Imaging-App-standalone.html'].map(function (name) {
  return { name: name, html: fs.readFileSync(path.join(root, name), 'utf8') };
});

function fail(msg) {
  console.error('FAIL: ' + msg);
  process.exit(1);
}

const marker = /\/\/ <invoice-pay-pure>\n([\s\S]*?)\/\/ <\/invoice-pay-pure>/;
const blocks = files.map(function (file) {
  const m = file.html.match(marker);
  if (!m) fail(file.name + ' is missing the invoice-pay-pure block');
  return m[1];
});
if (blocks[0] !== blocks[1]) fail('invoice payment helpers differ between index.html and the standalone file');

files.forEach(function (file) {
  if (/rk_(?:live|test)_[A-Za-z0-9]{10,}/.test(file.html)) fail(file.name + ' contains a Stripe key');
  if (file.html.includes('const STRIPE_KEY')) fail(file.name + ' still hardcodes STRIPE_KEY');
  if (file.html.includes('For questions, contact:')) fail(file.name + ' still adds a contact block to the invoice email');
  if (!file.html.includes("payment_method_types[1]', 'us_bank_account'")) fail(file.name + ' does not request card and ACH on the payment link');
  if (!file.html.includes('openTextInvoice')) fail(file.name + ' has no text-invoice action');
  if (!file.html.includes('id="bankAccountInput"')) fail(file.name + ' is missing bank account settings');
  if (!file.html.includes('sms:')) fail(file.name + ' does not build an sms: link');
});

const backup = path.join(root, '_backups', 'standalone_BACKUP_20260717_092305.html');
if (fs.existsSync(backup)) {
  const text = fs.readFileSync(backup, 'utf8');
  if (/rk_(?:live|test)_[A-Za-z0-9]{10,}/.test(text)) fail('backup HTML still contains a Stripe key');
}

const api = new Function(blocks[0] + '\nreturn { maskLast4, resolveBankSecret, invoiceMoneyPlain, invoiceDateLabel, isStripePayUrl, invoicePaymentLines, buildInvoiceEmailBody, buildInvoiceSmsBody, publicInvoicePayload, encodePublicInvoice, decodePublicInvoice, invoiceSmsHref, invoiceSmsIsIOS, publicInvoiceIdOk, newPublicInvoiceId, shortPublicInvoiceUrl, invoiceViewLink, publicInvoiceFromData, customerWorkOrder, findLinkedJob, linkedPmRecords, publicAttachmentText, pmPublicSummary, pmReportFromRows, publicWorkOrderHtml, invoiceAttachmentSentence, invoiceSmsAttachmentLine, workOrderSheet, workOrderPlainNotes, workOrderCalloutText, workOrderLaborLine, exiiChecklistRows: (typeof exiiChecklistRows === "function" ? exiiChecklistRows : null) };')();

const bank = {
  name: 'Bluevine',
  accountName: 'AMT Imaging Solutions LLC',
  routing: '110000000',
  account: '000111222333',
  wire: '111000025',
  ready: true
};
const inv = {
  num: 'AMT-1042',
  client: 'Harbor Imaging',
  amount: 1860,
  due: '2026-12-31',
  desc: 'GE MRI PM'
};
const pay = 'https://buy.stripe.com/test_placeholder';

if (api.maskLast4('000111222333') !== '\u2022\u2022\u2022\u20222333') fail('maskLast4');
if (api.resolveBankSecret('\u2022\u2022\u2022\u20222333', '000111222333') !== '000111222333') fail('mask round-trip');
if (api.resolveBankSecret('', '000111222333') !== '') fail('clearing a saved account number');
if (api.resolveBankSecret('99998888', '000111222333') !== '99998888') fail('replacing an account number');
if (api.resolveBankSecret('11-00-00000', '') !== '110000000') fail('routing digits');
if (api.invoiceMoneyPlain(1860) !== '$1,860.00') fail('money format');
if (api.invoiceDateLabel('2026-12-31') !== '12/31/2026') fail('date format');
if (api.invoiceDateLabel('') !== 'Net 30') fail('missing due date');
if (!api.isStripePayUrl(pay)) fail('stripe url');
if (api.isStripePayUrl('javascript:alert(1)')) fail('rejected a non-stripe pay url');
if (api.isStripePayUrl('https://evil.example/stripe.com/pay')) fail('rejected a lookalike host');

const both = api.invoicePaymentLines(pay, bank);
if (both[0].indexOf('1. Pay online by card or ACH: ' + pay) !== 0) fail('online pay line');
if (!both.some(function (line) { return line.indexOf('2. Direct bank transfer') === 0; })) fail('bank transfer line');
if (!both.some(function (line) { return line === 'Routing number: 110000000'; })) fail('routing line');
if (!both.some(function (line) { return line === 'Account number: 000111222333'; })) fail('account line');
if (!both.some(function (line) { return line === 'Wire routing number: 111000025'; })) fail('wire line');

const sameWire = api.invoicePaymentLines(pay, Object.assign({}, bank, { wire: '110000000' }));
if (sameWire.some(function (line) { return line.indexOf('Wire routing') === 0; })) fail('wire line should be omitted when it matches ACH routing');

const bankOnly = api.invoicePaymentLines('', bank);
if (bankOnly.some(function (line) { return line.indexOf('Pay online') >= 0; })) fail('online pay line without a key');
if (bankOnly[0].indexOf('Direct bank transfer') < 0) fail('bank-only option');

const none = api.invoicePaymentLines('', { ready: false });
if (none.length) fail('no payment options when nothing is configured');

const view = api.encodePublicInvoice(api.publicInvoicePayload(inv, pay, bank));
if (view.indexOf('https://mikejackson-stack.github.io/AMT-Imaging-Service-App/#inv=') !== 0) fail('customer invoice link');
const back = api.decodePublicInvoice(view.slice(view.indexOf('#')));
if (!back || back.num !== 'AMT-1042' || back.amount !== 1860 || back.bank.account !== '000111222333' || back.payUrl !== pay) {
  fail('customer invoice link did not round-trip');
}
if (back.client !== 'Harbor Imaging' || back.due !== '2026-12-31') fail('customer invoice fields');

const evilJson = JSON.stringify({
  v: 1, n: 'X', c: 'Y', a: 100, due: '2026-01-01', s: '',
  p: 'javascript:alert(1)',
  b: ['Bluevine', 'AMT Imaging Solutions LLC', '110000000', '000111222333', '']
});
const evilB64 = Buffer.from(evilJson, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const evil = api.decodePublicInvoice('#inv=' + evilB64);
if (!evil || evil.payUrl) fail('customer page must drop a non-stripe pay link');
if (!evil.bank || evil.bank.routing !== '110000000') fail('bank details on the customer page');
if (api.decodePublicInvoice('#inv=!!!!') !== null) fail('bad hash should not render');
if (api.decodePublicInvoice('') !== null) fail('empty hash');

const email = api.buildInvoiceEmailBody(inv, 'AMT_Invoice_AMT-1042.pdf', pay, bank, view);
if (!email.endsWith('Thank you for your business!')) fail('email closing');
if (email.indexOf('Thank you for your business!') !== email.lastIndexOf('Thank you for your business!')) fail('email has text after the closing');
if (/754-263-6089|mike\.jackson|For questions, contact/i.test(email)) fail('email still contains the typed signature');
if (email.indexOf('Payment options:') < 0 || email.indexOf(pay) < 0 || email.indexOf('000111222333') < 0) fail('email payment options');
if (email.indexOf(view) < 0) fail('email view link');

const bareEmail = api.buildInvoiceEmailBody(inv, 'f.pdf', '', { ready: false }, '');
if (bareEmail.indexOf('Payment options:') >= 0) fail('email payment section with nothing configured');
if (!bareEmail.endsWith('Thank you for your business!')) fail('bare email closing');
if (/754-263-6089|mike\.jackson|For questions/i.test(bareEmail)) fail('bare email signature');

const sms = api.buildInvoiceSmsBody(inv, pay, bank, view);
if (sms.indexOf('AMT-1042') < 0 || sms.indexOf('$1,860.00') < 0 || sms.indexOf('12/31/2026') < 0) fail('sms amount and due date');
if (sms.indexOf(pay) < 0 || sms.indexOf('000111222333') < 0 || sms.indexOf(view) < 0) fail('sms payment choices');
const short = api.shortPublicInvoiceUrl('Ab3kX9mQ2p');
if (short !== 'https://mikejackson-stack.github.io/AMT-Imaging-Service-App/?i=Ab3kX9mQ2p') fail('short link format: ' + short);
const freshId = api.newPublicInvoiceId();
if (!api.publicInvoiceIdOk(freshId) || freshId.length !== 10) fail('new public id: ' + freshId);
if (!/^https:\/\/mikejackson-stack\.github\.io\/AMT-Imaging-Service-App\/\?i=[0-9A-Za-z]{8,10}$/.test(api.shortPublicInvoiceUrl(freshId))) fail('generated short link');
const smsShort = api.buildInvoiceSmsBody(inv, pay, bank, short);
const smsLines = smsShort.split('\n');
const linkAt = smsLines.indexOf(short);
if (linkAt < 1 || smsLines[linkAt - 1] !== 'AMT Imaging Solutions – Invoice AMT-1042') fail('sms title line above the link: ' + smsLines.slice(linkAt - 1, linkAt + 1).join(' | '));
if (smsShort.indexOf(pay) < 0 || smsShort.indexOf('000111222333') < 0 || smsShort.indexOf('111000025') < 0) fail('short sms still needs the pay link and bank details');
if (api.invoiceViewLink(false, 'Ab3kX9mQ2p', view) !== view) fail('a failed public write falls back to the long link');
if (api.invoiceViewLink(true, 'bad id', view) !== view) fail('a bad id falls back to the long link');
if (api.invoiceViewLink(true, 'Ab3kX9mQ2p', view) !== short) fail('a successful write uses the short link');
const oldParsed = api.decodePublicInvoice(view.slice(view.indexOf('#')));
if (!oldParsed || oldParsed.num !== 'AMT-1042' || oldParsed.amount !== 1860 || oldParsed.bank.account !== '000111222333') fail('old #inv= links still decode');
const bareSms = api.buildInvoiceSmsBody(inv, '', { ready: false }, '');
if (bareSms.indexOf('Pay online') >= 0 || bareSms.indexOf('Routing number') >= 0) fail('sms payment choices with nothing configured');
if (bareSms.indexOf('$1,860.00') < 0) fail('sms still needs the amount');
if (/work order/i.test(bareEmail) || /work order/i.test(bareSms)) fail('an invoice with no linked job mentions a work order');

const linkedJob = {
  id: 'job_secret_id_991',
  site: 'Harbor Imaging',
  contact: 'Pat Ruiz',
  phone: '754-555-0199',
  location: '100 Bay St, Fort Lauderdale, FL',
  modality: 'GE MRI',
  model: 'Signa HDxt',
  serial: 'SN12345',
  field: '1.5T',
  type: 'PM',
  status: 'Completed',
  date: '2026-12-01',
  po: 'WO-8841',
  hours: '3.5',
  miles: '88',
  notes: 'Replaced cold head and verified helium level.',
  parts: 'Cold head P/N 12345',
  createdBy: 'Michael Jackson',
  created: '2026-12-01T15:04:05.000Z'
};
const otherJob = { id: 'job_other', site: 'Other Site', deleted: false };
const deletedJob = { id: 'job_gone', site: 'Gone', deleted: true };
const linkedInv = { num: 'AMT-1042', client: 'Harbor Imaging', amount: 1860, due: '2026-12-31', desc: 'GE MRI PM', jobId: 'job_secret_id_991' };
const unlinkedInv = { num: 'AMT-1042', client: 'Harbor Imaging', amount: 1860, due: '2026-12-31', desc: 'GE MRI PM' };
const pmOnJob = {
  id: 'pm1',
  jobId: 'job_secret_id_991',
  type: 'ge_mri',
  site: 'Harbor Imaging',
  date: '2026-12-01',
  model: 'Signa HDxt',
  wo: 'WO-8841',
  tech: 'Michael Jackson',
  notes: 'Helium at 78%.',
  followup: 'Schedule adsorber at next PM.',
  savedBy: 'internal-only-staff',
  state: { ge_mri: { ge_mri_e6: 'fail', ge_mri_meas_he: '78', ge_mri_a1: 'pass', 'SECRET-KEY': 'do-not-print' } }
};
const pmOther = { id: 'pm2', jobId: 'job_other', type: 'ge_mri', notes: 'Wrong job notes', state: { ge_mri: { ge_mri_a1: 'pass' } } };
const pmDeleted = { id: 'pm3', jobId: 'job_secret_id_991', deleted: true, type: 'ge_mri', notes: 'Deleted checklist' };

if (api.findLinkedJob(unlinkedInv, [linkedJob])) fail('unlinked invoice resolved a job');
if (api.findLinkedJob({ jobId: 'missing' }, [linkedJob])) fail('missing job was treated as linked');
if (api.findLinkedJob({ jobId: 'job_gone' }, [deletedJob])) fail('deleted job was linked');
if (!api.findLinkedJob(linkedInv, [deletedJob, linkedJob])) fail('linked job was not found');
if (api.linkedPmRecords(unlinkedInv, [pmOnJob]).length) fail('unlinked invoice picked up a PM checklist');
if (api.linkedPmRecords(linkedInv, [pmOther, pmDeleted]).length) fail('PM checklist for another job or a deleted checklist was included');
const onlyPm = api.linkedPmRecords(linkedInv, [pmOther, pmDeleted, pmOnJob]);
if (onlyPm.length !== 1 || onlyPm[0].id !== 'pm1') fail('linked PM checklist was not selected');

const wo = api.customerWorkOrder(linkedJob);
if (!wo || wo.site !== 'Harbor Imaging' || wo.date !== '12/01/2026' || wo.type !== 'PM' || wo.status !== 'Completed') fail('work order header');
if (wo.modality !== 'GE MRI' || wo.model !== 'Signa HDxt' || wo.serial !== 'SN12345' || wo.field !== '1.5T') fail('work order system fields');
if (wo.location.indexOf('Fort Lauderdale') < 0 || wo.po !== 'WO-8841' || wo.hours !== '3.5 hrs' || wo.tech !== 'Michael Jackson') fail('work order visit fields');
if (wo.contact !== 'Pat Ruiz' || wo.phone !== '754-555-0199') fail('work order contact stays on the PDF model');
if (wo.notes.indexOf('cold head') < 0 || wo.parts.indexOf('12345') < 0) fail('work order notes and parts');
if (JSON.stringify(wo).indexOf('job_secret_id_991') >= 0 || /miles|mileage/i.test(JSON.stringify(wo))) fail('work order copied the job id or miles');

const noPmText = api.publicAttachmentText(wo, []);
if (noPmText.indexOf('Site: Harbor Imaging') < 0 || noPmText.indexOf('PO / WO: WO-8841') < 0) fail('public work order summary');
if (noPmText.indexOf('754-555-0199') >= 0 || noPmText.indexOf('job_secret_id_991') >= 0 || /miles|mileage/i.test(noPmText)) fail('public work order leaked a private field');
if (/^PM:/m.test(noPmText) || noPmText.indexOf('PM notes') >= 0) fail('work order without a PM checklist invented a PM section');

const pmSummary = api.pmPublicSummary(pmOnJob);
if (!pmSummary || pmSummary.title !== 'GE MRI System PM' || pmSummary.counts !== '1 pass / 1 fail / 0 n/a') fail('PM summary counts: ' + JSON.stringify(pmSummary));
if (pmSummary.notes !== 'Helium at 78%.' || pmSummary.followup.indexOf('adsorber') < 0) fail('PM summary notes');
if (JSON.stringify(pmSummary).indexOf('SECRET-KEY') >= 0 || JSON.stringify(pmSummary).indexOf('internal-only') >= 0) fail('PM summary leaked internal state');
const withPmText = api.publicAttachmentText(wo, [pmSummary]);
if (withPmText.indexOf('PM: GE MRI System PM') < 0 || withPmText.indexOf('1 pass / 1 fail') < 0) fail('public view PM summary');
if (withPmText.indexOf('PM notes: Helium at 78%.') < 0 || withPmText.indexOf('Follow-up: Schedule adsorber') < 0) fail('public view PM notes');
if (withPmText.indexOf('754-555-0199') >= 0 || withPmText.indexOf('SECRET-KEY') >= 0) fail('public PM summary leaked a private field');

const plainPayload = api.publicInvoicePayload(unlinkedInv, pay, bank);
if (Object.prototype.hasOwnProperty.call(plainPayload, 'w')) fail('unlinked invoice payload includes a work order');
const linkedPayload = api.publicInvoicePayload(linkedInv, pay, bank, withPmText);
if (!linkedPayload.w || linkedPayload.w.indexOf('Harbor Imaging') < 0 || linkedPayload.w.indexOf('PM: GE MRI System PM') < 0) fail('linked payload work order');
if (linkedPayload.w.indexOf('754-555-0199') >= 0 || linkedPayload.w.length > 1800) fail('linked payload size or phone');
const linkedBack = api.decodePublicInvoice(api.encodePublicInvoice(linkedPayload).slice(api.encodePublicInvoice(linkedPayload).indexOf('#')));
if (!linkedBack || !linkedBack.workOrder || linkedBack.workOrder.join('\n').indexOf('Work performed: Replaced cold head') < 0) fail('work order did not round-trip');
if (linkedBack.workOrder.join('\n').indexOf('754-555-0199') >= 0) fail('round-trip leaked the phone');
const plainBack = api.decodePublicInvoice(api.encodePublicInvoice(plainPayload).slice(api.encodePublicInvoice(plainPayload).indexOf('#')));
if (!plainBack || (plainBack.workOrder && plainBack.workOrder.length)) fail('unlinked invoice decoded a work order');

const scriptPayload = api.publicInvoiceFromData({ v: 1, n: 'X', c: 'Y', a: 100, due: '', s: '', w: '<script>alert(1)</script>\nPM: GE MRI System PM' });
if (!scriptPayload || scriptPayload.workOrder.join('\n').indexOf('<script>alert(1)</script>') < 0) fail('work order text was not kept as text');

const rows = [
  { section: '1 · Site', kind: 'measure', key: 'he', label: 'Helium level', unit: '%' },
  { section: '3 · Cleaning', kind: 'check', key: 'e6', label: 'Cold head noise/operation acceptable' },
  { section: '3 · Cleaning', kind: 'check', key: 'e9', label: 'Emergency stop buttons tested' },
  { section: '2 · Interview', kind: 'text', key: 'txt_interview', label: 'Issues noted' }
];
const report = api.pmReportFromRows(pmOnJob, rows);
if (!report || report.title !== 'GE MRI System PM') fail('PM report title');
const helium = report.items.filter(function (item) { return item.label === 'Helium level'; })[0];
const cold = report.items.filter(function (item) { return item.label === 'Cold head noise/operation acceptable'; })[0];
const estop = report.items.filter(function (item) { return item.label === 'Emergency stop buttons tested'; })[0];
if (!helium || helium.result !== '78 %') fail('PM reading: ' + JSON.stringify(helium));
if (!cold || cold.result !== 'Fail') fail('PM fail result: ' + JSON.stringify(cold));
if (!estop || estop.result !== '—') fail('unmarked PM item should stay on the report');
if (report.notes.indexOf('78%') < 0 || report.followup.indexOf('adsorber') < 0) fail('PM report notes and follow-up');
if (JSON.stringify(report).indexOf('SECRET-KEY') >= 0 || JSON.stringify(report).indexOf('internal-only') >= 0 || JSON.stringify(report).indexOf('do-not-print') >= 0) fail('PM report leaked internal fields');
const sections = report.items.filter(function (item) { return item.kind === 'section'; }).map(function (item) { return item.label; });
if (sections.indexOf('1 · Site') < 0 || sections.indexOf('3 · Cleaning') < 0) fail('PM sections: ' + sections.join(' | '));
if (sections.indexOf('3 · Cleaning') !== sections.lastIndexOf('3 · Cleaning')) fail('PM section repeated for every item');
if (api.pmReportFromRows(null, rows)) fail('missing PM record still produced a report');

const noPmEmail = api.buildInvoiceEmailBody(inv, 'f.pdf', pay, bank, view);
const noPmSms = api.buildInvoiceSmsBody(inv, pay, bank, view);
if (/work order/i.test(noPmEmail) || /work order/i.test(noPmSms)) fail('email or text mentions a work order when none is linked');
const woEmail = api.buildInvoiceEmailBody(inv, 'f.pdf', pay, bank, view, { workOrder: true, pm: false });
const pmEmail = api.buildInvoiceEmailBody(inv, 'f.pdf', pay, bank, view, { workOrder: true, pm: true });
if (woEmail.indexOf('The attached PDF includes the work order for this visit.') < 0) fail('email should say the work order is attached');
if (woEmail.indexOf('PM checklist') >= 0) fail('email without a PM checklist mentions one');
if (pmEmail.indexOf('work order and PM checklist') < 0) fail('email should mention the PM checklist when one is linked');
if (!woEmail.endsWith('Thank you for your business!') || woEmail.indexOf('754-555-0199') >= 0) fail('work order email closing or phone');
const woSms = api.buildInvoiceSmsBody(inv, pay, bank, short, { workOrder: true, pm: false });
const pmSms = api.buildInvoiceSmsBody(inv, pay, bank, short, { workOrder: true, pm: true });
if (woSms.indexOf('Work order is included on the invoice.') < 0) fail('text should say the work order is included');
if (woSms.indexOf('PM checklist') >= 0) fail('text without a PM checklist mentions one');
if (pmSms.indexOf('Work order and PM checklist are included on the invoice.') < 0) fail('text should mention the PM checklist');
const woSmsLines = woSms.split('\n');
const woLinkAt = woSmsLines.indexOf(short);
if (woLinkAt < 1 || woSmsLines[woLinkAt - 1] !== 'AMT Imaging Solutions – Invoice AMT-1042') fail('work order note pushed the invoice link off its title line');
if (api.invoiceAttachmentSentence(null) || api.invoiceSmsAttachmentLine({ workOrder: false })) fail('empty attachment still produced copy');

const hrefAndroid = api.invoiceSmsHref('(754) 555-0142', 'Hello there', false);
const hrefIos = api.invoiceSmsHref('(754) 555-0142', 'Hello there', true);
if (hrefAndroid !== 'sms:+17545550142?body=Hello%20there') fail('android sms link: ' + hrefAndroid);
if (hrefIos !== 'sms:+17545550142&body=Hello%20there') fail('iphone sms link: ' + hrefIos);
if (api.invoiceSmsHref('+1 754 555 0142', 'Hi', false) !== 'sms:+17545550142?body=Hi') fail('sms keeps the country code');

function extractFn(html, name) {
  const start = html.indexOf('function ' + name + '(');
  if (start < 0) fail(name + ' missing');
  let i = html.indexOf('{', start);
  let depth = 0;
  for (; i < html.length; i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  fail('unclosed ' + name);
}

const payBodies = files.map(function (file) {
  return ['invoicePayUrlForOutput', 'stripeRestrictedKey'].map(function (name) {
    return extractFn(file.html, name);
  }).join('\n');
});
if (payBodies[0] !== payBodies[1]) fail('pay-link reuse helpers differ between the two app files');

const reportFns = ['exiiChecklistRows', 'checklistRowsFor', 'drawWorkOrderPage', 'drawPmReport', 'appendLinkedServicePdf', 'renderPublicInvoiceHtml', 'buildInvoicePDF', 'fitInvoiceEmail', 'fitInvoiceMessage'];
reportFns.forEach(function (name) {
  const a = extractFn(files[0].html, name);
  const b = extractFn(files[1].html, name);
  if (!a || a !== b) fail(name + ' differs or is missing');
});
if (extractFn(files[0].html, 'buildInvoicePDF').indexOf('appendLinkedServicePdf(doc, inv, woLogo)') < 0) fail('invoice PDF does not append the linked service report');
['fitInvoiceEmail', 'fitInvoiceMessage'].forEach(function (name) {
  const src = extractFn(files[0].html, name);
  if (src.indexOf('invoiceAttachmentFlags(inv)') < 0) fail(name + ' does not mention a linked work order');
});
if (extractFn(files[0].html, 'renderPublicInvoiceHtml').indexOf('publicWorkOrderHtml') < 0) fail('customer invoice page does not render the work order');

function fakeDoc() {
  const ops = [];
  return {
    ops: ops,
    internal: { pageSize: { getHeight: function () { return 297; }, getWidth: function () { return 210; } } },
    addPage: function () { ops.push('addPage'); },
    setFillColor: function () {},
    rect: function () {},
    roundedRect: function () {},
    addImage: function () {},
    setTextColor: function () {},
    setFont: function () {},
    setFontSize: function () {},
    setDrawColor: function () {},
    setLineWidth: function () {},
    line: function () { ops.push('line'); },
    splitTextToSize: function (text) { return [String(text)]; },
    text: function (t) { ops.push('text:' + (Array.isArray(t) ? t.join('|') : t)); }
  };
}
function pdfText(doc) {
  return doc.ops.filter(function (op) { return op.indexOf('text:') === 0; }).join('\n');
}
const pdfSrc = 'const WO_FOOTER = ' + JSON.stringify('AMT Imaging Solutions LLC | 754-263-6089 | mike.jackson@amtimagingsolutions.com | www.amtimagingsolutions.net | Veteran-Owned Business (SDVOSB)') + ';\n' + ['pdfPageHeight', 'pdfFooter', 'pdfStartPage', 'pdfWrite', 'pdfSignatures', 'pdfField', 'woPaintCell', 'woSectionBar', 'drawWorkOrderPage', 'drawPmReport', 'appendLinkedServicePdf', 'workOrderSheetForJob', 'checklistRowsFor', 'exiiChecklistRows', 'pmQuarterFor'].map(function (name) {
  return extractFn(files[0].html, name);
}).join('\n');
function extractBalancedFn(html, name) {
  const start = html.indexOf('function ' + name + '(');
  if (start < 0) fail(name + ' missing');
  let i = html.indexOf('{', start);
  let depth = 0;
  let inStr = null;
  let escape = false;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  fail('unclosed ' + name);
}
const captureSrc = ['rRow', 'measureRow', 'textAreaRow', 'grpHd', 'tHead', 'buildGEMRI'].map(function (name) {
  return extractBalancedFn(files[0].html, name);
}).join('\n');
const pdfApi = new Function(blocks[0] + '\n' + captureSrc + '\n' + pdfSrc + '\nreturn { appendLinkedServicePdf, checklistRowsFor, exiiChecklistRows, drawWorkOrderPage, drawPmReport };')();

const miniExii = {
  sysinfo: [{ key: 'customer', label: 'Customer / site' }],
  nEquip: 1,
  cal: [{ id: 'hsnr', label: 'Head SNR', unit: 'none' }],
  mag: [],
  other: [],
  interviewN: 1,
  condition: [{ key: 'none', title: 'No deficiencies.' }],
  sections: [{ groups: [{ title: '3A Safety', tasks: [{ no: '3.1', id: 'S1', text: 'Oxygen monitor' }] }] }]
};
const exiiRows = pdfApi.exiiChecklistRows(miniExii);
const exiiRec = {
  type: 'ge_mr_exii',
  site: 'Harbor Imaging',
  date: '2026-12-01',
  model: 'Signa HDxt',
  wo: 'WO-9',
  tech: 'Michael Jackson',
  notes: 'Exii notes',
  followup: 'Exii follow-up',
  state: { ge_mr_exii: { ge_mr_exii_customer: 'Harbor Imaging', ge_mr_exii_S1: 'pass', ge_mr_exii_S1_cmt: 'Checked', ge_mr_exii_hsnr: '90', ge_mr_exii_so_cond: 'none' } }
};
const exiiReport = api.pmReportFromRows(exiiRec, exiiRows);
const exiiOxygen = exiiReport.items.filter(function (item) { return item.label.indexOf('Oxygen monitor') >= 0; })[0];
const exiiSnr = exiiReport.items.filter(function (item) { return item.label.indexOf('Head SNR') === 0; })[0];
const exiiCond = exiiReport.items.filter(function (item) { return item.label === 'System condition'; })[0];
if (!exiiOxygen || exiiOxygen.result !== 'Pass' || exiiOxygen.extra.indexOf('Checked') < 0) fail('Excite II task result: ' + JSON.stringify(exiiOxygen));
if (!exiiSnr || exiiSnr.result.indexOf('90') < 0) fail('Excite II reading: ' + JSON.stringify(exiiSnr));
if (!exiiCond || exiiCond.result.indexOf('No deficiencies') < 0) fail('Excite II condition: ' + JSON.stringify(exiiCond));
if (exiiReport.items.some(function (item) { return item.label === 'Equipment 1'; })) fail('blank Excite II fields were printed');

const geRows = pdfApi.checklistRowsFor('ge_mri');
if (!geRows.some(function (row) { return row.label === 'Helium level' && row.kind === 'measure'; })) fail('GE MRI catalog did not include the helium reading');
if (!geRows.some(function (row) { return row.key === 'e6' && row.label.indexOf('Cold head') >= 0; })) fail('GE MRI catalog did not include the cold head check');
const geReport = api.pmReportFromRows(pmOnJob, geRows);
if (!geReport.items.some(function (item) { return item.label === 'Helium level' && item.result === '78 %'; })) fail('GE MRI report dropped the helium reading');
if (!geReport.items.some(function (item) { return item.label.indexOf('Cold head') >= 0 && item.result === 'Fail'; })) fail('GE MRI report dropped the failed check');

function runPdf(inv, jobList, pmList) {
  const doc = fakeDoc();
  const runner = new Function('jobs', 'pmChecklists', 'doc', 'inv', blocks[0] + '\n' + captureSrc + '\n' + pdfSrc + '\nappendLinkedServicePdf(doc, inv);');
  runner(jobList, pmList, doc, inv);
  return doc;
}
const bareDoc = runPdf(unlinkedInv, [linkedJob], [pmOnJob]);
if (bareDoc.ops.indexOf('addPage') >= 0) fail('unlinked invoice PDF added a work order page');
const missingDoc = runPdf({ jobId: 'nope' }, [linkedJob], [pmOnJob]);
if (missingDoc.ops.indexOf('addPage') >= 0) fail('invoice whose job is missing added a work order page');
const jobOnly = runPdf(linkedInv, [linkedJob], [pmOther]);
const jobOnlyText = pdfText(jobOnly);
if ((jobOnly.ops.filter(function (op) { return op === 'addPage'; }).length) !== 1) fail('linked job without a PM checklist should add one page, got ' + jobOnly.ops.filter(function (op) { return op === 'addPage'; }).length);
if (jobOnlyText.indexOf('text:WORK ORDER') < 0 || jobOnlyText.indexOf('Field Service Report') < 0) fail('work order page title');
['CUSTOMER & JOB INFORMATION', 'SITE / FACILITY', 'Harbor Imaging', 'CONTACT', 'Pat Ruiz', '754-555-0199', 'LOCATION', 'Fort Lauderdale', 'SERVICE DATE', 'December 1, 2026', 'JOB TYPE', 'STATUS', 'Completed', 'LABOR / MILEAGE', '3.5 hrs · 88 mi ($49.30 billable)', 'PO / WO #', 'WO-8841', 'SERVICE ENGINEER', 'Michael Jackson', 'PM CHECKLIST', 'None attached', 'EQUIPMENT INFORMATION', 'MODALITY', 'GE MRI', 'MODEL', 'Signa HDxt', 'SERIAL NUMBER', 'SN12345', 'FIELD STRENGTH', '1.5T', 'SERVICE SUMMARY & WORK PERFORMED', 'Replaced cold head', 'Service Engineer Signature', 'Customer / Site Representative Signature', 'Veteran-Owned Business (SDVOSB)'].forEach(function (bit) {
  if (jobOnlyText.indexOf(bit) < 0) fail('work order PDF missing ' + bit);
});
if (jobOnlyText.indexOf('Pass: 1') >= 0 || jobOnlyText.indexOf('Helium level') >= 0 || jobOnlyText.indexOf('job_secret_id_991') >= 0) fail('job-only PDF included a PM report or the job id');
const plainNotes = api.workOrderPlainNotes('**Replaced** the cold head.\n1. Checked helium 2. Logged pressures');
if (plainNotes.indexOf('**') >= 0 || plainNotes.indexOf('\n2. Logged pressures') < 0) fail('work order notes kept markdown: ' + JSON.stringify(plainNotes));
const pendingSheet = api.workOrderSheet(Object.assign({}, linkedJob, { status: 'Pending Parts', type: 'Repair' }), { hasPm: false });
if (!pendingSheet || pendingSheet.callout.indexOf('pending') < 0 || pendingSheet.pmLabel !== 'Not applicable (Repair)') fail('pending repair sheet: ' + JSON.stringify(pendingSheet));
const included = api.workOrderSheet(linkedJob, { hasPm: true, followups: ['Schedule adsorber at next PM.'] });
if (!included || included.pmLabel !== 'Included' || included.callout.indexOf('adsorber') < 0) fail('included PM sheet');
if (api.publicAttachmentText(api.customerWorkOrder(linkedJob), []).indexOf('754-555-0199') >= 0) fail('public summary still includes the phone');
const withPmDoc = runPdf(linkedInv, [linkedJob], [pmOnJob, pmOther, pmDeleted]);
const pmPdfText = pdfText(withPmDoc);
const pmPages = withPmDoc.ops.filter(function (op) { return op === 'addPage'; }).length;
if (pmPages < 2) fail('linked PM checklist did not add a page');
if (pmPdfText.indexOf('text:WORK ORDER') < 0 || pmPdfText.indexOf('text:PM CHECKLIST') < 0 || pmPdfText.indexOf('Included') < 0) fail('PDF did not include both the work order and the PM checklist');
if (pmPdfText.indexOf('Helium level') < 0 || pmPdfText.indexOf('78 %') < 0 || pmPdfText.indexOf('Cold head noise/operation acceptable') < 0 || pmPdfText.indexOf('Fail') < 0) fail('PM PDF missing checklist items or results');
if (pmPdfText.indexOf('Helium at 78%.') < 0 || pmPdfText.indexOf('Schedule adsorber at next PM.') < 0) fail('PM PDF missing notes or follow-up');
if (pmPdfText.indexOf('Pass: 1') < 0 || pmPdfText.indexOf('Fail: 1') < 0) fail('PM PDF missing the pass/fail summary');
if (pmPdfText.indexOf('SECRET-KEY') >= 0 || pmPdfText.indexOf('internal-only') >= 0 || pmPdfText.indexOf('Wrong job notes') >= 0 || pmPdfText.indexOf('Deleted checklist') >= 0) fail('PM PDF leaked another checklist or an internal field');
if (pmPdfText.split('Service Engineer Signature').length < 3) fail('work order and PM checklist each need a signature line');
if (files[0].html.indexOf('saveJobWorkOrderPDF') < 0 || files[1].html.indexOf('saveJobWorkOrderPDF') < 0) fail('jobs cannot save a standalone work order PDF');
const layoutDoc = fakeDoc();
const layout = pdfApi.drawWorkOrderPage(layoutDoc, api.workOrderSheet(linkedJob, { hasPm: true, followups: ['Schedule adsorber at next PM.'] }), '', { newPage: false });
if (!layout || layout.notesBottom > layout.signatureY - 1) fail('work order notes overlap the signature row');
if (layout.signatureY > layout.footerY - 4) fail('work order signatures overlap the footer');
if (layoutDoc.ops.indexOf('addPage') >= 0) fail('a standalone work order should use the first page');

const viewApi = new Function(blocks[0] + '\n' + extractFn(files[0].html, 'renderPublicInvoiceHtml') + '\nfunction esc(s){return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}\nreturn { renderPublicInvoiceHtml };')();
const linkedHtml = viewApi.renderPublicInvoiceHtml(linkedBack);
const plainHtml = viewApi.renderPublicInvoiceHtml(plainBack);
if (linkedHtml.indexOf('Work order') < 0 || linkedHtml.indexOf('PM checklist') < 0 || linkedHtml.indexOf('Harbor Imaging') < 0) fail('customer page missed the work order summary');
if (linkedHtml.indexOf('754-555-0199') >= 0 || linkedHtml.indexOf('SECRET-KEY') >= 0) fail('customer page leaked a private field');
if (plainHtml.indexOf('Work order') >= 0 || plainHtml.indexOf('PM checklist') >= 0) fail('unlinked customer page showed an empty work order');
const scriptHtml = viewApi.renderPublicInvoiceHtml(scriptPayload);
if (scriptHtml.indexOf('<script>') >= 0 || scriptHtml.indexOf('&lt;script&gt;') < 0) fail('customer page did not escape work order text');
const bankWriter = extractFn(files[0].html, 'writeBankSettings');
if (bankWriter !== extractFn(files[1].html, 'writeBankSettings')) fail('shared bank writer differs between the two app files');
if (/stripe|amt_stripe_key/i.test(bankWriter)) fail('shared bank writer mentions the Stripe key');
const reuse = new Function(blocks[0] + '\n' + payBodies[0] + '\nreturn { invoicePayUrlForOutput };')();
const stored = { amount: 10, payUrl: 'https://buy.stripe.com/test_placeholder', payAmountCents: 1000 };
if (reuse.invoicePayUrlForOutput(stored) !== stored.payUrl) fail('a saved pay link is reused without a Stripe key');
stored.payAmountCents = 1;
if (reuse.invoicePayUrlForOutput(stored) !== '') fail('a pay link for a different amount is hidden');

function sliceBetween(html, start, end) {
  const i = html.indexOf(start);
  const j = html.indexOf(end, i + start.length);
  if (i < 0 || j < 0) fail('missing stripe paid checker markers');
  return html.slice(i, j);
}
const checkers = files.map(function (file) {
  return sliceBetween(file.html, 'var STRIPE_PAY_CHECK_MS', 'function refreshStripePayCheckButton');
});
if (checkers[0] !== checkers[1]) fail('stripe paid checker differs between the two app files');
if (/console\.(log|debug|info)\([^)]*key/.test(checkers[0])) fail('stripe paid checker logs the key');
const payApi = new Function(blocks[0] + '\n' + checkers[0] + '\nreturn { checkStripePaymentsForInvoices };')();

function memoryStore() {
  const data = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem: function (k, v) { data[k] = String(v); }
  };
}
function committing(saves) {
  return function (inv, patch) {
    if (inv.status === 'Paid') return;
    Object.keys(patch).forEach(function (k) { inv[k] = patch[k]; });
    saves.push(patch);
  };
}
function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status: status, json: function () { return Promise.resolve(body); } };
}

(async function () {
  const calls = [];
  const paidInv = {
    id: 'inv_paid',
    status: 'Sent',
    payUrl: 'https://buy.stripe.com/test_placeholder',
    payLinkId: 'plink_paid',
    amount: 1
  };
  const saves = [];
  const paidResult = await payApi.checkStripePaymentsForInvoices({
    key: 'rk_test_placeholder_not_real',
    invoices: [paidInv],
    manual: true,
    now: 1000,
    store: memoryStore(),
    commit: committing(saves),
    fetch: function (url) {
      calls.push(String(url));
      if (String(url).indexOf('rk_test_placeholder_not_real') >= 0) fail('request URL contains the restricted key');
      return Promise.resolve(jsonResponse(200, {
        data: [{
          id: 'cs_test_paid',
          status: 'complete',
          payment_status: 'paid',
          created: 1765400000,
          payment_intent: {
            status: 'succeeded',
            latest_charge: { payment_method_details: { type: 'card' } }
          }
        }]
      }));
    }
  });
  if (paidInv.status !== 'Paid' || paidInv.paidVia !== 'Stripe card' || paidInv.stripeSessionId !== 'cs_test_paid' || !paidInv.paidAt) {
    fail('paid session did not mark the invoice Paid: ' + JSON.stringify(paidInv));
  }
  if (!paidResult.paidCount) fail('paid count');
  if (!calls.some(function (url) { return url.indexOf('checkout/sessions') >= 0 && url.indexOf('payment_link=plink_paid') >= 0 && url.indexOf('status=complete') >= 0; })) {
    fail('sessions were not listed by payment link and complete status');
  }
  if (paidResult.message.indexOf('rk_test_') >= 0) fail('paid message contains the key');

  const achInv = { id: 'inv_ach', status: 'Sent', payUrl: 'https://buy.stripe.com/test_ach', payLinkId: 'plink_ach', amount: 1 };
  const achResult = await payApi.checkStripePaymentsForInvoices({
    key: 'rk_test_placeholder_not_real',
    invoices: [achInv],
    manual: true,
    now: 2000,
    store: memoryStore(),
    commit: committing([]),
    fetch: function () {
      return Promise.resolve(jsonResponse(200, {
        data: [{
          id: 'cs_test_ach',
          status: 'complete',
          payment_status: 'paid',
          created: 1765400000,
          payment_intent: {
            status: 'succeeded',
            latest_charge: { payment_method_details: { type: 'us_bank_account' } }
          }
        }]
      }));
    }
  });
  if (achInv.paidVia !== 'Stripe ACH' || achInv.status !== 'Paid') fail('ACH paid session: ' + JSON.stringify(achInv));
  if (!achResult.paidCount) fail('ACH paid count');

  const pendingInv = { id: 'inv_pending', status: 'Sent', payUrl: 'https://buy.stripe.com/test_pending', payLinkId: 'plink_pending', amount: 1 };
  const pendingResult = await payApi.checkStripePaymentsForInvoices({
    key: 'rk_test_placeholder_not_real',
    invoices: [pendingInv],
    manual: true,
    now: 3000,
    store: memoryStore(),
    commit: committing([]),
    fetch: function () {
      return Promise.resolve(jsonResponse(200, {
        data: [{
          id: 'cs_test_pending',
          status: 'complete',
          payment_status: 'unpaid',
          payment_intent: { status: 'processing', latest_charge: { payment_method_details: { type: 'us_bank_account' } } }
        }]
      }));
    }
  });
  if (pendingInv.status === 'Paid' || !pendingInv.stripePayPending || pendingInv.stripeSessionId !== 'cs_test_pending') {
    fail('processing session should stay pending: ' + JSON.stringify(pendingInv));
  }
  if (pendingResult.paidCount) fail('processing session was counted as paid');

  const manualInv = {
    id: 'inv_hand',
    status: 'Paid',
    paidAt: '2026-01-02T00:00:00.000Z',
    paidVia: 'Check',
    payUrl: 'https://buy.stripe.com/test_hand',
    payLinkId: 'plink_hand',
    amount: 1
  };
  let manualCalls = 0;
  const manualResult = await payApi.checkStripePaymentsForInvoices({
    key: 'rk_test_placeholder_not_real',
    invoices: [manualInv],
    manual: true,
    now: 4000,
    store: memoryStore(),
    commit: function () { fail('hand-paid invoice was written'); },
    fetch: function () { manualCalls++; return Promise.resolve(jsonResponse(200, { data: [] })); }
  });
  if (manualInv.status !== 'Paid' || manualInv.paidVia !== 'Check' || manualInv.paidAt !== '2026-01-02T00:00:00.000Z') {
    fail('hand-paid invoice changed');
  }
  if (manualCalls !== 0 || manualResult.skipped !== 'none') fail('hand-paid invoice was looked up: ' + manualResult.skipped + ' calls ' + manualCalls);

  const deniedInv = { id: 'inv_denied', status: 'Sent', payUrl: 'https://buy.stripe.com/test_denied', payLinkId: 'plink_denied', amount: 1 };
  const deniedSaves = [];
  const denied = await payApi.checkStripePaymentsForInvoices({
    key: 'rk_test_placeholder_not_real',
    invoices: [deniedInv],
    manual: true,
    now: 5000,
    store: memoryStore(),
    commit: committing(deniedSaves),
    fetch: function () { return Promise.resolve(jsonResponse(403, { error: { message: 'permission denied' } })); }
  });
  if (!denied.error || denied.message.indexOf('Checkout Sessions: Read') < 0) fail('403 message: ' + denied.message);
  if (denied.message.indexOf('rk_test_') >= 0) fail('403 message contains the key');
  if (deniedInv.status !== 'Sent' || deniedSaves.length) fail('403 changed the invoice');

  console.log('OK invoice payment checks');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
