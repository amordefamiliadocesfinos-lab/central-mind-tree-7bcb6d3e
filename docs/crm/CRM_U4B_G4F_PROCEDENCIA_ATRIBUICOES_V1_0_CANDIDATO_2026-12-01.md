# CRM-UX02 — U4-B G4-F | Parecer de procedência e atribuições V1.0 CANDIDATO
Data: 01/12/2026. Escopo: distribuição OCR candidata Pré-P4, sem autorização de publicação, instalação ou piloto. Continuidade da PR #1389 merge 7bff37b5ec1b4f88db511b0ac38abf78a0a656e7 e checkpoint #1037/7320529993. Preservar G2–G6 e mapa vigente.

## 1. Prova independente
Artefato 15523615783, run 46710384603, ZIP SHA256 41d6acda695869c916f5323d2802ceba29c3a5988f48c065f42505976e734f23. ZIP reaberto: CRC íntegro, 95/95 tamanhos e SHA256 conferem; manifesto separado, 96 entradas. releaseAuthorized=false. Cada Git blob SHA1 foi calculado localmente dos bytes (prefixo "blob " + tamanho decimal + NUL); comparado ao SHA retornado pelo GitHub Contents na revisão oficial 3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884, tag v6.1.2. Correspondência 12/12:
| Arquivo | Git blob SHA |
|---|---|
| tesseract-core-lstm.js | f53418211ca6f714d5a061ae94a2f2579adcde93 |
| tesseract-core-lstm.wasm | e5f7e2a4fd53a4a277069dd46951aecefd0492aa |
| tesseract-core-lstm.wasm.js | 98e27db70996a18d3101710d04496eddb96e1799 |
| tesseract-core-simd-lstm.js | 37c7e37bf6c7a4716aa474cf389f3c3b4c5390a3 |
| tesseract-core-simd-lstm.wasm | e3e16610b1d7e00fb98c36717c1f727570bc9a28 |
| tesseract-core-simd-lstm.wasm.js | 9dae06195e3bf8803cf369e449fb80612053aee0 |
| tesseract-core-simd.js | 1a0d7d8729924ba848f57cc0a1cecb5733315511 |
| tesseract-core-simd.wasm | ffe4e980f6533a5ffb8250ef8a1ef921818e2f5d |
| tesseract-core-simd.wasm.js | 80a86995ad7a83e5504356e36abca743f374e27d |
| tesseract-core.js | d8776fee0d7c9a167eee15ff6e0ce29f73dbce5e |
| tesseract-core.wasm | 1296a59c8ab8aedf5a4c0ec4d5fd7b1ef2d509e2 |
| tesseract-core.wasm.js | 0e4fb94931e99de77efe4a6310f1b358ff2a7426 |

Fonte: https://github.com/naptha/tesseract.js-core/tree/3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884 . package.json blob 024e50fb7061214f208c8f90ef8a22bed4ee43b4 lista os 12. Prova de identidade com arquivos versionados, não rebuild reproduzível ou mapa de objetos efetivamente retidos pelo linker.

## 2. Atribuições técnicas candidatas
Texto de reconhecimento IJG para documentação distribuída: "This software is based in part on the work of the Independent JPEG Group." Preservar texto integral das licenças/avisos aplicáveis, sem alegação de endosso ou autoria própria. Caminhos abaixo relativos a licenses/upstream-evidence/ do artefato.
| Componente/revisão | Fonte e tratamento |
|---|---|
| Leptonica 4af068b56a9674da915debea4ed7e1b9885b17e8 | BSD-2-Clause: header src/allheaders.h blob a0118b13e0e36a5d681ba7397a69fc1b970d9d68; incluir integralmente o aviso do código, README.html CC-BY 2.5 não o substitui. |
| libjpeg 6c0fcb8ddee365e7abc4d332662b06900612e923 | libjpeg/README, LEGAL ISSUES, reconhecimento IJG acima, condições de distribuição. |
| giflib fa37672085ce4b3d62c51627ab3c8cf2dda8009a | giflib/COPYING, MIT. |
| libpng a37d4836519517bdce6cb9d956092321eca3e73b | libpng/LICENSE, versões e avisos aplicáveis. |
| libtiff b51bb157123264e26d34c09cc673d213aea61fc7 | libtiff/COPYRIGHT, preservar aviso e disclaimer. |
| libwebp 20ef03ee351d4ff03fc5ff3ec4804a879d1b9d5c | libwebp/COPYING e PATENTS. |
| zlib 21767c654d31d2dccdde4330529775c6c5fd5389 | zlib/README e zlib.h blob 4a98e38bf34c82def9f9bf77ced2a618899f8d11, preservar texto integral do header. |
| Tesseract 5a21eebeacd77dd181eec17317de7e3a20b7b9fb | tesseract/LICENSE Apache-2.0, avisos pertinentes. |
| OpenLibm ae2d91698508701c83cab83714d42a1146dccf85 | openlibm/LICENSE.md, MIT/ISC/BSD/FDLIBM e partes domínio público; arquivos test-double.c/test-float.c LGPL declarados; Makefile blob 2435144f74853b0c0769070ec900b83a1828b65d separa testes de libopenlibm.a; não inferir LGPL nos binários nem excluir sem análise. |
| Emscripten fonte 9eff02bc816c50ab0e3b70a3bd5b72a8dc2893a2 (3.1.38) | emscripten/LICENSE MIT/NCSA e avisos adicionais; musl COPYRIGHT e LLVM Apache-2.0 com exceções nos runtimes pertinentes, separar ferramentas/testes. |
| Tesseract.js 6.0.1 e core 6.1.2 | licenças Apache-2.0 e avisos adjacentes JS (regenerator, buffer, ieee754, zlib.js); revisar textos integrais aplicáveis aos bundles, incluindo buffer/ieee754. |
| PDF.js 6.3.289 | licença Apache-2.0, revisar avisos incorporados aos dois módulos efetivamente distribuídos, sem presumir cobertura por licença raiz. |
| Modelos por/eng 1.0.0 | pacote npm declara MIT; dados 4.0.0_best_int derivados tessdata_best Apache-2.0; preservar atribuições de ambas camadas, não equiparar metadado npm à licença dos dados. |
| Recurso pdf.ttf do Tesseract | CMake declara embed-file. Verificar licença/proveniência específica do recurso na revisão fixada e atribuição aplicável antes de distribuição. Não redistribuir fonte isolada por esta tarefa. |

CMakeLists.txt Tesseract blob ebc743f1a369707996e04ae29387f9415612ea37, linhas 1092–1125: libtesseract liga estaticamente libgif.a, libjpeg.a, libopenlibm.a, libpng.a, libtiff.a, libtiffxx.a, libwebp.a, libwebpdecoder.a, libwebpdemux.a, libz.a, e ambos targets WASM ligam libtesseract; Leptonica requerida. Build-leptonica.sh blob ea99d1b49b1c065ac4bdda7997cf3a6a46bd8be2 aponta bibliotecas estáticas exatas; build-openlibm.sh blob ee38c73668ab64f15060c395892312fa17669f24 usa install-static; var.sh blob 07237a45e243c7b501c4dd10fc1216d682d52eff define quatro variantes. Adotar cobertura conservadora das nove bibliotecas. Isso não comprova mapa de link nem cada objeto/runtime.
Fonte CMake: https://github.com/Balearica/tesseract/blob/5a21eebeacd77dd181eec17317de7e3a20b7b9fb/CMakeLists.txt#L1092-L1125

## 3. Condições residuais
Identidade dos 12 ativos comprovada; não repetir comparação sem alteração. Completar avisos integrais faltantes (headers Leptonica/zlib, JS transitivo, recurso pdf.ttf, atribuições de modelos/runtime aplicáveis) no pacote e disponibilizar documento de atribuições junto aos ativos efetivamente servidos; não servir evidências HTML/scripts como conteúdo executável. Revalidar hash/manifesto após mudança. Parecer técnico candidato, não autorização jurídica definitiva nem aceite de P4.
G2: conector Supabase oficial não lista ref Core xkskyutmtlhivvpfxkjg; Lovable oficial owner confirmado, não oferece operação de advisors. Não usar projeto antigo nem contornar. Obter diagnóstico autorizado e decidir tradeoffs de segurança/reversão.
G5: proposta sintética 1 instância/contato/operador, 7 dias, grant read/ocr até 7 dias, original até 7 dias após encerramento, logs mínimos 90 dias propostos; responsáveis, instância e contato não designados, prazos não aprovados. Instalação hard-off e ativação separadas. P4 não liberado; sem migration, deploy, concessão, dados reais ou avaliação humana. 
