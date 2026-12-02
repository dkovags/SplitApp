# Arquitetura do SplitApp

O SplitApp passa a ter três partes: a interface no navegador (GitHub Pages, `splitapp.kovags.com`), uma API em PHP
(hospedagem do `kovags.com`, em `kovags.com/api/splitapp`) e o banco Postgres no Neon (projeto `diztudo`, schema `splitapp`).
Antes, o navegador falava direto com o Neon (*Data API* + RLS) e as regras ficavam espalhadas entre o JavaScript e as
políticas do banco. Agora o navegador só conversa com a API, e a API é a única que acessa o banco.

```mermaid
flowchart LR
  subgraph Navegador["Navegador (splitapp.kovags.com)"]
    A[app.js<br>apresentação] --> S[sessao.js<br>sessão e gravação]
    A --> DJ[dominio.js<br>divisão, saldos, assinatura]
  end
  subgraph API["API PHP (kovags.com/api/splitapp)"]
    C[Controllers] --> SV[Serviços<br>permissões e casos de uso]
    SV --> DM[Domínio<br>regras puras]
    SV --> R[Repositórios]
    R --> DB[(Infra: PDO ou HTTP do Neon)]
  end
  S -- "HTTPS + cookie de sessão" --> C
  DB --> N[(Neon Postgres<br>schema splitapp)]
  C -. "login" .-> G[Google OAuth]
```

## Camadas da API (`backend/src`)

| Camada | Pasta | Responsabilidade | Não pode |
|---|---|---|---|
| HTTP | `Http/` | `Request`, `Response`, roteador, *cookie* de sessão | conhecer regra de negócio |
| Controllers | `Controller/` | traduzir HTTP ⇄ chamada de serviço | acessar o banco |
| Aplicação | `Application/` | casos de uso: quem pode o quê (`Politica`), validações que dependem do banco, transações, login e sessões | montar SQL |
| Domínio | `Domain/` | regras puras: `Divisao`, `CalculadoraSaldos`, `Assinatura`, `RegrasLancamento` | depender de banco ou de HTTP |
| Repositórios | `Repository/` | ler e gravar o schema normalizado e montar o documento que o app usa; filtros de visibilidade (`Visibilidade`) | decidir permissão |
| Infra | `Infra/` | conexão (`PdoDatabase` ou `NeonHttpDatabase`), JSON no formato do JS, cliente do Google | – |

`App.php` monta tudo (sem *framework* e sem dependências de produção) e `public/index.php` é o único arquivo exposto.

## Camadas do navegador

| Arquivo | Papel |
|---|---|
| `index.html` | só a marcação |
| `assets/css/app.css` | estilos |
| `assets/js/dominio.js` | domínio: moedas, números, divisão, saldos, assinatura, leitura de prints e comprovantes (sem tela e sem rede) |
| `assets/js/app.js` | apresentação: telas, formulários e relatórios sobre o estado em memória |
| `assets/js/sessao.js` | sessão e dados: login, carga do estado, gravação por item na API, consolidação, modo local de teste |

A tela continua respondendo na hora: ela altera o estado em memória e o `sessao.js` grava em segundo plano só o que
mudou. Se a API recusar algo (regra violada ou falta de permissão), o app mostra o motivo e volta ao que está gravado.

## Onde ficam as regras

| Regra | Antes | Agora |
|---|---|---|
| Quem vê grupos, lançamentos, pessoas e importações | RLS (`splitapp_*_de`) | `Repository/Visibilidade` |
| Quem edita pessoa, muda e-mail, configura grupo, remove pessoa | só na tela (`pode`) + RLS parcial | `Application/Politica` (a tela mantém o `pode` só para esconder botões) |
| Pagamentos e partes somam o valor; partes conferem com o modo de divisão; moeda e data válidas; envolvidos são membros do grupo | só na tela | `Domain/RegrasLancamento` |
| Comentários não podem ser alterados depois de gravados; autor registrado | não havia | `LancamentoService` |
| Histórico (Atividade): o dono vê tudo; convidados veem o que fizeram, o dos grupos de que participam e o dos lançamentos que veem | só o dono | `Repository/AtividadeRepository::visiveis` |
| Quem tem lançamentos não sai do grupo nem é removido | só na tela | `CadastroService` |
| Consolidação: quem pode, câmbio de todas as moedas, assinatura, histórico | só na tela | `ConsolidacaoService` (endpoint próprio) |
| Hora de criação, alteração, comentários e histórico: sempre a do servidor (fuso de São Paulo na tela); o app acerta o próprio relógio pelo `agora` do `GET /estado` | hora do aparelho | `LancamentoService`, `ContaService::registrarAtividades`, `ConsultaService::estado`; `agoraMs`/`hoje` em `dominio.js` |
| Notificações no celular: a cada 10 minutos (`bin/notificar.php`, cron), cada usuário com aparelho inscrito recebe, por grupo, um resumo do que as outras pessoas incluíram, alteraram ou excluíram desde o último envio | não havia | `Application/NotificacaoService`, `Infra/Push/WebPush` (aes128gcm + VAPID só com OpenSSL), `sw.js` e `assets/js/notificacoes.js` |
| Aviso de possível duplicidade numa inclusão nova (despesa ou pagamento): mostra o lançamento anterior parecido e pede um segundo toque | não havia | `suspeitasDuplicidade` em `assets/js/dominio.js` (só no navegador; compara com o que o usuário já vê) |
| Saldos (quem deve a quem) | só na tela | `Domain/CalculadoraSaldos` (`GET /saldos`); a tela calcula igual para responder na hora |

O cálculo de saldos, a divisão e a assinatura são o mesmo algoritmo nos dois lados. `backend/tests/gerar_paridade.mjs`
roda o código do navegador em casos sintéticos e `backend/tests/rodar.php` confere que o PHP chega ao mesmo resultado,
centavo por centavo (868 verificações).

Regras do aviso de duplicidade (mesmo grupo, lançamentos não excluídos): **forte** quando o valor é o mesmo (até 1
unidade ou 0,5% de diferença), com o mesmo pagador e as mesmas pessoas na divisão, a até 60 dias; **possível** quando a
descrição é parecida (aceita erro de digitação), com o mesmo pagador e as mesmas pessoas e valor a até 5%; quando a
descrição é parecida em outra moeda e a cotação do dia confirma valor a até 15%; ou quando o valor é o mesmo a até 3 dias,
com o mesmo pagador ou descrição parecida. Pagamento: mesmo pagador, mesmo recebedor e mesmo valor a até 7 dias.
Números diferentes na descrição ("1/2" e "2/2") afastam a semelhança. Gravar mesmo assim fica registrado na Atividade.

Ficam no navegador, de propósito: cotação do Wise (o usuário vê e confirma o câmbio antes de consolidar), OCR de prints
e comprovantes, leitura do Splitwise e a montagem dos relatórios. O servidor recebe o câmbio, mas confere a permissão,
as moedas e calcula a assinatura.

## Banco (schema `splitapp`)

```mermaid
erDiagram
  usuarios ||--o{ sessoes : tem
  usuarios ||--o| preferencias : tem
  pessoas ||--o{ grupo_membros : participa
  grupos ||--o{ grupo_membros : tem
  grupos ||--o{ consolidacoes : congela
  grupos ||--o{ lancamentos : tem
  lancamentos ||--o{ lancamento_pagadores : "pago por"
  lancamentos ||--o{ lancamento_participantes : "dividido entre"
  lancamentos ||--o{ comentarios : tem
  imagens ||--o{ lancamentos : comprova
  grupos ||--o{ lotes : importa
```

* Valores em centavos (`bigint`); moedas ISO 4217 com `check`.
* Pessoas citadas em lançamentos não têm FK: um lançamento excluído pode citar alguém que já foi removido.
* `lancamento_envolvidos` (*view*) junta pagadores, participantes e de/para, e é a base das regras de visibilidade.
* `consolidacoes` guarda a ativa e as anteriores (índice único parcial garante no máximo uma ativa por grupo).
* Campos sem coluna própria vão para `extra` (`jsonb`). Assim a API devolve exatamente o documento que o app gravou,
  e a assinatura da consolidação não muda com a migração (conferido com os 39 lançamentos reais: assinatura `8398-1b8vntk`
  igual no JavaScript, sobre os dados antigos, e no PHP, sobre os dados migrados).
* As tabelas antigas (`public.splitapp_*`) não são alteradas. A migração `002` copia os dados delas.

## Login e segurança

* Login Google pelo servidor (OpenID Connect com PKCE e `state` de uso único). Entram o dono (`app.dono_email`) e quem
  estiver cadastrado como pessoa com o mesmo e-mail. Os ids de usuário do Neon Auth foram mantidos, então `criadoPor`
  continua valendo.
* Sessão: *token* aleatório num *cookie* `HttpOnly; Secure; SameSite=Lax`, restrito a `/api/splitapp`. No banco fica
  só o `sha256` do *token*. A sessão vale 30 dias e se renova com o uso (no máximo uma vez por dia): quem abre o app
  pelo menos uma vez nesse prazo continua conectado. Sair (ou "Encerrar sessão", no app instalado) apaga a sessão.
* App instalado (Tela de Início ou APK): o botão do topo vira "Fechar" e tenta fechar o app sem encerrar a sessão.
* CSRF: toda escrita exige o cabeçalho `X-SplitApp: 1` (que força o *preflight* do CORS) e, quando há `Origin`, que ela
  esteja em `app.origens`. CORS só libera as origens configuradas.
* Registro de acessos do portal: o app continua chamando `registrar` (`kovags.com/portal/registro.js`). No login, a API
  guarda na sessão o ID token do Google e o entrega uma única vez ao app (`GET /auth/registro`), que o envia ao
  `registro.php` como `token_google`; o portal confere o token no Google (audiência em `google_clientes_terceiros`) e grava
  o e-mail como verificado. Nos carregamentos seguintes vai só o e-mail informado.
* A API usa um papel de banco próprio (`splitapp_api`, migração `003`) com acesso só ao schema `splitapp`.
* Arquivos: só JPEG, PNG, WebP e PDF, até 6 MB, com conferência da assinatura do arquivo; leitura só por quem enviou,
  pelo dono ou por membros do grupo.

## Endpoints

| Método e caminho | O que faz |
|---|---|
| `GET /auth/google?volta=` | abre o login do Google |
| `GET /auth/google/retorno` | conclui o login, cria a sessão e volta ao app |
| `POST /auth/sair` | encerra a sessão |
| `GET /eu` | quem está logado |
| `GET /auth/registro` | ID token do login para o registro de acessos do portal (uma vez por sessão) |
| `GET /estado` | tudo o que o usuário pode ver (pessoas, grupos, lançamentos, importações, histórico filtrado, preferências) |
| `GET /saldos`, `GET /grupos/{id}/saldos` | saldos calculados no servidor, assinatura e situação da consolidação |
| `PUT /pessoas/{id}`, `DELETE /pessoas/{id}` | cadastra ou altera; remove (só o dono) |
| `PUT /grupos/{id}` | cria ou configura grupo |
| `POST /grupos/{id}/consolidacao`, `DELETE /grupos/{id}/consolidacao` | consolida; reabre (só o dono) |
| `PUT /lancamentos/{id}` | cria ou altera despesa, acerto ou saldo (exclusão é `excluido: true`, restaurável) |
| `PUT /lotes/{id}` | importação do Splitwise |
| `POST /atividades` | registra no histórico |
| `PUT /preferencias` | preferências do usuário |
| `POST /arquivos`, `GET /arquivos/{id}` | envia e lê prints e comprovantes |
| `GET /notificacoes/chave` | chave pública VAPID para o navegador se inscrever |
| `POST /notificacoes/inscricao`, `DELETE /notificacoes/inscricao` | ativa ou desativa as notificações deste aparelho |
| `POST /notificacoes/situacao`, `POST /notificacoes/teste` | confere a inscrição; manda um aviso de teste aos aparelhos do usuário |
| `GET /saude` | verificação simples |

Erros voltam como JSON `{erro, codigo}`: 401 sem sessão, 403 sem permissão, 404, 422 regra de negócio violada.

## Próximos passos possíveis

* Mover para o servidor a geração das despesas recorrentes (hoje o app gera ao abrir e grava pela API, com validação).
* Usar `GET /saldos` nos relatórios definitivos, para que o número impresso seja o calculado pelo servidor.
* Depois de algumas semanas estável, apagar as tabelas antigas e desligar o *Data API* do Neon.
