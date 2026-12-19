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
 *  - Tem sincronização?  Sim, opcional (nuvem.js + Supabase). Sem login, tudo segue local.
 *  - Como vira "a pé" ou "de carro"?  Pela velocidade do GPS: acima de ~12 km/h por 2 leituras seguidas é carro.
 *  - Minha posição vai para o parceiro sozinha?  Não: só depois de ligar "Compartilhar posição" no painel Casal.
 *  - Nível do casal?  Pontos = 2 por dia juntos + 10 por missão cumprida (ver NIVEIS_CASAL).
 *  - Como testar sem andar?  Abrir http://localhost:8080/?sim=1 (boneco anda sozinho, a pé e de carro, e um parceiro falso aparece).
 */
'use strict';

const KEY = 'ms.v1';
const CENTRO_PADRAO = [-8.0476, -34.877]; // Recife, usado se não houver GPS

/* ---------- Estado e persistência ---------- */

// Missões de exemplo para o primeiro uso, espalhadas perto do centro
function seed(centro) {
  const [lat, lng] = centro;
  return {
    t: 0, money: 0, xp: 0, level: 1, activeId: null, desde: Date.now(), feitas: 0,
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
// Grava sem carimbo nem envio: usado no estado inicial (t = 0 perde para qualquer dado da nuvem)
function saveRaw() { localStorage.setItem(KEY, JSON.stringify(state)); }
// Grava no aparelho, carimba o horário (t) e avisa a nuvem para enviar
function save() {
  state.t = Date.now();
  saveRaw();
  if (window.Nuvem) Nuvem.empurrar();
}

let state = load();
// Estados antigos não tinham data de início nem contador de missões cumpridas
if (state) { if (!state.desde) state.desde = Date.now(); if (typeof state.feitas !== 'number') state.feitas = state.missions.filter(m => m.status === 'concluida').length; }

/* ---------- Mapa ---------- */

const map = L.map('map', { zoomControl: false, attributionControl: true })
  .setView(state ? [state.missions[0]?.lat ?? CENTRO_PADRAO[0], state.missions[0]?.lng ?? CENTRO_PADRAO[1]] : CENTRO_PADRAO, 15);
// Mapa OpenStreetMap em tiles 512px (pede um nível de zoom a mais): texto e ruas nítidos em tela de alta densidade,
// sem o borrão do tile de 256px esticado. Não usa chave de API.
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  tileSize: 512, zoomOffset: -1, maxNativeZoom: 18, maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);

let meMarker = null;     // meu boneco no mapa
function locate(first) {
  if (!navigator.geolocation) {
    if (first && !state) { state = seed(CENTRO_PADRAO); saveRaw(); renderAll(); }
    if (!first) toast('Sem GPS', 'Este aparelho não oferece localização');
    return;
  }
  if (!first) toast('Minha posição', 'Procurando o sinal do GPS...');
  navigator.geolocation.getCurrentPosition(pos => {
    const c = [pos.coords.latitude, pos.coords.longitude];
    if (!state) { state = seed(c); saveRaw(); }
    map.setView(c, 16);
    atualizarMinhaPosicao(c, pos.coords.speed, pos.timestamp);
    renderAll();
  }, err => {
    // Sem permissão de GPS: cria as missões de exemplo no centro padrão
    if (!state) { state = seed(CENTRO_PADRAO); saveRaw(); }
    renderAll();
    // Só avisa quando a pessoa tocou no botão (na abertura do app fica quieto)
    if (!first) toast('Sem localização', err && err.code === 1
      ? 'Permita a localização nas configurações do app'
      : 'Não achei o sinal do GPS. Tente ao ar livre');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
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
  state.money += m.reward; state.feitas = (state.feitas || 0) + 1;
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
  const nc = nivelCasal();
  $('hudCasal').textContent = 'Casal nv ' + nc.nivel + ': ' + nc.nome;
  $('xpFill').style.width = Math.min(100, state.xp / xpParaProximo(state.level) * 100) + '%';
}

function renderMarkers() {
  marcadores.forEach(mk => mk.remove());
  marcadores.clear();
  state.missions.forEach(m => {
    // O estado pode vir do parceiro pela nuvem: só valores conhecidos entram no HTML (evita XSS)
    const status = ['livre', 'ativa', 'concluida'].includes(m.status) ? m.status : 'livre';
    const kind = m.kind === 'principal' ? 'principal' : 'secundaria';
    if (!Number.isFinite(m.lat) || !Number.isFinite(m.lng)) return; // coordenada inválida: ignora o pino
    const html = '<div class="pin ' + status + ' ' + kind + '">' + (kind === 'principal' ? 'P' : 'S') + '</div>';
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
  $('viewCloud').hidden = view !== 'cloud';
  $('viewAvatar').hidden = view !== 'avatar';
  $('sheetTitle').textContent = { list: 'Missões', form: 'Nova missão', cloud: 'Casal', avatar: 'Meu boneco' }[view];
  if (view === 'avatar') renderAvatar();
  if (view === 'list') renderList();
  if (view === 'cloud') renderCloud();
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
$('btnCloud').onclick = () => openSheet('cloud');
$('btnAvatar').onclick = () => openSheet('avatar');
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

/* ---------- Casal (nuvem) ---------- */

// Desenha o painel conforme a situação: sem nuvem, deslogado, sem casal ou com casal
function renderCloud() {
  const i = Nuvem.info(), box = $('cloudBody');
  box.replaceChildren();
  const msg = el('p', 'place-info', i.msg);
  const campo = (id, rotulo, extra) => {
    const l = el('label', '', rotulo), inp = el('input'); inp.id = id; Object.assign(inp, extra || {});
    l.appendChild(inp); return l;
  };
  const botao = (txt, fn, primario) => {
    const b = el('button', primario ? 'primary' : '', txt); b.type = 'button'; b.disabled = i.ocupado; b.onclick = fn; return b;
  };

  if (!i.ligada) {
    box.append(el('p', 'place-info', 'Sincronização desligada: falta o arquivo config.js. O app segue só neste aparelho.'));
  } else if (!i.logado) {
    box.append(
      el('p', 'place-info', 'Seu progresso só está neste aparelho: se desinstalar o app, ele se perde. Entre ou crie sua conta para salvar na nuvem e sincronizar com o outro celular.'),
      campo('cEmail', 'E-mail', { type: 'email', autocomplete: 'email', placeholder: 'voce@email.com' }),
      campo('cSenha', 'Senha (mínimo 8 caracteres)', { type: 'password', autocomplete: 'current-password' }),
      botao('Entrar', () => Nuvem.entrar($('cEmail').value, $('cSenha').value), true),
      botao('Criar conta', () => Nuvem.criarConta($('cEmail').value, $('cSenha').value)),
    );
  } else if (!i.codigo) {
    // Nome fica salvo no aparelho para não digitar de novo
    const guardado = localStorage.getItem('ms.nome') || '';
    const nomeAtual = () => { const n = $('cNome').value.trim(); localStorage.setItem('ms.nome', n); return n; };
    box.append(
      el('p', 'place-info', 'Logado como ' + i.email + '. Falta criar o casal (ou entrar com o código) para o progresso ficar salvo na nuvem.'),
      campo('cNome', 'Seu nome', { maxLength: 30, value: guardado, placeholder: 'Como você quer aparecer' }),
      botao('Criar casal', () => Nuvem.criarCasal(nomeAtual()), true),
      campo('cCodigo', 'Código do casal', { maxLength: 8, placeholder: 'ABCD2345', autocapitalize: 'characters' }),
      botao('Entrar com código', () => Nuvem.entrarCasal($('cCodigo').value, nomeAtual())),
      botao('Sair', () => Nuvem.sair()),
    );
  } else {
    box.append(
      el('p', 'place-info', 'Você: ' + (i.nome || i.email) + '  |  Parceiro(a): ' + (i.parceiro || 'aguardando entrar')),
      el('p', 'place-info', 'Código do casal: ' + i.codigo),
      el('p', 'place-info', 'Progresso salvo na nuvem' + (i.salvoEm ? ' às ' + new Date(i.salvoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '') + '. Ao reinstalar, é só entrar na mesma conta.'),
      blocoNivelCasal(),
      campo('cNome', 'Seu nome', { maxLength: 30, value: i.nome }),
      botao('Salvar nome', () => Nuvem.definirNome($('cNome').value.trim())),
      botao(compartilhando() ? 'Parar de compartilhar posição' : 'Compartilhar posição', alternarCompartilhar, !compartilhando()),
      botao('Sair', () => Nuvem.sair()),
    );
  }
  box.appendChild(msg);
}

/* ---------- Nível do casal (dias juntos + missões cumpridas) ---------- */

// Pontos mínimos de cada nível e o nome dele
const NIVEIS_CASAL = [
  [0, 'Primeiro encontro'], [40, 'Namorando'], [120, 'Parceiros'], [260, 'Cúmplices'],
  [450, 'Alma gêmea'], [700, 'Inseparáveis'], [1000, 'Lenda do casal'],
];

function nivelCasal() {
  const dias = Math.floor((Date.now() - (state.desde || Date.now())) / 86400000);
  const pontos = dias * 2 + (state.feitas || 0) * 10;
  let n = 0;
  NIVEIS_CASAL.forEach((v, i) => { if (pontos >= v[0]) n = i; });
  const prox = NIVEIS_CASAL[n + 1];
  return { nivel: n + 1, nome: NIVEIS_CASAL[n][1], pontos, dias, prox: prox ? prox[0] : null,
    pct: prox ? (pontos - NIVEIS_CASAL[n][0]) / (prox[0] - NIVEIS_CASAL[n][0]) * 100 : 100 };
}

// Cartão de estatísticas do casal: selo do nível, três números grandes e barra até o próximo nível
function blocoNivelCasal() {
  const n = nivelCasal(), box = el('div', 'nivel-casal');
  const i = Nuvem.info();

  // Topo: selo com o número do nível + nome do nível + os dois nomes
  const topo = el('div', 'nc-topo');
  const selo = el('div', 'nc-selo'); selo.append(el('small', '', 'NÍVEL'), el('b', '', String(n.nivel)));
  const titulo = el('div', 'nc-titulo');
  titulo.append(el('strong', '', n.nome), el('small', '', (i.nome || 'Você') + '  +  ' + (i.parceiro || 'aguardando')));
  topo.append(selo, titulo);

  // Três números: dias, missões e pontos
  const stats = el('div', 'nc-stats');
  [[n.dias, n.dias === 1 ? 'dia juntos' : 'dias juntos'], [state.feitas || 0, 'missões'], [n.pontos, 'pontos']].forEach(([v, r]) => {
    const t = el('div', 'nc-stat'); t.append(el('b', '', String(v)), el('small', '', r)); stats.appendChild(t);
  });

  // Barra de progresso e quanto falta
  const barra = el('div', 'xp'), fill = el('div', 'xp-fill');
  fill.style.width = Math.max(4, Math.min(100, n.pct)) + '%';
  barra.appendChild(fill);
  const falta = n.prox
    ? 'Faltam ' + (n.prox - n.pontos) + ' pontos para ' + NIVEIS_CASAL[n.nivel][1]
    : 'Nível máximo alcançado';
  box.append(topo, stats, barra, el('small', 'nc-falta', falta),
    el('small', 'nc-dica', 'Cada dia juntos vale 2 pontos e cada missão cumprida vale 10.'));
  return box;
}

/* ---------- Meu boneco (avatar) ---------- */

let meuAvatar = Avatar.limpar(JSON.parse(localStorage.getItem('ms.avatar') || 'null'));
let avatarPersonalizado = !!localStorage.getItem('ms.avatar'); // false = ainda o padrão

// Troca meu avatar, grava no aparelho, avisa a nuvem e redesenha o boneco
function salvarAvatar(av) {
  meuAvatar = Avatar.limpar(av); avatarPersonalizado = true;
  localStorage.setItem('ms.avatar', JSON.stringify(meuAvatar));
  Nuvem.definirAvatar(meuAvatar);
  desenharMeuBoneco();
}

// Quem personalizou manda: sem avatar na nuvem sobe o local; sem avatar local adota o da nuvem
function sincronizarAvatar() {
  const i = Nuvem.info();
  if (!i.casalId) return;
  if (i.avatar && !avatarPersonalizado) {
    meuAvatar = Avatar.limpar(i.avatar); avatarPersonalizado = true;
    localStorage.setItem('ms.avatar', JSON.stringify(meuAvatar)); desenharMeuBoneco();
  } else if (!i.avatar && avatarPersonalizado) Nuvem.definirAvatar(meuAvatar);
}

// Tela de personalização: prévia 3D (ou SVG se não houver WebGL) + uma fileira de opções por parte
let previa3d = null; // controle da prévia 3D aberta (avatar3d.js); fechado ao sair da tela
function renderAvatar() {
  if (previa3d) { previa3d.parar(); previa3d = null; }
  const box = $('avatarBody'); box.replaceChildren();
  let tipo = 'pe'; // o que a prévia mostra: personagem ou carro
  const previa = el('div', 'avatar-previa');
  const palco = el('div', 'avatar-palco');
  const abas = el('div', 'avatar-abas');
  const abaPe = el('button', 'aba on', 'Personagem'), abaCarro = el('button', 'aba', 'Carro');
  [abaPe, abaCarro].forEach(b => { b.type = 'button'; });
  abas.append(abaPe, abaCarro); previa.append(palco, abas); box.appendChild(previa);
  // SVG gerado por Avatar (só índices validados): usado quando a prévia 3D não está disponível
  const svgPrevia = () => { palco.innerHTML = Avatar.svg(meuAvatar, tipo); palco.classList.add('so-svg'); };
  const mostrar = () => {
    if (window.Avatar3D && Avatar3D.disponivel()) {
      if (!previa3d) previa3d = Avatar3D.prever(palco, meuAvatar, tipo, svgPrevia);
      else previa3d.atualizar(meuAvatar, tipo);
    } else svgPrevia();
  };
  abaPe.onclick = () => { tipo = 'pe'; abaPe.classList.add('on'); abaCarro.classList.remove('on'); mostrar(); };
  abaCarro.onclick = () => { tipo = 'carro'; abaCarro.classList.add('on'); abaPe.classList.remove('on'); mostrar(); };
  mostrar();
  const partes = [['genero', 'Gênero'], ['pronto', 'Personagem pronto'], ['pele', 'Pele'], ['cabelo', 'Cabelo'], ['corCabelo', 'Cor do cabelo'], ['camisa', 'Camisa'], ['roupa', 'Roupa'], ['corCalca', 'Calça'], ['acessorio', 'Acessório'], ['corrente', 'Corrente'], ['modeloCarro', 'Modelo do carro'], ['corCarro', 'Cor do carro']];
  partes.forEach(([chave, rotulo]) => {
    const linha = el('div', 'opcoes'); linha.appendChild(el('small', '', rotulo));
    const fila = el('div', 'fila');
    Avatar.OPCOES[chave].forEach((v, idx) => {
      const b = el('button', 'opcao' + (meuAvatar[chave] === idx ? ' on' : ''));
      b.type = 'button'; b.setAttribute('aria-label', rotulo + ': ' + (v.startsWith('#') ? idx + 1 : v));
      // Ícone = o próprio boneco do mapa já com essa opção aplicada (SVG de índices validados)
      b.innerHTML = Avatar.mini({ ...meuAvatar, [chave]: idx }, chave, 44);
      if (!v.startsWith('#')) b.appendChild(el('span', 'opcao-nome', v));
      b.onclick = () => {
        meuAvatar = { ...meuAvatar, [chave]: idx };
        // Trocar o gênero já sugere o cabelo típico (o usuário ainda pode mudar depois)
        if (chave === 'genero') {
          if (idx === 1 && meuAvatar.cabelo === 0) meuAvatar.cabelo = 1;
          if (!VALE[0].cabelo(meuAvatar.cabelo) && idx === 0) meuAvatar.cabelo = 0;
          if (idx === 0 && meuAvatar.roupa === 2) meuAvatar.roupa = 0;
          meuAvatar.pronto = 0; // cada gênero tem a sua lista de prontos: trocar de gênero volta para Personalizado
        }
        mostrar(); renderAvatarOpcoes(box);
      };
      fila.appendChild(b);
    });
    linha.appendChild(fila); box.appendChild(linha);
  });
  renderAvatarOpcoes(box); // aplica já na abertura quais opções valem para o gênero salvo
  const ok = el('button', 'primary', 'Salvar boneco'); ok.type = 'button';
  ok.onclick = () => { salvarAvatar(meuAvatar); closeSheet(); toast('Boneco salvo'); };
  box.appendChild(ok);
}

// Separa as opções por gênero: o que não vale para o gênero escolhido some do menu.
// VALE[genero] diz quais cabelos/roupas existem; linhas inteiras são escondidas em LINHAS_PRONTO quando há personagem pronto.
const VALE = [
  { cabelo: i => [0, 3, 4].includes(i), roupa: i => i !== 2, pronto: i => i === 0 || i >= 10 },  // masculino: curto, careca, moicano; sem vestido; prontos 10-18
  { cabelo: i => [0, 1, 2, 3].includes(i), roupa: () => true, pronto: i => i < 10 },             // feminino: curto, longo, coque, careca; prontos 1-9
];
const LINHAS_PRONTO = ['pele', 'cabelo', 'corCabelo', 'camisa', 'roupa', 'corCalca', 'acessorio', 'corrente']; // personagem pronto já vem vestido

// Atualiza só o destaque e os ícones das opções (sem recriar a prévia 3D)
function renderAvatarOpcoes(box) {
  const chaves = ['genero', 'pronto', 'pele', 'cabelo', 'corCabelo', 'camisa', 'roupa', 'corCalca', 'acessorio', 'corrente', 'modeloCarro', 'corCarro'];
  box.querySelectorAll('.opcoes').forEach((linha, i) => {
    const chave = chaves[i];
    linha.querySelectorAll('.opcao').forEach((b, idx) => {
      b.classList.toggle('on', meuAvatar[chave] === idx);
      const nome = b.querySelector('.opcao-nome');
      b.innerHTML = Avatar.mini({ ...meuAvatar, [chave]: idx }, chave, 44);
      if (nome) b.appendChild(nome);
      const regra = VALE[meuAvatar.genero] && VALE[meuAvatar.genero][chave];
      b.style.display = regra && !regra(idx) ? 'none' : '';
    });
    const veste = meuAvatar.pronto > 0 && LINHAS_PRONTO.includes(chave);
    linha.style.display = veste ? 'none' : '';
  });
}

/* ---------- Andar pelo mapa: a pé ou de carro ---------- */

const LIM_CARRO = 3.5, LIM_PE = 2; // m/s (12,6 km/h e 7,2 km/h): histerese evita ficar trocando
let modo = 'pe', votosCarro = 0, ultimaLeitura = null, ultimaAndada = 0;
let compartilhar = localStorage.getItem('ms.compartilhar') === '1';
const compartilhando = () => compartilhar;

function alternarCompartilhar() {
  compartilhar = !compartilhar;
  localStorage.setItem('ms.compartilhar', compartilhar ? '1' : '0');
  if (!compartilhar) Nuvem.pararPosicao();
  else if (meMarker) { const p = meMarker.getLatLng(); Nuvem.enviarPosicao(p.lat, p.lng, modo); }
  renderCloud();
}

// Cria (ou recria) meu boneco no mapa, na posição atual, com o modo certo
function desenharMeuBoneco() {
  if (!meMarker) return;
  meMarker.setIcon(Avatar.icone(meuAvatar, modo, true, false));
  Avatar.nomear(meMarker, Nuvem.info().nome || 'Você');
}

// Chamado a cada leitura do GPS: decide o modo, anda o boneco e (se ligado) avisa o parceiro
function atualizarMinhaPosicao(c, velGps, quando) {
  let v = typeof velGps === 'number' && velGps >= 0 ? velGps : null;
  // Sem velocidade do aparelho: calcula pela distância entre as duas últimas leituras
  if (v === null && ultimaLeitura) {
    const dt = ((quando || Date.now()) - ultimaLeitura.t) / 1000;
    if (dt > 0.5) v = metros(ultimaLeitura.c, c) / dt;
  }
  ultimaLeitura = { c, t: quando || Date.now() };
  const antes = modo;
  if (v !== null) {
    votosCarro = v > LIM_CARRO ? votosCarro + 1 : 0;
    if (modo === 'pe' && votosCarro >= 2) modo = 'carro';
    else if (modo === 'carro' && v < LIM_PE) modo = 'pe';
  }
  if (!meMarker) {
    meMarker = L.marker(c, { icon: Avatar.icone(meuAvatar, modo, true, false), zIndexOffset: 1000 }).addTo(map);
    desenharMeuBoneco();
  } else {
    if (modo !== antes) desenharMeuBoneco();
    Avatar.mover(meMarker, c, 900);
  }
  // Perna balançando só enquanto se mexe
  const e = meMarker.getElement();
  if (e) e.firstChild.classList.toggle('andando', v !== null && v > 0.4);
  ultimaAndada = Date.now();
  $('hudModo').textContent = modo === 'carro' ? 'De carro' : 'A pé';
  if (compartilhar) Nuvem.enviarPosicao(c[0], c[1], modo);
  renderParceiro();
}

/* ---------- Parceiro no mapa, distância e rota ---------- */

let parceiroMarker = null, parceiroSim = null;
const DISTANTE = 300; // metros: acima disso aparece o cartão com a rota

// Quem é o parceiro agora: dado da nuvem, ou o falso do modo ?sim
function parceiroAtual() {
  if (parceiroSim) return parceiroSim;
  const i = Nuvem.info();
  return i.posParceiro ? { nome: i.parceiro, avatar: i.avatarParceiro, ...i.posParceiro } : null;
}

// Link do Google Maps com a rota (a pé ou de carro) até o parceiro: sem chave e sem custo
function linkRota(de, para, modoRota) {
  return 'https://www.google.com/maps/dir/?api=1&origin=' + de.join(',') + '&destination=' + para.join(',') +
    '&travelmode=' + (modoRota === 'carro' ? 'driving' : 'walking');
}

// Rota estilo GTA: contorno escuro + faixa rosa + setas brancas correndo, seguindo as ruas.
// Sem internet ou sem resposta do servidor: linha reta tracejada.
let camadasRota = null, rotaInfo = null, rotaSeq = 0;
function limparRota() {
  if (camadasRota) { camadasRota.remove(); camadasRota = null; }
  rotaInfo = null; rotaSeq++;
}
function pintarRota(pontos, reta) {
  if (!camadasRota) camadasRota = L.layerGroup().addTo(map);
  camadasRota.clearLayers();
  if (reta) {
    L.polyline(pontos, { color: '#ff3d9a', weight: 3, dashArray: '6 8', opacity: 0.8 }).addTo(camadasRota);
    return;
  }
  const base = { lineCap: 'round', lineJoin: 'round', interactive: false };
  L.polyline(pontos, { ...base, color: '#14061f', weight: 11, opacity: 0.9 }).addTo(camadasRota);
  L.polyline(pontos, { ...base, color: '#ff3d9a', weight: 7, opacity: 1 }).addTo(camadasRota);
  L.polyline(pontos, { ...base, color: '#ffffff', weight: 2.5, opacity: 0.9, dashArray: '2 16', className: 'rota-fluxo' }).addTo(camadasRota);
}
function desenharRota(de, para, longe) {
  if (!longe) { limparRota(); return; }
  const eu = ++rotaSeq;
  if (!camadasRota) pintarRota([de, para], true); // enquanto a rota não chega, linha reta
  Rota.buscar(de, para, modo).then(r => {
    if (eu !== rotaSeq || !r) return; // chegou atrasada ou falhou
    rotaInfo = r; pintarRota(r.pontos, false); renderTempoRota();
  });
}
// Mostra distância e tempo da rota no cartão do parceiro
function renderTempoRota() {
  const alvo = document.getElementById('rotaTempo');
  if (alvo && rotaInfo) alvo.textContent = 'Rota: ' + distTexto(rotaInfo.metros) + ' | ' + Math.max(1, Math.round(rotaInfo.segundos / 60)) + ' min';
}

function renderParceiro() {
  const p = parceiroAtual(), card = $('partnerCard');
  if (!p) {
    if (parceiroMarker) { parceiroMarker.remove(); parceiroMarker = null; }
    limparRota();
    card.hidden = true; return;
  }
  const pos = [p.lat, p.lng];
  const icone = Avatar.icone(Avatar.limpar(p.avatar), p.modo, true, true);
  if (!parceiroMarker) { parceiroMarker = L.marker(pos, { icon: icone, zIndexOffset: 900 }).addTo(map); }
  else {
    if (parceiroMarker._modo !== p.modo || parceiroMarker._av !== JSON.stringify(p.avatar)) parceiroMarker.setIcon(icone);
    Avatar.mover(parceiroMarker, pos, 1500);
  }
  parceiroMarker._modo = p.modo; parceiroMarker._av = JSON.stringify(p.avatar);
  Avatar.nomear(parceiroMarker, p.nome || 'Parceiro(a)');
  const el2 = parceiroMarker.getElement();
  if (el2) el2.firstChild.classList.toggle('andando', Date.now() - (p.t || 0) < 20000);

  if (!meMarker) { card.hidden = true; return; }
  const eu = meMarker.getLatLng(), d = metros([eu.lat, eu.lng], pos);
  const longe = d > DISTANTE;
  desenharRota([eu.lat, eu.lng], pos, longe);

  const min = Math.round((Date.now() - (p.t || Date.now())) / 60000);
  card.replaceChildren(
    el('strong', '', (p.nome || 'Parceiro(a)') + ' está a ' + distTexto(d)),
    el('small', '', (p.modo === 'carro' ? 'De carro' : 'A pé') + (min >= 2 ? ' | visto há ' + min + ' min' : ' | ao vivo')),
  );
  if (longe) card.appendChild(el('small', '', '')).id = 'rotaTempo';
  renderTempoRota();
  const acoes = el('div', 'active-actions');
  const ver = el('button', '', 'Ver os dois'); ver.onclick = () => map.fitBounds([[eu.lat, eu.lng], pos], { padding: [60, 60] });
  acoes.appendChild(ver);
  if (d > DISTANTE) {
    const rota = el('button', 'primary', 'Rota até ' + (p.nome || 'parceiro(a)'));
    rota.onclick = () => window.open(linkRota([eu.lat, eu.lng], pos, modo), '_blank', 'noopener');
    acoes.appendChild(rota);
  }
  card.appendChild(acoes); card.hidden = false;
}

// Atualiza o "visto há" e a distância mesmo sem novo sinal
setInterval(renderParceiro, 15000);

// Acompanha o GPS de verdade (a cada movimento); o locate() só centra o mapa uma vez
let vigia = null;
function vigiarGps() {
  if (!navigator.geolocation || vigia !== null || SIM) return;
  vigia = navigator.geolocation.watchPosition(
    pos => atualizarMinhaPosicao([pos.coords.latitude, pos.coords.longitude], pos.coords.speed, pos.timestamp),
    () => {}, { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
}

/* ---------- Modo de teste (?sim=1): sem GPS, o boneco anda sozinho ---------- */

const SIM = new URLSearchParams(location.search).has('sim');
function iniciarSim() {
  const base = state && state.missions[0] ? [state.missions[0].lat, state.missions[0].lng] : CENTRO_PADRAO;
  let i = 0, eu = [...base];
  const parceiro = { nome: 'Giulia', avatar: { genero: 1, pele: 2, cabelo: 1, corCabelo: 1, camisa: 2, acessorio: 0, roupa: 0, corrente: 1, corCarro: 2, corCalca: 1 }, lat: base[0] + 0.006, lng: base[1] + 0.008, modo: 'pe', t: Date.now() };
  parceiroSim = parceiro;
  map.setView(base, 15);
  setInterval(() => {
    i++;
    const carroAgora = Math.floor(i / 15) % 2 === 1;           // 15 s a pé, 15 s de carro
    const passo = carroAgora ? 0.0001 : 0.00001;                // ~11 m e ~1 m por segundo
    eu = [eu[0] + passo * 0.4, eu[1] + passo];
    atualizarMinhaPosicao(eu, carroAgora ? 14 : 1.3, Date.now());
    parceiro.lat -= 0.000008; parceiro.lng -= 0.000012; parceiro.t = Date.now();
    renderParceiro();
  }, 1000);
}

// Marca o botão "Casal" com "!" enquanto o progresso não está salvo na nuvem (sem login ou sem casal)
function marcarProtecao() {
  const i = Nuvem.info();
  $('btnCloud').classList.toggle('alerta', i.ligada && !i.codigo);
}

// Recebe da nuvem um estado mais novo: troca o local e redesenha tudo
Nuvem.iniciar({
  pegar: () => state,
  aplicar: est => { state = est; saveRaw(); renderAll(); },
  aoMudar: () => { marcarProtecao(); if (!$('viewCloud').hidden) renderCloud(); sincronizarAvatar(); renderParceiro(); },
});

/* ---------- Início ---------- */

if (state) renderAll();
marcarProtecao();
locate(true);
vigiarGps();
if (SIM) setTimeout(iniciarSim, 500);

// Service worker: guarda o app para abrir offline
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
