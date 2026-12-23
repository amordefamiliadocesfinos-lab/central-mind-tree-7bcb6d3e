# OPE-CAN01 — B3: insumos consumidos diretamente na expedição

Achado da homologação real (#1788): o proprietário utiliza duas folhas A4 e
tinta para a impressão de etiqueta. O papel (Folha de Ofício A4) e a tinta
(Tinta para Impressora Epson, variantes) já existem em Insumos. A consulta da
tela e o RPC restringiam todos os materiais a Embalagens.

- B2 (apresentação comercial) conserva Embalagens. B3 admite Embalagens e
  Insumos existentes/ativos, com a mesma identidade e unidade cadastral.
  A decisão é contextual: por exemplo, a cartela de ovos usada apenas como
  proteção no transporte é B3; não presumir incidência quando há retirada.
- A escolha de insumos é explícita; não é uma apropriação automática de
  limpeza, estrutura ou outros custos gerais. Não alterar categorias,
  registros de produtos, saldos, compras ou lançamentos.
- Não estimar a quantidade de tinta sem medição. A aquisição PC-00046,
  recebida/faturada (R$29,99/500 folhas, fator exato), oferece referência de
  aquisição por folha, não custo apropriado de lote. A tinta não tinha
  compra vinculada à identidade atual no levantamento. Sem quantidade real
  ou custo de aquisição válido, permanece pendente.
- Gravação mantém revisão, chave idempotente, identidade/variante, unidade,
  verificação de insumo já computado em produto/venda e duplicidade. Nenhuma
  movimentação de estoque. Não preencher retroativamente.
- Implantar a migration 0108 pelo método oficial do Núcleo antes da
  publicação da nova interface; a versão antiga continua compatível com
  o RPC ampliado. Validar o contrato e fazer a prova real por uma nova
  revisão de preparação, sem inventar registros de teste em produção.

Teste SQL descartável: duas folhas em B3 e tinta de variante com quantidade
fracionária; B2 rejeita Insumos, unidades incompatíveis e duplicados são
rejeitados, produto acabado não entra; novas revisões preservam anteriores.
