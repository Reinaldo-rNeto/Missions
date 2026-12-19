"""
Gera os ícones do app (pin de mapa sobre pôr do sol, estilo GTA) em todos os tamanhos.

O que faz: desenha o ícone com Pillow (supersampling 4x para bordas suaves) e grava:
  - android/app/src/main/res/mipmap-*/ic_launcher.png, ic_launcher_round.png (aparelhos antigos)
  - android/app/src/main/res/mipmap-*/ic_launcher_foreground.png (ícone adaptativo, Android 8+)
  - icon-192.png e icon-512.png (PWA)
Como usar:  python scripts/gerar-icones.py   (precisa de: pip install pillow)
Depois:     npm run sync   e gerar o APK de novo no Android Studio.
Perguntas rápidas:
  - Por que o desenho é em código? Sem depender de arte externa; muda cor/forma aqui e roda de novo.
  - Onde fica a versão vetorial? icon.svg (mesmo desenho, usado pelo navegador/PWA).
"""
from PIL import Image, ImageDraw, ImageFilter
import math, os

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(RAIZ, 'android', 'app', 'src', 'main', 'res')
BASE = 512  # o desenho é feito em 512x512 e reduzido


def cor(h, a=255):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def mistura(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(4))


def fundo():
    """Céu de pôr do sol: roxo no topo, rosa no meio, laranja perto do horizonte."""
    img = Image.new('RGBA', (BASE, BASE))
    px = img.load()
    paradas = [(0, cor('#2a0a45')), (0.5, cor('#ff3d9a')), (1, cor('#ff9a3d'))]
    for y in range(BASE):
        t = y / (BASE - 1)
        (t0, c0), (t1, c1) = (paradas[0], paradas[1]) if t < 0.5 else (paradas[1], paradas[2])
        c = mistura(c0, c1, (t - t0) / (t1 - t0))
        for x in range(BASE):
            px[x, y] = c
    return img


def arte(zoom=1.0):
    """Desenha o ícone completo (fundo + sol + sombra + pin) já com zoom no centro."""
    S = BASE * 4
    base = fundo().resize((S, S))
    d = ImageDraw.Draw(base, 'RGBA')
    k = 4 * zoom
    o = S / 2 - 256 * k  # deslocamento para o zoom ficar centrado

    def P(x, y):
        return (o + x * k, o + y * k)

    def circ(cx, cy, r, fill):
        d.ellipse([*P(cx - r, cy - r), *P(cx + r, cy + r)], fill=fill)

    # Sol grande atrás do pin, com anel de brilho
    circ(256, 300, 150, cor('#ffe27a', 70))
    circ(256, 300, 118, cor('#ffd45e', 235))
    # Faixas do sol (estilo retrô): linhas escuras cortando a metade de baixo
    for i, y in enumerate((318, 344, 370)):
        d.rectangle([*P(100, y), *P(412, y + 6 + i * 3)], fill=cor('#ff6a3d'))
    # Sombra do pin no chão
    sombra = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sombra).ellipse([*P(196, 420), *P(316, 452)], fill=cor('#14061f', 150))
    base = Image.alpha_composite(base, sombra.filter(ImageFilter.GaussianBlur(10 * k / 4 * 2)))
    d = ImageDraw.Draw(base, 'RGBA')
    # Pin: círculo + ponta (tangentes calculadas a partir da ponta)
    cx, cy, r, ty = 256, 222, 96, 430
    dist = ty - cy
    ang = math.acos(r / dist)  # ângulo da tangente
    pts = [P(cx + r * math.sin(ang) * s, cy + r * math.cos(ang)) for s in (-1, 1)]
    d.polygon([pts[0], P(cx, ty), pts[1]], fill=cor('#ffffff'))
    circ(cx, cy, r, cor('#ffffff'))
    # Miolo escuro com estrela de missão
    circ(cx, cy, 58, cor('#14061f'))
    estrela = []
    for i in range(10):
        raio = 40 if i % 2 == 0 else 17
        a = -math.pi / 2 + i * math.pi / 5
        estrela.append(P(cx + raio * math.cos(a), cy + raio * math.sin(a)))
    d.polygon(estrela, fill=cor('#ff3d9a'))
    return base.resize((BASE, BASE), Image.LANCZOS)


def mascara(tam, forma):
    """Máscara 'redondo' ou 'quadrado' (cantos arredondados) para os ícones antigos."""
    m = Image.new('L', (tam * 4, tam * 4), 0)
    dm = ImageDraw.Draw(m)
    if forma == 'redondo':
        dm.ellipse([0, 0, tam * 4 - 1, tam * 4 - 1], fill=255)
    else:
        dm.rounded_rectangle([0, 0, tam * 4 - 1, tam * 4 - 1], radius=int(tam * 4 * 0.22), fill=255)
    return m.resize((tam, tam), Image.LANCZOS)


def salvar(img, caminho, tam, forma=None):
    out = img.resize((tam, tam), Image.LANCZOS)
    if forma:
        out.putalpha(mascara(tam, forma))
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    out.save(caminho)


adaptativo = arte(1.0)   # pin cabe na zona segura (66/108) do ícone adaptativo
legado = arte(1.25)      # ícones antigos não recortam tanto: pode ampliar

# (pasta, tamanho do ícone antigo em px, tamanho do adaptativo em px)
DENS = [('mdpi', 48, 108), ('hdpi', 72, 162), ('xhdpi', 96, 216), ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432)]
for nome, leg, ada in DENS:
    pasta = os.path.join(RES, 'mipmap-' + nome)
    salvar(legado, os.path.join(pasta, 'ic_launcher.png'), leg, 'quadrado')
    salvar(legado, os.path.join(pasta, 'ic_launcher_round.png'), leg, 'redondo')
    salvar(adaptativo, os.path.join(pasta, 'ic_launcher_foreground.png'), ada)

salvar(legado, os.path.join(RAIZ, 'icon-192.png'), 192)
salvar(legado, os.path.join(RAIZ, 'icon-512.png'), 512)
print('icones gerados')
