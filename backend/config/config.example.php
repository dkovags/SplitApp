<?php
// Copie para config/config.php (fora do Git) e preencha. Variáveis de ambiente SPLITAPP_* sobrepõem estes valores.
return [
    'app' => [
        'ambiente'     => 'producao',                       // 'dev' libera POST /auth/dev (login sem Google) e cookie sem Secure
        'base_path'    => '/api/splitapp',                  // caminho da API no domínio
        'url_frontend' => 'https://splitapp.kovags.com/',
        'origens'      => ['https://splitapp.kovags.com'],  // CORS e destino permitido depois do login
        'dono_email'   => 'kovags@gmail.com',               // administrador
    ],
    'db' => [
        // 'pdo' (pdo_pgsql, porta 5432) ou 'neon_http' (HTTPS, porta 443; para hospedagens que bloqueiam a 5432)
        'driver' => 'pdo',
        // papel splitapp_api (migração 003), não o dono do banco
        'url'    => 'postgresql://splitapp_api:SENHA@ep-XXXX-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require',
    ],
    'google' => [
        'client_id'     => 'XXXX.apps.googleusercontent.com',
        'client_secret' => 'GOCSPX-XXXX',
        'redirect_uri'  => 'https://kovags.com/api/splitapp/auth/google/retorno',
    ],
    'email' => [                                         // relatório de fechamento enviado na consolidação
        'ativo'     => true,
        'remetente' => 'nao-responda@kovags.com',        // conta do domínio, para o e-mail não cair no spam
        'nome'      => 'SplitApp',
    ],
    'sessao' => [
        'cookie' => 'splitapp_sessao',
        'dias'   => 30,
    ],
];
