/*
 * Missões Secundárias — sincronização na nuvem (Supabase).
 *
 * O que faz: login por e-mail e senha, cria/entra em um "casal" com código
 * curto e mantém o estado do jogo igual nos dois celulares, em tempo real.
 * O localStorage continua sendo a base: sem internet ou sem login o app funciona igual.
 *
 * Como usar:
 *   1. Rodar supabase.sql no SQL Editor do Supabase (uma vez).
 *   2. Copiar config.example.js para config.js e preencher URL e chave publishable.
 *   (No Supabase: Authentication > Sign In / Providers > Email > desligar "Confirm email".)
 *   3. python -m http.server 8080  ->  http://localhost:8080  ->  botão "Casal".
 *   Checar sintaxe: node --check nuvem.js
 *
 * Perguntas rápidas:
 *  - Que chave usa?  Só a publishable (pública por desenho). Nunca a secret/service_role.
 *  - Quem protege os dados?  O RLS do banco: só membros do casal leem e gravam.
 *  - E se os dois editarem offline?  Vale o estado com "t" (carimbo de tempo) mais novo.
 *  - Quem entra com o código?  Adota o estado do casal; o dele local é substituído.
 *
 * Interface pública (window.Nuvem): iniciar, info, criarConta, entrar,
 * criarCasal(nome), entrarCasal(codigo, nome),
 * definirNome, definirAvatar(av), enviarPosicao(lat, lng, modo), pararPosicao,
 * sair, empurrar.
 */
'use strict';

(function () {
  const cfg = window.CONFIG || {};
  const lib = window.supabase;
  // Sem config.js ou sem a lib, a nuvem fica desligada e o app segue 100% local
  const ligada = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && lib && lib.createClient);
  const sb = ligada ? lib.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  }) : null;

  // Ganchos do app: pegar() devolve o estado local, aplicar(est) troca o estado e redesenha
  let pegar = () => null, aplicar = () => {}, aoMudar = () => {};

  // Situação atual, lida pela interface
  const s = { logado: false, uid: '', email: '', nome: '', parceiro: '', codigo: '', casalId: null, msg: '', ocupado: false,
    avatar: null, avatarParceiro: null, posParceiro: null, salvoEm: 0 };
  let canal = null;        // canal de tempo real
  let ultimoEnvio = 0;     // carimbo "t" do último estado que EU enviei (para ignorar o eco)
  let timer = null;        // espera curta para juntar várias mudanças em um envio

  function avisar(msg) { s.msg = msg || ''; aoMudar(); }
  const erro = e => (e && e.message) ? e.message : 'Erro de conexão';

  /* ---------- Login (e-mail e senha; a senha nunca é guardada pelo app) ---------- */

  // Cria a conta com e-mail e senha (cada pessoa faz a sua, no próprio celular)
  async function criarConta(email, senha) {
    if (!ligada) return avisar('Nuvem desligada: falta config.js');
    if (senha.length < 8) return avisar('A senha precisa ter pelo menos 8 caracteres');
    s.ocupado = true; avisar('Criando conta...');
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password: senha });
    s.ocupado = false;
    if (error) return avisar(erro(error));
    // Sem sessão = o projeto ainda exige confirmar e-mail (Confirm email ligado no Supabase)
    if (!data.session) avisar('Conta criada. Confirme pelo e-mail enviado e depois entre.');
    // Com sessão, onAuthStateChange cuida do resto
  }

  // Entra numa conta que já existe
  async function entrar(email, senha) {
    if (!ligada) return avisar('Nuvem desligada: falta config.js');
    s.ocupado = true; avisar('Entrando...');
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: senha });
    s.ocupado = false;
    avisar(error ? (/invalid login/i.test(error.message) ? 'E-mail ou senha incorretos' : erro(error)) : '');
  }

  async function sair() {
    if (!ligada) return;
    desligarCanal();
    await sb.auth.signOut();
    Object.assign(s, { logado: false, uid: '', email: '', nome: '', parceiro: '', codigo: '', casalId: null, avatar: null, avatarParceiro: null, posParceiro: null });
    avisar('Você saiu. Os dados continuam neste aparelho.');
  }

  /* ---------- Casal ---------- */

  async function criarCasal(nome) {
    s.ocupado = true; avisar('Criando casal...');
    const { error } = await sb.rpc('criar_casal', { p_nome: nome });
    s.ocupado = false;
    if (error) return avisar(erro(error));
    await sincronizar(false); // o estado local sobe para a nuvem
    avisar('Casal criado. Passe o código para a outra pessoa.');
  }

  async function entrarCasal(codigo, nome) {
    s.ocupado = true; avisar('Entrando no casal...');
    const { error } = await sb.rpc('entrar_casal', { p_codigo: codigo, p_nome: nome });
    s.ocupado = false;
    if (error) return avisar(erro(error));
    await sincronizar(true); // quem entra adota o estado que já existe no casal
    avisar('Você entrou no casal.');
  }

  // Troca o próprio nome já dentro do casal
  async function definirNome(nome) {
    const { error } = await sb.rpc('definir_nome', { p_nome: nome });
    if (error) return avisar(erro(error));
    await carregarMembros(); avisar('Nome salvo.');
  }

  // Lê os membros do casal: meu nome e o do parceiro (vazio se ainda não entrou)
  async function carregarMembros() {
    const { data } = await sb.from('membros').select('user_id,nome,avatar');
    const lista = data || [];
    const eu = lista.find(m => m.user_id === s.uid), outro = lista.find(m => m.user_id !== s.uid);
    s.nome = eu ? eu.nome || '' : '';
    s.parceiro = outro ? outro.nome || 'Parceiro(a)' : '';
    s.avatar = eu ? eu.avatar || null : null;
    s.avatarParceiro = outro ? outro.avatar || null : null;
    aoMudar();
  }

  // Salva meu avatar (objeto pequeno de índices) para o parceiro ver
  async function definirAvatar(av) {
    if (!ligada || !s.casalId) return;
    const { error } = await sb.rpc('definir_avatar', { p_avatar: av });
    if (error) avisar(erro(error)); else s.avatar = av;
  }

  /* ---------- Posição do parceiro ---------- */

  let ultimaPos = 0; // quando enviei a última posição (limita a frequência)

  // Envia minha posição e modo (pe/carro). No máximo uma vez a cada 4 s.
  async function enviarPosicao(lat, lng, modo) {
    if (!ligada || !s.casalId || !navigator.onLine) return;
    if (Date.now() - ultimaPos < 4000) return;
    ultimaPos = Date.now();
    await sb.rpc('enviar_posicao', { p_lat: lat, p_lng: lng, p_modo: modo });
  }
  async function pararPosicao() {
    if (!ligada || !s.casalId) return;
    ultimaPos = 0;
    await sb.rpc('parar_posicao');
  }

  // Lê a posição mais recente do parceiro (a RLS só devolve linhas do casal)
  async function carregarPosicao() {
    const { data } = await sb.from('posicoes').select('user_id,lat,lng,modo,atualizado');
    const o = (data || []).find(p => p.user_id !== s.uid);
    s.posParceiro = o ? { lat: o.lat, lng: o.lng, modo: o.modo, t: Date.parse(o.atualizado) } : null;
    aoMudar();
  }

  /* ---------- Sincronização ---------- */

  // Lê o casal na nuvem e decide quem manda: o estado mais novo ganha
  async function sincronizar(adotarRemoto) {
    if (!ligada || !s.logado) return;
    const { data, error } = await sb.from('casais').select('id,codigo,estado').maybeSingle();
    if (error) return avisar(erro(error));
    if (!data) { s.casalId = null; s.codigo = ''; return avisar(''); }
    s.casalId = data.id; s.codigo = data.codigo;
    ligarCanal();
    await carregarMembros();
    await carregarPosicao();

    const remoto = data.estado, local = pegar();
    // Aparelho que nunca sincronizou com ESTE casal (app reinstalado ou celular novo): a nuvem manda,
    // mesmo que o estado local pareça mais novo (ex.: a pessoa mexeu no app antes de entrar na conta).
    const estranho = localStorage.getItem('ms.casalSync') !== data.id;
    if (!remoto) { if (local) await enviar(); }
    else if (adotarRemoto || !local || estranho || (remoto.t || 0) > (local.t || 0)) aplicar(remoto);
    else if ((local.t || 0) > (remoto.t || 0)) await enviar();
    localStorage.setItem('ms.casalSync', data.id);
    if (remoto && (adotarRemoto || estranho || (remoto.t || 0) >= ((local && local.t) || 0))) s.salvoEm = Date.now();
    avisar('');
  }

  // Sobe o estado local (usado após cada mudança, com pequena espera)
  function empurrar() {
    if (!ligada || !s.casalId) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; enviar(); }, 600);
  }

  async function enviar() {
    const local = pegar();
    if (!local || !s.casalId || !navigator.onLine) return;
    ultimoEnvio = local.t || 0;
    const { error } = await sb.from('casais').update({ estado: local }).eq('id', s.casalId);
    if (error) avisar('Não sincronizou: ' + erro(error)); else { s.salvoEm = Date.now(); aoMudar(); }
  }

  /* ---------- Tempo real ---------- */

  function ligarCanal() {
    if (canal) return;
    canal = sb.channel('casal-' + s.casalId)
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'casais', filter: 'id=eq.' + s.casalId },
        p => {
          const novo = p.new && p.new.estado;
          if (!novo || novo.t === ultimoEnvio) return;       // eco do meu próprio envio
          const local = pegar();
          if (!local || (novo.t || 0) > (local.t || 0)) aplicar(novo);
        })
      // Parceiro entrou ou mudou o nome: atualiza a tela
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'membros', filter: 'casal_id=eq.' + s.casalId },
        () => carregarMembros())
      // Parceiro andou (ou parou de compartilhar): atualiza o boneco dele
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'posicoes', filter: 'casal_id=eq.' + s.casalId },
        p => {
          const r = p.new && p.new.user_id ? p.new : p.old;
          if (!r || r.user_id === s.uid) return;
          s.posParceiro = p.eventType === 'DELETE' ? null
            : { lat: p.new.lat, lng: p.new.lng, modo: p.new.modo, t: Date.parse(p.new.atualizado) };
          aoMudar();
        })
      .subscribe();
  }
  function desligarCanal() { if (canal) { sb.removeChannel(canal); canal = null; } }

  /* ---------- Início ---------- */

  function iniciar(ganchos) {
    pegar = ganchos.pegar; aplicar = ganchos.aplicar; aoMudar = ganchos.aoMudar || aoMudar;
    if (!ligada) return;

    // Reage a login, logout e renovação de sessão (inclui o retorno do link do e-mail)
    sb.auth.onAuthStateChange((evento, sessao) => {
      s.logado = !!sessao;
      s.email = sessao && sessao.user ? sessao.user.email : '';
      s.uid = sessao && sessao.user ? sessao.user.id : '';
      if (sessao) setTimeout(() => sincronizar(false), 0); // fora do callback, evita travar o auth
      else { desligarCanal(); Object.assign(s, { casalId: null, codigo: '', nome: '', parceiro: '', avatarParceiro: null, posParceiro: null }); }
      aoMudar();
    });
    // Voltou a ter internet ou o app voltou ao primeiro plano: confere a nuvem
    window.addEventListener('online', () => sincronizar(false));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return sincronizar(false);
      // Indo para segundo plano com envio na espera: manda agora, antes do sistema congelar o app
      if (timer) { clearTimeout(timer); timer = null; enviar(); }
    });
  }

  window.Nuvem = {
    iniciar, criarConta, entrar, criarCasal, entrarCasal, definirNome, definirAvatar, enviarPosicao, pararPosicao, sair, empurrar,
    info: () => ({ ...s, ligada }),
  };
})();
