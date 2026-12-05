-- Exclusão lógica de pessoas: só quem não tem saldo pendente. A pessoa some das listas de escolha e perde o acesso,
-- mas continua no banco (o nome segue nas despesas antigas, relatórios e fechamentos) e o administrador pode restaurá-la.
alter table splitapp.pessoas add column if not exists excluido_ms bigint;
alter table splitapp.pessoas add column if not exists excluido_por uuid;
