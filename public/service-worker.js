const CACHE='technestus-erp-secure-v18';
const ASSETS=['./','./index.html','./cloud.js','./ifrs-smes.js','./connected-hatchery.js','./reservations-preview.js','./reservations-shared.js','./today-priorities.js','./today-priorities.css','./audit-trail.js','./batch-chain.js','./month-end-close.js','./audit-trail.css','./cloud-config.js','./manifest.webmanifest','./icons/technestus-192.png','./icons/technestus-512.png','./icons/technestus-maskable-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('technestus-erp-secure-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;
e.respondWith(fetch(e.request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(c=>c.put(e.request,copy))}return response}).catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))))});
