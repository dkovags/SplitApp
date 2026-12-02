-- Notificações no celular (Web Push): inscrições de cada aparelho e até onde cada usuário já foi avisado.
-- O envio roda a cada 10 minutos (bin/notificar.php, cron) e agrupa o que mudou nos grupos de cada um.
create table if not exists splitapp.push_inscricoes (
  endpoint    text primary key check (endpoint like 'https://%'),
  usuario_id  uuid not null references splitapp.usuarios(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  aparelho    text,
  criado_em   timestamptz not null default now(),
  falhas      int not null default 0
);
create index if not exists push_inscricoes_usuario on splitapp.push_inscricoes (usuario_id);

create table if not exists splitapp.push_cursor (
  usuario_id  uuid primary key references splitapp.usuarios(id) on delete cascade,
  ate         timestamptz not null default now()
);

grant select, insert, update, delete on splitapp.push_inscricoes, splitapp.push_cursor to splitapp_api;
