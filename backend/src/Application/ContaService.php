<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\ErroValidacao;
use SplitApp\Http\HttpException;
use SplitApp\Repository\AtividadeRepository;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\ImagemRepository;
use SplitApp\Repository\PreferenciaRepository;

/** Histórico, preferências e arquivos (prints e comprovantes). */
final class ContaService
{
    private const MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    private const MAX_BYTES = 6_000_000;

    public function __construct(
        private readonly AtividadeRepository $atividades,
        private readonly PreferenciaRepository $preferencias,
        private readonly ImagemRepository $imagens,
        private readonly GrupoRepository $grupos,
    ) {
    }

    /** @param list<object> $itens [{txt, ref, grupo, em}]; grupo só vale se o usuário participa dele */
    public function registrarAtividades(Contexto $c, array $itens): void
    {
        if (count($itens) > 100) throw new ErroValidacao('Atividades demais de uma vez.');
        // a hora é sempre a do servidor (o relógio do aparelho pode estar errado); +1 ms por item mantém a ordem do lote
        $agora = (int)(microtime(true) * 1000);
        $n = 0;
        foreach ($itens as $x) {
            if (!is_object($x)) continue;
            $txt = trim((string)($x->txt ?? ''));
            if ($txt === '') continue;
            $em = $agora + $n++;
            $ref = isset($x->ref) && is_string($x->ref) ? mb_substr($x->ref, 0, 80) : null;
            $gid = isset($x->grupo) && is_string($x->grupo) && (new Politica($c))->verGrupo($this->grupos->porId($x->grupo)) ? $x->grupo : null;
            $this->atividades->registrar($c->usuarioId, mb_substr($txt, 0, 500), $ref, $em, $gid);
        }
    }

    public function salvarPreferencias(Contexto $c, mixed $dados, int $tamanho): void
    {
        if (!is_object($dados)) throw new ErroValidacao('Preferências inválidas.');
        if ($tamanho > 1_000_000) throw new ErroValidacao('Preferências grandes demais (relatórios guardados demais?).');
        $this->preferencias->salvar($c->usuarioId, $dados);
    }

    /** Recebe o arquivo como data URL (como o app já gera) e devolve o id. */
    public function guardarArquivo(Contexto $c, array $d): string
    {
        $pol = new Politica($c);
        $gid = $d['grupo'] ?? null;
        if ($gid !== null) {
            if (!is_string($gid) || !$pol->verGrupo($this->grupos->porId($gid))) throw HttpException::proibido('Você não participa deste grupo.');
        }
        if (!preg_match('#^data:([a-z]+/[a-z0-9.+-]+);base64,(.+)$#s', (string)($d['dados'] ?? ''), $m)) throw new ErroValidacao('Arquivo inválido.');
        $mime = $m[1];
        if (!in_array($mime, self::MIMES, true)) throw new ErroValidacao('Tipo de arquivo não aceito.');
        $bytes = base64_decode($m[2], true);
        if ($bytes === false || $bytes === '') throw new ErroValidacao('Arquivo inválido.');
        if (strlen($bytes) > self::MAX_BYTES) throw new ErroValidacao('Arquivo grande demais.');
        $assinaturas = ['application/pdf' => '%PDF', 'image/jpeg' => "\xFF\xD8\xFF", 'image/png' => "\x89PNG"];
        if (isset($assinaturas[$mime]) && !str_starts_with($bytes, $assinaturas[$mime])) throw new ErroValidacao('O conteúdo não corresponde ao tipo do arquivo.');
        $tipo = in_array($d['tipo'] ?? '', ['print', 'comprovante', 'conversao', 'splitwise'], true) ? $d['tipo'] : 'print';
        $id = 'img' . base_convert((string)(int)(microtime(true) * 1000), 10, 36) . bin2hex(random_bytes(3));
        $this->imagens->criar($id, $c->usuarioId, $gid, $tipo, isset($d['nome']) ? mb_substr((string)$d['nome'], 0, 120) : null,
            $mime, is_int($d['largura'] ?? null) ? $d['largura'] : null, is_int($d['altura'] ?? null) ? $d['altura'] : null, $bytes);
        return $id;
    }

    /** @return array{0:string,1:string} [bytes, mime] */
    public function lerArquivo(Contexto $c, string $id): array
    {
        $i = $this->imagens->info($id);
        if (!$i) throw HttpException::naoEncontrado();
        $ok = $c->admin || $i['usuario_id'] === $c->usuarioId
            || ($i['grupo_id'] !== null && (new Politica($c))->verGrupo($this->grupos->porId($i['grupo_id'])));
        if (!$ok) throw HttpException::naoEncontrado();
        return [(string)$this->imagens->conteudo($id), $i['mime']];
    }
}
