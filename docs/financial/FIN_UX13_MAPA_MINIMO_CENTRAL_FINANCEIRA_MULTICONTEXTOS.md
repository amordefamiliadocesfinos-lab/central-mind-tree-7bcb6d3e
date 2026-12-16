# FIN-UX13 — Central Financeira e ambientes dedicados por contexto

**Origem:** Repasse Especialista Financeiro 13 → UX/UI 4, autorizado pelo proprietário.
**Objetivo:** Central de seleção limpa, ambientes específicos visualmente consistentes com Amor de Família, sem copiar hooks ou regras do contexto empresarial.

## MAP1 — Patrimônio recuperado
- `src/pages/FinancialContextCentral.tsx`: antes concentrava cards e ferramentas completas Pessoal, Familiar e Administração em uma mesma tela.
- `src/pages/Financeiro.tsx`: rota empresarial original, interface FIN-UX05.3/FIN-UX12.1. Preservar.
- `PersonalFinancialCard`, `PersonalBankImport`, `PersonalCardImport`, `PersonalTransferReview`, `PersonalCompositeHistory`, `PersonalCatalogForm`: ferramentas pessoais existentes; autorização da leitura e escrituração permanece no FIN-MC.
- `FamilyFinancialCard`, `FinanceAdminCard`: contratos de gestão e compartilhamento existentes. Não criar novas operações.
- `readPersonalContexts` valida catálogo autorizável, `readSelectedContextPosition` verifica contexto selecionado e escopo. Família usa `fin_mc_family_access_v1` existente.
- Normas: MAP1, MET1 GitHub-first e KDG: reutilização, não confundir merge/deploy com aceite, nenhuma mudança backend por uma solicitação de layout.

## MET1 — Implementação mínima
1. Central renderiza apenas Amor de Família + cards dinâmicos de contextos pessoais e familiares **confirmados em consulta autorizada**. Sem cards fictícios nem importadores/formulários na seleção.
2. Pessoal: rota `/financeiro?tipo=personal&contexto=<id>`; layout do Financeiro empresarial por composição visual, com áreas: visão geral, extratos/conciliação, cartões, transferências, histórico/reversões, contas/categorias.
3. Familiar: rota `/financeiro?tipo=family&contexto=<id>`; mostra **somente a posição familiar autorizada** via motor existente, sem simular operações não homologadas para família.
4. Administração e compartilhamentos movidos para `/financeiro?gestao=1`. Nenhum escritor alterado.
5. Rotas de contexto inválido não caem acidentalmente no Financeiro empresarial. Seleção revalidada pelo componente e RPC originais; nome/ID não concedem acesso por si.
6. Central e ambientes oferecem retorno para troca de contexto; o caminho empresarial `/financeiro` e links anteriores permanecem.
7. Interface aproxima azul, cartões, navegação lateral, compactação e fundo do Financeiro empresarial, **sem adicionar novo provedor de dados ou lógica financeira**.

## Preservações e limites
- O dashboard completo empresarial (incluindo marketplaces, cálculo, conciliações empresariais) **não** é montado para contextos pessoais. A semelhança é visual e navegacional, com ferramentas pessoais efetivamente disponíveis.
- Não afirmar que contexto pessoal tem as mesmas funções empresariais: lançamentos manuais, importações e cartões só conforme a implantação FIN-MC, nas ferramentas já existentes.
- Sem migrations, RLS, permissões, escritores, valores, arquivos importados ou tokens alterados.
- Os controles de compartilhamento familiar continuam na área de gestão, protegidos pelas mesmas RPCs e autorizações.

## Gates de homologação
- CI Financeiro E1 e FIN-MC E01: TypeScript/build/testes.
- Produção autenticada: central apenas cards; lista somente contextos autorizados; clicar no pessoal abre ambiente separado, importar e ferramentas disponíveis; trocar operação retorna; mudar login invalida catálogos; rota adulterada não revela dados.
- Verificar administração e visão familiar; ausência de cards fictícios; preservação da rota empresarial e funcionalidades anteriores.
- Homologação funcional e UI real separadas de merge, sincronização e publicação.
