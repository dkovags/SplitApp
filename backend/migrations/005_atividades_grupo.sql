-- Grupo de cada atividade do histórico, para os convidados verem o histórico dos grupos de que participam
-- (o dono continua vendo tudo). As atividades que citam um lançamento herdam o grupo dele.

begin;
alter table splitapp.atividades add column if not exists grupo_id text references splitapp.grupos(id) on delete set null;
create index if not exists atividades_grupo on splitapp.atividades(grupo_id);
update splitapp.atividades a set grupo_id = l.grupo_id
  from splitapp.lancamentos l where l.id = a.ref and a.grupo_id is null and l.grupo_id is not null;
-- atividades antigas de grupo, sem lançamento citado ("Grupo atualizado: X", "saldos importados ... em X"): pelo nome
update splitapp.atividades a set grupo_id = g.id
  from splitapp.grupos g where a.grupo_id is null and a.ref is null and a.texto ilike '%' || g.nome || '%'
   and (select count(*) from splitapp.grupos g2 where a.texto ilike '%' || g2.nome || '%') = 1;
commit;
