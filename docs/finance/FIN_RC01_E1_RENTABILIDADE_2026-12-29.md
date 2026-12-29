# FIN-RC01-E1 — rentabilidade gerencial, primeiro incremento
Escopo consolidado: mapa mestre #1930, checkpoint #8198076587; contrato #1829. Automação de baixas #1940/0130 preservada.

## Entrega
- O quadro existente de decisões de margem passa a consumir referências conhecidas B1–B9; grupos separados "Previsto · escrow" e "Recebido · conciliado". Não se misturam saldos de receitas distintas nem se trata um escrow integral como saldo residual após baixa parcial.
- B4: reaproveita `readDispatchHybrid` e os pools do motor 30/70 do mês econômico, com universo completo por canal e identidade exata do pedido. Despesa diretamente vinculada/FIN-F17 é consultada separadamente, apenas se ativa, não vinculada a outros fluxos e sem duplicar fonte. O rateio compartilhado não é recalculado sobre pedidos Shopee selecionados. Cubagem/competência pendentes não são estimadas como zero.
- B5: líquido oficial observado ou recebido já carrega descontos e taxas; nenhuma dedução repetida. B6/B7: reutiliza revisão de atribuições financeiras e todas as irmãs da mesma origem; só inclui obrigação de despesa externa independente e elegível. Recuperação, tributo, origem associada ao marketplace ou conflito ficam a revisar. Perda comercial cancelada não vira custo pelo valor de venda.
- B8: usa `readStructuralMonthly` com a mesma base de receita e política B8 vigentes. Saldo de estrutura atribuído é referência, não pagamento nem custo realizado integral.
- B9: usa o mesmo `readCapitalMonthly` e `allocateCapital` unicamente para competência encerrada e custo/base comprovados. Não invoca leitor de competência corrente (ele pode capturar posição do dia). Capital de oportunidade mostrado separadamente do saldo B1–B8, para não somar a mesma natureza ao B6.
- Ranking por loja, apresentação e produto canônico somente para oferta única com identidade comprovada. Pedidos multi-oferta permanecem por pedido, sem fracionar receita de kit. Cobertura quantitativa e monetária por bloco, composição detalhada, distância da meta de 30%; atualiza referências no recorte. Até quatro competências recentes, faltas explícitas. Não recomenda reajuste automático.
- Considera somente base B1–B3 conhecida para calcular saldo; resultado continua parcial mesmo na coorte recebida. A receita recebida está evidenciada, custo de referência não equivale a custo de lote ou lucro realizado. Nenhuma alteração em preço, estoque, histórico, financeiro, Hub, Edge, Gateway, D11, migrations ou snapshots.

## Base real prévia (somente leitura, 29/12 17h BRT)
82 recebíveis ativos do escritor novo, incluindo 2 pedidos operacionalmente finalizados e 80 em preparação. Nenhum FIN-F17 ou deslocamento direto vinculado nos 82 pedidos; 0 atribuições econômicas financeiras, 0 snapshots de previsão congelada e 0 reconciliações econômicas. Política de deslocamento e estrutural ativas; taxa/reserva do B9 ainda nulas. O quadro mostra lacunas reais sem inventar valor. A apuração exata de lucro realizado por pedido requer fatos econômicos naturais do Motor, não retroalimentação artificial.

## Correção necessária do leitor financeiro
O PED-00682 registra `15.6100000000000000` em `value::text/value_paid::text`; o leitor anterior descartava centavos exatos por escala PostgreSQL. Os leitores Shopee passam a aceitar exclusivamente zeros decimais insignificantes. Frações reais de centavo continuam rejeitadas e o validador de entrada manual continua inalterado. Não alterar o valor, a baixa ou a escrituração no banco.

## Verificação direcionada
Teste do resolvedor em memória: composição distinta de escrow e crédito comprovado, valores em centavos, ausência de B1–B3 não gera subtotal, B4 apenas por pedido e fontes disjuntas, B5 não repetido, B9 separado, ganho de receita sem afirmar custo realizado, proteção de duplicidade. Teste existente B1–B3 mantém paridade. Nenhum lançamento de prova em produção.
