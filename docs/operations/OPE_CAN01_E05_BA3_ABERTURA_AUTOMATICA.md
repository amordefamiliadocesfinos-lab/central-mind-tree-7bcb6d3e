# E05 / BA3: abertura automatizada de caixas de biscoito

Decisão do proprietário durante homologação real (23/12/2026, #1788):
automatizar a abertura da caixa de 8 kg pela estimativa de 880 unidades;
a variação da contagem física é pequena (aproximadamente 3% na avaliação
do proprietário, ainda não medida) e não deve exigir nova ação do operador.

- A compra/estoque continua registrando caixas lacradas na variante
  física em cx. A produção consome a variante solta em un, primeiro
  aproveitando o saldo utilizável que o escritor já consulta. Se insuficiente,
  abre somente a quantidade inteira necessária de caixas presentes na Fábrica.
- O fator vem da apresentação ativa aproximada "caixa → un" da variante
  solta (880 no cadastro atual; uma referência operacional, não prova de custo
  unitário de aquisição). Ausência/ambiguidade de fator não impede a fabricação:
  deixa o consumo pendente. A variante lacrada é identificada pelo vínculo
  físico do próprio cadastro. Nenhuma caixa é criada ou recebida artificialmente.
- Reusar o mesmo bloqueio da conversão manual e os movimentos canônicos de
  estoque, com saída de caixas, entrada de unidades estimadas e referência
  ao fato. O escritor existente faz a baixa física e conserva sobras.
  Repetições idempotentes e regularizações só abrem por insuficiência atual;
  se faltar caixa, consumo parcial/pendente sem gerar estoque negativo.
- Aplicação nos três escritores existentes (fato padrão, flexível ou
  regularização), sem reconstruí-los e sem abertura na migration. Rótulo
  explicativo na tela de caixas, sem novos campos no operador. O processo
  manual com contagem continua disponível para caixas ainda não convertidas.
  Diferença física posterior é aferida pela conferência de estoque, não por
  repetir a abertura.
- Prova descartável executa os escritores canônicos extraídos das migrations
  de origem; 621 unidades acabadas × 2 biscoitos = 1.242 requeridos.
  Com 20 caixas e saldo solto zero, abre 2, gera 1.760, consome 1.242 e
  deixa 518 estimados e 18 caixas. Testa retry, composição flexível, insuficiência,
  regularização parcial e mudança/conflito do fator. Não altera preço, aquisição,
  receita, produção histórica ou saldo real durante a implantação.
- Lote real dos 621 alfajores: após implantação autorizada, confirmar saldo
  e acionar exclusivamente a regularização existente da ocorrência deste
  lote. O Áurea e as demais baixas já aplicadas não podem ser repetidos.
  Auditoria física permanece separada; não alegar 880 medidos.
