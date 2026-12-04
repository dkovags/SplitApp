#!/bin/bash
# Publica o backend sozinho: rodado pela tarefa das notificações (bin/notificar.php, a cada 10 minutos), busca a branch main no GitHub e,
# se houver versão nova, copia src, bin, public e .htaccess para public_html/api/splitapp.
# config/ (config.php, vapid.json) nunca é tocada. Saída no log indicado na linha do cron.
# Tudo fica dentro de main(): o bash lê o arquivo inteiro antes de rodar, então o git pode trocar este script no meio.
main() {
    export PATH=/usr/local/cpanel/3rdparty/bin:/usr/local/bin:/usr/bin:/bin:$PATH
    local REPO DEST
    REPO=$(cd "$(dirname "$0")/../.." && pwd)
    DEST=/home/kovagsco/public_html/api/splitapp
    cd "$REPO" || return 1
    git fetch -q origin main || { echo "$(date '+%F %T') falha ao buscar no GitHub"; return 1; }
    [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] && return 0
    git reset -q --hard origin/main || return 1
    cp -R backend/src backend/bin backend/public "$DEST"/ && cp backend/.htaccess "$DEST"/ \
        && echo "$(git rev-parse --short HEAD) $(date '+%F %T')" > "$DEST/versao.txt" \
        && echo "$(date '+%F %T') publicado $(git rev-parse --short HEAD): $(git log -1 --format=%s)"
}
main "$@"; exit $?
