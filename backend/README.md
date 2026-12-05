# API do SplitApp (PHP)

PHP 8.1 ou superior, sem *framework* e sem dependências de produção. Extensões: `curl`, `json`, `mbstring` e,
para o driver `pdo`, `pdo_pgsql`. Visão geral das camadas em [`docs/ARQUITETURA.md`](../docs/ARQUITETURA.md).

```
backend/
├── public/index.php        front controller (único arquivo exposto)
├── .htaccess               manda tudo para public/index.php
├── config/                 config.example.php (o config.php real fica fora do Git)
├── src/
│   ├── App.php             monta as camadas e as rotas
│   ├── Http/               Request, Response, Router, Cookies
│   ├── Controller/         AuthController, DadosController
│   ├── Application/        serviços, Politica (permissões), Contexto, Config
│   ├── Domain/             Divisao, CalculadoraSaldos, Assinatura, RegrasLancamento
│   ├── Repository/         acesso ao schema splitapp e Visibilidade
│   └── Infra/              Db (PDO e HTTP do Neon), Google (OAuth)
├── migrations/             001 schema, 002 cópia dos dados antigos, 003 papel da API, 004 token do registro de acessos,
│                           005 grupo das atividades
├── bin/migrar.php          aplica uma migração
└── tests/                  rodar.php (unitários e paridade), api_ponta_a_ponta.sh
```

## Rodar local

```bash
cd backend
cp config/config.example.php config/config.php   # ambiente 'dev', base_path '', origens ['http://localhost:8000']
php tests/rodar.php                               # testes do domínio e das regras
php -S localhost:8080 public/index.php            # API
cd .. && python3 -m http.server 8000              # app em http://localhost:8000/?api=http://localhost:8080
```

Em `dev`, `POST /auth/dev {"email": "..."}` cria uma sessão sem Google (só para e-mails com acesso). Nunca use
`ambiente = dev` em produção. Para testar só a interface, sem API: `http://localhost:8000/?local=1`.

Contra um banco de teste: `API=http://localhost:8080 DONO=... CONVIDADO=... GRUPO=... P1=... P2=... bash tests/api_ponta_a_ponta.sh`.

## Publicar no kovags.com

1. **Banco** (console do Neon, projeto `diztudo`):
   * Roles → New role → `splitapp_api` (guarde a senha).
   * Com o dono do banco: `php bin/migrar.php migrations/001_schema.sql`, `migrations/003_papel_api.sql` e `migrations/004_token_registro.sql`
     (ou cole os arquivos no SQL Editor do Neon).
2. **Google Cloud Console** → APIs e serviços → Credenciais → Criar ID do cliente OAuth (Aplicativo da Web):
   * URI de redirecionamento autorizado: `https://kovags.com/api/splitapp/auth/google/retorno`
   * Tela de consentimento com os escopos `openid`, `email` e `profile`.
3. **Hospedagem**: envie a pasta `backend/` para `public_html/api/splitapp/` (o `.htaccess` expõe só o
   `public/index.php`). Crie `config/config.php` a partir do exemplo, com a string do papel `splitapp_api`,
   o `client_id`/`client_secret` do Google e `ambiente = producao`. Permissão `600` no arquivo.
   * Se a hospedagem bloquear a porta 5432 ou não tiver `pdo_pgsql`, use `'driver' => 'neon_http'` (HTTPS na 443).
   * Teste: `https://kovags.com/api/splitapp/saude` deve responder `{"ok":true}`.
4. **Notificações no celular** (Web Push): migração `006_notificacoes.sql`; a pasta `config/` precisa aceitar escrita do PHP,
   que cria `config/vapid.json` (chaves VAPID, permissão `600`, fora do Git) no primeiro uso. Cron a cada 10 minutos:
   `*/10 * * * * /usr/local/bin/php /home/USUARIO/public_html/api/splitapp/bin/notificar.php >/dev/null 2>&1`.
   Testes: `php tests/webpush.php` (criptografia conferida com a RFC 8291) e `php tests/notificacoes.php`.
5. **Exclusão lógica de grupos**: migração `007_grupo_excluido.sql` (já aplicada no banco em 05/12/2026). O grupo excluído some para
   todos (listas, relatório, notificações e lembretes) e fica no banco; o administrador vê e restaura em Grupos › Grupos excluídos
   (`GET /grupos-excluidos`, `POST /grupos/{id}/restaurar`).
6. **Exclusão lógica de pessoas**: migração `008_pessoa_excluida.sql` (já aplicada em 05/12/2026). `DELETE /pessoas/{id}` só exclui
   quem está zerado em todos os grupos e sem grupo (administrador ou quem cadastrou); a pessoa some das listas e perde o acesso, o nome
   continua nos lançamentos. O administrador restaura em Pessoas › Pessoas excluídas (`POST /pessoas/{id}/restaurar`).

## Virada (sem perder lançamentos)

1. Avise os participantes e não lance nada durante a virada (alguns minutos).
2. Rode `migrations/002_migrar_dados_legados.sql` com o dono do banco: copia tudo das tabelas antigas.
3. Faça o *merge* do *pull request*: o GitHub Pages publica a nova interface, que já usa a API.
4. Entre, confira saldos e relatórios (a assinatura da consolidação continua a mesma).
5. Para voltar atrás: reverta o *merge*. As tabelas antigas não foram tocadas (o que for lançado depois da virada fica
   só no schema novo).

Depois de algumas semanas estável, as tabelas `public.splitapp_*`, as funções `splitapp_*_de` e o *Data API* do Neon
podem ser removidos.
