<?php
declare(strict_types=1);

namespace SplitApp\Controller;

use SplitApp\Application\CadastroService;
use SplitApp\Application\ConsolidacaoService;
use SplitApp\Application\ConsultaService;
use SplitApp\Application\ContaService;
use SplitApp\Application\Contexto;
use SplitApp\Application\LancamentoService;
use SplitApp\Http\Request;
use SplitApp\Http\Response;

/** Recursos do app. Cada ação só traduz HTTP ⇄ serviço; regras ficam nos serviços. */
final class DadosController
{
    public function __construct(
        private readonly ConsultaService $consultas,
        private readonly CadastroService $cadastro,
        private readonly LancamentoService $lancamentos,
        private readonly ConsolidacaoService $consolidacao,
        private readonly ContaService $conta,
    ) {
    }

    public function estado(Request $r, Contexto $c): Response
    {
        return Response::json($this->consultas->estado($c));
    }

    public function saldos(Request $r, Contexto $c): Response
    {
        return Response::json((object)$this->consultas->saldos($c));
    }

    public function saldosGrupo(Request $r, Contexto $c): Response
    {
        return Response::json($this->consultas->saldos($c, $r->rota['id'])[$r->rota['id']]);
    }

    public function salvarPessoa(Request $r, Contexto $c): Response
    {
        return Response::json($this->cadastro->salvarPessoa($c, $r->rota['id'], $r->documento()));
    }

    public function excluirGrupo(Request $r, Contexto $c): Response
    {
        $this->cadastro->excluirGrupo($c, $r->rota['id']);
        return Response::vazio();
    }

    public function gruposExcluidos(Request $r, Contexto $c): Response
    {
        return Response::json($this->cadastro->gruposExcluidos($c));
    }

    public function restaurarGrupo(Request $r, Contexto $c): Response
    {
        return Response::json($this->cadastro->restaurarGrupo($c, $r->rota['id']));
    }

    public function restaurarPessoa(Request $r, Contexto $c): Response
    {
        return Response::json($this->cadastro->restaurarPessoa($c, $r->rota['id']));
    }

    public function removerPessoa(Request $r, Contexto $c): Response
    {
        $this->cadastro->removerPessoa($c, $r->rota['id']);
        return Response::vazio();
    }

    public function salvarGrupo(Request $r, Contexto $c): Response
    {
        return Response::json($this->cadastro->salvarGrupo($c, $r->rota['id'], $r->documento()));
    }

    public function consolidar(Request $r, Contexto $c): Response
    {
        $d = $r->documento();
        return Response::json($this->consolidacao->consolidar($c, $r->rota['id'], $d['moeda'] ?? null, $d['cambio'] ?? null,
            isset($d['nome']) ? mb_substr((string)$d['nome'], 0, 120) : null));
    }

    public function reenviarFechamento(Request $r, Contexto $c): Response
    {
        return Response::json($this->consolidacao->reenviar($c, $r->rota['id']));
    }

    public function reabrir(Request $r, Contexto $c): Response
    {
        return Response::json($this->consolidacao->reabrir($c, $r->rota['id']));
    }

    public function salvarLancamento(Request $r, Contexto $c): Response
    {
        return Response::json($this->lancamentos->salvar($c, $r->rota['id'], $r->documento()));
    }

    public function salvarLote(Request $r, Contexto $c): Response
    {
        return Response::json($this->lancamentos->salvarLote($c, $r->rota['id'], $r->documento()));
    }

    public function registrarAtividades(Request $r, Contexto $c): Response
    {
        $j = $r->json();
        $this->conta->registrarAtividades($c, is_array($j) ? $j : [$j]);
        return Response::vazio();
    }

    public function salvarPreferencias(Request $r, Contexto $c): Response
    {
        $this->conta->salvarPreferencias($c, $r->json(), $r->tamanhoCorpo());
        return Response::vazio();
    }

    public function guardarArquivo(Request $r, Contexto $c): Response
    {
        return Response::json(['id' => $this->conta->guardarArquivo($c, $r->documento())], 201);
    }

    public function lerArquivo(Request $r, Contexto $c): Response
    {
        [$bytes, $mime] = $this->conta->lerArquivo($c, $r->rota['id']);
        return Response::binario($bytes, $mime);
    }
}
