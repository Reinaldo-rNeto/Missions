# Missões Secundárias

PWA que transforma tarefas do dia a dia de um casal em missões estilo GTA: marcador no mapa, objetivos, dinheiro, XP e nível. Mobile-first e offline-first. Inspirado no estilo de GTA VI, sem usar logo, fonte ou arte oficiais.

## Stack
HTML, CSS e JavaScript puro · mapa Leaflet 1.9.4 (em `vendor/`) + OpenStreetMap · dados no localStorage · service worker para abrir offline.

## Como rodar
Na pasta do projeto:

```
python -m http.server 8080
```

Abrir `http://localhost:8080`. No celular, abrir pelo IP do computador na mesma rede e usar "Adicionar à tela inicial".

## O que já faz
- Mapa escuro com marcadores (principal em rosa, secundária em roxo, ativa em laranja pulsando).
- HUD com dinheiro, nível e barra de XP.
- Criar missão (título, detalhes, recompensa, tipo e local tocando no mapa), aceitar, concluir, abandonar e apagar.
- Uma missão ativa por vez. Principal dá 150 XP, secundária 50 XP; subir de nível custa 100 x nível.

## Telas
![Missão cumprida](prints/missao-cumprida.jpg)
![Lista de missões](prints/lista-missoes.jpg)

## Créditos
- Personagem 3D ("Character Animated") e carro ("Car"), de Quaternius, licença CC0 (domínio público), obtidos em [poly.pizza](https://poly.pizza). Ficam em `modelos/`.
- [three.js](https://threejs.org) 0.160.0, licença MIT. Fica em `vendor/three/` e `vendor/utils/`.
- Mapa: [Leaflet](https://leafletjs.com) e dados do [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Próximos passos
Sincronização na nuvem entre os dois celulares, notificação ao receber missão e auditoria de segurança antes de publicar.
