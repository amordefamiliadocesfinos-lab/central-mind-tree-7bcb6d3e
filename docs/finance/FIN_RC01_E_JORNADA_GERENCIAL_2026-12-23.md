# FIN-RC01-E — Jornada Gerencial de Recebíveis e Rentabilidade
Decisão do proprietário em 23/12: priorizar visualização útil da jornada de valores e rentabilidade, mantendo a efetivação automática do recebimento como frente paralela. O gestor deve decidir onde ajustar preço, oferta, custo e operação, sem exigir conferência bancária precedente para planejar.

## Frentes
1. **E1 Panorama e calendário** — vencidos, próximas datas, saldo por loja/canal, total e pedido individual. Exibir valores nominais como previsão, não líquido ou lucro. Já entregue em #1883.
2. **E2 Jornada visual por pedido** — previsão, renda observada na carteira, repasse vinculado no Core, crédito documental direto no recebível, ações e escrow sob demanda. Leitura oficial em janela de 15 dias, no máximo uma consulta por loja ativa da amostra, acesso limitado pelo Hub. Diferenciar indisponível, não observado na janela, divergência e fato documentado. Preservar piloto/D11 e sem escrituração.
3. **E3 Rentabilidade prevista operacional** — conectar pedido e composição comercial à previsão normalizada B1–B9; usar preço efetivo, quantidade e versão de custo, sem escalar snapshot de unidade/kit para pedido incorreto. Exibir contribuição prevista, referência/meta do canal (Shopee 30% sobre repasse) e ajustes prioritários. Não calcular margem se custos ou líquido essenciais indisponíveis. Produtos de kits sem base comercial não recebem rateio arbitrário da receita.
4. **E4 Realizado e melhoria contínua** — ligar valores oficiais do escrow, tarifas/ajustes de renda, repasse e banco aos custos observados, preservar previsão histórica, explicar diferença por bloco, separar contribuição e resultado estrutural. Gestão por produto, loja, canal e período, apenas agregando grãos comparáveis.
5. **D (paralelo)** — conclusão da alocação de crédito existente e conciliação automática com revisão de exceções; não interromper E1–E4. Não duplicar saldo, eliminar recebíveis históricos, criar taxa artificial ou usar soma de valores como vínculo.

## Critérios gerenciais
- Uma única visão de gestão no Financeiro, com filtros, valores legíveis, etapas e prioridade por pedido; abrir pedidos e motor econômico sem reconstruir os motores.
- Data de previsão, liberação e crédito distintas. Ausência de fonte não equivale a zero nem atraso comprovado.
- Visualizar valores por etapa sem somar estágios sobrepostos. Diferenciar caixa, receita, margem de contribuição e resultado estrutural. B8/B9 permanecem sujeitos à metodologia validada.
- Levantamento atual: 50/50 pedidos novos com produtos identificados, 97 linhas, sem previsão econômica vinculada; foco na formação da previsão por pedido antes de prometer ranking de rentabilidade por SKU.
