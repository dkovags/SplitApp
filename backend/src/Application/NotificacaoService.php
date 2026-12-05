<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\ErroValidacao;
use SplitApp\Infra\Push\WebPush;
use SplitApp\Repository\PessoaRepository;
use SplitApp\Repository\PushRepository;

/**
 * Notificações no celular: cada aparelho se inscreve; a cada 10 minutos (bin/notificar.php) cada usuário recebe, por
 * grupo, um aviso com o que as outras pessoas incluíram, alteraram ou excluíram desde o último envio.
 */
final class NotificacaoService
{
    public function __construct(
        private readonly PushRepository $push,
        private readonly PessoaRepository $pessoas,
        private readonly WebPush $webPush,
        private readonly string $donoEmail,
        private readonly string $urlApp,
    ) {
    }

    public function chave(): string
    {
        return $this->webPush->chavePublica();
    }

    public function inscrever(Contexto $c, mixed $j): void
    {
        $endpoint = is_object($j) && is_string($j->endpoint ?? null) ? $j->endpoint : '';
        $k = is_object($j) && is_object($j->keys ?? null) ? $j->keys : null;
        $p256dh = $k && is_string($k->p256dh ?? null) ? $k->p256dh : '';
        $auth = $k && is_string($k->auth ?? null) ? $k->auth : '';
        if (!WebPush::endpointValido($endpoint)) throw new ErroValidacao('Serviço de notificação não reconhecido.');
        if (strlen(WebPush::b64d($p256dh)) !== 65 || strlen(WebPush::b64d($auth)) !== 16) throw new ErroValidacao('Inscrição inválida.');
        $aparelho = is_object($j) && is_string($j->aparelho ?? null) ? mb_substr($j->aparelho, 0, 120) : null;
        $this->push->salvar($c->usuarioId, $endpoint, $p256dh, $auth, $aparelho);
    }

    public function cancelar(Contexto $c, mixed $j): void
    {
        if (is_object($j) && is_string($j->endpoint ?? null)) $this->push->apagar($c->usuarioId, $j->endpoint);
    }

    public function situacao(Contexto $c, string $endpoint): bool
    {
        return $endpoint !== '' && $this->push->temInscricao($c->usuarioId, $endpoint);
    }

    /** aviso de teste para os aparelhos do próprio usuário */
    public function testar(Contexto $c): array
    {
        $msg = json_encode(['titulo' => 'SplitApp', 'corpo' => 'Notificações ativas. Você vai ser avisado quando alguém lançar ou alterar algo nos seus grupos.',
            'url' => $this->urlApp . '#/atividade', 'tag' => 'teste'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $ok = 0; $falhas = 0;
        foreach ($this->push->doUsuario($c->usuarioId) as $i) $this->entregar($i, $msg) ? $ok++ : $falhas++;
        return ['enviados' => $ok, 'falhas' => $falhas];
    }

    /** O envio agrupado (cron). @return array{usuarios:int,avisos:int,falhas:int} */
    public function enviarPendentes(): array
    {
        $agora = $this->push->agora();
        $avisos = 0; $falhas = 0; $usuarios = 0;
        foreach ($this->push->usuariosInscritos() as $u) {
            $email = strtolower((string)$u['email']);
            $pessoa = $email === strtolower($this->donoEmail) ? 'eu' : $this->pessoas->idAtivoPorEmail($email);
            if ($pessoa === null) { $this->push->avancar($u['id'], $agora); continue; }
            $novas = $this->push->novidades($pessoa, $u['id'], (string)$u['ate'], $agora);
            if ($novas) {
                $usuarios++;
                $inscricoes = $this->push->doUsuario($u['id']);
                foreach (self::porGrupo($novas) as $gid => $itens) {
                    $msg = json_encode($this->mensagem($gid, $itens), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    foreach ($inscricoes as $i) $this->entregar($i, $msg) ? $avisos++ : $falhas++;
                }
            }
            $this->push->avancar($u['id'], $agora);
        }
        return ['usuarios' => $usuarios, 'avisos' => $avisos, 'falhas' => $falhas];
    }

    private static function porGrupo(array $novas): array
    {
        $g = [];
        foreach ($novas as $n) $g[$n['grupo_id']][] = $n;
        return $g;
    }

    /** "Ney Obilheiro: Despesa adicionada: Táxi (MAD 228,72)"; várias: "3 alterações" com as primeiras linhas */
    public function mensagem(string $gid, array $itens): array
    {
        $grupo = (string)$itens[0]['grupo'];
        $linha = function (array $n) use ($grupo): string {
            $t = preg_replace('/\s+em\s+' . preg_quote($grupo, '/') . '\s*$/u', '', (string)$n['texto']);
            $quem = trim((string)($n['por'] ?? ''));
            return ($quem !== '' ? explode(' ', $quem)[0] . ': ' : '') . $t;
        };
        $n = count($itens);
        if ($n === 1) {
            $quem = trim((string)($itens[0]['por'] ?? ''));
            $corpo = ($quem !== '' ? $quem . ': ' : '') . preg_replace('/\s+em\s+' . preg_quote($grupo, '/') . '\s*$/u', '', (string)$itens[0]['texto']);
            $titulo = $grupo;
        } else {
            $quem = array_values(array_unique(array_filter(array_map(fn($x) => explode(' ', trim((string)($x['por'] ?? '')))[0], $itens))));
            $titulo = $grupo . ': ' . $n . ' alterações' . ($quem ? ' de ' . implode(', ', array_slice($quem, 0, 3)) : '');
            $corpo = implode("\n", array_map($linha, array_slice($itens, 0, 4))) . ($n > 4 ? "\n…e mais " . ($n - 4) : '');
        }
        return ['titulo' => mb_substr($titulo, 0, 120), 'corpo' => mb_substr($corpo, 0, 700), 'url' => $this->urlApp . '#/g/' . rawurlencode($gid) . '/despesas', 'tag' => 'grupo-' . $gid];
    }

    private function entregar(array $i, string $msg): bool
    {
        try {
            $st = $this->webPush->enviar($i['endpoint'], $i['p256dh'], $i['auth'], $msg);
        } catch (\Throwable $e) {
            error_log('[splitapp] push: ' . $e->getMessage());
            $st = 0;
        }
        if ($st >= 200 && $st < 300) { $this->push->enviou($i['endpoint']); return true; }
        if ($st === 404 || $st === 410) $this->push->apagarEndpoint($i['endpoint']);
        else $this->push->falhou($i['endpoint']);
        return false;
    }
}
