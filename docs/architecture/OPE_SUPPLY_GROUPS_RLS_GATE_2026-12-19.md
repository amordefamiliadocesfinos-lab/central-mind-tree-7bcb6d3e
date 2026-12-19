# Gate de segurança — administração de grupos canônicos

**Consulta no banco oficial em 19/12/2026 (somente leitura):**
- `supply_groups`: policy `Authenticated users manage supply groups`, comando `ALL`, `USING true`, `WITH CHECK true`, role `authenticated`.
- `supply_group_product_links`: policy `Authenticated users manage supply group product links`, comando `ALL`, `USING true`, `WITH CHECK true`, role `authenticated`.

**Consequência:** qualquer sessão autenticada que alcance a API pode inserir, editar ou desativar grupos e vínculos, independentemente da interface. Ocultar botão no frontend NÃO corrige essa autorização.

**Gate antes de ativar UI:**
1. Identificar e reutilizar o mecanismo canônico de autorização de gestor/operador existente no projeto.
2. Revisar políticas RLS em migration aditiva e reversível para restringir mutações conforme papéis permitidos, mantendo leitura apropriada.
3. Confirmar validações no servidor/banco: unidade do produto/variante versus unidade do grupo, unicidade lógica de vínculo, integridade e comportamento de desativação; UI não substitui validação de banco.
4. Homologar autenticação, permissões, CRUD e reversões em ambiente controlado.
5. Somente depois expor `SupplyGroupsManager` na navegação existente. O componente está criado mas deliberadamente **não conectado** à UI produtiva.

**Limite desta PR:** prepara formulário de grupos e vínculos de produtos simples; suporte a variantes e editor de BOM são gates posteriores. Nenhuma tabela, política, dado produtivo, BOM, estoque ou deploy alterado.
