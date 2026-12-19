/*
 * Missões Secundárias — boneco e carro em 3D no mapa (three.js).
 *
 * O que faz: troca o desenho SVG dos marcadores (.boneco) por um modelo 3D animado:
 *  - a pé: personagem low-poly com as animações Walk (andando) e Idle (parado);
 *  - de carro: carro low-poly com as rodas girando;
 *  - o modelo gira para a direção em que a pessoa anda (data-rumo, gravado por avatar.js).
 * Pele, cabelo, camisa e calça seguem as cores da tela "Boneco"; o carro tem cor própria.
 * Boné, óculos, corrente e jaqueta aberta são peças 3D feitas em código, presas aos ossos.
 *
 * Como usar: já vem ligado no index.html (<script type="module" src="avatar3d.js">).
 *  Testar: node --check não serve (é módulo); abrir http://localhost:8080/?sim=1 e olhar o mapa.
 *
 * Perguntas rápidas:
 *  - E se o aparelho não tiver WebGL ou o modelo falhar?  Fica o SVG de antes (avatar.js); nada quebra.
 *  - De onde vêm os modelos?  modelos/casual.glb (Quaternius, "Ultimate Modular Men", Casual Character) e
 *    modelos/carro.glb (Quaternius, "Car"), ambos CC0 (domínio público) via poly.pizza.
 *  - Funciona offline?  Sim: three.js e os modelos estão no cache do sw.js.
 *  - Quantos contextos WebGL?  Um só, compartilhado: cada marcador recebe uma cópia 2D do quadro.
 *  - Estilo de cabelo?  O modelo é um só: vale a cor. Boné, óculos, corrente e jaqueta valem em 3D.
 */
import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { clone } from './vendor/utils/SkeletonUtils.js';

const TAM = 208;                 // lado do quadro renderizado, em pixels (o CSS mostra em 104px: nítido em tela 2x)
const FRENTE_CARRO = 1;          // 1 = a frente do carro aponta para +z no arquivo; -1 = para -z
const ALTURA_PE = 2, COMPRIMENTO_CARRO = 3.6; // tamanho de cada modelo na cena (unidades)

let renderer, camera;
try {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(TAM, TAM, false);
  renderer.setPixelRatio(1);
  camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
} catch (e) { renderer = null; } // sem WebGL: continua o SVG

// Mesmos arrays de cores do avatar.js (lidos de window.Avatar.OPCOES, sem duplicar)
const cores = () => window.Avatar.OPCOES;

// Carrega cada .glb uma vez só
const loader = new GLTFLoader();
const cache = {};
function carregar(url) {
  if (!cache[url]) cache[url] = loader.loadAsync(url);
  return cache[url];
}

// Ajusta o modelo: escala pelo tamanho desejado, centra no chão (x/z = 0, base em y = 0)
function normalizar(obj, alvo, eixo) {
  const caixa = new THREE.Box3().setFromObject(obj), t = caixa.getSize(new THREE.Vector3());
  obj.scale.multiplyScalar(alvo / t[eixo]);
  const c2 = new THREE.Box3().setFromObject(obj), centro = c2.getCenter(new THREE.Vector3());
  obj.position.set(obj.position.x - centro.x, obj.position.y - c2.min.y, obj.position.z - centro.z);
}

// Personagem animado: a caixa das malhas engana (arquivo tem malha com escala 100), então mede pelos ossos
function normalizarOsso(obj, alvo) {
  obj.updateMatrixWorld(true);
  const caixa = new THREE.Box3(), p = new THREE.Vector3();
  obj.traverse(o => { if (o.isBone) caixa.expandByPoint(o.getWorldPosition(p)); });
  const k = alvo / caixa.getSize(new THREE.Vector3()).y;
  obj.scale.multiplyScalar(k);
  obj.position.set(-(caixa.min.x + caixa.max.x) / 2 * k, -caixa.min.y * k, -(caixa.min.z + caixa.max.z) / 2 * k);
}

// Cada material é copiado para a instância poder ter cores próprias
function pintar(raiz, porNome) {
  raiz.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false; // a caixa de colisão do modelo animado pode vir errada: nunca esconder
    o.material = o.material.clone();
    const cor = porNome[o.material.name];
    if (cor) o.material.color.set(cor);
  });
}

const JAQUETA = '#2b2f3a'; // cor da jaqueta (a camisa aparece só na frente aberta)

// Material simples e opaco para as peças feitas em código
const mat = cor => new THREE.MeshStandardMaterial({ color: cor, roughness: 0.6, metalness: 0.1 });

// Cria um grupo preso ao osso, com eixos iguais aos da cena (y para cima, z para a frente) e escala 1:
// assim as medidas das peças abaixo são em unidades da cena, sem depender da orientação do osso
function ancora(osso) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  osso.matrixWorld.decompose(p, q, s);
  const g = new THREE.Group();
  g.quaternion.copy(q).invert(); g.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
  osso.add(g);
  return g;
}

// Boné, óculos, corrente e peito da jaqueta: peças 3D presas aos ossos (acompanham a animação)
function acessorios(modelo, cena, av, O) {
  cena.updateMatrixWorld(true);
  const osso = nome => { let r = null; modelo.traverse(o => { if (o.name === nome && !o.isMesh) r = o; }); return r; };
  const cab = osso('Head'), fim = osso('Head_end'), peito = osso('Chest');
  if (!cab || !fim || !peito) return;
  const pos = o => o.getWorldPosition(new THREE.Vector3());
  const H = pos(fim).y - pos(cab).y;            // altura da cabeça em unidades da cena
  const R = H * 0.5;                            // raio aproximado do crânio
  const centro = H * 0.5;                       // centro da cabeça acima do osso Head

  const c = ancora(cab);
  if (av.acessorio === 2) { // boné: cúpula + aba para a frente
    const cupula = new THREE.Mesh(new THREE.SphereGeometry(R * 1.12, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat('#e63946'));
    cupula.position.set(0, centro + R * 0.1, 0);
    const aba = new THREE.Mesh(new THREE.BoxGeometry(R * 1.1, R * 0.07, R * 0.7), mat('#b82b36'));
    aba.position.set(0, centro + R * 0.35, R * 1.15);
    c.add(cupula, aba);
  }
  if (av.acessorio === 1 || av.acessorio === 3) { // óculos: duas lentes + ponte
    const escuro = av.acessorio === 3;
    const m = mat(escuro ? '#111111' : '#222222');
    for (const x of [-1, 1]) {
      const lente = escuro
        ? new THREE.Mesh(new THREE.BoxGeometry(R * 0.55, R * 0.3, R * 0.06), m)
        : new THREE.Mesh(new THREE.TorusGeometry(R * 0.2, R * 0.04, 8, 16), m);
      lente.position.set(x * R * 0.33, centro + R * 0.05, R * 0.95);
      c.add(lente);
    }
    const ponte = new THREE.Mesh(new THREE.BoxGeometry(R * 0.2, R * 0.05, R * 0.05), m);
    ponte.position.set(0, centro + R * 0.07, R * 0.95); c.add(ponte);
  }

  const corCorr = window.Avatar.COR_CORRENTE[av.corrente];
  const p = ancora(peito); // origem no osso do peito: y sobe até o pescoço, z sai pela frente do peito
  if (corCorr) { // corrente: arco pendurado no peito (U) + pingente
    const m = mat(corCorr);
    const arco = new THREE.Mesh(new THREE.TorusGeometry(R * 0.7, R * 0.06, 8, 24, Math.PI), m);
    arco.rotation.z = Math.PI; arco.position.set(0, R * 0.95, R * 0.95);
    const ping = new THREE.Mesh(new THREE.SphereGeometry(R * 0.16, 10, 8), m);
    ping.position.set(0, R * 0.25, R * 0.97);
    p.add(arco, ping);
  }

  if (av.roupa === 1) { // jaqueta aberta: faixa da camisa no meio do peito
    const faixa = new THREE.Mesh(new THREE.BoxGeometry(R * 0.55, R * 2.6, R * 0.1), mat(O.camisa[av.camisa]));
    faixa.position.set(0, -R * 0.2, R * 0.9);
    p.add(faixa);
  }
}

// Cria o modelo 3D de um marcador (tipo 'pe' ou 'carro') com as cores do avatar
async function criar(tipo, av) {
  const O = cores();
  const cena = new THREE.Scene();
  cena.add(new THREE.HemisphereLight(0xffffff, 0x556070, 2.4));
  const sol = new THREE.DirectionalLight(0xffffff, 2); sol.position.set(3, 6, 4); cena.add(sol);

  const gltf = await carregar(tipo === 'carro' ? 'modelos/carro.glb' : 'modelos/casual.glb');
  const modelo = clone(gltf.scene);
  const grupo = new THREE.Group(); // gira para o rumo; o modelo fica dentro, já centrado
  grupo.add(modelo); cena.add(grupo);
  const inst = { cena, grupo, tipo, rumo: Math.PI, rodas: [], mixer: null, acoes: {}, atual: null };

  if (tipo === 'carro') {
    pintar(modelo, { Blue: O.corCarro[av.corCarro] });
    normalizar(modelo, COMPRIMENTO_CARRO, 'z');
    // Cada roda ganha um pivô no próprio centro, para girar sem "orbitar"
    modelo.traverse(o => {
      if (!/Wheel/i.test(o.name) || !o.parent) return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const piv = new THREE.Group(); o.parent.add(piv); piv.position.copy(o.parent.worldToLocal(c.clone()));
      piv.attach(o); inst.rodas.push(piv);
    });
    inst.camera = { y: 3.6, z: 8.2, alvoY: 0.7 };
  } else {
    // Materiais do casual.glb: LightBrown = roupa de cima, LightBlue = calça, Skin = pele, Hair = cabelo
    pintar(modelo, {
      Skin: O.pele[av.pele], Hair: O.corCabelo[av.corCabelo], Eyebrows: O.corCabelo[av.corCabelo],
      LightBrown: av.roupa === 1 ? JAQUETA : O.camisa[av.camisa], LightBlue: O.corCalca[av.corCalca],
    });
    normalizarOsso(modelo, ALTURA_PE * 0.9); // ossos vão do pé à cabeça: ~90% da altura visível
    acessorios(modelo, cena, av, O);
    inst.mixer = new THREE.AnimationMixer(modelo);
    for (const nome of ['Idle', 'Walk', 'Run']) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, nome);
      if (clip) inst.acoes[nome] = inst.mixer.clipAction(clip);
    }
    inst.camera = { y: 2.4, z: 6.2, alvoY: 1 };
  }
  return inst;
}

// Troca de animação suavemente (só a pé)
function animar(inst, nome) {
  const nova = inst.acoes[nome];
  if (!nova || inst.atual === nova) return;
  nova.reset().fadeIn(0.25).play();
  if (inst.atual) inst.atual.fadeOut(0.25);
  inst.atual = nova;
}

// Gira o ângulo atual até o alvo pelo caminho mais curto
const girar = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

const estado = new WeakMap(); // elemento .boneco -> { inst, canvas, ctx } (ou 'carregando')
let ultimo = performance.now();

function quadro(agora) {
  requestAnimationFrame(quadro);
  const dt = Math.min(0.1, (agora - ultimo) / 1000); ultimo = agora;
  if (document.hidden || !window.Avatar) return;
  document.querySelectorAll('.boneco').forEach(el => {
    const corpo = el.querySelector('.corpo');
    if (!corpo) return;
    let e = estado.get(el);
    if (!e) { // primeira vez neste elemento: carrega o modelo e troca o SVG por um canvas
      estado.set(el, e = { pronto: false });
      const av = window.Avatar.limpar(Object.fromEntries(
        Object.keys(window.Avatar.padrao()).map((k, i) => [k, +(el.dataset.av || '').split(',')[i]])));
      criar(el.dataset.modo === 'carro' ? 'carro' : 'pe', av).then(inst => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = TAM;
        corpo.replaceChildren(canvas); corpo.dataset.tresd = '1'; corpo.style.transform = '';
        Object.assign(e, { inst, ctx: canvas.getContext('2d'), pronto: true });
      }).catch(() => {}); // falhou: segue o SVG
    }
    if (!e.pronto || !el.isConnected) return;
    const { inst, ctx } = e, andando = el.classList.contains('andando');
    // Rumo: 0 = norte. Parado e sem rumo conhecido, fica de frente para a câmera (sul)
    const rumo = corpo.dataset.rumo !== undefined ? +corpo.dataset.rumo : Math.PI;
    inst.rumo = girar(inst.rumo, rumo, Math.min(1, dt * 8));
    // O modelo olha para +z (sul, para a câmera): olhar para o rumo r exige giro de (pi - r)
    inst.grupo.rotation.y = Math.PI - inst.rumo + (inst.tipo === 'carro' && FRENTE_CARRO < 0 ? Math.PI : 0);
    if (inst.mixer) { animar(inst, andando ? 'Walk' : 'Idle'); inst.mixer.update(dt); }
    inst.rodas.forEach(r => { if (andando) r.rotation.x += dt * 10; });
    camera.position.set(0, inst.camera.y, inst.camera.z); camera.lookAt(0, inst.camera.alvoY, 0);
    renderer.render(inst.cena, camera);
    ctx.clearRect(0, 0, TAM, TAM); ctx.drawImage(renderer.domElement, 0, 0);
  });
}

if (renderer) requestAnimationFrame(quadro);
