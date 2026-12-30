const C='achepunto-v16';
const SHELL=['./','./index.html','./style.css','./app.js','./cloud.js','./config.js','./manifest.json','./figtree.woff2','./logo-192.png','./logo-512.png','./badge.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('achepunto-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin)return;
 e.respondWith(fetch(e.request.url,{cache:'no-cache',credentials:'same-origin'}).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r})
  .catch(()=>caches.match(e.request).then(r=>r||(e.request.mode==='navigate'?caches.match('./index.html'):Response.error()))));
});
/* avvisi dei nuovi episodi */
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
 e.waitUntil(self.registration.showNotification(d.title||'A che punto ero?',{body:d.body||'',icon:'logo-192.png',badge:'badge.png',tag:d.tag||'novita',data:{apri:d.apri||'cal'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const k=(e.notification.data||{}).apri;
 e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async l=>{const c=l.find(x=>x.url.startsWith(self.registration.scope));
  if(c){try{await c.focus()}catch(x){}if(k)c.postMessage({apri:k});return}
  return self.clients.openWindow('./'+(k?'?apri='+encodeURIComponent(k):''))}))});
