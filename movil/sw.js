// DragonFly móvil: la aplicación funciona sin conexión. Se actualiza ENTERA y de una vez: cuando cambia este fichero
// (VERSION cambia con cada versión), el navegador instala la copia nueva completa y se usa desde la vez siguiente.
// Solo toca sus propias cachés («dragonfly-app-…»; «dragonfly-rutas» y «dragonfly-teselas» las lleva app.js): las de VenB móvil (mismo dominio) se leen desde
// app.js y nunca se modifican ni se borran.
// DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
const VERSION = "dragonfly-app-__VERSION__";
const APP = ["./", "index.html", "app.js", "motor.js", "instalar.js", "actualizar.js", "app.css", "leaflet.js", "leaflet.css", "manifest.json", "icono-180.png", "icono-192.png", "icono-512.png", "dragonfly.svg", "venb.png", "espana.json"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(APP.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("dragonfly-app-") && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url), raiz = new URL("./", self.location.href).pathname;
  if (req.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(raiz)) return;   // ENAIRE: siempre la red
  const clave = req.mode === "navigate" ? "index.html" : req;
  e.respondWith(caches.open(VERSION).then(k => k.match(clave, { ignoreSearch: true }).then(g => g || fetch(req).then(r => {
    if (r.ok && req.mode !== "navigate") { const c = r.clone(); e.waitUntil(k.put(req, c)); }
    return r;
  }))));
});
