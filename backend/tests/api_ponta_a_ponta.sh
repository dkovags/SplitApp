#!/usr/bin/env bash
# Teste ponta a ponta da API contra um banco de TESTE (branch do Neon), com app.ambiente = 'dev'.
# uso: API=http://127.0.0.1:8080 DONO=kovags@gmail.com CONVIDADO=fulano@gmail.com GRUPO=<id> P1=<id> P2=<id> bash tests/api_ponta_a_ponta.sh
# CONVIDADO precisa ser pessoa cadastrada e membro de GRUPO (que o dono criou); P1 e P2 são outros membros.
set -u
API=${API:-http://127.0.0.1:8080}
ok=0; falhou=0
cj_dono=$(mktemp); cj_conv=$(mktemp)
req() { # req <cookiejar> <método> <caminho> [corpo] → imprime "status corpo"
  local cj=$1 m=$2 c=$3 b=${4:-}
  if [ -n "$b" ]; then curl -s -o /tmp/resp -w '%{http_code}' -b "$cj" -c "$cj" -X "$m" "$API$c" -H 'X-SplitApp: 1' -H 'Content-Type: application/json' -d "$b"
  else curl -s -o /tmp/resp -w '%{http_code}' -b "$cj" -c "$cj" -X "$m" "$API$c" -H 'X-SplitApp: 1'; fi
}
espera() { # espera <status esperado> <descrição> <status obtido>
  if [ "$3" = "$1" ]; then ok=$((ok+1)); else falhou=$((falhou+1)); echo "FALHOU: $2 (esperado $1, veio $3): $(head -c 300 /tmp/resp)"; fi
}
corpo() { cat /tmp/resp; }

espera 200 'login dev do dono' "$(req "$cj_dono" POST /auth/dev "{\"email\":\"$DONO\"}")"
espera 200 'login dev do convidado' "$(req "$cj_conv" POST /auth/dev "{\"email\":\"$CONVIDADO\"}")"
espera 403 'e-mail não cadastrado não entra' "$(req "$(mktemp)" POST /auth/dev '{"email":"ninguem@exemplo.com"}')"
espera 401 'sem sessão' "$(curl -s -o /tmp/resp -w '%{http_code}' "$API/estado")"
espera 403 'escrita sem X-SplitApp (CSRF)' "$(curl -s -o /tmp/resp -w '%{http_code}' -b "$cj_conv" -X POST "$API/atividades" -d '[]')"
espera 403 'escrita de outra origem (CSRF)' "$(curl -s -o /tmp/resp -w '%{http_code}' -b "$cj_conv" -X POST "$API/atividades" -H 'X-SplitApp: 1' -H 'Origin: https://malicioso.example' -d '[]')"

espera 200 'convidado carrega o estado' "$(req "$cj_conv" GET /estado)"
corpo | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['atividades']==[] and not d['eu']['admin'], 'convidado não vê histórico'" \
  && ok=$((ok+1)) || { falhou=$((falhou+1)); echo 'FALHOU: convidado viu o histórico'; }

ME=$(python3 -c "import json;print(json.load(open('/tmp/resp'))['eu']['pessoa'])")
ID="teste$(date +%s)"
DESP="{\"tipo\":\"desp\",\"grupo\":\"$GRUPO\",\"data\":\"2026-12-01\",\"desc\":\"Teste da API\",\"cat\":\"geral\",\"nota\":\"\",\"moeda\":\"BRL\",\"valor\":900,\"pag\":{\"$ME\":900},\"part\":{\"$ME\":300,\"$P1\":300,\"$P2\":300},\"div\":{\"modo\":\"igual\",\"e\":{\"ids\":[\"$ME\",\"$P1\",\"$P2\"]}},\"criado\":1796100000000,\"coments\":[]}"
espera 200 'convidado lança despesa no grupo' "$(req "$cj_conv" PUT "/lancamentos/$ID" "$DESP")"
espera 422 'partes que não somam o valor' "$(req "$cj_conv" PUT "/lancamentos/${ID}x" "${DESP/\"valor\":900/\"valor\":901}")"
espera 422 'participante fora do grupo' "$(req "$cj_conv" PUT "/lancamentos/${ID}y" "${DESP/\"$P2\":300\}/\"intruso\":300\}}")"
COM="${DESP/\"coments\":[]/\"coments\":[{\"txt\":\"primeiro\",\"em\":1796100000001}]}"
espera 200 'convidado comenta' "$(req "$cj_conv" PUT "/lancamentos/$ID" "$COM")"
ADULT="${DESP/\"coments\":[]/\"coments\":[{\"txt\":\"ALTERADO\",\"em\":1}]}"
espera 200 'comentário existente não muda' "$(req "$cj_dono" PUT "/lancamentos/$ID" "$ADULT")"
corpo | python3 -c "import json,sys; c=json.load(sys.stdin)['coments']; assert len(c)==1 and c[0]['txt']=='primeiro' and c[0].get('autor'), c" \
  && ok=$((ok+1)) || { falhou=$((falhou+1)); echo "FALHOU: comentários: $(corpo | head -c 300)"; }

espera 403 'convidado não configura grupo do dono' "$(req "$cj_conv" PUT "/grupos/$GRUPO" "{\"nome\":\"x\",\"moeda\":\"BRL\",\"membros\":[\"$ME\"]}")"
espera 403 'convidado não remove pessoa' "$(req "$cj_conv" DELETE "/pessoas/$P1")"
espera 403 'convidado não consolida grupo que não criou' "$(req "$cj_conv" POST "/grupos/$GRUPO/consolidacao" '{"moeda":"BRL","cambio":{}}')"
espera 422 'consolidar exige câmbio de todas as moedas' "$(req "$cj_dono" POST "/grupos/$GRUPO/consolidacao" '{"moeda":"BRL","cambio":{}}')"

# câmbio fictício para todas as moedas com saldo
req "$cj_dono" GET "/grupos/$GRUPO/saldos" >/dev/null
CAMBIO=$(python3 -c "
import json; s=json.load(open('/tmp/resp')); ms={m for p in s['liq'].values() for m,v in p.items() if v and m!='BRL'}
print(json.dumps({'moeda':'BRL','cambio':{m:{'vet':1.5,'comercial':1.4,'tarifaPct':0.04,'fonte':'teste'} for m in ms}}))")
espera 200 'dono consolida' "$(req "$cj_dono" POST "/grupos/$GRUPO/consolidacao" "$CAMBIO")"
req "$cj_dono" GET "/grupos/$GRUPO/saldos" >/dev/null
corpo | python3 -c "import json,sys; c=json.load(sys.stdin)['consolidacao']; assert c and c['valida'], c" && ok=$((ok+1)) || { falhou=$((falhou+1)); echo 'FALHOU: consolidação válida'; }
espera 200 'convidado exclui a despesa de teste' "$(req "$cj_conv" PUT "/lancamentos/$ID" "${COM/\"coments\"/\"excluido\":true,\"coments\"}")"
req "$cj_dono" GET "/grupos/$GRUPO/saldos" >/dev/null
corpo | python3 -c "import json,sys; c=json.load(sys.stdin)['consolidacao']; assert c and not c['valida'], c" && ok=$((ok+1)) || { falhou=$((falhou+1)); echo 'FALHOU: consolidação deveria ficar desatualizada'; }
espera 403 'convidado não reabre' "$(req "$cj_conv" DELETE "/grupos/$GRUPO/consolidacao")"
espera 200 'dono reabre' "$(req "$cj_dono" DELETE "/grupos/$GRUPO/consolidacao")"
corpo | python3 -c "import json,sys; g=json.load(sys.stdin); assert 'consolidacao' not in g and g['consolidacoesAnteriores'], g.keys()" && ok=$((ok+1)) || { falhou=$((falhou+1)); echo 'FALHOU: reabrir'; }

PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
espera 201 'envia print' "$(req "$cj_conv" POST /arquivos "{\"tipo\":\"print\",\"grupo\":\"$GRUPO\",\"nome\":\"t.png\",\"mime\":\"image/png\",\"dados\":\"$PNG\"}")"
IMG=$(python3 -c "import json;print(json.load(open('/tmp/resp'))['id'])")
espera 200 'dono lê o print do grupo' "$(req "$cj_dono" GET "/arquivos/$IMG")"
espera 422 'arquivo com tipo falso' "$(req "$cj_conv" POST /arquivos "{\"tipo\":\"print\",\"dados\":\"data:application/pdf;base64,aGVsbG8=\"}")"
espera 204 'sair' "$(req "$cj_conv" POST /auth/sair)"
espera 401 'sessão encerrada' "$(req "$cj_conv" GET /estado)"

echo "$ok OK, $falhou falharam"
[ "$falhou" = 0 ]
