<?php
declare(strict_types=1);

namespace SplitApp\Application;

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

    public function removerPessoa(Contexto $c, string $id): void
    {
        if (!(new Politica($c))->removerPessoa()) throw HttpException::proibido();
        if ($id === $c->pessoaId) throw new ErroValidacao('Você não pode remover o próprio cadastro.');
        if (!$this->pessoas->porId($id)) return;
        if ($this->pessoas->temLancamentosAtivos($id)) throw new ErroValidacao('Esta pessoa tem lançamentos e não pode ser removida.');
        $this->pessoas->apagar($id);   // sai dos grupos junto (FK em cascata)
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
