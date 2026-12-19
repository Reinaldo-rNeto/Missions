/*
 * Missões Secundárias — lógica do app (PWA, JavaScript puro).
 *
 * O que faz: transforma tarefas do casal em missões estilo GTA VI. Cada missão tem
 * local no mapa, recompensa em dinheiro e XP. Aceitar, concluir, subir de nível.
 *
 * Como usar (na pasta do projeto):
 *   python -m http.server 8080      -> abrir http://localhost:8080
 *   node --check app.js             -> checar sintaxe
 *
 * Perguntas rápidas:
 *  - Onde ficam os dados?  No localStorage do aparelho (offline-first), chave "ms.v1".
 *  - Precisa de internet?  O app abre offline (service worker); só as tiles do mapa precisam.
 *  - Precisa de chave de API?  Não. Leaflet + OpenStreetMap são gratuitos.
 *  - Tem sincronização?  Ainda não. Vem depois, com o localStorage como base.
 */
'use strict';

const KEY = 'ms.v1';
const CENTRO_PADRAO = [-8.0476, -34.877]; // Recife, usado se não houver GPS

/* ---------- Estado e persistência ---------- */

// Missões de exemplo para o primeiro uso, espalhadas perto do centro
function seed(centro) {
  const [lat, lng] = centro;
  return {
    money: 0, xp: 0, level: 1, activeId: null,
    missions: [
      { id: 1, title: 'Traga um café para ela', desc: 'Um café gelado, por favor. Estou com muito sono.',
        kind: 'secundaria', reward: 30, lat: lat + 0.004, lng: lng + 0.003, status: 'livre' },
      { id: 2, title: 'Busque a roupa na lavanderia', desc: 'Por favorrrrrr.',
        kind: 'secundaria', reward: 50, lat: lat - 0.003, lng: lng + 0.005, status: 'livre' },
      { id: 3, title: 'Jantar de sexta', desc: 'Reservar mesa e chegar na hora.',
        kind: 'principal', reward: 200, lat: lat + 0.002, lng: lng - 0.005, status: 'livre' },
    ],
  };
}

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }

let state = load();

/* ---------- Mapa ---------- */

const map = L.map('map', { zoomControl: false, attributionControl: true })
  .setView(state ? [state.missions[0]?.lat ?? CENTRO_PADRAO[0], state.missions[0]?.lng ?? CENTRO_PADRAO[1]] : CENTRO_PADRAO, 15);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '&copy; OpenStreetMap',
}).addTo(map);

let meMarker = null;
function locate(first) {
  if (!navigator.geolocation) { if (first && !state) { state = seed(CENTRO_PADRAO); save(); renderAll(); } return; }
  navigator.geolocation.getCurrentPosition(pos => {
    const c = [pos.coords.latitude, pos.coords.longitude];
    if (!state) { state = seed(c); save(); }
    map.setView(c, 16);
    if (meMarker) meMarker.setLatLng(c);
    else meMarker = L.marker(c, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [14, 14] }) }).addTo(map);
    renderAll();
  }, () => {
    // Sem permissão de GPS: cria as missões de exemplo no centro padrão
    if (!state) { state = seed(CENTRO_PADRAO); save(); }
    renderAll();
  }, { enableHighAccuracy: true, timeout: 8000 });
}

/* ---------- Utilidades ---------- */

const $ = id => document.getElementById(id);
const money = n => 'R$ ' + n.toLocaleString('pt-BR');
const xpParaProximo = lvl => 100 * lvl;

// Cria elemento com texto seguro (textContent: nunca interpreta HTML do usuário)
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Distância em metros entre dois pontos (fórmula de haversine)
function metros(a, b) {
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function distTexto(m) { return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2).replace('.', ',') + ' km'; }

function toast(titulo, sub) {
  const t = $('toast');
  t.replaceChildren(document.createTextNode(titulo));
  if (sub) t.appendChild(el('small', '', sub));
  t.hidden = true; void t.offsetWidth; t.hidden = false; // reinicia a animação
  setTimeout(() => { t.hidden = true; }, 2400);
}

/* ---------- Regras do jogo ---------- */

function aceitar(id) {
  const m = state.missions.find(x => x.id === id);
  if (!m || m.status !== 'livre') return;
  // Só uma missão ativa por vez, como no jogo
  state.missions.forEach(x => { if (x.status === 'ativa') x.status = 'livre'; });
  m.status = 'ativa'; state.activeId = id;
  save(); renderAll(); closeSheet();
  map.flyTo([m.lat, m.lng], 16);
}

function concluir(id) {
  const m = state.missions.find(x => x.id === id);
  if (!m || m.status !== 'ativa') return;
  m.status = 'concluida'; state.activeId = null;
  state.money += m.reward;
  state.xp += m.kind === 'principal' ? 150 : 50;
  let subiu = false;
  while (state.xp >= xpParaProximo(state.level)) { state.xp -= xpParaProximo(state.level); state.level++; subiu = true; }
  save(); renderAll();
  toast('Missão cumprida', '+ ' + money(m.reward) + (subiu ? '  |  Nível ' + state.level : ''));
}

function cancelar(id) {
  const m = state.missions.find(x => x.id === id);
  if (m && m.status === 'ativa') { m.status = 'livre'; state.activeId = null; save(); renderAll(); }
}

function remover(id) {
  state.missions = state.missions.filter(x => x.id !== id);
  if (state.activeId === id) state.activeId = null;
  save(); renderAll();
}

/* ---------- Renderização ---------- */

const marcadores = new Map();

function renderHud() {
  $('hudMoney').textContent = money(state.money);
  $('hudLevel').textContent = 'NÍVEL ' + state.level;
  $('xpFill').style.width = Math.min(100, state.xp / xpParaProximo(state.level) * 100) + '%';
}

function renderMarkers() {
  marcadores.forEach(mk => mk.remove());
  marcadores.clear();
  state.missions.forEach(m => {
    const html = '<div class="pin ' + m.status + ' ' + m.kind + '">' + (m.kind === 'principal' ? 'P' : 'S') + '</div>';
    const mk = L.marker([m.lat, m.lng], { icon: L.divIcon({ className: '', html, iconSize: [34, 34] }) }).addTo(map);
    mk.on('click', () => openSheet('list'));
    marcadores.set(m.id, mk);
  });
}

function renderActive() {
  const card = $('activeCard');
  const m = state.missions.find(x => x.id === state.activeId);
  if (!m) { card.hidden = true; return; }
  card.replaceChildren(
    el('small', '', m.kind === 'principal' ? 'Missão principal' : 'Missão secundária'),
    el('strong', '', m.title),
    el('p', '', m.desc || ''),
  );
  const acoes = el('div', 'active-actions');
  const ok = el('button', 'primary', 'Concluir'); ok.onclick = () => concluir(m.id);
  const no = el('button', '', 'Abandonar'); no.onclick = () => cancelar(m.id);
  acoes.append(ok, no);
  card.appendChild(acoes);
  card.hidden = false;
}

function renderList() {
  const ul = $('missionList');
  ul.replaceChildren();
  const ordem = { ativa: 0, livre: 1, concluida: 2 };
  const lista = [...state.missions].sort((a, b) => ordem[a.status] - ordem[b.status]);
  if (!lista.length) { ul.appendChild(el('li', 'empty', 'Nenhuma missão. Crie a primeira.')); return; }
  const centro = map.getCenter();
  lista.forEach(m => {
    const li = el('li', 'mission ' + m.kind + ' ' + m.status);
    li.appendChild(el('div', 'tag', (m.kind === 'principal' ? 'Principal' : 'Secundária') + (m.status === 'concluida' ? ' | cumprida' : '')));
    li.appendChild(el('h3', '', m.title));
    if (m.desc) li.appendChild(el('p', '', m.desc));
    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'reward', money(m.reward) + '  |  ' + distTexto(metros([centro.lat, centro.lng], [m.lat, m.lng]))));
    const botoes = el('div', 'active-actions');
    if (m.status === 'livre') { const b = el('button', 'primary', 'Aceitar'); b.onclick = () => aceitar(m.id); botoes.appendChild(b); }
    if (m.status === 'ativa') { const b = el('button', 'primary', 'Concluir'); b.onclick = () => { concluir(m.id); closeSheet(); }; botoes.appendChild(b); }
    const r = el('button', '', 'Apagar'); r.onclick = () => remover(m.id); botoes.appendChild(r);
    meta.appendChild(botoes);
    li.appendChild(meta);
    ul.appendChild(li);
  });
}

function renderAll() { if (!state) return; renderHud(); renderMarkers(); renderActive(); renderList(); }

/* ---------- Painel e formulário ---------- */

let localEscolhido = null; // [lat, lng] da nova missão

function openSheet(view) {
  $('sheet').hidden = false;
  $('viewList').hidden = view !== 'list';
  $('viewForm').hidden = view !== 'form';
  $('sheetTitle').textContent = view === 'list' ? 'Missões' : 'Nova missão';
  if (view === 'list') renderList();
}
function closeSheet() { $('sheet').hidden = true; }

function mostrarLocal() {
  $('fPlaceInfo').textContent = localEscolhido
    ? 'Local: ' + localEscolhido[0].toFixed(4) + ', ' + localEscolhido[1].toFixed(4)
    : 'Local: centro do mapa';
}

// Modo "escolher local": esconde o painel, mostra a mira e espera um toque no mapa
function escolherLocal() {
  closeSheet();
  $('crosshair').hidden = false; $('pickHint').hidden = false;
  const fim = () => { $('crosshair').hidden = true; $('pickHint').hidden = true; map.off('click', aoTocar); openSheet('form'); };
  const aoTocar = e => { localEscolhido = [e.latlng.lat, e.latlng.lng]; mostrarLocal(); fim(); };
  map.once('click', aoTocar);
  $('pickCancel').onclick = fim;
}

$('btnList').onclick = () => openSheet('list');
$('btnNew').onclick = () => { localEscolhido = null; mostrarLocal(); $('viewForm').reset(); openSheet('form'); };
$('btnLocate').onclick = () => locate(false);
$('sheetClose').onclick = closeSheet;
$('fPlace').onclick = escolherLocal;

$('viewForm').addEventListener('submit', e => {
  e.preventDefault();
  const c = localEscolhido || [map.getCenter().lat, map.getCenter().lng];
  const reward = Math.max(0, Math.min(99999, parseInt($('fReward').value, 10) || 0));
  state.missions.push({
    id: Date.now(), title: $('fTitle').value.trim(), desc: $('fDesc').value.trim(),
    kind: $('fKind').value === 'principal' ? 'principal' : 'secundaria', reward,
    lat: c[0], lng: c[1], status: 'livre',
  });
  save(); renderAll(); closeSheet();
  toast('Nova missão', 'Marcador adicionado ao mapa');
});

/* ---------- Início ---------- */

if (state) renderAll();
locate(true);

// Service worker: guarda o app para abrir offline
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
