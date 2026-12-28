-- OPE-CAN01 | Confirmação do proprietário 28/12/2026: três rótulos específicos,
-- universal para Du Porto e Porto Gel; fita frágil 300 m por rolo.
-- Quatro identidades de rótulos, cinco configurações reutilizáveis B2;
-- 19 perfis B3 com quantidade física em fração de rolo. Sem valores, saldos,
-- lançamentos, reclassificação de históricos ou mudanças em observações.
DO $matrix$
DECLARE
 labels jsonb := $labels$[{"id":"8e74455f-9a11-4b1e-b7c3-3398048c487b","code":"UNIVERSAL","name":"Universal","sku":"ROTULO-PRODUTO-UNIVERSAL"},{"id":"d41a527a-2171-493d-91e2-e63340295743","code":"GLUCOSE","name":"Glucose de Milho","sku":"ROTULO-PRODUTO-GLUCOSE"},{"id":"2bc12f33-3986-4904-9f43-159a3039a362","code":"GLUCODRY","name":"Glucodry","sku":"ROTULO-PRODUTO-GLUCODRY"},{"id":"bbf92d64-8aa9-46c4-9e13-1e66f4c97a1e","code":"BISCOITOS","name":"Biscoitos para Alfajor","sku":"ROTULO-PRODUTO-BISCOITOS"}]$labels$::jsonb;
 groups jsonb := $groups$[{"code":"DUPORTO","product_id":"f56418bc-9e5b-4291-971d-df2d70e1cba9","variant_id":"8e74455f-9a11-4b1e-b7c3-3398048c487b","scope":"P01–P07"},{"code":"PORTOGEL","product_id":"6e757550-a9b6-4644-8164-8c802760e373","variant_id":"8e74455f-9a11-4b1e-b7c3-3398048c487b","scope":"G06–G10"},{"code":"GLUCOSE","product_id":"788f7d5a-276c-49c8-8171-cccf7621e2fe","variant_id":"d41a527a-2171-493d-91e2-e63340295743","scope":"G01–G05"},{"code":"GLUCODRY","product_id":"92088a70-8cc0-40ef-a39d-564603df6866","variant_id":"2bc12f33-3986-4904-9f43-159a3039a362","scope":"G11/G12"},{"code":"BISCOITOS","product_id":"c4580ad6-e53a-4a36-9696-a65f2a95da00","variant_id":"bbf92d64-8aa9-46c4-9e13-1e66f4c97a1e","scope":"B01/B02"}]$groups$::jsonb;
 tape_specs jsonb := $tape$[
 {
  "id": "b3ca0bd0-db19-497a-9e23-17fe9b06cf29",
  "code": "B3-MATRIZ-V11-A01",
  "product_id": "62cf9f63-be04-4261-ad11-569028dd1125",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil em metros sem conversão para rolo; tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12); tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "old_count": 2
 },
 {
  "id": "a146a2f1-1b9d-4a0b-a2b5-972bd541777e",
  "code": "B3-MATRIZ-V11-A02",
  "product_id": "62cf9f63-be04-4261-ad11-569028dd1125",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil em metros sem conversão para rolo; tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12); tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "old_count": 2
 },
 {
  "id": "517b520a-77df-4cd1-a3b3-a40637bb077f",
  "code": "B3-MATRIZ-V11-A03",
  "product_id": "62cf9f63-be04-4261-ad11-569028dd1125",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 A03: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 A03: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "8975c4bc-d1bc-4641-81e0-cec6b05c52b7",
  "code": "B3-MATRIZ-V11-A04",
  "product_id": "62cf9f63-be04-4261-ad11-569028dd1125",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 A04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 A04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "ba4a12b1-a27f-4092-8164-9bed8193ed06",
  "code": "B3-MATRIZ-V11-B01",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 B01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 1.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 B01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "7a1f2465-4d43-41bc-9bbb-48642ae9fe98",
  "code": "B3-MATRIZ-V11-B02",
  "product_id": "c4580ad6-e53a-4a36-9696-a65f2a95da00",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 B02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 B02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "c4813ba8-e146-4b44-a276-dc6fdf0fae37",
  "code": "B3-MATRIZ-V11-G01",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G01 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "115857e3-5a33-4abb-a335-9947745d6451",
  "code": "B3-MATRIZ-V11-G02",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G02 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "719a008a-27ab-4270-bb37-0d775e2bde65",
  "code": "B3-MATRIZ-V11-G03",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G03 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G03 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 1
 },
 {
  "id": "fc830084-0e0b-4e32-9876-fce1f37cd75f",
  "code": "B3-MATRIZ-V11-G04",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G04 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G04 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 1
 },
 {
  "id": "f65b8eaf-0e04-4b84-a526-16283f549068",
  "code": "B3-MATRIZ-V11-G05",
  "product_id": "788f7d5a-276c-49c8-8171-cccf7621e2fe",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G05 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G05 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 1
 },
 {
  "id": "5da19720-81ca-46b2-8234-9bebe7aabb58",
  "code": "B3-MATRIZ-V11-G06",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G06 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G06 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "a1483fa4-b1eb-4f16-be3c-e057f862c643",
  "code": "B3-MATRIZ-V11-G07",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G07 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G07 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "9cd9197d-95dc-4486-9c65-3b8848ff4328",
  "code": "B3-MATRIZ-V11-G08",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G08 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G08 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 1
 },
 {
  "id": "a4209d99-73af-41a3-8d71-2892ed1eeddd",
  "code": "B3-MATRIZ-V11-G09",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 G09 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 G09 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "3872d7d7-b441-47e2-8f2f-4288bab03841",
  "code": "B3-MATRIZ-V11-G10",
  "product_id": "6e757550-a9b6-4644-8164-8c802760e373",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G10 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] [B3-EMBALAGEM-NAO-INFORMADA] Matriz V1.1 G10 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Embalagem externa não informada; papel não comprova a expedição completa. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 1
 },
 {
  "id": "39c2c056-d802-44a1-bc1a-0f9dc6197581",
  "code": "B3-MATRIZ-V11-G11",
  "product_id": "92088a70-8cc0-40ef-a39d-564603df6866",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil em metros sem conversão para rolo; tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12); tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "old_count": 3
 },
 {
  "id": "01330fa9-6493-401c-8055-9ceef07f417d",
  "code": "B3-MATRIZ-V11-G12",
  "product_id": "92088a70-8cc0-40ef-a39d-564603df6866",
  "metres": null,
  "old_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G12 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 não cadastrado nesta frente: identidade específica não comprovada.",
  "new_notes": "[B3-PARCIAL] [B3-FITA-NAO-INFORMADA] Matriz V1.1 G12 confirmada em 23/12/2026; uma oferta por pedido de expedição, ajustar ao uso real. Fita não informada, sem presumir custo zero. Tinta até R$ 0,03 por impressão estimada, não litros. Rótulo B2 cadastrado separadamente por família conforme confirmação de 28/12.",
  "old_count": 2
 },
 {
  "id": "33bb3cde-606e-4c7b-bbee-506f23b27124",
  "code": "B3-MATRIZ-V11-P04",
  "product_id": "f56418bc-9e5b-4291-971d-df2d70e1cba9",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 P04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 P04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "8129644f-3b22-47f0-8b9e-2a65fd82573d",
  "code": "B3-MATRIZ-V11-P05",
  "product_id": "f56418bc-9e5b-4291-971d-df2d70e1cba9",
  "metres": 2.5,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 P05: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 P05: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2.5 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "9ef79646-6690-408f-b728-ad92ad8c123d",
  "code": "B3-MATRIZ-V11-P06",
  "product_id": "f56418bc-9e5b-4291-971d-df2d70e1cba9",
  "metres": 3,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 P06: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 3 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 P06: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 3 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "f9401b48-f48e-4e84-b891-f2eae9d8b6bd",
  "code": "B3-MATRIZ-V11-P07",
  "product_id": "f56418bc-9e5b-4291-971d-df2d70e1cba9",
  "metres": 4,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 P07: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 4 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 P07: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 4 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "35a9673e-581e-46e8-8be2-13c8fab8572d",
  "code": "B3-MATRIZ-V11-T02",
  "product_id": "183c7829-8537-439c-9a90-1a762766c089",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil em metros sem conversão para rolo; tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Perfil de fulfillment do pedido para UMA oferta, sugerido somente após apresentação comercial verificada e modo de expedição aplicável. Materiais físicos: caixas/papel/cartela/PP. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12); tinta preta até R$0,03/impressão é estimativa, não litros. Retirada, múltiplas ofertas e alterações reais dependem do operador.",
  "old_count": 3
 },
 {
  "id": "cc4e5bcd-67b1-4900-88cf-d678fe8c8ecf",
  "code": "B3-MATRIZ-V11-T03",
  "product_id": "183c7829-8537-439c-9a90-1a762766c089",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T03: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T03: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 3
 },
 {
  "id": "9c254d75-8c61-4df8-b547-d4326283ba96",
  "code": "B3-MATRIZ-V11-T04",
  "product_id": "183c7829-8537-439c-9a90-1a762766c089",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T04: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 3
 },
 {
  "id": "f18d9a2d-adaf-41de-8ada-6b432f199e59",
  "code": "B3-MATRIZ-V11-T06",
  "product_id": "141908ce-a550-47c6-b19a-095cd3ee18e7",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T06: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T06: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 2
 },
 {
  "id": "bb3369ed-9fac-4941-b2b1-997223dee606",
  "code": "B3-MATRIZ-V11-T07",
  "product_id": "141908ce-a550-47c6-b19a-095cd3ee18e7",
  "metres": 1.5,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T07: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T07: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 1.5 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 3
 },
 {
  "id": "c208a350-75f6-45ea-8d94-3834b7bbd611",
  "code": "B3-MATRIZ-V11-T08",
  "product_id": "141908ce-a550-47c6-b19a-095cd3ee18e7",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T08: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T08: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 3
 },
 {
  "id": "0a9de60e-94a9-4001-a740-513ba9d6003a",
  "code": "B3-MATRIZ-V11-T09",
  "product_id": "141908ce-a550-47c6-b19a-095cd3ee18e7",
  "metres": 2,
  "old_notes": "[B3-PARCIAL] Matriz V1.1 T09: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m: conversão para rolo pendente. Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "new_notes": "[B3-FITA-CONVERTIDA] [B3-PARCIAL] Matriz V1.1 T09: um pedido de uma oferta comprovada; ajustar ao preparo real e modal. Fita frágil 2 m em rolo de 300 m (confirmado em 28/12). Tinta até R$ 0,03 por impressão é referência estimada, não litros. Não replicar por item, retirada ou múltiplas ofertas.",
  "old_count": 3
 }
]$tape$::jsonb;
 master constant uuid := '274df1bc-de8b-4de7-b89c-61ffc30be7f1';
 tape constant uuid := 'f58c1c71-bcd6-4105-b642-59bd989783e8';
 target record; cfg_id uuid; code_b2 text; cfg_note text; n integer; frac numeric;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at=1798485300000 AND hash='11db41a31e22fdfe69e93bb622242727166ec323cbfb276476bfe83b19a484c0') THEN RAISE EXCEPTION 'OPE 0120: predecessor 0119 não confirmado'; END IF;
 IF jsonb_array_length(labels)<>4 OR jsonb_array_length(groups)<>5 OR (SELECT count(*) FROM jsonb_to_recordset(tape_specs) e(metres numeric) WHERE e.metres IS NOT NULL)<>19 THEN RAISE EXCEPTION 'OPE 0120: matriz incompleta'; END IF;
 -- Novo mestre para rótulos de produtos embalados, não rótulos de bandeja.
 -- Mesmo grupo de cadastro de Embalagens; custo e estoque permanecem desconhecidos.
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id='0e1e0847-27c0-44b7-be72-1b4e031306bf' AND category='Embalagens' AND family_id='8d993be8-1ddf-4914-b440-f827245bd335' AND variation_mode='variacoes_fisicas' AND is_active AND deleted_at IS NULL) THEN RAISE EXCEPTION 'OPE 0120: família de embalagem alterada'; END IF;
 IF EXISTS(SELECT 1 FROM public.products WHERE id<>master AND (lower(sku)='rotulo-produto-mestre' OR lower(name)='rótulo comercial para produto')) THEN RAISE EXCEPTION 'OPE 0120: mestre concorrente; reaproveitar cadastro'; END IF;
 INSERT INTO public.products(id,sku,name,unit,category,family_id,attributes,variation_mode,is_purchased,is_active)
 VALUES(master,'ROTULO-PRODUTO-MESTRE','RÓTULO COMERCIAL PARA PRODUTO','un','Embalagens','8d993be8-1ddf-4914-b440-f827245bd335','{"tipo_produto":"mestre"}','variacoes_fisicas',true,true) ON CONFLICT(id) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=master AND sku='ROTULO-PRODUTO-MESTRE' AND name='RÓTULO COMERCIAL PARA PRODUTO' AND unit='un' AND category='Embalagens' AND family_id='8d993be8-1ddf-4914-b440-f827245bd335' AND variation_mode='variacoes_fisicas' AND is_purchased AND is_active AND deleted_at IS NULL) THEN RAISE EXCEPTION 'OPE 0120: mestre de rótulos divergente'; END IF;
 FOR target IN SELECT * FROM jsonb_to_recordset(labels) x(id uuid,code text,name text,sku text) LOOP
  IF EXISTS(SELECT 1 FROM public.product_variants v JOIN public.products p ON p.id=v.product_id WHERE v.id<>target.id AND (lower(v.sku)=lower(target.sku) OR (v.is_active AND p.is_active AND p.name ~* 'r[oó]tulo' AND lower(v.variant_name)=lower(target.name)))) THEN RAISE EXCEPTION 'OPE 0120: rótulo já existente %',target.name; END IF;
  INSERT INTO public.product_variants(id,product_id,sku,variant_name,attributes,unit,is_active)
  VALUES(target.id,master,target.sku,target.name,jsonb_build_object('aplicacao',target.name),'un',true) ON CONFLICT(id) DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM public.product_variants v WHERE v.id=target.id AND v.product_id=master AND v.sku=target.sku AND v.variant_name=target.name AND v.unit='un' AND v.is_active) THEN RAISE EXCEPTION 'OPE 0120: variante de rótulo divergente'; END IF;
 END LOOP;
 FOR target IN SELECT * FROM jsonb_to_recordset(groups) x(code text,product_id uuid,variant_id uuid,scope text) LOOP
  code_b2:='B2-MATRIZ-V11-ROTULO-'||target.code;
  cfg_note:='Rótulo confirmado pelo proprietário em 28/12/2026, 1 unidade por apresentação comprovada da matriz V1.1 ('||target.scope||'). Padrão editável; não representa consumo realizado. Referência de compra/valor ainda não comprovado.';
  IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=target.product_id AND is_active AND deleted_at IS NULL) OR
   NOT EXISTS(SELECT 1 FROM public.product_variants WHERE id=target.variant_id AND product_id=master AND is_active AND unit='un') OR
   EXISTS(SELECT 1 FROM public.product_components WHERE product_id=target.product_id AND component_id=master AND (variant_id IS NULL OR variant_id=target.variant_id))
   OR EXISTS(SELECT 1 FROM public.economic_cost_configurations c WHERE c.block='B2' AND c.product_id=target.product_id AND c.is_active AND c.code<>code_b2) THEN RAISE EXCEPTION 'OPE 0120: configuração B2 concorrente ou identidade inválida %',target.code; END IF;
  SELECT id INTO cfg_id FROM public.economic_cost_configurations WHERE block='B2' AND product_id=target.product_id AND commercial_presentation_id IS NULL AND variant_id IS NULL AND code=code_b2;
  IF cfg_id IS NULL THEN
   INSERT INTO public.economic_cost_configurations(block,product_id,variant_id,commercial_presentation_id,code,name,is_active,is_zero_confirmed,notes)
   VALUES('B2',target.product_id,NULL,NULL,code_b2,'B2 rótulo por família — '||target.code,true,false,cfg_note) RETURNING id INTO cfg_id;
   INSERT INTO public.economic_cost_configuration_components(configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,notes,sort_order)
   VALUES(cfg_id,master,target.variant_id,1,'I-A','B2.ROTULO','Confirmado pelo proprietário; custo por identidade, sem valor presumido.',1);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.economic_cost_configurations WHERE id=cfg_id AND is_active AND NOT is_zero_confirmed AND notes=cfg_note) OR
   (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=cfg_id)<>1 OR
   NOT EXISTS(SELECT 1 FROM public.economic_cost_configuration_components WHERE configuration_id=cfg_id AND component_product_id=master AND component_variant_id=target.variant_id AND quantity=1 AND incidence='I-A' AND subcategory='B2.ROTULO') THEN RAISE EXCEPTION 'OPE 0120: B2 divergente; preservar %',target.code; END IF;
 END LOOP;
 -- 300 metros confirmados para a identidade existente. Não alterar sua unidade un.
 IF NOT EXISTS(SELECT 1 FROM public.products WHERE id=tape AND sku='FITA-ADESIVA-FRAGIL-45X300' AND unit='un' AND variation_mode='sem_variacao' AND is_active AND deleted_at IS NULL AND category='Embalagens' AND (attributes->'comprimento_rolo_m' IS NULL OR attributes->'comprimento_rolo_m'='300'::jsonb)) THEN RAISE EXCEPTION 'OPE 0120: identidade/metro de fita divergente'; END IF;
 UPDATE public.products SET attributes=jsonb_set(COALESCE(attributes,'{}'::jsonb),'{comprimento_rolo_m}','300'::jsonb,true) WHERE id=tape AND attributes->'comprimento_rolo_m' IS DISTINCT FROM '300'::jsonb;
 FOR target IN SELECT * FROM jsonb_to_recordset(tape_specs) x(id uuid,code text,product_id uuid,metres numeric,old_notes text,new_notes text,old_count integer) LOOP
  IF NOT EXISTS(SELECT 1 FROM public.economic_cost_configurations c WHERE c.id=target.id AND c.block='B3' AND c.code=target.code AND c.product_id=target.product_id AND c.is_active AND c.variant_id IS NULL AND c.commercial_presentation_id IS NULL AND NOT c.is_zero_confirmed AND c.notes IN(target.old_notes,target.new_notes) FOR UPDATE) THEN RAISE EXCEPTION 'OPE 0120: perfil B3 alterado %',target.code; END IF;
  SELECT count(*) INTO n FROM public.economic_cost_configuration_components WHERE configuration_id=target.id AND component_product_id=tape;
  IF target.metres IS NOT NULL THEN
   IF target.metres<=0 OR EXISTS(SELECT 1 FROM public.product_components WHERE product_id=target.product_id AND component_id=tape)
    OR (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=target.id AND component_product_id<>tape)<>target.old_count THEN RAISE EXCEPTION 'OPE 0120: perfil B3 possui composição alterada ou sobreposição B1 %',target.code; END IF;
   frac:=round(target.metres/300,12);
   IF n=0 THEN
    INSERT INTO public.economic_cost_configuration_components(configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,notes,sort_order)
    VALUES(target.id,tape,NULL,frac,'I-P','B3.FITA_FRAGIL','Metros da matriz / 300m por rolo; previsão editável, não consumo real.',target.old_count+1);
   ELSIF n<>1 OR NOT EXISTS(SELECT 1 FROM public.economic_cost_configuration_components WHERE configuration_id=target.id AND component_product_id=tape AND component_variant_id IS NULL AND quantity=frac AND incidence='I-P' AND subcategory='B3.FITA_FRAGIL') THEN RAISE EXCEPTION 'OPE 0120: fita já configurada de modo divergente %',target.code; END IF;
  ELSE
   IF n<>0 OR (SELECT count(*) FROM public.economic_cost_configuration_components WHERE configuration_id=target.id)<>target.old_count THEN RAISE EXCEPTION 'OPE 0120: preparo sem fita informada mudou %',target.code; END IF;
  END IF;
  UPDATE public.economic_cost_configurations SET notes=target.new_notes WHERE id=target.id AND notes=target.old_notes;
 END LOOP;
END $matrix$;
