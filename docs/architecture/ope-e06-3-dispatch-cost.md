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
