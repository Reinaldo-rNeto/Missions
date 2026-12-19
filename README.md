# Missões Secundárias

App para casal transformar tarefas do dia a dia em **missões estilo GTA**: marcador no mapa, objetivos, dinheiro, XP e nível. A ideia é simples: se divertir a dois, com a namorada ou a esposa, e fazer das tarefas da rotina uma brincadeira.

Funciona como PWA (abre no navegador e pode ser instalada na tela inicial) e também vira app Android (APK) com Capacitor. É mobile-first e offline-first. O visual é inspirado no estilo de GTA VI, sem usar logo, fonte ou arte oficiais da Rockstar.

<p align="center">
  <img src="prints/mapa-de-carro.jpg" width="230" alt="Rota até o parceiro, de carro">
  <img src="prints/mapa-a-pe.jpg" width="230" alt="Rota até o parceiro, a pé">
  <img src="prints/boneco-pronto.jpg" width="230" alt="Personagem pronto">
</p>

## O que faz

**Missões**
- Mapa escuro com marcadores (principal em rosa, secundária em roxo, ativa em laranja pulsando).
- Criar missão com título, detalhes, recompensa, tipo e local (toque no mapa); aceitar, concluir, abandonar e apagar.
- Uma missão ativa por vez. Principal dá 150 XP, secundária 50 XP; subir de nível custa 100 x nível.
- HUD com dinheiro, nível e barra de XP. Cartão de nível do casal: 2 pontos por dia juntos e 10 por missão.

**Casal**
- Login com e-mail e senha (Supabase) e vínculo do casal por um código de 8 caracteres.
- Sincronização em tempo real das missões, do dinheiro e do nível. Se os dois celulares mudarem algo, vale o estado mais novo.
- Posição ao vivo do parceiro no mapa (opcional, cada um escolhe se compartilha).
- Progresso salvo na nuvem: ao trocar de aparelho ou reinstalar, é só entrar na mesma conta. O app avisa (botão "Casal" com "!") quando o progresso ainda está só no aparelho.

**Boneco 3D e carro**
- Seu boneco em 3D anda no mapa: a pé ou de carro, trocando sozinho pela velocidade do GPS.
- 18 personagens prontos (9 femininos e 9 masculinos), ou monte o seu: pele, cabelo, cor do cabelo, camisa, roupa, calça, acessório e corrente.
- 6 modelos de carro (sedan, esportivo, SUV, táxi, polícia e van) em 8 cores.
- Se o aparelho não suportar WebGL, o app usa um marcador 2D no lugar.

**Rota estilo GTA**
- Rota pelas ruas até o parceiro (OSRM, a pé ou de carro), desenhada com contorno escuro, faixa rosa e setas brancas animadas. Aparece quando a distância passa de 300 m.
- Sem internet, cai para uma linha tracejada reta.

## Telas

| Boneco pronto | Lista de personagens | Carro |
|---|---|---|
| <img src="prints/boneco-pronto.jpg" width="220"> | <img src="prints/boneco-lista-prontos.jpg" width="220"> | <img src="prints/boneco-carro.jpg" width="220"> |

| Nova missão | Lista de missões | Missão cumprida |
|---|---|---|
| <img src="prints/nova-missao.jpg" width="220"> | <img src="prints/lista-missoes-nova.jpg" width="220"> | <img src="prints/missao-cumprida.jpg" width="220"> |

## Stack
HTML, CSS e JavaScript puro · Leaflet 1.9.4 + OpenStreetMap · three.js 0.160 (modelos 3D em `.glb`) · localStorage (offline-first) · service worker · Supabase (login, banco e tempo real) · Capacitor 9 (Android).

## Como rodar

Na pasta do projeto:

```
python -m http.server 8080
```

Abra `http://localhost:8080`. No celular, use o IP do computador na mesma rede e "Adicionar à tela inicial".

**Modo de teste sem andar:** abra `http://localhost:8080/?sim=1`. O boneco anda sozinho (15 s a pé, 15 s de carro) e um parceiro falso aparece.

## Configurar a nuvem (opcional)

Sem isso o app funciona normalmente, só que sem o casal sincronizado.

1. Crie um projeto no [Supabase](https://supabase.com).
2. No SQL Editor, rode o conteúdo de `supabase.sql` (tabelas, segurança por linha e funções do casal).
3. Copie `config.example.js` para `config.js` e preencha a URL e a chave **pública** (anon). O `config.js` fica fora do git.
4. Em Authentication > URL Configuration, adicione o endereço do app em "Redirect URLs".

## App Android (APK)

```
npm install
npm run sync     # copia o app para www/ e atualiza o projeto Android
npm run abrir    # abre no Android Studio
```

O manifesto já pede as permissões de localização.

## Créditos
- Personagens prontos (pacotes Women e Men) e carro ("Car"), de Quaternius, licença CC0, via [poly.pizza](https://poly.pizza).
- Carros (Car Kit), de [Kenney](https://kenney.nl), licença CC0.
- [three.js](https://threejs.org) 0.160.0, licença MIT (`vendor/`).
- Mapa: [Leaflet](https://leafletjs.com) e dados do [OpenStreetMap](https://www.openstreetmap.org/copyright). Rotas: OSRM.

Todos os modelos ficam em `modelos/`.

## Próximos passos
Testar o GPS no celular de verdade, conferir a direção do carro, notificação ao receber missão, auditoria de segurança e publicar.
