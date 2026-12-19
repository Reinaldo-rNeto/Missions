/*
 * Missões Secundárias — bonequinho (avatar) personalizável.
 *
 * O que faz: desenha o boneco em SVG a partir de um objeto pequeno de índices
 * ({ genero, pele, cabelo, corCabelo, camisa, acessorio, roupa, corrente, corCarro, corCalca }), troca para um carrinho quando a
 * pessoa está de carro, cria o ícone do mapa e move o marcador suavemente.
 *
 * Como usar: carregar antes do app.js (<script src="avatar.js">). Checar: node --check avatar.js
 *
 * Perguntas rápidas:
 *  - Onde fica salvo?  localStorage "ms.avatar" e, no casal, em membros.avatar (nuvem.js).
 *  - Dá para injetar HTML pelo avatar?  Não: só índices numéricos entram, validados em limpar().
 *  - Usa imagem externa?  Não, tudo é SVG desenhado aqui.
 *
 * Interface pública (window.Avatar): OPCOES, padrao, limpar, svg, mini, icone, nomear, mover.
 */
'use strict';

(function () {
  // Opções de cada parte: rótulo para a tela e valores. O índice salvo aponta para estas listas.
  const PELE = ['#ffdbb4', '#f1c27d', '#c68642', '#8d5524', '#5c3a1e'];
  const COR_CABELO = ['#2b1b12', '#6b3f1d', '#d9a441', '#c8442e', '#8a8a8a', '#3d7bff'];
  const CAMISA = ['#ff3d9a', '#ff9a3d', '#8a3dff', '#3dd5ff', '#46d37c', '#f2f2f2'];
  const ESTILOS = ['Curto', 'Longo', 'Coque', 'Careca', 'Moicano'];
  const ACESSORIOS = ['Nenhum', 'Óculos', 'Boné', 'Óculos escuros'];
  const GENEROS = ['Masculino', 'Feminino'];
  const ROUPAS = ['Camiseta', 'Jaqueta', 'Vestido'];
  const CORRENTES = ['Nenhuma', 'Prata', 'Dourada'];
  const COR_CORRENTE = [null, '#d8dde6', '#ffc933'];       // cor usada no SVG e no 3D
  const CARRO = ['#ff3d9a', '#ff9a3d', '#8a3dff', '#3dd5ff', '#46d37c', '#f2f2f2', '#e63946', '#222222'];
  const CALCA = ['#2a2350', '#1f3a6b', '#222222', '#5c4a32', '#6b6f78'];

  // Modelos 3D de carro (Kenney Car Kit, CC0): o nome aqui é o do menu; o arquivo fica em avatar3d.js
  const MODELOS_CARRO = ['Sedan', 'Esportivo', 'SUV', 'Táxi', 'Polícia', 'Van'];

  // Personagens prontos (Quaternius, CC0): 0 = montar o boneco peça por peça; 1-9 = feminino (Women); 10-18 = masculino (Men)
  const PRONTOS = ['Personalizado', 'Aventureira', 'Formal', 'Medieval', 'Punk', 'Sci-Fi', 'Soldado', 'Terno', 'Bruxa', 'Operária',
    'Aventureiro', 'Rei', 'Fazendeiro', 'Praia', 'Operário', 'Punk', 'Swat', 'Terno', 'Astronauta'];

  const OPCOES = {
    pronto: PRONTOS, genero: GENEROS, pele: PELE, corCabelo: COR_CABELO, camisa: CAMISA,
    cabelo: ESTILOS, acessorio: ACESSORIOS,
    roupa: ROUPAS, corrente: CORRENTES, corCarro: CARRO, corCalca: CALCA, modeloCarro: MODELOS_CARRO,
  };

  const padrao = () => ({ genero: 0, pele: 1, cabelo: 0, corCabelo: 0, camisa: 0, acessorio: 0, roupa: 0, corrente: 0, corCarro: 0, corCalca: 0, modeloCarro: 0, pronto: 0 }); // pronto fica por último: salvos antigos sem ele viram 0

  // Garante índices inteiros dentro da faixa: qualquer lixo vira o valor padrão
  function limpar(av) {
    const p = padrao(), o = {};
    for (const k of Object.keys(p)) {
      const n = av && Number.isInteger(av[k]) ? av[k] : p[k];
      o[k] = Math.max(0, Math.min(OPCOES[k].length - 1, n));
    }
    return o;
  }

  // Cabelo atrás da cabeça e franja na frente, conforme o estilo (cabeça: círculo em 20,14 raio 9)
  function cabelo(a, cor) {
    switch (a.cabelo) {
      case 1: return '<path d="M10 14a10 10 0 0 1 20 0v14h-4V14h-12v14h-4z" fill="' + cor + '"/>';           // longo
      case 2: return '<circle cx="20" cy="3.5" r="4.5" fill="' + cor + '"/><path d="M11 14a9 9 0 0 1 18 0z" fill="' + cor + '"/>'; // coque
      case 3: return '';                                                                                      // careca
      case 4: return '<path d="M17 2h6l1 11h-8z" fill="' + cor + '"/>';                                       // moicano
      default: return '<path d="M10.5 14a9.5 9.5 0 0 1 19 0c-4-3-9-3-12-5-2 2-4 4-7 5z" fill="' + cor + '"/>'; // curto
    }
  }

  // Acessório por cima da cabeça
  function acessorio(a) {
    if (a.acessorio === 1) return '<g fill="none" stroke="#222" stroke-width="1.2"><circle cx="16" cy="14" r="3"/><circle cx="24" cy="14" r="3"/><path d="M19 14h2"/></g>';
    if (a.acessorio === 3) return '<path d="M12.5 12h15v4h-5l-1-1.5h-3L17.5 16h-5z" fill="#111"/>';
    if (a.acessorio === 2) return '<path d="M10 11a10 10 0 0 1 20 0z" fill="#e63946"/><path d="M26 10h8v2h-8z" fill="#b82b36"/>';
    return '';
  }

  // Jaqueta: mangas e laterais escuras por cima da camisa, com a frente aberta mostrando a camisa
  function jaqueta(a) {
    if (a.roupa !== 1) return '';
    return '<path d="M11 24h5l1 19h-6z M29 24h-5l-1 19h6z" fill="#2b2f3a"/>' +
      '<rect class="braco e" x="7" y="26" width="5" height="12" rx="2.5" fill="#2b2f3a"/>' +
      '<rect class="braco d" x="28" y="26" width="5" height="12" rx="2.5" fill="#2b2f3a"/>';
  }

  // Vestido: saia em A na cor da camisa, cobrindo o quadril (pernas aparecem embaixo)
  function vestido(a) {
    return a.roupa === 2 ? '<path d="M12 24h16l5 21H7z" fill="' + CAMISA[a.camisa] + '"/><path d="M12 34h16" stroke="rgba(0,0,0,.18)" stroke-width="1.2"/>' : '';
  }

  // Detalhes do rosto feminino: cílios e batom
  function rostoF(a) {
    return a.genero === 1 ? '<path d="M15 13.6l-1.3-1.1M25 13.6l1.3-1.1" stroke="#222" stroke-width=".9" stroke-linecap="round"/><path d="M18.4 19q1.6 1.3 3.2 0" fill="none" stroke="#d6336c" stroke-width="1.1" stroke-linecap="round"/>' : '';
  }

  // Corrente no pescoço (nada se for "Nenhuma")
  function corrente(a) {
    const c = COR_CORRENTE[a.corrente];
    return c ? '<path d="M15.5 24c1 4 8 4 9 0" fill="none" stroke="' + c + '" stroke-width="1.3" stroke-linecap="round"/><circle cx="20" cy="27.6" r="1.3" fill="' + c + '"/>' : '';
  }

  // Boneco a pé. "vb" recorta o desenho (usado nos ícones do menu); sem ele mostra o corpo inteiro.
  // Pernas e braços têm classes para o CSS balançar enquanto anda.
  function bonecoPe(a, vb, w, h) {
    const pele = PELE[a.pele], cor = COR_CABELO[a.corCabelo], cam = CAMISA[a.camisa];
    const f = a.genero === 1, tx = f ? 12 : 11, tw = f ? 16 : 18; // tronco mais estreito no feminino
    return '<svg viewBox="' + (vb || '0 0 40 62') + '" width="' + (w || 34) + '" height="' + (h || 52) + '" aria-hidden="true">' +
      (a.cabelo === 1 ? cabelo(a, cor) : '') +
      '<rect class="perna e" x="14" y="40" width="5" height="18" rx="2.5" fill="' + CALCA[a.corCalca] + '"/>' +
      '<rect class="perna d" x="21" y="40" width="5" height="18" rx="2.5" fill="' + CALCA[a.corCalca] + '"/>' +
      '<rect class="braco e" x="7" y="26" width="5" height="15" rx="2.5" fill="' + pele + '"/>' +
      '<rect class="braco d" x="28" y="26" width="5" height="15" rx="2.5" fill="' + pele + '"/>' +
      '<rect x="' + tx + '" y="24" width="' + tw + '" height="19" rx="5" fill="' + cam + '"/>' +
      jaqueta(a) + vestido(a) + corrente(a) +
      '<circle cx="20" cy="14" r="9" fill="' + pele + '"/>' +
      (a.cabelo === 1 ? '' : cabelo(a, cor)) +
      '<circle cx="17" cy="14.5" r="1" fill="#222"/><circle cx="23" cy="14.5" r="1" fill="#222"/>' +
      rostoF(a) + acessorio(a) + '</svg>';
  }

  // Carrinho com a cabeça do boneco na janela
  function carro(a, vb, w, h) {
    const pele = PELE[a.pele], cor = COR_CABELO[a.corCabelo], cam = CARRO[a.corCarro];
    return '<svg viewBox="' + (vb || '0 0 72 44') + '" width="' + (w || 68) + '" height="' + (h || 42) + '" aria-hidden="true">' +
      '<path d="M6 30c0-5 2-8 6-9l8-9c1-1 3-2 5-2h20c2 0 4 1 5 2l8 9c4 1 6 4 6 9v3H6z" fill="' + cam + '" stroke="#1a0626" stroke-width="1.5"/>' +
      '<path d="M22 14h12v8H17zM38 14h8l7 8H38z" fill="#bfe9ff" stroke="#1a0626" stroke-width="1"/>' +
      '<g transform="translate(23 9) scale(.5)"><circle cx="20" cy="14" r="9" fill="' + pele + '"/>' + cabelo(a, cor) + acessorio(a) + '</g>' +
      '<g class="roda"><circle cx="20" cy="34" r="6.5" fill="#222"/><circle cx="20" cy="34" r="2.5" fill="#999"/></g>' +
      '<g class="roda"><circle cx="52" cy="34" r="6.5" fill="#222"/><circle cx="52" cy="34" r="2.5" fill="#999"/></g>' +
      '<rect x="64" y="26" width="4" height="4" rx="1" fill="#ffe27a"/></svg>';
  }

  const svg = (av, modo) => (modo === 'carro' ? carro : bonecoPe)(limpar(av));

  // Ícone do menu de personalização: o mesmo boneco do mapa, recortado na parte que a opção muda
  const RECORTE = { cabelo: '8 0 24 28', corCabelo: '8 0 24 28', acessorio: '8 0 24 28', pele: '8 0 24 28',
    camisa: '4 22 32 24', roupa: '4 22 32 24', corrente: '4 22 32 24', calca: '8 38 24 24', corCalca: '8 38 24 24',
    genero: '0 0 40 62' };
  function mini(av, parte, tam) {
    const a = limpar(av), t = tam || 40;
    if (parte === 'corCarro' || parte === 'modeloCarro') return carro(a, '0 4 72 40', t, t * 0.56);
    const vb = RECORTE[parte] || RECORTE.genero, [, , vw, vh] = vb.split(' ').map(Number);
    return bonecoPe(a, vb, t, t * vh / vw);
  }

  // Ícone do Leaflet: boneco ou carro, com etiqueta de nome e classe do modo (anima andando)
  function icone(av, modo, nome, parceiro) {
    const limpo = limpar(av);
    const html = '<div data-av="' + Object.values(limpo).join(',') + '" data-modo="' + (modo === 'carro' ? 'carro' : 'pe') + '" class="boneco ' + (modo === 'carro' ? 'carro' : 'pe') + (parceiro ? ' parceiro' : '') + '">' +
      '<div class="corpo">' + svg(limpo, modo) + '</div>' +
      (nome ? '<span class="rotulo"></span>' : '') + '</div>';
    return L.divIcon({ className: '', html, iconSize: [68, 64], iconAnchor: [34, 58] });
  }

  // Coloca o nome na etiqueta sem interpretar HTML
  function nomear(marker, nome) {
    const r = marker.getElement() && marker.getElement().querySelector('.rotulo');
    if (r) r.textContent = nome || '';
  }

  // Vira o boneco para o lado em que ele anda (esquerda/direita)
  function virar(marker, dLng, dLat, lat) {
    const c = marker.getElement() && marker.getElement().querySelector('.corpo');
    if (!c || Math.abs(dLng) + Math.abs(dLat) < 1e-7) return;
    // Rumo em radianos (0 = norte, pi/2 = leste): o avatar3d.js usa para girar o modelo 3D
    c.dataset.rumo = Math.atan2(dLng * Math.cos(lat * Math.PI / 180), dLat);
    if (!c.dataset.tresd) c.style.transform = dLng < 0 ? 'scaleX(-1)' : 'scaleX(1)';
  }

  // Move o marcador até o destino em "ms" milissegundos (o boneco desliza, não teleporta)
  const animacoes = new WeakMap();
  function mover(marker, destino, ms) {
    const de = marker.getLatLng(), fim = { lat: destino[0], lng: destino[1] };
    const antiga = animacoes.get(marker);
    if (antiga) cancelAnimationFrame(antiga);
    // Salto grande (primeira posição ou voo longo): sem animação
    if (Math.abs(de.lat - fim.lat) + Math.abs(de.lng - fim.lng) > 0.01 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      marker.setLatLng(destino); return;
    }
    virar(marker, fim.lng - de.lng, fim.lat - de.lat, de.lat);
    const t0 = performance.now();
    const passo = agora => {
      const k = Math.min(1, (agora - t0) / ms);
      marker.setLatLng([de.lat + (fim.lat - de.lat) * k, de.lng + (fim.lng - de.lng) * k]);
      if (k < 1) animacoes.set(marker, requestAnimationFrame(passo));
    };
    animacoes.set(marker, requestAnimationFrame(passo));
  }

  window.Avatar = { OPCOES, COR_CORRENTE, padrao, limpar, svg, mini, icone, nomear, mover };
})();
