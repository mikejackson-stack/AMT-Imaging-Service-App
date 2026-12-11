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

const api = new Function(blocks[0] + '\nreturn { maskLast4, resolveBankSecret, invoiceMoneyPlain, invoiceDateLabel, isStripePayUrl, invoicePaymentLines, buildInvoiceEmailBody, buildInvoiceSmsBody, publicInvoicePayload, encodePublicInvoice, decodePublicInvoice, invoiceSmsHref, invoiceSmsIsIOS, publicInvoiceIdOk, newPublicInvoiceId, shortPublicInvoiceUrl, invoiceViewLink, publicInvoiceFromData };')();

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
