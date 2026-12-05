-- Exclusão lógica de grupos: o grupo excluído some para todos (listas, relatórios, notificações e lembretes),
-- mas continua no banco com os lançamentos, lotes e fechamentos, e o administrador pode restaurá-lo.
alter table splitapp.grupos add column if not exists excluido_ms bigint;
alter table splitapp.grupos add column if not exists excluido_por uuid;
create index if not exists grupos_excluidos on splitapp.grupos (excluido_ms) where excluido_ms is not null;
