-- SplitApp – schema normalizado usado pela API PHP.
-- Fica no schema "splitapp", ao lado das tabelas antigas (public.splitapp_*), que não são alteradas:
-- a virada é reversível até elas serem apagadas.
-- Valores em centavos (bigint). Datas do domínio vindas do app em milissegundos (criado_ms, alterado_ms) são
-- guardadas como recebidas, porque entram na assinatura da consolidação.

begin;

create schema if not exists splitapp;

-- ------------------------------------------------------------------ identidade e sessão
create table splitapp.usuarios (
  id            uuid primary key default gen_random_uuid(),  -- migrados do Neon Auth mantêm o mesmo id
  email         text not null unique check (email = lower(email)),
  nome          text,
  foto          text,
  google_sub    text unique,
  criado_em     timestamptz not null default now(),
  ultimo_acesso timestamptz
);

create table splitapp.sessoes (
  token_hash  text primary key,                      -- sha256 do token do cookie (o token não fica no banco)
  usuario_id  uuid not null references splitapp.usuarios(id) on delete cascade,
  criada_em   timestamptz not null default now(),
  expira_em   timestamptz not null,
  ip          text,
  agente      text
);
create index sessoes_usuario on splitapp.sessoes(usuario_id);
create index sessoes_expira on splitapp.sessoes(expira_em);

create table splitapp.oauth_estados (                 -- "state" + PKCE do login Google, de uso único
  estado_hash text primary key,
  verificador text not null,
  volta       text,
  expira_em   timestamptz not null
);

-- ------------------------------------------------------------------ pessoas e grupos
create table splitapp.pessoas (
  id          text primary key,
  nome        text not null check (length(trim(nome)) > 0),
  email       text unique check (email = lower(email)),
  pix         text,
  criado_por  uuid references splitapp.usuarios(id) on delete set null,
  criado_em   timestamptz not null default now(),
  alterado_em timestamptz not null default now(),
  extra       jsonb not null default '{}'
);

create table splitapp.grupos (
  id          text primary key,
  nome        text not null,
  tipo        text,
  moeda       text not null check (moeda ~ '^[A-Z]{3}$'),
  simplificar boolean,
  criado_ms   bigint,
  criado_por  uuid references splitapp.usuarios(id) on delete set null,
  alterado_em timestamptz not null default now(),
  extra       jsonb not null default '{}'
);

create table splitapp.grupo_membros (
  grupo_id  text not null references splitapp.grupos(id) on delete cascade,
  pessoa_id text not null references splitapp.pessoas(id) on delete cascade,
  ordem     smallint not null,
  primary key (grupo_id, pessoa_id)
);
create index grupo_membros_pessoa on splitapp.grupo_membros(pessoa_id);

-- câmbio congelado do grupo; no máximo uma ativa (reaberta_ms nulo) por grupo
create table splitapp.consolidacoes (
  id           bigserial primary key,
  grupo_id     text not null references splitapp.grupos(id) on delete cascade,
  em_ms        bigint not null,
  por_usuario  uuid references splitapp.usuarios(id) on delete set null,
  por_nome     text,
  por_email    text,
  moeda        text not null check (moeda ~ '^[A-Z]{3}$'),
  cambio       jsonb not null,
  assinatura   text not null,
  lancamentos  integer not null,
  reaberta_ms  bigint,
  extra        jsonb not null default '{}'
);
create unique index consolidacao_ativa on splitapp.consolidacoes(grupo_id) where reaberta_ms is null;

-- ------------------------------------------------------------------ arquivos e importações
create table splitapp.imagens (
  id          text primary key,
  usuario_id  uuid references splitapp.usuarios(id) on delete set null,
  grupo_id    text references splitapp.grupos(id) on delete set null,
  tipo        text not null default 'print',
  nome        text,
  mime        text not null default 'image/jpeg',
  largura     integer,
  altura      integer,
  conteudo    bytea not null,
  criado_em   timestamptz not null default now()
);

create table splitapp.lotes (                          -- importações (Splitwise)
  id          text primary key,
  grupo_id    text references splitapp.grupos(id) on delete restrict,
  origem      text,
  criado_ms   bigint,
  excluido    boolean,
  alterado_em timestamptz not null default now(),
  extra       jsonb not null default '{}'
);

-- ------------------------------------------------------------------ lançamentos
-- tipo: desp (despesa), pag (acerto), saldo (saldo importado), conv (conversão de saldos, legado)
-- desp: pagadores e participantes nas tabelas filhas; pag/saldo: de_pessoa → para_pessoa;
-- conv: moeda (origem) → moeda_destino pela taxa.
-- Pessoas citadas não têm FK: um lançamento excluído pode citar alguém que já foi removido.
create table splitapp.lancamentos (
  id                 text primary key,
  tipo               text not null check (tipo in ('desp','pag','saldo','conv')),
  grupo_id           text references splitapp.grupos(id) on delete restrict,
  data               date,
  descricao          text,
  categoria          text,
  nota               text,
  moeda              text check (moeda ~ '^[A-Z]{3}$'),
  valor              bigint,
  de_pessoa          text,
  para_pessoa        text,
  moeda_destino      text check (moeda_destino ~ '^[A-Z]{3}$'),
  taxa               numeric,
  divisao            jsonb,         -- {modo, e}: como as partes foram calculadas
  conversao          jsonb,         -- conversão para a moeda do grupo feita no lançamento
  recorrencia        text check (recorrencia in ('semanal','mensal','anual')),
  recorrencia_prox   date,
  origem_recorrencia text,
  origem             text,
  lote_id            text,          -- sem FK: há lançamentos antigos cujo lote nunca foi gravado
  anexo_id           text references splitapp.imagens(id) on delete set null,  -- comprovante
  anexo_nome         text,
  anexo_mime         text,
  excluido           boolean,
  criado_ms          bigint,
  alterado_ms        bigint,
  criado_por         uuid references splitapp.usuarios(id) on delete set null,
  atualizado_por     uuid references splitapp.usuarios(id) on delete set null,
  atualizado_em      timestamptz not null default now(),
  extra              jsonb not null default '{}',
  check (tipo <> 'desp' or (valor is not null and moeda is not null)),
  check (tipo not in ('pag','saldo') or (de_pessoa is not null and para_pessoa is not null and de_pessoa <> para_pessoa))
);
create index lancamentos_grupo on splitapp.lancamentos(grupo_id);
create index lancamentos_lote on splitapp.lancamentos(lote_id);

create table splitapp.lancamento_pagadores (
  lancamento_id text not null references splitapp.lancamentos(id) on delete cascade,
  pessoa_id     text not null,
  valor         bigint not null,
  primary key (lancamento_id, pessoa_id)
);
create index pagadores_pessoa on splitapp.lancamento_pagadores(pessoa_id);

create table splitapp.lancamento_participantes (
  lancamento_id text not null references splitapp.lancamentos(id) on delete cascade,
  pessoa_id     text not null,
  valor         bigint not null,
  primary key (lancamento_id, pessoa_id)
);
create index participantes_pessoa on splitapp.lancamento_participantes(pessoa_id);

create table splitapp.comentarios (
  id            bigserial primary key,
  lancamento_id text not null references splitapp.lancamentos(id) on delete cascade,
  ordem         integer not null,
  texto         text not null,
  em_ms         bigint,
  autor         uuid references splitapp.usuarios(id) on delete set null,
  unique (lancamento_id, ordem)
);

-- ------------------------------------------------------------------ histórico e preferências
create table splitapp.atividades (
  id         bigserial primary key,
  em         timestamptz not null default now(),
  usuario_id uuid references splitapp.usuarios(id) on delete set null,
  texto      text not null,
  ref        text
);
create index atividades_em on splitapp.atividades(em desc);

create table splitapp.preferencias (
  usuario_id    uuid primary key references splitapp.usuarios(id) on delete cascade,
  dados         jsonb not null default '{}',
  atualizado_em timestamptz not null default now()
);

-- quem participa de cada lançamento (pagadores, participantes, de/para): base das regras de visibilidade
create view splitapp.lancamento_envolvidos as
  select l.id as lancamento_id, l.grupo_id, x.pessoa_id
  from splitapp.lancamentos l
  cross join lateral (
    select pessoa_id from splitapp.lancamento_pagadores where lancamento_id = l.id
    union select pessoa_id from splitapp.lancamento_participantes where lancamento_id = l.id
    union select l.de_pessoa where l.tipo in ('pag','saldo')
    union select l.para_pessoa where l.tipo in ('pag','saldo')
  ) x;

commit;
