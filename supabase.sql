-- Missões Secundárias: banco do Supabase (sincronização do casal).
--
-- O que faz: cria as tabelas "casais" (um estado de jogo por casal) e "membros"
-- (quem pertence a qual casal), liga a segurança por linha (RLS) e cria as duas
-- funções que o app chama: criar_casal(nome), entrar_casal(codigo, nome) e definir_nome(nome).
--
-- Como usar: Supabase > SQL Editor > New query > colar tudo > Run.
--   Depois, em Authentication > URL Configuration, adicione em "Redirect URLs"
--   o endereço do app (ex.: http://localhost:8080/ e o endereço do deploy).
--
-- Perguntas rápidas:
--  - Quem lê/escreve?  Só quem é membro do casal (RLS). Sem login, nada passa.
--  - Pode apagar/inserir direto nas tabelas?  Não: só as funções criam casal e membro.
--  - Conflito entre os dois celulares?  Vale o estado mais novo (campo "t" do estado).
--  - Rodar de novo?  Seguro: tudo usa "if not exists" / "create or replace".

-- ---------- Tabelas ----------

create table if not exists public.casais (
  id         uuid primary key default gen_random_uuid(),
  codigo     text not null unique,                 -- código curto para o parceiro entrar
  estado     jsonb,                                -- dinheiro, xp, nível e missões
  atualizado timestamptz not null default now(),
  -- trava de tamanho e formato: impede lixo ou abuso no campo livre
  constraint estado_valido check (
    estado is null or (jsonb_typeof(estado) = 'object' and pg_column_size(estado) < 262144)
  )
);

create table if not exists public.membros (
  user_id  uuid primary key references auth.users(id) on delete cascade, -- 1 casal por pessoa
  casal_id uuid not null references public.casais(id) on delete cascade,
  nome     text
);
alter table public.membros add column if not exists nome text; -- para bancos já criados

-- Carimba "atualizado" a cada gravação
create or replace function public.carimbar() returns trigger
language plpgsql as $$
begin
  new.atualizado := now();
  return new;
end $$;

drop trigger if exists casais_carimbo on public.casais;
create trigger casais_carimbo before update on public.casais
  for each row execute function public.carimbar();

-- ---------- Permissões de tabela ----------
-- O RLS filtra linhas, mas antes é preciso liberar a tabela para quem está logado.
grant usage on schema public to authenticated;
grant select, update on public.casais  to authenticated;
grant select         on public.membros to authenticated;

-- ---------- Segurança por linha (RLS) ----------

alter table public.casais  enable row level security;
alter table public.membros enable row level security;

-- Casal da pessoa logada. security definer evita laço de política entre as tabelas.
create or replace function public.meu_casal() returns uuid
language sql stable security definer set search_path = public as $$
  select casal_id from public.membros where user_id = auth.uid()
$$;

drop policy if exists casais_ler on public.casais;
create policy casais_ler on public.casais
  for select to authenticated using (id = public.meu_casal());

drop policy if exists casais_gravar on public.casais;
create policy casais_gravar on public.casais
  for update to authenticated
  using (id = public.meu_casal()) with check (id = public.meu_casal());

-- Cada pessoa vê os membros do próprio casal (para mostrar o nome do parceiro)
drop policy if exists membros_ler on public.membros;
create policy membros_ler on public.membros
  for select to authenticated using (casal_id = public.meu_casal());

-- Sem política de insert/delete: o app nunca escreve em "membros" nem cria linha em "casais".

-- ---------- Funções chamadas pelo app ----------

-- Valida o nome: 1 a 30 caracteres, sem espaços nas pontas
create or replace function public.limpar_nome(p text) returns text
language plpgsql immutable as $$
declare n text := trim(coalesce(p, ''));
begin
  if length(n) < 1 or length(n) > 30 then raise exception 'Nome deve ter de 1 a 30 letras'; end if;
  return n;
end $$;

-- Versões antigas (sem nome) saem para não ficarem duplicadas
drop function if exists public.criar_casal();
drop function if exists public.entrar_casal(text);

-- Cria um casal novo para quem está logado e devolve o código para o parceiro.
create or replace function public.criar_casal(p_nome text) returns text
language plpgsql security definer set search_path = public as $$
declare
  letras constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- sem 0/O/1/I/L para não confundir
  novo   text;
  cid    uuid;
begin
  if auth.uid() is null then raise exception 'Entre com seu e-mail primeiro'; end if;
  if exists (select 1 from membros where user_id = auth.uid()) then
    raise exception 'Você já está em um casal';
  end if;
  loop
    novo := '';
    for i in 1..8 loop
      novo := novo || substr(letras, 1 + floor(random() * length(letras))::int, 1);
    end loop;
    exit when not exists (select 1 from casais where codigo = novo);
  end loop;
  insert into casais (codigo) values (novo) returning id into cid;
  insert into membros (user_id, casal_id, nome) values (auth.uid(), cid, public.limpar_nome(p_nome));
  return novo;
end $$;

-- Entra no casal que tem o código informado e devolve o código confirmado.
create or replace function public.entrar_casal(p_codigo text, p_nome text) returns text
language plpgsql security definer set search_path = public as $$
declare
  cid uuid;
  cod text := upper(trim(p_codigo));
begin
  if auth.uid() is null then raise exception 'Entre com seu e-mail primeiro'; end if;
  if exists (select 1 from membros where user_id = auth.uid()) then
    raise exception 'Você já está em um casal';
  end if;
  select id into cid from casais where codigo = cod;
  if cid is null then raise exception 'Código não encontrado'; end if;
  -- Casal tem no máximo 2 pessoas
  if (select count(*) from membros where casal_id = cid) >= 2 then
    raise exception 'Esse casal já está completo';
  end if;
  insert into membros (user_id, casal_id, nome) values (auth.uid(), cid, public.limpar_nome(p_nome));
  return cod;
end $$;

-- Troca o próprio nome depois de já estar no casal
create or replace function public.definir_nome(p_nome text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre com seu e-mail primeiro'; end if;
  update membros set nome = public.limpar_nome(p_nome) where user_id = auth.uid();
end $$;

-- Só quem está logado chama as funções (anônimo não)
revoke all on function public.criar_casal(text)         from public, anon;
revoke all on function public.entrar_casal(text, text)  from public, anon;
revoke all on function public.definir_nome(text)        from public, anon;
revoke all on function public.meu_casal()               from public, anon;
grant execute on function public.criar_casal(text)        to authenticated;
grant execute on function public.entrar_casal(text, text) to authenticated;
grant execute on function public.definir_nome(text)       to authenticated;
grant execute on function public.meu_casal()              to authenticated;

-- ---------- Tempo real ----------
-- Faz o Supabase avisar os celulares quando o estado do casal muda.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'casais') then
    alter publication supabase_realtime add table public.casais;
  end if;
  -- "membros" também: o primeiro a criar o casal vê o parceiro entrando
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'membros') then
    alter publication supabase_realtime add table public.membros;
  end if;
end $$;

-- ---------- Avatar e posição do parceiro ----------

alter table public.membros add column if not exists avatar jsonb;

-- Salva o avatar (objeto pequeno com índices de cor/estilo)
create or replace function public.definir_avatar(p_avatar jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre com seu e-mail primeiro'; end if;
  if jsonb_typeof(p_avatar) <> 'object' or pg_column_size(p_avatar) > 1000 then
    raise exception 'Avatar inválido';
  end if;
  update membros set avatar = p_avatar where user_id = auth.uid();
end $$;

-- Última posição de cada pessoa. Só o casal enxerga, e só quem ligou o compartilhamento grava.
create table if not exists public.posicoes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  casal_id   uuid not null references public.casais(id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lng        double precision not null check (lng between -180 and 180),
  modo       text not null default 'pe' check (modo in ('pe','carro')),
  atualizado timestamptz not null default now()
);
-- Para bancos onde a tabela já existia sem a coluna de modo (a pé ou de carro)
alter table public.posicoes add column if not exists modo text not null default 'pe';
-- Necessário para o tempo real avisar também quando a linha é apagada
alter table public.posicoes replica identity full;
alter table public.posicoes enable row level security;
grant select on public.posicoes to authenticated;

drop policy if exists posicoes_ler on public.posicoes;
create policy posicoes_ler on public.posicoes
  for select to authenticated using (casal_id = public.meu_casal());

-- Grava (ou atualiza) a própria posição
drop function if exists public.enviar_posicao(double precision, double precision);
create or replace function public.enviar_posicao(p_lat double precision, p_lng double precision, p_modo text default 'pe') returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid := public.meu_casal();
begin
  if auth.uid() is null or cid is null then raise exception 'Entre em um casal primeiro'; end if;
  insert into posicoes (user_id, casal_id, lat, lng, modo, atualizado)
  values (auth.uid(), cid, p_lat, p_lng, case when p_modo = 'carro' then 'carro' else 'pe' end, now())
  on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng, modo = excluded.modo, atualizado = now();
end $$;

-- Apaga a própria posição (parar de compartilhar)
create or replace function public.parar_posicao() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from posicoes where user_id = auth.uid();
end $$;

revoke all on function public.definir_avatar(jsonb)                    from public, anon;
revoke all on function public.enviar_posicao(double precision, double precision, text) from public, anon;
revoke all on function public.parar_posicao()                          from public, anon;
grant execute on function public.definir_avatar(jsonb)                    to authenticated;
grant execute on function public.enviar_posicao(double precision, double precision, text) to authenticated;
grant execute on function public.parar_posicao()                          to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'posicoes') then
    alter publication supabase_realtime add table public.posicoes;
  end if;
end $$;
