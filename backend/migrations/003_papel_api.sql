-- Papel de banco só para a API: lê e grava o schema splitapp e não enxerga as tabelas antigas nem o neon_auth.
-- Crie o papel pelo console do Neon (Roles → New role: splitapp_api), que gera a senha, e depois rode isto.
-- A leitura de neon_auth."user" e das tabelas public.splitapp_* só é usada pela migração 002 (com o dono do banco).

begin;
grant usage on schema splitapp to splitapp_api;
grant select, insert, update, delete on all tables in schema splitapp to splitapp_api;
grant usage, select on all sequences in schema splitapp to splitapp_api;
alter default privileges in schema splitapp grant select, insert, update, delete on tables to splitapp_api;
alter default privileges in schema splitapp grant usage, select on sequences to splitapp_api;
commit;
