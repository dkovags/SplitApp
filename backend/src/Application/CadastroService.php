<?php
declare(strict_types=1);

namespace SplitApp\Application;

use SplitApp\Domain\CalculadoraSaldos;
use SplitApp\Domain\ErroValidacao;
use SplitApp\Domain\RegrasLancamento;
use SplitApp\Http\HttpException;
use SplitApp\Infra\Db\Database;
use SplitApp\Infra\Db\ErroBanco;
use SplitApp\Repository\GrupoRepository;
use SplitApp\Repository\LancamentoRepository;
use SplitApp\Repository\PessoaRepository;

/** Pessoas e grupos. */
final class CadastroService
{
    public function __construct(
        private readonly Database $db,
        private readonly PessoaRepository $pessoas,
        private readonly GrupoRepository $grupos,
        private readonly LancamentoRepository $lancamentos,
    ) {
    }

    public function salvarPessoa(Contexto $c, string $id, array $doc): array
    {
        $pol = new Politica($c);
        $doc['id'] = $id;
        $nome = trim((string)($doc['nome'] ?? ''));
        if ($nome === '' || mb_strlen($nome) > 120) throw new ErroValidacao('Informe o nome (até 120 caracteres).');
        $email = strtolower(trim((string)($doc['email'] ?? '')));
        if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) throw new ErroValidacao('E-mail inválido.');
        if (mb_strlen((string)($doc['pix'] ?? '')) > 140) throw new ErroValidacao('Chave Pix longa demais.');

        $atual = $this->pessoas->porId($id);
        if ($atual && isset($atual['excluido'])) throw new ErroValidacao($atual['nome'] . ' foi excluído(a). Peça ao administrador para restaurar o cadastro.');
        if ($atual) {
            if (!$pol->editarPessoa($atual)) throw HttpException::proibido('Você não pode editar esta pessoa.');
            if ($email !== strtolower((string)$atual['email']) && !$pol->mudarEmail($atual))
                throw HttpException::proibido('Você não pode mudar o e-mail desta pessoa.');
        }
        $outro = $email !== '' ? $this->pessoas->idPorEmail($email) : null;
        if ($outro !== null && $outro !== $id) throw new ErroValidacao('Este e-mail já está cadastrado para outra pessoa.');
        try {
            $this->pessoas->salvar($doc, $atual ? null : $c->usuarioId);
        } catch (ErroBanco $e) {
            if ($e->violouUnicidade()) throw new ErroValidacao('Este e-mail já está cadastrado para outra pessoa.');
            throw $e;
        }
        return $this->pessoas->porId($id);
    }

    /**
     * Exclusão lógica de uma pessoa sem saldo pendente (administrador ou quem a cadastrou). Some das listas de escolha e perde
     * o acesso; o nome continua nos lançamentos antigos. O administrador pode restaurar.
     */
    public function removerPessoa(Contexto $c, string $id): void
    {
        $p = $this->pessoas->porId($id);
        if (!$p || isset($p['excluido'])) return;
        if (!(new Politica($c))->removerPessoa($p)) throw HttpException::proibido('Só o administrador ou quem cadastrou a pessoa pode excluí-la.');
        if ($id === $c->pessoaId) throw new ErroValidacao('Você não pode excluir o próprio cadastro.');
        $pend = $this->saldoPendente($id);
        if ($pend) throw new ErroValidacao($p['nome'] . ' ainda tem saldo pendente (' . implode('; ', $pend) . '). Acertem antes de excluir.');
        $this->pessoas->marcarExcluida($id, $c->usuarioId, (int)floor(microtime(true) * 1000));
    }

    public function restaurarPessoa(Contexto $c, string $id): array
    {
        if (!$c->admin) throw HttpException::proibido('Só o administrador restaura pessoas excluídas.');
        $p = $this->pessoas->porId($id);
        if (!$p || !isset($p['excluido'])) throw HttpException::naoEncontrado('Pessoa excluída não encontrada.');
        $this->pessoas->restaurar($id);
        return $this->pessoas->porId($id);
    }

    /** @return list<string> saldos diferentes de zero da pessoa, por grupo e moeda ("Eurasia: a pagar GEL 12,50") */
    private function saldoPendente(string $id): array
    {
        $porCtx = [];
        foreach ($this->lancamentos->contextosDe($id) as $r) $porCtx[$r['grupo'] ?? '_'][] = $r;
        $out = [];
        foreach ($porCtx as $gid => $regs) {
            $liq = CalculadoraSaldos::calcular($regs, false)['liq'][$id] ?? [];
            foreach ($liq as $moeda => $v) {
                if ((int)$v === 0) continue;
                $nome = $gid === '_' ? 'sem grupo' : ($this->grupos->porId((string)$gid)['nome'] ?? 'grupo');
                $out[] = $nome . ': ' . ($v > 0 ? 'a receber ' : 'a pagar ') . $moeda . ' ' . number_format(abs((int)$v) / 100, 2, ',', '.');
            }
        }
        return $out;
    }

    /** exclui (logicamente) um grupo sem lançamentos ativos: quem criou ou o administrador; o administrador pode restaurar */
    public function excluirGrupo(Contexto $c, string $id): void
    {
        $g = $this->grupos->porId($id);
        if (!$g) return;
        $pol = new Politica($c);
        if (!$pol->verGrupo($g) || !$pol->configurarGrupo($g)) throw HttpException::proibido('Só quem criou o grupo (ou o administrador) pode excluí-lo.');
        $n = $this->lancamentos->contarAtivosDoGrupo($id);
        if ($n > 0) throw new ErroValidacao('O grupo ' . $g['nome'] . ' tem ' . $n . ($n === 1 ? ' lançamento' : ' lançamentos') . '. Exclua os lançamentos antes ou arquive o grupo.');
        $this->grupos->marcarExcluido($id, $c->usuarioId, (int)floor(microtime(true) * 1000));
    }

    /** @return list<array> grupos excluídos (só o administrador) */
    public function gruposExcluidos(Contexto $c): array
    {
        if (!$c->admin) throw HttpException::proibido('Só o administrador vê os grupos excluídos.');
        return array_map(fn($g) => ['id' => $g['id'], 'nome' => $g['nome'], 'moeda' => $g['moeda'], 'excluido' => (int)$g['excluido_ms'],
            'por' => $g['excluido_por'] ?? '', 'lancamentos' => (int)$g['lancamentos']], $this->grupos->excluidos());
    }

    public function restaurarGrupo(Contexto $c, string $id): array
    {
        if (!$c->admin) throw HttpException::proibido('Só o administrador restaura grupos excluídos.');
        if (!$this->grupos->excluido($id)) throw HttpException::naoEncontrado('Grupo excluído não encontrado.');
        $this->grupos->restaurar($id);
        return $this->grupos->porId($id);
    }

    public function salvarGrupo(Contexto $c, string $id, array $doc): array
    {
        $pol = new Politica($c);
        $doc['id'] = $id;
        if (trim((string)($doc['nome'] ?? '')) === '') throw new ErroValidacao('Informe o nome do grupo.');
        if (!RegrasLancamento::moedaValida($doc['moeda'] ?? null)) throw new ErroValidacao('Moeda do grupo inválida.');
        $membros = $doc['membros'] ?? null;
        if (!is_array($membros) || !$membros) throw new ErroValidacao('O grupo precisa de membros.');
        $membros = array_values(array_unique(array_map('strval', $membros)));
        $doc['membros'] = $membros;
        if (count($this->pessoas->existentes($membros)) !== count($membros)) throw new ErroValidacao('Há membros que não estão cadastrados.');

        if ($this->grupos->excluido($id)) throw new ErroValidacao('Este grupo foi excluído. Peça ao administrador para restaurá-lo.');
        $atual = $this->grupos->porId($id);
        if ($atual) {
            if (!$pol->verGrupo($atual) || !$pol->configurarGrupo($atual))
                throw HttpException::proibido('Só quem criou o grupo (ou o administrador) altera a configuração.');
            foreach (array_diff($atual['membros'], $membros) as $saiu) {
                if ($this->lancamentos->grupoTemLancamentosAtivosDe($id, $saiu))
                    throw new ErroValidacao('Quem tem lançamentos no grupo não pode sair dele.');
            }
            $doc['criado'] = $atual['criado'] ?? ($doc['criado'] ?? null);
        } elseif (!$c->admin && !in_array($c->pessoaId, $membros, true)) {
            throw new ErroValidacao('Você precisa participar do grupo que cria.');
        }
        if (!$c->admin && !in_array($c->pessoaId, $membros, true)) throw new ErroValidacao('Você não pode sair de um grupo por aqui.');
        $this->db->transaction(fn() => $this->grupos->salvar($doc, $atual ? null : $c->usuarioId));
        return $this->grupos->porId($id);
    }
}
