/*
 * Missões Secundárias — rota pelas ruas até o parceiro, no estilo do waypoint do GTA.
 *
 * O que faz: pede o caminho a um servidor de rotas aberto (OpenStreetMap), a pé ou de carro, e
 * devolve a lista de pontos que segue as ruas, mais distância (m) e tempo (s).
 * Como usar: carregar antes do app.js (<script src="rota.js">). Rota.buscar(de, para, 'pe'|'carro')
 *   devolve uma Promise com { pontos: [[lat,lng]...], metros, segundos } ou null se falhar.
 *
 * Perguntas rápidas:
 *  - Precisa de chave ou conta?  Não: routing.openstreetmap.de é público e gratuito (uso leve).
 *  - O que sai do aparelho?  Só as duas coordenadas (você e o parceiro), e só quando passam de 300 m.
 *  - Sem internet?  Devolve null e o app desenha a linha reta tracejada, como antes.
 *  - Com que frequência pede?  No máximo a cada 15 s e só se alguém andou mais de 60 m.
 */
'use strict';

(function () {
  const BASE = {
    pe: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot/',
    carro: 'https://routing.openstreetmap.de/routed-car/route/v1/driving/',
  };
  const INTERVALO = 15000, MOVIMENTO = 60; // ms entre pedidos, metros andados para justificar novo pedido
  let ultimo = null; // { t, de, para, modo, resultado }

  // Distância em metros entre dois pontos [lat, lng] (haversine)
  function dist(a, b) {
    const R = 6371000, rad = x => x * Math.PI / 180;
    const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Reaproveita o último resultado enquanto ninguém andou muito e o intervalo não passou
  async function buscar(de, para, modo) {
    const m = modo === 'carro' ? 'carro' : 'pe', agora = Date.now();
    if (ultimo && ultimo.modo === m &&
        (agora - ultimo.t < INTERVALO || (dist(de, ultimo.de) < MOVIMENTO && dist(para, ultimo.para) < MOVIMENTO))) {
      return ultimo.resultado;
    }
    ultimo = { t: agora, de, para, modo: m, resultado: ultimo && ultimo.modo === m ? ultimo.resultado : null };
    try {
      const url = BASE[m] + de[1] + ',' + de[0] + ';' + para[1] + ',' + para[0] + '?overview=full&geometries=geojson';
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(), rt = j.routes && j.routes[0];
      if (!rt) throw new Error('sem rota');
      ultimo.resultado = { pontos: rt.geometry.coordinates.map(c => [c[1], c[0]]), metros: rt.distance, segundos: rt.duration };
    } catch (e) { /* mantém o último resultado (ou null): o app cai na linha reta */ }
    return ultimo.resultado;
  }

  window.Rota = { buscar };
})();
