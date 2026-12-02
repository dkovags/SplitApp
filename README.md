# SplitApp

Divisão de despesas no estilo do Splitwise, publicada em `splitapp.kovags.com` (GitHub Pages) direto deste repositório.

- **Funções:** grupos e pessoas; despesas com um ou vários pagadores; divisão igual, por valores, percentual, por cotas
  ou igual com ajustes; acertos (pagamentos); saldos por pessoa e por grupo, com opção de simplificar dívidas;
  várias moedas; despesas recorrentes; comentários; exclusão com restauração; histórico; busca; resumo por categoria;
  exportação em CSV.
- **Converter na hora do lançamento:** na despesa em moeda diferente da do grupo, a caixa "Converter para … (moeda do grupo)"
  busca o câmbio do Wise naquele momento (ExchangeRate-API se o Wise não responder) e soma a tarifa e os impostos do Wise
  da moeda. A despesa passa a contar na moeda do grupo e guarda o valor original, a taxa, a origem e a hora da cotação;
  ao editar, a cotação do lançamento é mantida.
- **Ler comprovante:** na despesa, envie a foto ou o PDF do recibo, da nota ou da reserva. O app lê o texto
  (Tesseract.js para fotos e PDFs escaneados; pdf.js para PDFs com texto) e preenche descrição, valor, moeda, data e
  categoria, indicando o que não encontrou. O arquivo é gravado na tabela `splitapp.imagens` antes de a despesa ser
  salva (fotos comprimidas em JPEG; PDFs de até ~1,1 MB como PDF, os maiores como imagem da 1ª página) e fica
  disponível em "Ver comprovante".
- **Importar do Splitwise:** lê os prints da tela Saldos de um grupo (pode ser print com rolagem; imagens altas são
  lidas em fatias com sobreposição), junta as dívidas repetidas entre os prints de cada participante, corrige ruídos
  de leitura nos nomes, pede para você indicar quem é você e ligar os nomes às pessoas, e lança tudo como saldos
  iniciais (tipo `saldo`), agrupados por importação e com opção de excluir ou restaurar a importação inteira.
- **Moedas:** todas as moedas ISO 4217 (lista do navegador, com nome em português), com as já usadas e as mais
  comuns no topo. Moedas sem centavos no padrão (HUF, JPY…) mostram os centavos quando o valor os tem.
- **Cotação do Wise em tempo real:** câmbio comercial do Wise mais as tarifas e impostos dos prints, usado no relatório
  e na consolidação. Despesas e acertos não têm mais conversão: cada um fica na moeda em que foi pago. A cotação pública do Wise cobra tarifa padrão, maior que a da conta do
  dono; por isso a tarifa vem dos prints. As cotações vêm de `https://kovags.com/api/cambio/wise.php` (repositório portal-kovags), que
  consulta a cotação pública do Wise, porque o Wise não aceita chamadas diretas do navegador.
- **Relatório:** individual ou de todos, de um grupo ou de todos, com o nome de quem emite, em três partes:
  (1) câmbio de conversão de cada moeda = câmbio comercial do Wise em tempo real (ExchangeRate-API se o Wise não tiver a
  moeda) acrescido das tarifas e impostos do Wise na compra com Pix, tirados dos prints do app do Wise (USD 4,004%,
  EUR 3,974%, HUF 4,162%, GEL 4,934%; demais moedas: a média), editáveis no formulário e guardados nas preferências;
  (2) a receber e a pagar de cada pessoa, na moeda e convertido, com resumo; (3) na última página impressa, proposta
  de pagamento com o menor número de transferências, agrupada por devedor, com o Pix de quem recebe. Moedas marcadas
  como "acertar na própria moeda" são liquidadas nelas mesmas; só as demais são convertidas e acertadas por Pix.
  Imprimir/PDF, CSV e relatórios guardados. O botão "Cotação Wise agora" da conversão usa a mesma regra.
- **Consolidar lançamentos:** botão no grupo, só para quem o criou e para o dono. Obtém o câmbio de cada moeda (mesma
  regra do relatório) e o congela no grupo (`consolidacao`: data e hora, quem, moeda, câmbio e uma assinatura dos
  lançamentos). Relatórios de grupos consolidados usam esse câmbio e saem como CÁLCULO DEFINITIVO; sem consolidação, ou
  se houver lançamento, alteração ou exclusão depois dela (a assinatura muda), saem como CÁLCULO PROVISÓRIO, com aviso.
  Relatório provisório sempre usa o câmbio corrente em tudo, inclusive nos grupos consolidados do recorte; relatório
  provisório guardado é recalculado com o câmbio corrente ao ser aberto. Só o definitivo mantém o câmbio congelado.
  Depois de consolidado, só o dono (administrador) mexe: "Reabrir saldo calculado" desfaz a consolidação (a anterior fica
  em `consolidacoesAnteriores` e no histórico); quem criou o grupo volta a poder consolidar quando o grupo está aberto
  ou com a consolidação desatualizada.
- **Converter saldos:** removido da tela (a consolidação e o relatório cobrem o uso); conversões antigas (`tipo: conv`)
  continuam valendo nos cálculos.
- **Visual:** inspirado em cédulas e câmbio. O saldo (Início e topo de cada grupo) aparece numa "cédula" verde-petróleo
  com guilhoché ao fundo; cada moeda tem uma cor própria (etiqueta). Fontes: Bricolage Grotesque (títulos e valores) e
  Instrument Sans (texto), pelo Google Fonts. Modo claro e escuro.
- **Prints guardados:** prints da importação do Splitwise e da conversão ficam na tabela `splitapp.imagens` (JPEG de até
  1080 px) e abrem na importação ou na despesa; dá para anexar prints a uma importação já feita.
- **Vários usuários:** pessoas cadastradas com e-mail Google entram pelo Google e veem só os grupos de que participam
  (e os lançamentos sem grupo em que aparecem): lançam despesas e acertos, criam grupos e geram relatórios; configuram só
  os grupos que criaram. Na Atividade, o dono vê o histórico completo; convidados veem o dos grupos de que participam. Cada pessoa tem Pix, mostrado no acerto.
- **Busca na descrição:** a aba Lançamentos de cada grupo e a lista de lançamentos de cada pessoa têm um campo que
  filtra pela descrição enquanto se digita, sem diferenciar maiúsculas nem acentos (várias palavras: todas precisam
  aparecer; "pagamento" acha os acertos). A busca da Atividade continua procurando também por pessoa e valor.
- **Relatório de pagamentos:** aba Detalhamento do grupo, com o que foi pago (despesas, pela parte de quem pagou, e
  acertos), de todo o grupo ou de uma pessoa, totais por moeda e por pessoa, marcação de possíveis duplicidades (mesma
  regra do aviso), filtro "só os suspeitos", PDF com o conteúdo filtrado e planilha CSV.
- **Notificações no celular:** quem ativar (convite no Início ou quadro na Atividade) recebe, a cada 10 minutos, um resumo
  por grupo do que as outras pessoas incluíram, alteraram ou excluíram. Android pelo app ou Chrome; iPhone com o app na
  tela de início. Tocar no aviso abre o grupo.
- **Aviso de duplicidade:** ao incluir uma despesa ou um pagamento parecido com um que já existe (mesmo valor e mesmo
  pagador, descrição parecida, ou o mesmo gasto em outra moeda), o formulário mostra o lançamento anterior e só grava no
  segundo toque ("Adicionar mesmo assim"); a Atividade registra que o aviso foi ignorado.
- **Arquitetura em camadas:** interface no GitHub Pages (`index.html` + `assets/`: apresentação, domínio e sessão), API
  em PHP no `kovags.com/api/splitapp` (controllers → serviços → domínio → repositórios) e banco no Neon (schema
  `splitapp`, normalizado). As regras (permissões, validação dos lançamentos, saldos, consolidação) ficam na API.
  Detalhes em [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md); publicação e virada em [`backend/README.md`](backend/README.md).
- **Login:** pelo Google, feito pela API (OAuth com PKCE); a sessão fica num *cookie* `HttpOnly` do `kovags.com`.
  Entram o dono (kovags@gmail.com) e quem estiver cadastrado como pessoa com o mesmo e-mail.
- **Dados:** schema `splitapp` no Neon (pessoas, grupos e membros, lançamentos com pagadores e participantes,
  comentários, consolidações, importações, imagens, histórico, preferências, usuários e sessões). As tabelas antigas
  (`public.splitapp_*`, usadas via *Data API* com RLS) ficam intactas até a virada estar confirmada. A gravação continua
  por item: só o que mudou vai para a API.
- **Teste local:** só a interface, sem servidor: `python3 -m http.server` na raiz e abrir `http://localhost:8000/?local=1`
  (dados no navegador; `&email=fulano@gmail.com` entra como convidado). Com a API local: ver `backend/README.md`.
