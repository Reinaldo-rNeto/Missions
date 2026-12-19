/*
 * Service worker: deixa o app abrir offline.
 * Guarda o "casco" do app (HTML, CSS, JS, Leaflet) no primeiro acesso e serve do cache depois.
 * As tiles do mapa vão direto para a rede (precisam de internet).
 * Ao mudar qualquer arquivo do app, aumente a versão em CACHE para renovar o cache.
 */
const CACHE = 'ms-v21';
const CASCA = ['./', 'index.html', 'style.css', 'app.js', 'nuvem.js', 'avatar.js', 'avatar3d.js', 'rota.js', 'vendor/three/three.module.min.js', 'vendor/three/GLTFLoader.js', 'vendor/utils/BufferGeometryUtils.js', 'vendor/utils/SkeletonUtils.js', 'modelos/casual.glb', 'modelos/casual-f.glb', 'modelos/carros/sedan.glb', 'modelos/carros/hatchback-sports.glb', 'modelos/carros/suv.glb', 'modelos/carros/taxi.glb', 'modelos/carros/police.glb', 'modelos/carros/van.glb', 'modelos/carros/Textures/colormap.png', 'vendor/supabase.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'vendor/leaflet.js', 'vendor/leaflet.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CASCA).then(() => c.add('config.js').catch(() => {}))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  // Apaga caches de versões antigas
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // tiles, Supabase e outros domínios: rede
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
