// Bumped from amt-v52 -> amt-v53: the PM checklist company subtitle is
// Palm Bay, FL only. AMT has no Houston location.
// v52: PM Service Agreement mileage is from AMT's Palm Bay, FL base only.
// v51: new built-in read-only reference template
// (AMT PM Service Agreement Template v2) in Guides, category Templates.
// v50: new built-in guide (Ellis & Watts LTL-4 heat
// exchanger) and larger Manuals-tab cache/rate-limit notes.
// v49: folder lists survive GitHub's unauthenticated rate limit in the page, and
// the multi-MB GE library JSON stays in IndexedDB only. Cache Storage keeps the
// app shell and every other same-origin GET.
// Bumped from amt-v53 -> amt-v54 so clients drop the previously precached
// capability statement PDF and install the Florida Certified VBE revision.
// The shell precaches ./AMT-Capability-Statement.pdf.
// Bumped from amt-v54 -> amt-v55 so phones drop the previous app shell and
// pick up the Linux root-password reset field guide (v36).
// Bumped from amt-v55 -> amt-v56 so phones pick up the uniform price list
// effective Oct 8, 2026 (app v37).
// Bumped from amt-v56 -> amt-v57 so phones pick up the Optima MR450w
// Cronus / XGD gradient field guide (app v38).
// Bumped from amt-v57 -> amt-v58 so phones pick up the Oct 8, 2026 consistency
// fixes: capability statement + PDF, service areas, warranty tiers, retainer
// overage, and the filled PM agreement template (app v39).
// Bumped from amt-v58 -> amt-v59: capability statement multi-vendor line is
// now 'GE and Siemens MRI and CT' (card + PDF, app v40).
// Bumped from amt-v59 -> amt-v60 so phones pick up the MR450w 48V PDU
// power supply replacement field guide, Condor to Delta (app v41).
// Bumped from amt-v60 -> amt-v61 so phones pick up the real Delta
// DPR3000B-48 label photo (serial blurred) on that field guide.
// Bumped from amt-v61 -> amt-v63 so phones pick up the label photo as a
// raw.githack link the guide viewer can open.
// Bumped from amt-v64 -> amt-v65 so phones pick up the 19 MXR field KB entries (app v44).
// Bumped from amt-v65 -> amt-v66 so phones pick up the TEAL XGD2 CON2 field guide and KB entry (app v45).
// Bumped from amt-v66 -> amt-v67 so phones pick up the MGD NVRAM field guide and KB entry (app v46).
// Bumped from amt-v67 -> amt-v68 so phones pick up the coldhead compressor backflush field guide and KB entry (app v47).
// Bumped from amt-v68 -> amt-v69 so phones pick up the MR750w field-history KB entries (app v48).
// Bumped from amt-v69 -> amt-v70 so phones pick up the WO80929 tach-pin ohm clarification (app v49).
// Bumped from amt-v70 -> amt-v71 so phones pick up the WO80929 megaohm unit correction and confirmed fan-tray fix (app v50).
// Bumped from amt-v71 -> amt-v72 so phones pick up the Toshiba CT XC-log decoder and blank field forms (app v51).
// Bumped from amt-v72 -> amt-v73 so the login page is no longer the inlined catalogs,
// the base64 logo, or the eagerly loaded PDF library.
// Bumped from amt-v73 -> amt-v74 so phones pick up invoice texting and payment options.
// Bumped from amt-v74 -> amt-v75 so phones pick up shared bank deposit details.
// Bumped from amt-v75 -> amt-v76 so phones pick up automatic Stripe paid status.
// Bumped from amt-v76 -> amt-v77 so phones pick up short invoice links.
// Bumped from amt-v77 -> amt-v78 so phones pick up the work order and PM checklist on linked invoices.
// Bumped from amt-v78 -> amt-v79 so phones pick up the one-page navy and gold work order.
// Bumped from amt-v79 -> amt-v80 so phones pick up the GE Signa HDx/HDxt MUX J6 to J7 field-history KB entry.
// Bumped from amt-v80 -> amt-v81 so phones pick up 6 verified MRI field-history KB entries.
// Bumped from amt-v81 -> amt-v82 so phones pick up the KKT Kraus chiller manual index entries.
// Bumped from amt-v82 -> amt-v83 so phones pick up the top-level Chillers manual set.
// Bumped from amt-v83 -> amt-v84 so phones pick up the chiller emergency call
// plus-travel wording (app v52). Travel is billed on top of the flat rate.
const CACHE = 'amt-v84';
const SHELL = ['./','./index.html','./access-config.js','./AMT-Capability-Statement.pdf'];
const LIBRARY_KB_FILES = [
  '/kb/ge-loose-kb.json',
  '/kb/ge-signa-kb.json',
  '/kb/ge-error-tool-kb.json'
];

function isLibraryKbUrl(url){
  let path = '';
  try { path = new URL(url, self.location.origin).pathname; }
  catch(e){ return false; }
  return LIBRARY_KB_FILES.some(function(file){ return path === file || path.endsWith(file); });
}

function purgeLibraryKbFromCache(cache){
  return cache.keys().then(function(keys){
    return Promise.all(keys.filter(function(req){
      return isLibraryKbUrl(req.url);
    }).map(function(req){ return cache.delete(req); }));
  });
}

function purgeLibraryKbCaches(){
  return caches.keys().then(function(names){
    return Promise.all(names.map(function(name){
      return caches.open(name).then(purgeLibraryKbFromCache);
    }));
  });
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    purgeLibraryKbCaches().then(function(){
      return caches.keys();
    }).then(function(keys){
      return Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    }).then(function(){
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', e => {
  // Only cache same-origin GET requests for navigation/HTML
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.origin !== self.location.origin) return;
  // The GE service library is about 27 MB. The app keeps its own copy in
  // IndexedDB for offline search, so it must not also land in Cache Storage.
  if(isLibraryKbUrl(url)) return;

  // Network-first: this app deploys often (bug fixes, new features), so on every load we
  // want the freshest deployed copy if the network is available at all. The cache is now
  // purely an offline fallback (e.g. a tech stuck in a shielded MRI room with no signal),
  // not a way to speed up normal loads at the cost of showing stale content. The previous
  // stale-while-revalidate strategy always served the OLD cached page immediately and only
  // updated the cache in the background for the *next* visit -- meaning a fix could require
  // two reloads before it actually appeared, and "clear cache" on mobile browsers doesn't
  // always clear Service Worker Cache Storage, so it looked like changes weren't landing.
  e.respondWith(
    fetch(e.request).then(res => {
      if(res && res.status === 200 && res.type !== 'opaque') {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
      }
      return res;
    }).catch(() => caches.match(e.request).then(cached => cached || caches.match('./index.html')))
  );
});
