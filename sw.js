// Bei jeder Änderung an der App VERSION erhöhen (gleiche Nummer wie #ver in index.html), sonst behalten die Handys den alten Stand.
const VERSION = "2";
const FILES = ["index.html", "manifest.json", "rubik-latin.woff2", "rubik-latin-ext.woff2",
  "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png"];

// Bewusst IndexedDB statt Cache Storage: Alle Apps unter derselben github.io-Adresse teilen
// sich den Cache, und der UNO-Zähler löscht bei Updates jeden Cache außer seinem eigenen.
const open = () => new Promise((ok, fail) => {
  const r = indexedDB.open("ligretto-offline", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function store(mode, run) {
  const db = await open();
  try {
    return await new Promise((ok, fail) => {
      const tx = db.transaction("files", mode);
      const req = run(tx.objectStore("files"));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } finally { db.close(); }
}
const key = (file) => VERSION + "/" + file;

// Erst alles laden, dann in einem Schritt speichern: nie ein halber Stand
async function download() {
  const all = await Promise.all(FILES.map(async (file) => {
    const res = await fetch(file, { cache: "reload" });
    if (!res.ok) throw new Error(file + ": " + res.status);
    return [file, { type: res.headers.get("content-type") || "", body: await res.arrayBuffer() }];
  }));
  await store("readwrite", (s) => { all.forEach(([file, v]) => s.put(v, key(file))); });
}

self.addEventListener("install", (e) => e.waitUntil(download().then(() => self.skipWaiting())));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const keys = await store("readonly", (s) => s.getAllKeys());
  const old = keys.filter((k) => !k.startsWith(VERSION + "/"));
  await store("readwrite", (s) => { old.forEach((k) => s.delete(k)); });
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url), scope = self.registration.scope;
  if (e.request.method !== "GET" || !url.href.startsWith(scope)) return;
  const file = (url.origin + url.pathname).slice(scope.length) || "index.html";
  if (!FILES.includes(file)) return;
  e.respondWith((async () => {
    const hit = await store("readonly", (s) => s.get(key(file))).catch(() => null);
    if (hit) return new Response(hit.body, { headers: { "content-type": hit.type } });
    e.waitUntil(download().catch(() => {}));
    return fetch(e.request);
  })());
});
