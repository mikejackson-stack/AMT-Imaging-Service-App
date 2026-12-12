#!/usr/bin/env node
/**
 * Generate firestore.rules from scripts/staff-roster.js.
 * Run: node scripts/gen-firestore-rules.js
 * scripts/access_checks.js fails if the committed rules drift from this output.
 * The Pages file access-config.js stores SHA-256 hashes, not these addresses.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function loadAccessConfig() {
  const cfg = require('./staff-roster');
  if (!cfg || !Array.isArray(cfg.WRITERS) || !Array.isArray(cfg.READERS)) {
    throw new Error('staff roster WRITERS and READERS are required');
  }
  return cfg;
}

function quoteList(emails) {
  return emails.map(email => "        '" + email + "'").join(',\n');
}

function adminEmails(cfg) {
  const row = (cfg.STAFF || []).find(staff => staff && staff.id === 'michael');
  const emails = row && Array.isArray(row.emails) ? row.emails.map(email => String(email).trim()) : [];
  if (!emails.length) throw new Error('staff roster needs a michael admin with at least one email');
  return emails;
}

function renderRules(cfg) {
  const writers = cfg.WRITERS.map(email => String(email).trim());
  const readers = cfg.READERS.map(email => String(email).trim());
  const admins = adminEmails(cfg);
  writers.concat(readers).concat(admins).forEach(email => {
    if (email !== email.toLowerCase()) throw new Error('access list email is not lowercase: ' + email);
    if (!email.includes('@')) throw new Error('access list email is missing @: ' + email);
  });
  admins.forEach(email => {
    if (!writers.includes(email) && !readers.includes(email)) {
      throw new Error('admin email is not on WRITERS or READERS: ' + email);
    }
  });
  const readerFn = readers.length
    ? [
        '    function isReader() {',
        '      return isWriter() || (signedIn() && email() in [',
        quoteList(readers),
        '      ]);',
        '    }'
      ].join('\n')
    : [
        '    function isReader() {',
        '      return isWriter();',
        '    }'
      ].join('\n');
  return [
    "rules_version = '2';",
    '// Generated from scripts/staff-roster.js by scripts/gen-firestore-rules.js.',
    '// WRITERS may read and write company data except bankSettings.',
    '// READERS may read. Everyone else is denied.',
    '// bankSettings holds shared deposit details. Writers and readers may read it. Only the admin may write it.',
    '// publicInvoices/{id} is a customer invoice snapshot. Anyone may get one id. Nobody may list them.',
    '// Writers may create, update, and delete a snapshot that matches the field allowlist.',
    '// READERS: ' + (readers.length ? readers.join(', ') : '(none)') + '.',
    'service cloud.firestore {',
    '  match /databases/{database}/documents {',
    '    function signedIn() {',
    '      return request.auth != null',
    '        && request.auth.token.email_verified == true;',
    '    }',
    '    function email() {',
    '      return request.auth.token.email.lower();',
    '    }',
    '    function isWriter() {',
    '      return signedIn() && email() in [',
    quoteList(writers),
    '      ];',
    '    }',
    readerFn,
    '    function isAdmin() {',
    '      return signedIn() && email() in [',
    quoteList(admins),
    '      ];',
    '    }',
    '    match /companies/amt/data/{docId} {',
    '      allow read: if isReader();',
    '      allow write: if isWriter() && docId != \'bankSettings\';',
    '    }',
    '    match /companies/amt/data/bankSettings {',
    '      allow read: if isReader();',
    '      allow write: if isAdmin();',
    '    }',
    '    match /pinHashes/{staffId} {',
    '      allow read, write: if isWriter();',
    '    }',
    '    function publicInvoiceOk() {',
    '      return request.resource.data.keys().hasOnly([\'v\', \'n\', \'c\', \'a\', \'due\', \'s\', \'p\', \'b\', \'w\'])',
    '        && request.resource.data.v == 1',
    '        && request.resource.data.n is string',
    '        && request.resource.data.n.size() <= 40',
    '        && request.resource.data.c is string',
    '        && request.resource.data.c.size() <= 80',
    '        && request.resource.data.a is int',
    '        && request.resource.data.a >= 0',
    '        && request.resource.data.a <= 10000000000',
    '        && request.resource.data.due is string',
    '        && request.resource.data.due.size() <= 32',
    '        && request.resource.data.s is string',
    '        && request.resource.data.s.size() <= 180',
    '        && (!(\'p\' in request.resource.data) || (request.resource.data.p is string && request.resource.data.p.size() <= 300 && request.resource.data.p.matches(\'https://([a-z0-9-]+\\\\.)*stripe\\\\.com/.+\')))',
    '        && (!(\'b\' in request.resource.data) || (request.resource.data.b is list && request.resource.data.b.size() >= 4 && request.resource.data.b.size() <= 5 && request.resource.data.b[0] is string && request.resource.data.b[0].size() <= 40 && request.resource.data.b[1] is string && request.resource.data.b[1].size() <= 80 && request.resource.data.b[2] is string && request.resource.data.b[2].size() <= 9 && request.resource.data.b[3] is string && request.resource.data.b[3].size() <= 17 && (request.resource.data.b.size() < 5 || (request.resource.data.b[4] is string && request.resource.data.b[4].size() <= 9))))',
    '        && (!(\'w\' in request.resource.data) || (request.resource.data.w is string && request.resource.data.w.size() > 0 && request.resource.data.w.size() <= 1800))',
    '        && request.resource.size() < 4000;',
    '    }',
    '    match /publicInvoices/{id} {',
    '      allow get: if true;',
    '      allow list: if false;',
    '      allow create, update: if isWriter() && id.matches(\'^[0-9A-Za-z]{8,10}$\') && publicInvoiceOk();',
    '      allow delete: if isWriter();',
    '    }',
    '    match /{document=**} {',
    '      allow read, write: if false;',
    '    }',
    '  }',
    '}',
    ''
  ].join('\n');
}

function main() {
  const rules = renderRules(loadAccessConfig());
  fs.writeFileSync(path.join(ROOT, 'firestore.rules'), rules);
  console.log('Wrote firestore.rules');
}

module.exports = { loadAccessConfig, renderRules };

if (require.main === module) main();
