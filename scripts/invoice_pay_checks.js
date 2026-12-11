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

const api = new Function(blocks[0] + '\nreturn { maskLast4, resolveBankSecret, invoiceMoneyPlain, invoiceDateLabel, isStripePayUrl, invoicePaymentLines, buildInvoiceEmailBody, buildInvoiceSmsBody, publicInvoicePayload, encodePublicInvoice, decodePublicInvoice, invoiceSmsHref, invoiceSmsIsIOS };')();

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

console.log('OK invoice payment checks');
