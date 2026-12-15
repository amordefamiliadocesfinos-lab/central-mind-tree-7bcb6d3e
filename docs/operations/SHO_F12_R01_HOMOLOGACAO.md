# SHO-F12 R01 — homologação de 15/12/2026

Base 14f2e701b66eed930d7a66c3442376a841753fab. Contrato do PR #1738 em f786055c5d0a93e818b1e1c7dc10656d94e37b1f. Histórico em #1694, comentário 7751431655. A migration 0080 deve preceder o leitor na homologação. Falhas da RPC encerram a leitura sem fallback. A validação é otimista e não autoriza efeitos. Claims e chaves de idempotência permanecem inalterados.

Cada leitura consulta a RPC na entrada, após o catálogo e antes do lote. A verificação independente consulta na entrada, antes e depois da prova canônica. O leitor revalida a política recebida com o mesmo resolvedor. A ponte mantém a admissão externa.

## Evidências locais

27 testes JS passaram (protected-bridge, protected-reconciliation-reader e policy-reader). A prova U03 incluiu a migration real em transação descartável. Passaram paridade, ACL, identidade, frescor e as regressões de sessões independentes, inclusive alterações de fila e recibo durante a chamada. PostgreSQL 16.16 em loopback, fixture P4 com papéis do CI, SQL em LF e UTF-8.

Em 15/12 às 19h16 BRT, um cliente Node pg com conexão persistente e papel service_role alternou a ordem dos dois caminhos a cada par. Mesmo pedido sintético R1133SHIP01, lease e recibo. Paridade conferida antes da série. Três pares de aquecimento e 20 medidos. Cada amostra executou seis inspeções sequenciais (leitura e verificação). Antes, por inspeção, política, lease, estado, fila, observação e lease. Depois, uma chamada a read_shopee_cycle_inspection. Medição com performance.now e p95 por posto 19 de 20.

| Caminho | Chamadas por amostra | Mediana ms | Média ms | p95 ms |
|---|---:|---:|---:|---:|
| Anterior | 36 | 64,74 | 73,01 | 102,22 |
| 0080 | 6 | 63,52 | 73,06 | 106,52 |

Houve 83,3% menos viagens ao banco no trecho. Não ficou demonstrada redução de latência ou de custo interno do SQL. A medição exclui HTTP, catálogo, verificação comercial e transporte Shopee. A série histórica HTTP não é comparável diretamente. Permanecem para homologação o tempo ponta a ponta, códigos HTTP, throughput, etiquetas e integridade em ambiente representativo. Sem merge, aplicação produtiva ou deploy.
