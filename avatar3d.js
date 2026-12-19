/*
 * Missões Secundárias — boneco e carro em 3D no mapa (three.js).
 *
 * O que faz: troca o desenho SVG dos marcadores (.boneco) por um modelo 3D animado:
 *  - a pé: personagem low-poly com as animações Walk (andando) e Idle (parado);
 *  - de carro: carro low-poly com as rodas girando;
 *  - o modelo gira para a direção em que a pessoa anda (data-rumo, gravado por avatar.js).
 * Pele, cabelo e camisa seguem as cores escolhidas na tela "Boneco"; a camisa também pinta o carro.
 *
 * Como usar: já vem ligado no index.html (<script type="module" src="avatar3d.js">).
 *  Testar: node --check não serve (é módulo); abrir http://localhost:8080/?sim=1 e olhar o mapa.
 *
 * Perguntas rápidas:
 *  - E se o aparelho não tiver WebGL ou o modelo falhar?  Fica o SVG de antes (avatar.js); nada quebra.
 *  - De onde vêm os modelos?  modelos/personagem.glb (Quaternius, "Character Animated") e
 *    modelos/carro.glb (Quaternius, "Car"), ambos CC0 (domínio público) via poly.pizza.
 *  - Funciona offline?  Sim: three.js e os modelos estão no cache do sw.js.
 *  - Quantos contextos WebGL?  Um só, compartilhado: cada marcador recebe uma cópia 2D do quadro.
 *  - Estilo de cabelo e acessórios?  O modelo é um só; valem as cores (pele, cabelo, camisa).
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

// Cria o modelo 3D de um marcador (tipo 'pe' ou 'carro') com as cores do avatar
async function criar(tipo, av) {
  const O = cores();
  const cena = new THREE.Scene();
  cena.add(new THREE.HemisphereLight(0xffffff, 0x556070, 2.4));
  const sol = new THREE.DirectionalLight(0xffffff, 2); sol.position.set(3, 6, 4); cena.add(sol);

  const gltf = await carregar(tipo === 'carro' ? 'modelos/carro.glb' : 'modelos/personagem.glb');
  const modelo = clone(gltf.scene);
  const grupo = new THREE.Group(); // gira para o rumo; o modelo fica dentro, já centrado
  grupo.add(modelo); cena.add(grupo);
  const inst = { cena, grupo, tipo, rumo: Math.PI, rodas: [], mixer: null, acoes: {}, atual: null };

  if (tipo === 'carro') {
    pintar(modelo, { Blue: O.camisa[av.camisa] });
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
    pintar(modelo, {
      Skin: O.pele[av.pele], Hair: O.corCabelo[av.corCabelo],
      Shirt: O.camisa[av.camisa], UnderShirt: O.camisa[av.camisa],
    });
    normalizarOsso(modelo, ALTURA_PE * 0.9); // ossos vão do pé à cabeça: ~90% da altura visível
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
        ['pele', 'cabelo', 'corCabelo', 'camisa', 'acessorio'].map((k, i) => [k, +(el.dataset.av || '').split(',')[i]])));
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
