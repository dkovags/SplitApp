-- SplitApp – copia os dados das tabelas antigas (public.splitapp_*, usadas pelo app via Neon Data API) para o
-- schema normalizado. Só lê as tabelas antigas.
-- ATENÇÃO: apaga e recria o conteúdo do schema splitapp (menos usuários e sessões). Rodar na virada, com o app
-- antigo fora do ar, para não perder lançamentos feitos entre a cópia e a troca.
-- Regra de ida e volta: cada campo do JSON antigo vira coluna quando existe (chave ausente = coluna nula) e o
-- que não tem coluna fica em "extra". A API remonta o mesmo JSON, e a assinatura da consolidação não muda.

begin;

truncate splitapp.comentarios, splitapp.lancamento_pagadores, splitapp.lancamento_participantes,
         splitapp.lancamentos, splitapp.lotes, splitapp.imagens, splitapp.consolidacoes,
         splitapp.grupo_membros, splitapp.grupos, splitapp.pessoas, splitapp.atividades, splitapp.preferencias
         restart identity;

-- usuários do Neon Auth: mesmo id (criadoPor e criado_por antigos continuam valendo)
insert into splitapp.usuarios (id, email, nome, foto)
select u.id::uuid, lower(u.email), u.name, u.image
from neon_auth."user" u
where u.email is not null
on conflict (id) do update set email = excluded.email, nome = coalesce(splitapp.usuarios.nome, excluded.nome);

-- pessoas
insert into splitapp.pessoas (id, nome, email, pix, criado_por, alterado_em, extra)
select p.id, p.nome, nullif(lower(trim(p.email)), ''), nullif(trim(p.pix), ''),
       (select u.id from splitapp.usuarios u where u.id::text = p.criado_por),
       p.alterado,
       p.dados - array['id','nome','email','pix','criadoPor']
from public.splitapp_pessoas p;

-- grupos, membros e consolidações
insert into splitapp.grupos (id, nome, tipo, moeda, simplificar, criado_ms, criado_por, alterado_em, extra)
select g.id, g.dados->>'nome', g.dados->>'tipo', coalesce(g.dados->>'moeda', 'BRL'),
       (g.dados->>'simplificar')::boolean, (g.dados->>'criado')::bigint,
       (select u.id from splitapp.usuarios u where u.id::text = coalesce(g.dados->>'criadoPor', g.criado_por)),
       g.alterado,
       g.dados - array['id','nome','tipo','moeda','simplificar','criado','criadoPor','membros','consolidacao','consolidacoesAnteriores']
from public.splitapp_grupos g;

insert into splitapp.grupo_membros (grupo_id, pessoa_id, ordem)
select g.id, m.pessoa, m.ord - 1
from public.splitapp_grupos g
cross join lateral unnest(g.membros) with ordinality as m(pessoa, ord)
where exists (select 1 from splitapp.pessoas p where p.id = m.pessoa);

insert into splitapp.consolidacoes (grupo_id, em_ms, por_nome, por_email, por_usuario, moeda, cambio, assinatura, lancamentos, reaberta_ms, extra)
select g.id, (c->>'em')::bigint, c->'por'->>'nome', c->'por'->>'email',
       (select u.id from splitapp.usuarios u where u.email = lower(c->'por'->>'email')),
       c->>'moeda', coalesce(c->'cambio', '{}'), c->>'assinatura', coalesce((c->>'lancamentos')::int, 0),
       (c->>'reaberta')::bigint,
       c - array['em','por','moeda','cambio','assinatura','lancamentos','reaberta']
from public.splitapp_grupos g
cross join lateral (
  select x as c from jsonb_array_elements(coalesce(g.dados->'consolidacoesAnteriores', '[]')) x
  union all
  select g.dados->'consolidacao' where g.dados ? 'consolidacao'
) cs;

-- imagens: data URL em texto → bytes
insert into splitapp.imagens (id, usuario_id, grupo_id, tipo, nome, mime, largura, altura, conteudo, criado_em)
select i.id, (select u.id from splitapp.usuarios u where u.id::text = i.user_id),
       (select g.id from splitapp.grupos g where g.id = i.grupo),
       i.tipo, i.nome, i.mime, i.largura, i.altura,
       decode(split_part(i.dados, ',', 2), 'base64'), i.criado
from public.splitapp_imagens i;

-- importações
insert into splitapp.lotes (id, grupo_id, origem, criado_ms, excluido, alterado_em, extra)
select l.id, l.grupo, l.dados->>'origem', (l.dados->>'criado')::bigint, (l.dados->>'excluido')::boolean, l.alterado,
       l.dados - array['id','grupo','origem','criado','excluido']
from public.splitapp_lotes l;

-- lançamentos
insert into splitapp.lancamentos (id, tipo, grupo_id, data, descricao, categoria, nota, moeda, valor,
       de_pessoa, para_pessoa, moeda_destino, taxa, divisao, conversao, recorrencia, recorrencia_prox,
       origem_recorrencia, origem, lote_id, anexo_id, anexo_nome, anexo_mime, excluido, criado_ms, alterado_ms, criado_por, atualizado_em, extra)
select r.id, d->>'tipo', r.grupo, (d->>'data')::date, d->>'desc', d->>'cat', d->>'nota',
       case when d->>'tipo' = 'conv' then d->>'de' else d->>'moeda' end,
       (d->>'valor')::bigint,
       case when d->>'tipo' in ('pag','saldo') then d->>'de' end,
       case when d->>'tipo' in ('pag','saldo') then d->>'para' end,
       case when d->>'tipo' = 'conv' then d->>'para' end,
       (d->>'taxa')::numeric,
       d->'div', d->'conv', d->>'rep', (d->>'repProx')::date, d->>'origemRep', d->>'origem',
       d->>'lote', d->'anexo'->>'id', d->'anexo'->>'nome', d->'anexo'->>'mime', (d->>'excluido')::boolean,
       (d->>'criado')::bigint, (d->>'alterado')::bigint,
       (select u.id from splitapp.usuarios u where u.id::text = r.criado_por),
       r.alterado,
       d - array['id','tipo','grupo','data','desc','cat','nota','moeda','valor','de','para','taxa','div','conv','rep',
                 'repProx','origemRep','origem','lote','anexo','excluido','criado','alterado','pag','part','coments']
         || case when d->>'tipo' = 'conv' and d ? 'moeda' then jsonb_build_object('moeda', d->'moeda') else '{}' end
from public.splitapp_regs r
cross join lateral (select r.dados as d) x;

insert into splitapp.lancamento_pagadores (lancamento_id, pessoa_id, valor)
select r.id, kv.key, kv.value::text::bigint
from public.splitapp_regs r cross join lateral jsonb_each(coalesce(r.dados->'pag', '{}')) kv;

insert into splitapp.lancamento_participantes (lancamento_id, pessoa_id, valor)
select r.id, kv.key, kv.value::text::bigint
from public.splitapp_regs r cross join lateral jsonb_each(coalesce(r.dados->'part', '{}')) kv;

insert into splitapp.comentarios (lancamento_id, ordem, texto, em_ms)
select r.id, c.ord - 1, c.v->>'txt', (c.v->>'em')::bigint
from public.splitapp_regs r
cross join lateral jsonb_array_elements(coalesce(r.dados->'coments', '[]')) with ordinality as c(v, ord);

-- histórico e preferências
insert into splitapp.atividades (em, usuario_id, texto, ref)
select a.em, (select u.id from splitapp.usuarios u where u.id::text = a.quem), a.txt, a.ref
from public.splitapp_ativ a order by a.id;

insert into splitapp.preferencias (usuario_id, dados, atualizado_em)
select u.id, s.dados, s.atualizado_em
from public.splitapp s join splitapp.usuarios u on u.id::text = s.user_id;

commit;
