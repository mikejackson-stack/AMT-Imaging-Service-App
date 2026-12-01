'use strict';
// Plaintext staff allowlist. Firestore rules and the Ask Grok function use this.
// It is not copied into the GitHub Pages site. The public access-config.js
// carries SHA-256 hashes of these lowercase addresses instead.
module.exports = {
  WRITERS: [
    'antonio@amtimagingsolutions.com',
    'tito@amtimagingsolutions.com',
    'mike.jackson@amtimagingsolutions.com',
    'misemilyoliveros@icloud.com',
    'mjackson212@gmail.com'
  ],
  READERS: [],
  STAFF: [
    {id:'michael', name:'Michael Jackson', emails:['mike.jackson@amtimagingsolutions.com','mjackson212@gmail.com']},
    {id:'antonio', name:'Antonio Jackson', emails:['antonio@amtimagingsolutions.com']},
    {id:'candelario', name:'Candelario Juarez', emails:['tito@amtimagingsolutions.com']},
    {id:'emily', name:'Emily Oliveros', emails:['misemilyoliveros@icloud.com']}
  ]
};
