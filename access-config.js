// Public access list for the AMT field app.
// WRITERS, READERS, and STAFF.emails are SHA-256 hex of the lowercase address.
// Firestore rules and Ask Grok still enforce the plaintext allowlist server-side
// (scripts/staff-roster.js, which Pages does not publish).
const ACCESS_CONFIG = {
  WRITERS: [
    'e86937d6bc33d340273123788056d5cceb4173cff21e905462dafcefd9207b29',
    'da96acaf80edd4649b063ecaf000f4af34549687b54e1a56451285c6569fc7f5',
    '4de37a7debc4627865fcb1a2af69c27cf6c04e0c4a5a8de5bd8e7492c17f8456',
    '8e242563db9552bc33928cc81ec9a34cc6733d29806c274932b42221ea21ca95',
    'c6a77fcb6846c3995a696ac51f31057485433a68ef030bee9bc1e23feb96c03f'
  ],
  READERS: [],
  STAFF: [
    {id:'michael', name:'Michael Jackson', emails:['4de37a7debc4627865fcb1a2af69c27cf6c04e0c4a5a8de5bd8e7492c17f8456','c6a77fcb6846c3995a696ac51f31057485433a68ef030bee9bc1e23feb96c03f']},
    {id:'antonio', name:'Antonio Jackson', emails:['e86937d6bc33d340273123788056d5cceb4173cff21e905462dafcefd9207b29']},
    {id:'candelario', name:'Candelario Juarez', emails:['da96acaf80edd4649b063ecaf000f4af34549687b54e1a56451285c6569fc7f5']},
    {id:'emily', name:'Emily Oliveros', emails:['8e242563db9552bc33928cc81ec9a34cc6733d29806c274932b42221ea21ca95']}
  ],
  PIN_ITERATIONS: 100000,
  PIN_CACHE_KEY: 'amt_pin_hashes_v43',
  PIN_LOCK_KEY: 'amt_pin_lock_v43',
  PIN_MAX_FAILS: 5,
  PIN_LOCK_BASE_MS: 15 * 60 * 1000
};
