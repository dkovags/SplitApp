<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\Assinatura;
use SplitApp\Domain\ErroValidacao;
use SplitApp\Domain\RegrasLancamento;
use SplitApp\Http\HttpException;
use SplitApp\Infra\Db\Database;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\ImagemRepository;
use SplitApp\Repository\LancamentoRepository;
use SplitApp\Repository\LoteRepository;
use SplitApp\Repository\PessoaRepository;

/** Despesas, acertos e saldos importados; também as importações (lotes). */
final class LancamentoService
{
    public function __construct(
        private readonly Database $db,
        private readonly LancamentoRepository $lancamentos,
        private readonly GrupoRepository $grupos,
        private readonly PessoaRepository $pessoas,
        private readonly LoteRepository $lotes,
        private readonly ImagemRepository $imagens,
    ) {
    }

    public function salvar(Contexto $c, string $id, array $doc): array
    {
        $pol = new Politica($c);
        $doc['id'] = $id;
        $antigo = $this->lancamentos->porId($id);
        $agora = (int)(microtime(true) * 1000);   // criação, alteração e comentários levam a hora do servidor, não a do aparelho
        $doc['alterado'] = $agora;
        if (!$antigo) $doc['criado'] = $agora;

        $grupoAntigo = null;
        if ($antigo) {
            $grupoAntigo = $antigo['grupo'] !== null ? $this->grupos->porId($antigo['grupo']) : null;
            if (!$pol->verLancamento($antigo, $grupoAntigo)) throw HttpException::proibido('Você não tem acesso a este lançamento.');
            $doc['criado'] = $antigo['criado'] ?? null;             // a data de criação não muda
            if (!isset($doc['criado'])) unset($doc['criado']);
        }
        $gid = $doc['grupo'] ?? null;
        if ($gid !== null && !is_string($gid)) throw new ErroValidacao('Grupo inválido.');
        $grupo = $gid !== null ? $this->grupos->porId($gid) : null;
        if ($gid !== null && !$grupo) throw new ErroValidacao('Grupo não encontrado.');
        if ($gid !== null && !$pol->verGrupo($grupo)) throw HttpException::proibido('Você não participa deste grupo.');

        foreach (array_unique(array_filter([$antigo['grupo'] ?? null, $gid])) as $gf) self::conferirFechado($gf === $gid ? $grupo : $grupoAntigo, $doc, $antigo, fn(string $id) => $this->lancamentos->doGrupo($id));

        $envolvidos = RegrasLancamento::envolvidos($doc + ['tipo' => '']);
        RegrasLancamento::validar($doc, $antigo, $grupo['membros'] ?? null, $this->pessoas->existentes($envolvidos), $grupo['moeda'] ?? null);
        if (!$pol->verLancamento($doc, $grupo)) throw HttpException::proibido('Você só pode lançar o que envolve você ou um grupo seu.');

        if (isset($doc['anexo'])) {
            $a = $doc['anexo'];
            if (!is_object($a) || !is_string($a->id ?? null) || !$this->imagens->info($a->id)) throw new ErroValidacao('Comprovante não encontrado.');
        }
        if (isset($doc['lote']) && !is_string($doc['lote'])) throw new ErroValidacao('Importação inválida.');

        // comentários: os já gravados não mudam; os que vierem a mais são acrescentados com o autor
        $existentes = $antigo['coments'] ?? [];
        $recebidos = is_array($doc['coments'] ?? null) ? $doc['coments'] : [];
        $novos = [];
        foreach (array_slice($recebidos, count($existentes)) as $x) {
            $txt = trim((string)(is_object($x) ? ($x->txt ?? '') : ''));
            if ($txt === '') continue;
            if (mb_strlen($txt) > 2000) throw new ErroValidacao('Comentário longo demais.');
            $novos[] = ['txt' => $txt, 'em' => $agora];
        }

        $this->db->transaction(fn() => $this->lancamentos->salvar($doc, $novos, count($existentes), $c->usuarioId));
        return $this->lancamentos->porId($id);
    }

    /**
     * Grupo fechado (consolidação vigente): nada muda o que foi apurado, nem para o administrador, até ele reabrir.
     * Continuam valendo os acertos lançados depois do fechamento, na moeda dele e sem conversão, e os comentários.
     */
    /** @param callable(string):list<array> $doGrupo */
    public static function conferirFechado(?array $g, array &$doc, ?array $antigo, callable $doGrupo): void
    {
        $cons = $g['consolidacao'] ?? null;
        if (!$cons) return;
        $em = (int)$cons['em'];
        $ehAcerto = fn(?array $r) => $r !== null && ($r['tipo'] ?? '') === 'pag' && ($r['grupo'] ?? null) === $g['id'] && (int)($r['criado'] ?? 0) > $em;
        $novoAcerto = ($doc['tipo'] ?? '') === 'pag' && ($doc['grupo'] ?? null) === $g['id'] && (!$antigo || $ehAcerto($antigo));
        if ($novoAcerto && (!$antigo || ($antigo['grupo'] ?? null) === $g['id'])) {
            if (($doc['moeda'] ?? '') !== $cons['moeda'] || isset($doc['conv']))
                throw new ErroValidacao('O grupo ' . $g['nome'] . ' está fechado em ' . $cons['moeda'] . ': registre o acerto em ' . $cons['moeda'] . ', sem conversão.');
            return;
        }
        if ($antigo && $ehAcerto($antigo) && ($doc['grupo'] ?? null) !== $g['id'])
            throw self::fechado($g);
        // só comentários: o que foi apurado não muda (a data de alteração fica a mesma)
        if ($antigo) {
            $regs = $doGrupo($g['id']);
            $teste = $doc; $teste['alterado'] = $antigo['alterado'] ?? null;
            if ($teste['alterado'] === null) unset($teste['alterado']);
            $outros = array_values(array_filter($regs, fn($r) => $r['id'] !== $doc['id']));
            $com = ($teste['grupo'] ?? null) === $g['id'] ? [...$outros, $teste] : $outros;
            if (Assinatura::doGrupo($com, $em) === $cons['assinatura']) {
                if (isset($teste['alterado'])) $doc['alterado'] = $teste['alterado']; else unset($doc['alterado']);
                return;
            }
        }
        throw self::fechado($g);
    }

    private static function fechado(array $g): HttpException
    {
        return HttpException::proibido('O grupo ' . $g['nome'] . ' está fechado: só dá para registrar acertos. Para mudar lançamentos, o administrador reabre o grupo.');
    }

    public function salvarLote(Contexto $c, string $id, array $doc): array
    {
        $pol = new Politica($c);
        $gid = $doc['grupo'] ?? null;
        $grupo = is_string($gid) ? $this->grupos->porId($gid) : null;
        if ($gid !== null && !$grupo) throw new ErroValidacao('Grupo não encontrado.');
        $antigo = $this->lotes->porId($id);
        if ($antigo) {
            $ga = $antigo['grupo'] !== null ? $this->grupos->porId($antigo['grupo']) : null;
            if (!$pol->verLote($antigo, $ga)) throw HttpException::proibido();
        }
        if (!$pol->verLote($doc, $grupo)) throw HttpException::proibido('Importações sem grupo são só do administrador.');
        $this->lotes->salvar($id, $doc);
        return $this->lotes->porId($id);
    }
}
