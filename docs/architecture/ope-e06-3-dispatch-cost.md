# E06.3 — Deslocamento para expedição (B4.6)

A despesa é registrada uma vez no catálogo vigente do Financeiro empresarial,
na categoria de saída **Deslocamento para expedição**. Não reclassificar por
descrição, proximidade de datas ou categoria genérica Transporte. Compras e seu
frete ficam fora desse recorte; FIN-F17 fora da categoria continua como
evidência logística separada. Não há mudança na entrada do pedido pelo CRM ou
Operações, na separação física, no envio ou na geração de lançamentos.

- O destino atual do pedido sinaliza aplicabilidade: retirada não presume
  custo zero; ponto ou entrega própria são candidatos; Correios, transportadora,
  Uber e marketplace exigem evidência de quem levou. Destinos novos ou ausentes
  continuam operáveis. Editar o destino usa a tela já existente.
- O total pago do mês é referência da categoria e usa **data do movimento de
  caixa**. O mês exibido acompanha a data de entrega prevista (ou prazo/data do
  pedido quando ausente); não prova a data de viagem nem cria vínculo financeiro.
- Só há custo pago por pedido quando o movimento fecha com a baixa integral da
  obrigação e existe vínculo exclusivo ou rateio financeiro explícito. O sistema consome automaticamente esses vínculos;
  não inventa divisão por data, não cria vínculos no lugar do Financeiro e não
  repete a mesma origem pelo FIN-F17/B5. Sem evidência, não apurado.
- O bloco B4 continua parcial: o custo de deslocamento pago não comprova frete,
  recuperação do cliente, subsídio nem cobertura integral. O total mensal não
  é somado aos pedidos. Nenhuma alteração de permissão ou de histórico.
- A categoria é um cadastro normal de despesas empresariais; se ainda não
  existir, o sistema funciona sem valor. A visualização gerencial completa
  continua para depois do fechamento dos blocos, não pertence a esta entrega.

## Homologação do gatilho por conta — 28/12/2026
O proprietário confirmou que Viviane e Priscila levam os pedidos ao ponto de coleta.
O padrão editável em Contas/Lojas (`channel_accounts.dispatch_default_mode`) é consultado
somente para pedidos abertos sem destino específico. Nenhum importador, rota de envio,
pedido histórico ou movimentação financeira é regravado. Um pedido pode informar
uma exceção própria em Destino operacional (`operational_destination_details.dispatch_mode`).
Retirada na fábrica tem precedência; demais destinos explícitos mantêm a regra
de aplicabilidade anterior, a menos que a modalidade específica seja informada.
Coleta pela transportadora na fábrica sinaliza ausência de deslocamento próprio
previsto, não retirada pelo cliente, nem custo zero confirmado. Conta inativa,
ausente ou sem padrão e pedidos históricos permanecem sem inferência.
O gatilho é apenas aplicabilidade prevista: o gasto real continua vindo da
categoria financeira, e seu rateio por pedido requer vínculo comprovado.

## B4.6-R — rateio gerencial híbrido aprovado (28/12/2026)
- Todas as contas Shopee e Mercado Livre herdam o padrão da plataforma. O padrão
  da conta é uma exceção; modalidade específica do pedido e retirada prevalecem.
  Transportadora: empresa leva ao ponto, conforme confirmação do proprietário.
  Uber solicitado pelo cliente: não sinaliza viagem própria; exceção ajustável.
  O sandbox inativo não herda previsão para pedidos em aberto.
- A política canônica é versionada em economic_rule_versions, engine
  ope-dispatch-allocation, regra hybrid, vigente a partir do mês da implantação.
  30% por pedido elegível e 70% por litros de cubagem externa, ajustável pelo
  gestor, sem alterar o cálculo de preços, fatos financeiros ou estoque.
  Valores históricos de políticas anteriores continuam preservados; a consulta
  mensal é recalculável, não fechamento histórico congelado.
- Base: movimentos pagos da categoria empresarial, pela data civil de caixa
  (America/Sao_Paulo). Excluir compras e fretes de compras. Despesas com ordem,
  financial_order_links ou economic_financial_attributions nunca entram no novo
  rateio, mesmo quando um vínculo está incompleto; exibir total já associado.
  Viagem optativa usa economic_dispatch_route_sources (apenas vínculo econômico
  da obrigação existente), rota concluída e cada parada com pedido e data real.
  Uma despesa tem no máximo uma viagem, sem duplicidade com mês ou atribuição.
  Despesas comuns sem vínculo dividem-se mensalmente entre pedidos elegíveis
  com separação finalizada no período (proxy operacional, não entrega provada).
  Um pedido pode participar de despesa própria de viagem e despesa comum mensal
  distintas; fontes de despesa não se repetem. Valores são referências gerenciais,
  não margem real nem baixa. Sem movimento, resultado não apurado.
- Cubagem: última observação B3, identities externas das configurações canônicas,
  dimensões estruturadas da variante/embalagem e volume conferido; se incompleta,
  apenas perfil B3 compatível com oferta única comprovada (não multiplicar
  B3 por unidades vendidas). Caixa com dimensões = comprimento × largura × altura.
  Envelope 20×30: espessura inicial gerencial estimada 5 cm, editável ou removível;
  jamais tratar como medida. Sem cubagem, o gestor pode configurar referência
  provisória em litros/pedido; padrão inicial ausente. Antes do fallback geral,
  uma estimativa de cubagem proporcional da mesma família física (Alfajor, Trufas,
  Du Porto) utiliza o perfil de expedição comprovado mais próximo, sem converter
  ingredientes ou apresentações de produtos distintos e sem escrever materiais B3. Parte fixa é referência
  provisória entre elegíveis conhecidos; se modalidade ou cubagem incompleta,
  a parte variável fica pendente, em vez de distribuir desproporcionalmente.
  Centavos distribuídos por maiores restos, totais conservados. Não somar
  esse cálculo a atribuições documentais da mesma origem.
- Painel Gestão de Custos > Comercial: consulta, política, despesa/viagem
  opcional e desdobramento por conta, canal e pedido. Separação mostra referência
  mensal para pedido finalizado, sem registro de despesa ou novo trabalho
  operacional. Homologação financeira aguarda primeiro gasto real.
