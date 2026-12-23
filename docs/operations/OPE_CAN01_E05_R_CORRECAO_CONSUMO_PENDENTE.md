# E05-R — correção de consumo de fabricação ainda pendente

Homologação 23/12/2026 (#1788). Em uma produção confirmada de 621
alfajores Meio Amargo, o proprietário confirmou uso de Áurea quando o
snapshot apontava Ivoti. O produto acabado e duas baixas foram lançados
corretamente; o doce de leite e os biscoitos estavam pendentes. O botão
"Tentar regularizar" repete a identidade declarada; a correção geral de
fabricação reverte/registra de novo, inadequada para essa situação.

- Em Operações > Fabricação > Ajustes (Central de Intercorrências), o gestor
  pode usar "Corrigir material pendente" quando a linha está inteiramente
  sem baixa. Seleciona o material ativo de categoria e unidade física
  compatíveis, confirma quantidade efetiva e escreve o motivo/evidência.
- A RPC trava e confere ocorrência, fato confirmado e consumo ainda
  pendente, identidade, versão esperada e ausência de outra linha com a
  mesma identidade, sem alterar BOM, produto acabado, outras linhas,
  saldos, processos ou movimentos. Não converte unidades nem aceita
  substituição de linha parcialmente baixada. Registra antes/depois,
  autor e motivo na trilha própria, sem criar outra incidência financeira.
  Mantém a mesma ocorrência e sincroniza sua identidade com o material.
  Repetir a mesma requisição não duplica o histórico.
- Depois de confirmar estoque e origem, o gestor usa a regularização
  existente para aplicar o consumo. Não lançar nova fabricação nem
  compensar com entrada fictícia. A abertura de caixas já possui
  procedimento em Estoque (caixas e pacotes contados; 22 por pacote).
  Não presumir 880 por caixa aberta sem contagem.
- Cadastro canônico de grupo Doce de Leite (Áurea/Ivoti), para futuras
  sugestões e divisão de marca, continua em Produtos. Nenhuma criação
  ou alteração de grupo/produto por código desta migration. A receita
  padrão permanece intacta. Medir ou confirmar 22g/un no lote real antes
  de regularizar 13,662 kg. Registrar somente a contagem de pacotes
  efectivamente confirmada.
- O SQL descartável usa o trigger original de ocorrências; prova
  correção da identidade, atualização do marcador e histórico único,
  rejeição de incorreção de unidade, duplicidade, versão obsoleta,
  linha aplicada ou autorização inadequada e ausência de novos
  movimentos. CI nativo e build exigidos. Aplicação oficial Drizzle
  precede publicação. Nenhum dado real de estoque alterado no PR.
