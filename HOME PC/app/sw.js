/* Garde une copie de l'application sur l'appareil : elle s'ouvre même quand le PC est éteint.
   Le PC reste prioritaire : la copie ne sert que s'il ne répond pas. Rien de ce qui passe par /api/ n'est touché. */
const RESERVE = 'homepc';
const FICHIERS = ['index.html', 'manifest.webmanifest', 'css/style.css', 'polices/saira.woff2', 'icones/icone-180.png', 'icones/icone-192.png',
  'js/icones.js', 'js/base.js', 'js/raccourcis.js', 'js/miseajour.js', 'js/commandes.js', 'js/allumage.js', 'js/fichiers.js', 'js/sphere.js', 'js/ultron.js',
  'js/ecoute.js', 'js/capteur.js', 'js/editeur.js', 'js/manette.js', 'js/medias.js', 'js/ecran.js', 'js/film.js', 'js/vues.js', 'js/veilleuse.js', 'js/app.js'];
const base = new URL('./', self.location).href;
const connus = new Set(FICHIERS.map((f) => base + f));
let muetJusqua = 0; /* après un échec, on n'attend plus le PC pour chaque fichier */

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(RESERVE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const servir = async (cle, requete) => {
  const reserve = await caches.open(RESERVE);
  if (Date.now() < muetJusqua) {
    const copie = await reserve.match(cle);
    if (copie) return copie;
  }
  try {
    const r = await fetch(cle, { cache: 'no-cache', signal: AbortSignal.timeout(3000) });
    if (!r.ok) return r;
    await reserve.put(cle, r.clone());
    return r;
  } catch {
    muetJusqua = Date.now() + 5000;
    return (await reserve.match(cle)) || fetch(requete);
  }
};
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  let cle = e.request.url.split(/[?#]/)[0];
  if (cle === base) cle += 'index.html';
  if (connus.has(cle)) e.respondWith(servir(cle, e.request));
});
