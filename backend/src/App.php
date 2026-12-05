<?php
declare(strict_types=1);

namespace SplitApp;

use SplitApp\Application\AutenticacaoService;
use SplitApp\Application\CadastroService;
use SplitApp\Application\Config;
use SplitApp\Application\ConsolidacaoService;
use SplitApp\Application\FechamentoService;
use SplitApp\Application\LembreteService;
use SplitApp\Infra\Email\CorreioPhp;
use SplitApp\Application\ConsultaService;
use SplitApp\Application\ContaService;
use SplitApp\Application\LancamentoService;
use SplitApp\Controller\AuthController;
use SplitApp\Controller\DadosController;
use SplitApp\Domain\ErroValidacao;
use SplitApp\Http\Cookies;
use SplitApp\Http\HttpException;
use SplitApp\Http\Request;
use SplitApp\Http\Response;
use SplitApp\Http\Router;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\ErroBanco;
use SplitApp\Infra\Db\NeonHttpDatabase;
use SplitApp\Infra\Db\PdoDatabase;
use SplitApp\Infra\Google\GoogleOAuth;
use SplitApp\Repository\AtividadeRepository;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\ImagemRepository;
use SplitApp\Repository\LancamentoRepository;
use SplitApp\Repository\LoteRepository;
use SplitApp\Repository\PessoaRepository;
use SplitApp\Repository\PreferenciaRepository;
use SplitApp\Repository\SessaoRepository;
use SplitApp\Repository\UsuarioRepository;
use SplitApp\Repository\PushRepository;
use SplitApp\Application\NotificacaoService;
use SplitApp\Controller\NotificacaoController;
use SplitApp\Infra\Push\WebPush;

/**
 * Monta as camadas (infra → repositórios → serviços → controllers), registra as rotas e trata cada
 * requisição: CORS, proteção contra CSRF, sessão e conversão de erros em respostas JSON.
 */
final class App
{
    private Router $router;
    private AutenticacaoService $auth;
    private Cookies $cookies;

    public function __construct(private readonly Config $config, ?Database $db = null)
    {
        $db ??= self::conectar($config);
        $pessoas = new PessoaRepository($db);
        $grupos = new GrupoRepository($db);
        $lancamentos = new LancamentoRepository($db);
        $lotes = new LoteRepository($db);
        $imagens = new ImagemRepository($db);
        $atividades = new AtividadeRepository($db);
        $preferencias = new PreferenciaRepository($db);

        $google = $config->get('google.client_id')
            ? new GoogleOAuth((string)$config->get('google.client_id'), (string)$config->exigir('google.client_secret'),
                (string)$config->exigir('google.redirect_uri'))
            : null;
        $this->auth = new AutenticacaoService($config, $google, new UsuarioRepository($db), new SessaoRepository($db), $pessoas);
        $this->cookies = new Cookies((string)$config->get('sessao.cookie', 'splitapp_sessao'), (string)$config->get('app.base_path', ''),
            (int)$config->get('sessao.dias', 30), !$config->dev() || (bool)$config->get('sessao.seguro', false));

        $authC = new AuthController($this->auth, $this->cookies);
        $dados = new DadosController(
            new ConsultaService($pessoas, $grupos, $lancamentos, $lotes, $atividades, $preferencias),
            new CadastroService($db, $pessoas, $grupos, $lancamentos),
            new LancamentoService($db, $lancamentos, $grupos, $pessoas, $lotes, $imagens),
            new ConsolidacaoService($db, $grupos, $lancamentos, $atividades, self::fechamento($config, $pessoas)),
            new ContaService($atividades, $preferencias, $imagens, $grupos),
        );

        $notif = new NotificacaoController(self::notificacoes($config, $db));

        $r = $this->router = new Router();
        $r->add('GET', '/saude', fn() => Response::json(['ok' => true]), true);
        $r->add('GET', '/versao', fn() => Response::json(['versao' => trim((string)@file_get_contents(dirname(__DIR__) . '/versao.txt')) ?: 'desconhecida']), true);
        $r->add('GET', '/auth/google', [$authC, 'google'], true);
        $r->add('GET', '/auth/google/retorno', [$authC, 'retorno'], true);
        $r->add('POST', '/auth/dev', [$authC, 'dev'], true);
        $r->add('POST', '/auth/sair', [$authC, 'sair'], true);
        $r->add('GET', '/eu', [$authC, 'eu']);
        $r->add('GET', '/auth/registro', [$authC, 'registro']);
        $r->add('GET', '/estado', [$dados, 'estado']);
        $r->add('GET', '/saldos', [$dados, 'saldos']);
        $r->add('GET', '/grupos/{id}/saldos', [$dados, 'saldosGrupo']);
        $r->add('PUT', '/pessoas/{id}', [$dados, 'salvarPessoa']);
        $r->add('DELETE', '/pessoas/{id}', [$dados, 'removerPessoa']);
        $r->add('POST', '/pessoas/{id}/restaurar', [$dados, 'restaurarPessoa']);
        $r->add('PUT', '/grupos/{id}', [$dados, 'salvarGrupo']);
        $r->add('DELETE', '/grupos/{id}', [$dados, 'excluirGrupo']);
        $r->add('GET', '/grupos-excluidos', [$dados, 'gruposExcluidos']);
        $r->add('POST', '/grupos/{id}/restaurar', [$dados, 'restaurarGrupo']);
        $r->add('POST', '/grupos/{id}/consolidacao', [$dados, 'consolidar']);
        $r->add('DELETE', '/grupos/{id}/consolidacao', [$dados, 'reabrir']);
        $r->add('POST', '/grupos/{id}/consolidacao/email', [$dados, 'reenviarFechamento']);
        $r->add('PUT', '/lancamentos/{id}', [$dados, 'salvarLancamento']);
        $r->add('PUT', '/lotes/{id}', [$dados, 'salvarLote']);
        $r->add('POST', '/atividades', [$dados, 'registrarAtividades']);
        $r->add('PUT', '/preferencias', [$dados, 'salvarPreferencias']);
        $r->add('POST', '/arquivos', [$dados, 'guardarArquivo']);
        $r->add('GET', '/arquivos/{id}', [$dados, 'lerArquivo']);
        $r->add('GET', '/notificacoes/chave', [$notif, 'chave']);
        $r->add('POST', '/notificacoes/inscricao', [$notif, 'inscrever']);
        $r->add('DELETE', '/notificacoes/inscricao', [$notif, 'cancelar']);
        $r->add('POST', '/notificacoes/situacao', [$notif, 'situacao']);
        $r->add('POST', '/notificacoes/teste', [$notif, 'testar']);
    }

    /** serviço de notificações (também usado pelo bin/notificar.php); as chaves VAPID ficam em config/vapid.json */
    public static function notificacoes(Config $config, Database $db): NotificacaoService
    {
        $url = rtrim((string)$config->get('app.url_frontend', 'https://splitapp.kovags.com/'), '/') . '/';
        $arq = (string)$config->get('push.arquivo_chaves', dirname(__DIR__) . '/config/vapid.json');
        return new NotificacaoService(new PushRepository($db), new PessoaRepository($db), new WebPush($arq, $url),
            (string)$config->exigir('app.dono_email'), $url);
    }

    public static function lembretes(Config $config, Database $db): LembreteService
    {
        $pessoas = new PessoaRepository($db);
        return new LembreteService(new GrupoRepository($db), new LancamentoRepository($db), new AtividadeRepository($db), self::fechamento($config, $pessoas));
    }

    /** fechamento: registro gravado na consolidação e e-mail (mail() da hospedagem; 'email.ativo' => false desliga só o e-mail) */
    private static function fechamento(Config $config, PessoaRepository $pessoas): FechamentoService
    {
        $url = rtrim((string)$config->get('app.url_frontend', 'https://splitapp.kovags.com/'), '/') . '/';
        $correio = $config->get('email.ativo', !$config->dev()) === false ? null
            : new CorreioPhp((string)$config->get('email.remetente', 'nao-responda@kovags.com'), (string)$config->get('email.nome', 'SplitApp'));
        return new FechamentoService($correio, $pessoas, (string)$config->exigir('app.dono_email'), $url);
    }

    public static function conectar(Config $config): Database
    {
        $url = (string)$config->exigir('db.url');
        return match ($config->get('db.driver', 'pdo')) {
            'neon_http' => new NeonHttpDatabase($url),
            'pdo' => new PdoDatabase($url),
            default => throw new \RuntimeException('db.driver deve ser "pdo" ou "neon_http"'),
        };
    }

    public function tratar(Request $req): Response
    {
        $origem = $req->cabecalho('origin');
        $permitida = $origem !== null && in_array($origem, (array)$this->config->get('app.origens', []), true);
        try {
            if ($req->metodo === 'OPTIONS') {
                if (!$permitida) throw HttpException::proibido('Origem não permitida.');
                $resp = Response::vazio();
                $resp->cabecalhos['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE';
                $resp->cabecalhos['Access-Control-Allow-Headers'] = 'Content-Type, X-SplitApp';
                $resp->cabecalhos['Access-Control-Max-Age'] = '600';
            } else {
                $resp = $this->despachar($req, $origem, $permitida);
            }
        } catch (HttpException $e) {
            $resp = Response::json(['erro' => $e->getMessage(), 'codigo' => $e->codigo], $e->status);
        } catch (ErroValidacao $e) {
            $resp = Response::json(['erro' => $e->getMessage(), 'codigo' => 'validacao'], 422);
        } catch (ErroBanco $e) {
            error_log('[splitapp] banco: ' . $e->getMessage());
            $resp = $e->violouRestricao()
                ? Response::json(['erro' => 'Os dados não passaram nas regras do banco (' . ($e->restricao ?? $e->sqlstate) . ').', 'codigo' => 'restricao'], 422)
                : Response::json(['erro' => 'Erro no banco de dados.', 'codigo' => 'banco'], 500);
        } catch (\Throwable $e) {
            error_log('[splitapp] ' . get_class($e) . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
            $resp = Response::json(['erro' => 'Erro interno.', 'codigo' => 'interno'] + ($this->config->dev() ? ['detalhe' => $e->getMessage()] : []), 500);
        }
        if ($permitida) {
            $resp->cabecalhos['Access-Control-Allow-Origin'] = $origem;
            $resp->cabecalhos['Access-Control-Allow-Credentials'] = 'true';
        }
        $resp->cabecalhos['Vary'] = 'Origin';
        $resp->cabecalhos['X-Content-Type-Options'] = 'nosniff';
        $resp->cabecalhos['Cache-Control'] ??= 'no-store';
        return $resp;
    }

    private function despachar(Request $req, ?string $origem, bool $permitida): Response
    {
        [$acao, $publica, $params] = $this->router->resolver($req);
        $req->rota = $params;
        // CSRF: escrita só da origem do app e com o cabeçalho próprio (que força o preflight do CORS)
        if (!in_array($req->metodo, ['GET', 'HEAD'], true)) {
            if ($origem !== null && !$permitida) throw HttpException::proibido('Origem não permitida.');
            if ($req->cabecalho('x-splitapp') !== '1') throw HttpException::proibido('Cabeçalho X-SplitApp ausente.');
        }
        if ($publica) return $acao($req);
        $token = $this->cookies->ler($req);
        $ctx = $this->auth->contexto($token);
        if (!$ctx) throw new HttpException(401, 'Entre com a sua conta Google.', 'sem_sessao');
        $resp = $acao($req, $ctx);
        // sessão que se renova com o uso: o cookie ganha o prazo cheio de novo (no máximo uma vez por dia)
        if ($this->auth->renovarSessao($token)) $resp->cookies[] = $this->cookies->sessao($token);
        return $resp;
    }
}
