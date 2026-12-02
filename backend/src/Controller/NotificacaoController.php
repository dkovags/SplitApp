<?php
declare(strict_types=1);

namespace SplitApp\Controller;

use SplitApp\Application\Contexto;
use SplitApp\Application\NotificacaoService;
use SplitApp\Http\Request;
use SplitApp\Http\Response;

final class NotificacaoController
{
    public function __construct(private readonly NotificacaoService $notificacoes)
    {
    }

    public function chave(Request $r, Contexto $c): Response
    {
        return Response::json(['chave' => $this->notificacoes->chave()]);
    }

    public function inscrever(Request $r, Contexto $c): Response
    {
        $this->notificacoes->inscrever($c, $r->json());
        return Response::vazio();
    }

    public function cancelar(Request $r, Contexto $c): Response
    {
        $this->notificacoes->cancelar($c, $r->json());
        return Response::vazio();
    }

    public function situacao(Request $r, Contexto $c): Response
    {
        $j = $r->json();
        return Response::json(['ativa' => $this->notificacoes->situacao($c, is_object($j) && is_string($j->endpoint ?? null) ? $j->endpoint : '')]);
    }

    public function testar(Request $r, Contexto $c): Response
    {
        return Response::json($this->notificacoes->testar($c));
    }
}
