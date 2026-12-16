# FIN-UX09 — Fechamento do mapa de frente e execução desktop
**Data de referência:** 15/12/2026
**Autoridade:** Proprietário — Painel Central / Amor de Família
**Estado:** Frente de planejamento encerrada. Implementação em PR própria; eficácia em produção depende de CI, merge, publicação e contraprova visual/funcional.

## Baseline preservada
- FIN-UX05.3: identidade visual desktop congelada (PR #1736), gráficos e indicadores sem dados sintéticos, mobile adiado.
- Nenhuma mudança em SQL, migrations, escrituração, pagamentos, recebimentos, conciliações, lançamentos, saldos ou permissões.

## Execução priorizada
| Gate | Resultado no código | Limite/contraprova |
| --- | --- | --- |
| FIN-UX09.1 — Agenda | Fila de até seis obrigações com principal restante, agrupada por vencidos, hoje e próximos sete dias, com outros vencimentos exibidos ao final. Abrir registro exato na janela já existente de visualização somente leitura. | Usa somente registros carregados pelo filtro e base temporal; não cobre obrigações fora do período. Não executa baixa. |
| FIN-UX09.2 — Redundâncias | Elimina atalhos repetidos de receber/pagar/transferência nas ferramentas tradicionais; mantém operações rápidas, navegação lateral e marketplace; ferramentas de revisão permanecem acessíveis por caminhos prioritários. | Navegação e criação continuam usando os fluxos originais. |
| FIN-UX09.3 — Bancos/cartões | Acessos diretos, no painel de gestão, para os diálogos já existentes de contas bancárias e cartões, que consultam suas RPCs no momento da abertura. | Não há indicadores de divergência/fatura presumidos antes da leitura específica da ferramenta. |
| FIN-UX09.4 — Pendências | Acesso direto a revisão sem categoria e diálogo de integridade já existentes. | Contagens de pendências não inferidas nem publicadas sem consulta. |
| FIN-UX09.5 — Análises | Gráfico de vencimentos e composição nominal em seção expansível, mantendo fontes, significado, séries e demais análises anteriores. | Gráficos não representam lucro, disponibilidade conciliada ou saldo histórico bancário. |

## Frequência de uso observada versus presumida
- Lovable Analytics (15/11 a 15/12/2026) indicou 163 visualizações da rota `/financeiro`; isso **não** confirma cliques em botões individuais.
- Priorização de funções é decisão operacional do proprietário e análise de jornadas, não medição de frequência interna.
- Instrumentação analítica de cliques não foi implantada nesta PR: requer decisão específica sobre privacidade, amostragem e retenção, evitando identificadores de documentos, contas, contatos e valores.

## Regras da fila de trabalho
1. Interpretação de vencimento pela data local; separar atrasados, hoje, próximos 7 dias e demais.
2. Saldo principal restante calculado pela biblioteca financeira existente; entradas quitadas não entram.
3. Se data inválida ou inconsistência monetária, apontar contagem não classificada; nunca exibir valor como zero ou confirmar baixa.
4. Ações da fila levam à visualização somente leitura do registro por ID exato, não a um pagamento.
5. Escopo apenas dos lançamentos devolvidos pelo hook, respeitando filtros. Rotular recorte e base; não alegar varredura global.

## Gates antes de declarar conclusão operacional
- CI: Financeiro E1 e FIN-MC E01 (e demais acionadas).
- Homologação desktop: primeira dobra, sem distorção da marca FIN-UX05.3; abrir vencido, hoje, próximo e conferir consulta exata; abrir bancos/cartões e voltar; revisão de integridade; operação de marketplace ainda acessível; gráficos expansíveis; nenhum write.
- Publicação: verificar o commit implantado e declarar separadamente status `pending` vs entregue.
- Mobile: mantido fora da implantação.

## Frentes não autorizadas automaticamente
- Telemetria detalhada de uso individual.
- Indicadores bancários de divergência sem consulta à RPC, cálculo de disponibilidade ou conciliação automática.
- Ajustes monetários, financeiros e tributários.
- Reformulação do visual aprovado.
