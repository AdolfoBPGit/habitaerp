// Service worker: guarda la "carcasa" de la app para que abra rápido y sea instalable.
// Los datos de Supabase NUNCA se guardan en caché (siempre van a la red).
const VERSION = "habitaerp-v1.12.2";
const SHELL = ["./", "./index.html", "./styles.css", "./app.js", "./config.js", "./ayuda.js",
               "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("supabase.co")) return; // datos: siempre red
  const mismoOrigen = url.origin === self.location.origin;
  const esLibreria = url.hostname === "cdn.jsdelivr.net";
  if (!mismoOrigen && !esLibreria) return;
  // Red primero (para recibir actualizaciones); si no hay red, usa la copia guardada
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copia = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
  );
});
