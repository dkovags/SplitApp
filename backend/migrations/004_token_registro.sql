-- ID token do Google do login, guardado na sessão até o app buscá-lo (GET /auth/registro, uso único) e mandá-lo ao
-- registro de acessos do portal (kovags.com/registro.php, campo token_google), que confere o e-mail no Google.
-- O token vale 1 hora; depois de lido, a coluna volta a ser nula.

begin;
alter table splitapp.sessoes add column if not exists token_registro text;
commit;
