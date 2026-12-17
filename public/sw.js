const CACHE="nirala-v2";
const ASSETS=["./","index.html","styles.css","app.js","core.js","llm.js","icon.svg","manifest.json","icon-192.png","icon-512.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
  const url=new URL(e.request.url);
  if(url.origin!==location.origin) return; // localhost model / consented research pass through, never cached
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
});
