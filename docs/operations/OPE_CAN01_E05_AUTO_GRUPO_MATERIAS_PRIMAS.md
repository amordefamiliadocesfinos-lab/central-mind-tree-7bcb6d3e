# E05 — consumo automático por grupo canônico

Direção do proprietário 23/12/2026 (#1788): consumo flexível deve ser
automático a partir da disponibilidade da família funcional; preservar
receita padrão, permitir divisão de marcas e composição excepcional.
Constatação: as duas variantes de Alfajor têm 22g de Ivoti como padrão,
Áurea está disponível, mas nenhum grupo/vínculo foi criado. A família
comercial não é autorização de equivalência (Áurea e Ivoti têm cadastros
distintos).

- Grupo funcional existente (supply_groups + links + vínculo na linha BOM),
  ativo, com identidade física e mesma unidade. Nenhuma inferência por
  família comercial, texto ou categoria. Marcas futuras entram por
  cadastro, sem código novo. Padrão disponível primeiro, depois
  alternativa com maior saldo disponível para reduzir trocas; combinar
  múltiplas marcas quando necessário. Não existe lote/validade utilizável
  nesse cadastro agregado: não afirmar FEFO/FIFO até existir evidência.
- Linhas fixas são reservadas no plano antes das flexíveis. Saldo já
  planejado é descontado da disponibilidade virtual, inclusive entre
  grupos. A seleção por grupo é serializada e o escritor canônico ainda
  aplica sob lock de estoque, registra faltante se outro consumo
  interveniente reduzir o saldo; quantidade não atendida fica pendente na
  identidade padrão, sem saldo negativo ou substituição presumida.
- Fato normal e modo flexível sem composição explícita usam o plano
  automaticamente. Composição real explicitada pelo operador tem
  precedência, inclusive quantidade diferente. Produto sem grupo/sem
  vínculo ativo conserva o código anterior. No banco, cada identidade
  mantém a própria linha de consumo e custo, e o fato guarda snapshot
  separado da alocação, não uma medição física. A tela de sucesso mostra
  o material escolhido e eventual falta no plano, sem passo extra.
- A abertura BA3 estimada e outras conversões continuam nos escritores
  originais; a migration usa âncoras exatas e altera somente a declaração
  de consumo por padrão. Repetição do fato devolve o mesmo snapshot, não
  replaneja nem duplica baixa. A regularização histórica permanece no
  fluxo E05-R; autorização de grupo não reprocessa passado.
- Configuração inicial **separada e autorizável**: grupo Recheios de doce
  de leite em g, membros Áurea e Ivoti existentes, vinculado às duas
  linhas de 22g do Alfajor Branco e Meio Amargo. Não mudar a receita
  padrão/estoque/compra/custo. Não gravar em massa grupos por família.
- Prova descartável com os escritores canônicos e 0110: 621 alfajores,
  padrão zero e Áurea disponível → 13.662g registrados de Áurea;
  dois saldos insuficientes → divisão e somente restante pendente;
  unidade não compatível rejeitada, estoque compartilhado não duplicado,
  manual excepcional preservado, grupo inativo volta ao padrão, retry
  não duplica. CI, migration oficial e primeira fabricação natural
  comprovam implantação em etapas separadas, sem fabricar fato de teste.
