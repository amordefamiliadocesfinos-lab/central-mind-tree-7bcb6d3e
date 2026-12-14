import { describeRegisteredDirectPrice, getOfficialWhatsappPriceQuote, getOfficialWhatsappTierPrice, type CrmCommercialPriceRow } from './commercialPriceContext';

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error('Tabela WhatsApp CRM: ' + message);
}
const unitQty = [[1, 20], [21, 200], [201, 500], [501, 1000], [1001, 2000], [2001, null]];
const bandejaQty = [[1, 1], [2, 10], [11, 25], [26, 50], [51, 100], [101, null]];
const products = [
  ['TRUFA ARTESANAL 30G', 'unit', [1.40, 1.30, 1.25, 1.20, 1.15, 1.10]],
  ['TRUFA ARTESANAL 40G', 'unit', [1.60, 1.50, 1.45, 1.40, 1.35, 1.30]],
  ['CHOCOIM ARTESANAL 34G AMENDOIM - EMBALAGEM FLOWPACK', 'unit', [1.40, 1.30, 1.25, 1.20, 1.15, 1.10]],
  ['ALFAJOR ARTESANAL 60G DOCE DE LEITE', 'bandeja', [35, 32, 31, 30, 29, 27.5]],
  ['Caseirinho Artesanal 32g Amendoim – Cobertura de Chocolate Variado', 'bandeja', [35, 32, 31, 30, 29, 27.5]],
  ['Pé de Moça Artesanal 35g Amendoim – Embalagem Flowpack', 'bandeja', [35, 32, 31, 30, 29, 27.5]],
  ['Torrão Artesanal 70g Amendoim – Embalagem Flowpack', 'bandeja', [35, 32, 31, 30, 29, 27.5]],
] as const;
const rows: CrmCommercialPriceRow[] = products.map(([name, unit, prices]) => ({
  name, is_active: true, deleted_at: null,
  attributes: { crm_direct_whatsapp_price_table: {
    version: 1, channel: 'whatsapp_direto', approved_on: '2026-11-04',
    valid_from: '2026-11-04', valid_until: null, unit,
    prices: prices.map((price_brl, index) => ({
      level: index ? 'atacado_' + index : 'varejo',
      min_qty: (unit === 'unit' ? unitQty : bandejaQty)[index][0]!,
      max_qty: (unit === 'unit' ? unitQty : bandejaQty)[index][1],
      price_brl,
    })),
  } },
}));

function run() {
  const today = '2026-11-04';
  // A05: approved tables discovered by product identity, not family aliases.
  const genericProduct={id:'new-product',name:'PRODUTO NOVO'};
  const source={...rows[0],...genericProduct};
  const unitPresentation={product_id:genericProduct.id,is_active:true,commercial_unit_label:'un',conversion_factor:1};
  const reference=describeRegisteredDirectPrice([source],genericProduct,[unitPresentation],today);
  assert(reference.includes('1–20: R$ 1,40')&&reference.includes('21–200: R$ 1,30')&&reference.includes('2001+: R$ 1,10')&&reference.includes('Referência interna')&&reference.includes('unidade comercial compatível'),'generic canonical table tiers, no quantity inferred');
  assert(!describeRegisteredDirectPrice([source],genericProduct,[],'2026-11-03').includes('R
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('30g: R$ 1,40'), 'Eduarda deve receber varejo 30g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('40g: R$ 1,60'), 'Eduarda deve receber varejo 40g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 60 trufas', today)?.includes('30g: R$ 1,30'), '60 unidades deve corresponder ao Atacado 1');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 2001 trufas', today)?.includes('40g: R$ 1,30'), '2001 unidades deve corresponder ao Atacado 5');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa 26 bandejas de alfajor?', today)?.includes('R$ 30,00 por bandeja'), 'alfajor 26 bandejas deve usar Atacado 3');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor do pé de moça?', today)?.includes('R$ 35,00 por bandeja'), 'bandeja varejo 35');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Chocoim?', today)?.includes('R$ 1,40 por unidade'), 'Chocoim varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Torrão?', today)?.includes('R$ 35,00 por bandeja'), 'Torrão varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa a trufa 30g?', '2026-11-03') === null, 'não citar preço antes da vigência');
  assert(getOfficialWhatsappPriceQuote(rows.filter(r => r.name !== 'TRUFA ARTESANAL 40G'), 'Qual o preço das trufas?', today) === null, 'sem ambos os produtos não deve usar preço parcial como total');
  assert(getOfficialWhatsappPriceQuote([...rows, rows[0]], 'Qual o valor das trufas?', today) === null, 'produto duplicado deve bloquear');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 40G', 5438, today) === 1.30, '5438 un. de 40g reunidas por sabores usam Atacado 5');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 200, today) === 1.30, 'limite 200 é Atacado 1');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 201, today) === 1.25, '201 já entra no Atacado 2');
  assert(getOfficialWhatsappTierPrice(rows, 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', 10, today) === 32, '10 bandejas com preço por bandeja');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 0, today) === null, 'quantidade inválida não permite cotação');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 20.5, today) === null, 'quantidade fracionária não permite cotação');
  assert(getOfficialWhatsappTierPrice([], 'TRUFA ARTESANAL 30G', 30, today) === null, 'sem fonte não há preço');
  assert(getOfficialWhatsappPriceQuote(rows,'Valor de 36 unidades de alfajor',today)?.includes('R$ 35,00 por bandeja'),'não tratar unidades como bandejas');
  const wholesale=getOfficialWhatsappPriceQuote(rows,'Tabela para revenda de Chocoim e alfajor',today);
  assert(wholesale?.includes('21–200: R$ 1,30') && wholesale.includes('2–10: R$ 32,00') && wholesale.includes('não mínimo obrigatório'),'faixas de revenda sem inventar mínimo');
  assert(getOfficialWhatsappPriceQuote(rows,'60 trufas 40 g e alfajor',today)?.includes('Trufa 40g: R$ 1,60'),'não aplicar mesma quantidade a famílias diferentes');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa a trufa Doce Essência 30g?',today)===null,'não cotar artesanal no lugar de Doce Essência');
  const exact40=getOfficialWhatsappPriceQuote(rows,'Quanto fica 100 trufas artesanais de 40 g?',today);
  assert(exact40?.includes('Trufa 40g: R$ 1,50')&&!exact40.includes('Trufa 30g'),'peso e linha explícitos');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa trufa 50g?',today)===null,'peso sem fonte não vira outro produto');
  const decimal=getOfficialWhatsappPriceQuote(rows,'Quanto fica 1,5 trufas 30g?',today);
  assert(decimal?.includes('varejo (')&&decimal.includes('Valores de referência')&&!decimal.includes('5 unidades ·'),'decimal não vira quantidade inteira por sufixo');
  const changed=structuredClone(rows);
  changed[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].price_brl=1.75;
  assert(getOfficialWhatsappPriceQuote(changed,'Quanto fica 100 trufas 30g?',today)?.includes('R$ 1,75'),'mudança da tabela altera cotação sem alterar código');
  const withIds=rows.map((r,i)=>({...r,id:'p'+i}));
  const incompatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[]);
  assert(incompatible?.includes('R$ 35,00 por bandeja')&&incompatible.includes('equivalência')&&!incompatible.includes('26 bandejas ·'),'sem apresentação ativa, só referência');
  const compatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[{product_id:'p3',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}]);
  assert(compatible?.includes('R$ 30,00 por bandeja'),'equivalência aprovada lida do cadastro');
  const caseirinho=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de Caseirinho?',today,[{product_id:'p4',is_active:true,commercial_unit_label:'caixa',conversion_factor:30}]);
  assert(caseirinho?.includes('equivalência')&&!caseirinho.includes('26 bandejas ·'),'caixa não equivale a bandeja');
  const wrong = structuredClone(rows);
  wrong[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].min_qty = 23;
  assert(getOfficialWhatsappPriceQuote(wrong, 'Qual o preço da trufa 30g?', today) === null, 'faixas com lacunas bloqueadas');
}
run();
),'future table not quoted');
  const expired={...source,attributes:{crm_direct_whatsapp_price_table:{...source.attributes!.crm_direct_whatsapp_price_table!,valid_until:'2026-11-05'}}};
  assert(!describeRegisteredDirectPrice([expired],genericProduct,[],'2026-11-06').includes('R
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('30g: R$ 1,40'), 'Eduarda deve receber varejo 30g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('40g: R$ 1,60'), 'Eduarda deve receber varejo 40g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 60 trufas', today)?.includes('30g: R$ 1,30'), '60 unidades deve corresponder ao Atacado 1');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 2001 trufas', today)?.includes('40g: R$ 1,30'), '2001 unidades deve corresponder ao Atacado 5');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa 26 bandejas de alfajor?', today)?.includes('R$ 30,00 por bandeja'), 'alfajor 26 bandejas deve usar Atacado 3');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor do pé de moça?', today)?.includes('R$ 35,00 por bandeja'), 'bandeja varejo 35');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Chocoim?', today)?.includes('R$ 1,40 por unidade'), 'Chocoim varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Torrão?', today)?.includes('R$ 35,00 por bandeja'), 'Torrão varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa a trufa 30g?', '2026-11-03') === null, 'não citar preço antes da vigência');
  assert(getOfficialWhatsappPriceQuote(rows.filter(r => r.name !== 'TRUFA ARTESANAL 40G'), 'Qual o preço das trufas?', today) === null, 'sem ambos os produtos não deve usar preço parcial como total');
  assert(getOfficialWhatsappPriceQuote([...rows, rows[0]], 'Qual o valor das trufas?', today) === null, 'produto duplicado deve bloquear');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 40G', 5438, today) === 1.30, '5438 un. de 40g reunidas por sabores usam Atacado 5');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 200, today) === 1.30, 'limite 200 é Atacado 1');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 201, today) === 1.25, '201 já entra no Atacado 2');
  assert(getOfficialWhatsappTierPrice(rows, 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', 10, today) === 32, '10 bandejas com preço por bandeja');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 0, today) === null, 'quantidade inválida não permite cotação');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 20.5, today) === null, 'quantidade fracionária não permite cotação');
  assert(getOfficialWhatsappTierPrice([], 'TRUFA ARTESANAL 30G', 30, today) === null, 'sem fonte não há preço');
  assert(getOfficialWhatsappPriceQuote(rows,'Valor de 36 unidades de alfajor',today)?.includes('R$ 35,00 por bandeja'),'não tratar unidades como bandejas');
  const wholesale=getOfficialWhatsappPriceQuote(rows,'Tabela para revenda de Chocoim e alfajor',today);
  assert(wholesale?.includes('21–200: R$ 1,30') && wholesale.includes('2–10: R$ 32,00') && wholesale.includes('não mínimo obrigatório'),'faixas de revenda sem inventar mínimo');
  assert(getOfficialWhatsappPriceQuote(rows,'60 trufas 40 g e alfajor',today)?.includes('Trufa 40g: R$ 1,60'),'não aplicar mesma quantidade a famílias diferentes');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa a trufa Doce Essência 30g?',today)===null,'não cotar artesanal no lugar de Doce Essência');
  const exact40=getOfficialWhatsappPriceQuote(rows,'Quanto fica 100 trufas artesanais de 40 g?',today);
  assert(exact40?.includes('Trufa 40g: R$ 1,50')&&!exact40.includes('Trufa 30g'),'peso e linha explícitos');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa trufa 50g?',today)===null,'peso sem fonte não vira outro produto');
  const decimal=getOfficialWhatsappPriceQuote(rows,'Quanto fica 1,5 trufas 30g?',today);
  assert(decimal?.includes('varejo (')&&decimal.includes('Valores de referência')&&!decimal.includes('5 unidades ·'),'decimal não vira quantidade inteira por sufixo');
  const changed=structuredClone(rows);
  changed[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].price_brl=1.75;
  assert(getOfficialWhatsappPriceQuote(changed,'Quanto fica 100 trufas 30g?',today)?.includes('R$ 1,75'),'mudança da tabela altera cotação sem alterar código');
  const withIds=rows.map((r,i)=>({...r,id:'p'+i}));
  const incompatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[]);
  assert(incompatible?.includes('R$ 35,00 por bandeja')&&incompatible.includes('equivalência')&&!incompatible.includes('26 bandejas ·'),'sem apresentação ativa, só referência');
  const compatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[{product_id:'p3',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}]);
  assert(compatible?.includes('R$ 30,00 por bandeja'),'equivalência aprovada lida do cadastro');
  const caseirinho=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de Caseirinho?',today,[{product_id:'p4',is_active:true,commercial_unit_label:'caixa',conversion_factor:30}]);
  assert(caseirinho?.includes('equivalência')&&!caseirinho.includes('26 bandejas ·'),'caixa não equivale a bandeja');
  const wrong = structuredClone(rows);
  wrong[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].min_qty = 23;
  assert(getOfficialWhatsappPriceQuote(wrong, 'Qual o preço da trufa 30g?', today) === null, 'faixas com lacunas bloqueadas');
}
run();
),'expired table not quoted');
  assert(!describeRegisteredDirectPrice([source,source],genericProduct,[],today).includes('R
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('30g: R$ 1,40'), 'Eduarda deve receber varejo 30g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('40g: R$ 1,60'), 'Eduarda deve receber varejo 40g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 60 trufas', today)?.includes('30g: R$ 1,30'), '60 unidades deve corresponder ao Atacado 1');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 2001 trufas', today)?.includes('40g: R$ 1,30'), '2001 unidades deve corresponder ao Atacado 5');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa 26 bandejas de alfajor?', today)?.includes('R$ 30,00 por bandeja'), 'alfajor 26 bandejas deve usar Atacado 3');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor do pé de moça?', today)?.includes('R$ 35,00 por bandeja'), 'bandeja varejo 35');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Chocoim?', today)?.includes('R$ 1,40 por unidade'), 'Chocoim varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Torrão?', today)?.includes('R$ 35,00 por bandeja'), 'Torrão varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa a trufa 30g?', '2026-11-03') === null, 'não citar preço antes da vigência');
  assert(getOfficialWhatsappPriceQuote(rows.filter(r => r.name !== 'TRUFA ARTESANAL 40G'), 'Qual o preço das trufas?', today) === null, 'sem ambos os produtos não deve usar preço parcial como total');
  assert(getOfficialWhatsappPriceQuote([...rows, rows[0]], 'Qual o valor das trufas?', today) === null, 'produto duplicado deve bloquear');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 40G', 5438, today) === 1.30, '5438 un. de 40g reunidas por sabores usam Atacado 5');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 200, today) === 1.30, 'limite 200 é Atacado 1');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 201, today) === 1.25, '201 já entra no Atacado 2');
  assert(getOfficialWhatsappTierPrice(rows, 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', 10, today) === 32, '10 bandejas com preço por bandeja');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 0, today) === null, 'quantidade inválida não permite cotação');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 20.5, today) === null, 'quantidade fracionária não permite cotação');
  assert(getOfficialWhatsappTierPrice([], 'TRUFA ARTESANAL 30G', 30, today) === null, 'sem fonte não há preço');
  assert(getOfficialWhatsappPriceQuote(rows,'Valor de 36 unidades de alfajor',today)?.includes('R$ 35,00 por bandeja'),'não tratar unidades como bandejas');
  const wholesale=getOfficialWhatsappPriceQuote(rows,'Tabela para revenda de Chocoim e alfajor',today);
  assert(wholesale?.includes('21–200: R$ 1,30') && wholesale.includes('2–10: R$ 32,00') && wholesale.includes('não mínimo obrigatório'),'faixas de revenda sem inventar mínimo');
  assert(getOfficialWhatsappPriceQuote(rows,'60 trufas 40 g e alfajor',today)?.includes('Trufa 40g: R$ 1,60'),'não aplicar mesma quantidade a famílias diferentes');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa a trufa Doce Essência 30g?',today)===null,'não cotar artesanal no lugar de Doce Essência');
  const exact40=getOfficialWhatsappPriceQuote(rows,'Quanto fica 100 trufas artesanais de 40 g?',today);
  assert(exact40?.includes('Trufa 40g: R$ 1,50')&&!exact40.includes('Trufa 30g'),'peso e linha explícitos');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa trufa 50g?',today)===null,'peso sem fonte não vira outro produto');
  const decimal=getOfficialWhatsappPriceQuote(rows,'Quanto fica 1,5 trufas 30g?',today);
  assert(decimal?.includes('varejo (')&&decimal.includes('Valores de referência')&&!decimal.includes('5 unidades ·'),'decimal não vira quantidade inteira por sufixo');
  const changed=structuredClone(rows);
  changed[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].price_brl=1.75;
  assert(getOfficialWhatsappPriceQuote(changed,'Quanto fica 100 trufas 30g?',today)?.includes('R$ 1,75'),'mudança da tabela altera cotação sem alterar código');
  const withIds=rows.map((r,i)=>({...r,id:'p'+i}));
  const incompatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[]);
  assert(incompatible?.includes('R$ 35,00 por bandeja')&&incompatible.includes('equivalência')&&!incompatible.includes('26 bandejas ·'),'sem apresentação ativa, só referência');
  const compatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[{product_id:'p3',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}]);
  assert(compatible?.includes('R$ 30,00 por bandeja'),'equivalência aprovada lida do cadastro');
  const caseirinho=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de Caseirinho?',today,[{product_id:'p4',is_active:true,commercial_unit_label:'caixa',conversion_factor:30}]);
  assert(caseirinho?.includes('equivalência')&&!caseirinho.includes('26 bandejas ·'),'caixa não equivale a bandeja');
  const wrong = structuredClone(rows);
  wrong[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].min_qty = 23;
  assert(getOfficialWhatsappPriceQuote(wrong, 'Qual o preço da trufa 30g?', today) === null, 'faixas com lacunas bloqueadas');
}
run();
),'duplicate source blocked');
  assert(!describeRegisteredDirectPrice([{...source,id:'other'}],genericProduct,[],today).includes('R
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('30g: R$ 1,40'), 'Eduarda deve receber varejo 30g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('40g: R$ 1,60'), 'Eduarda deve receber varejo 40g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 60 trufas', today)?.includes('30g: R$ 1,30'), '60 unidades deve corresponder ao Atacado 1');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 2001 trufas', today)?.includes('40g: R$ 1,30'), '2001 unidades deve corresponder ao Atacado 5');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa 26 bandejas de alfajor?', today)?.includes('R$ 30,00 por bandeja'), 'alfajor 26 bandejas deve usar Atacado 3');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor do pé de moça?', today)?.includes('R$ 35,00 por bandeja'), 'bandeja varejo 35');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Chocoim?', today)?.includes('R$ 1,40 por unidade'), 'Chocoim varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Torrão?', today)?.includes('R$ 35,00 por bandeja'), 'Torrão varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa a trufa 30g?', '2026-11-03') === null, 'não citar preço antes da vigência');
  assert(getOfficialWhatsappPriceQuote(rows.filter(r => r.name !== 'TRUFA ARTESANAL 40G'), 'Qual o preço das trufas?', today) === null, 'sem ambos os produtos não deve usar preço parcial como total');
  assert(getOfficialWhatsappPriceQuote([...rows, rows[0]], 'Qual o valor das trufas?', today) === null, 'produto duplicado deve bloquear');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 40G', 5438, today) === 1.30, '5438 un. de 40g reunidas por sabores usam Atacado 5');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 200, today) === 1.30, 'limite 200 é Atacado 1');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 201, today) === 1.25, '201 já entra no Atacado 2');
  assert(getOfficialWhatsappTierPrice(rows, 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', 10, today) === 32, '10 bandejas com preço por bandeja');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 0, today) === null, 'quantidade inválida não permite cotação');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 20.5, today) === null, 'quantidade fracionária não permite cotação');
  assert(getOfficialWhatsappTierPrice([], 'TRUFA ARTESANAL 30G', 30, today) === null, 'sem fonte não há preço');
  assert(getOfficialWhatsappPriceQuote(rows,'Valor de 36 unidades de alfajor',today)?.includes('R$ 35,00 por bandeja'),'não tratar unidades como bandejas');
  const wholesale=getOfficialWhatsappPriceQuote(rows,'Tabela para revenda de Chocoim e alfajor',today);
  assert(wholesale?.includes('21–200: R$ 1,30') && wholesale.includes('2–10: R$ 32,00') && wholesale.includes('não mínimo obrigatório'),'faixas de revenda sem inventar mínimo');
  assert(getOfficialWhatsappPriceQuote(rows,'60 trufas 40 g e alfajor',today)?.includes('Trufa 40g: R$ 1,60'),'não aplicar mesma quantidade a famílias diferentes');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa a trufa Doce Essência 30g?',today)===null,'não cotar artesanal no lugar de Doce Essência');
  const exact40=getOfficialWhatsappPriceQuote(rows,'Quanto fica 100 trufas artesanais de 40 g?',today);
  assert(exact40?.includes('Trufa 40g: R$ 1,50')&&!exact40.includes('Trufa 30g'),'peso e linha explícitos');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa trufa 50g?',today)===null,'peso sem fonte não vira outro produto');
  const decimal=getOfficialWhatsappPriceQuote(rows,'Quanto fica 1,5 trufas 30g?',today);
  assert(decimal?.includes('varejo (')&&decimal.includes('Valores de referência')&&!decimal.includes('5 unidades ·'),'decimal não vira quantidade inteira por sufixo');
  const changed=structuredClone(rows);
  changed[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].price_brl=1.75;
  assert(getOfficialWhatsappPriceQuote(changed,'Quanto fica 100 trufas 30g?',today)?.includes('R$ 1,75'),'mudança da tabela altera cotação sem alterar código');
  const withIds=rows.map((r,i)=>({...r,id:'p'+i}));
  const incompatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[]);
  assert(incompatible?.includes('R$ 35,00 por bandeja')&&incompatible.includes('equivalência')&&!incompatible.includes('26 bandejas ·'),'sem apresentação ativa, só referência');
  const compatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[{product_id:'p3',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}]);
  assert(compatible?.includes('R$ 30,00 por bandeja'),'equivalência aprovada lida do cadastro');
  const caseirinho=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de Caseirinho?',today,[{product_id:'p4',is_active:true,commercial_unit_label:'caixa',conversion_factor:30}]);
  assert(caseirinho?.includes('equivalência')&&!caseirinho.includes('26 bandejas ·'),'caixa não equivale a bandeja');
  const wrong = structuredClone(rows);
  wrong[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].min_qty = 23;
  assert(getOfficialWhatsappPriceQuote(wrong, 'Qual o preço da trufa 30g?', today) === null, 'faixas com lacunas bloqueadas');
}
run();
),'different product identity blocked');
  assert(describeRegisteredDirectPrice([{...source,attributes:null}],genericProduct,[],today).includes('sem tabela específica'),'no default price substituted');
  const bandejaSource={...rows[3],...genericProduct};
  assert(describeRegisteredDirectPrice([bandejaSource],genericProduct,[{...unitPresentation,commercial_unit_label:'caixa',conversion_factor:18}],today).includes('precisa ser conferida'),'same factor is not equivalent commercial unit');
  assert(describeRegisteredDirectPrice([bandejaSource],genericProduct,[{...unitPresentation,commercial_unit_label:'bandeja',conversion_factor:18}],today).includes('unidade comercial compatível'),'canonical bandeja equivalence');

  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('30g: R$ 1,40'), 'Eduarda deve receber varejo 30g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor das trufas e sabores?', today)?.includes('40g: R$ 1,60'), 'Eduarda deve receber varejo 40g');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 60 trufas', today)?.includes('30g: R$ 1,30'), '60 unidades deve corresponder ao Atacado 1');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quero 2001 trufas', today)?.includes('40g: R$ 1,30'), '2001 unidades deve corresponder ao Atacado 5');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa 26 bandejas de alfajor?', today)?.includes('R$ 30,00 por bandeja'), 'alfajor 26 bandejas deve usar Atacado 3');
  assert(getOfficialWhatsappPriceQuote(rows, 'Qual o valor do pé de moça?', today)?.includes('R$ 35,00 por bandeja'), 'bandeja varejo 35');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Chocoim?', today)?.includes('R$ 1,40 por unidade'), 'Chocoim varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa o Torrão?', today)?.includes('R$ 35,00 por bandeja'), 'Torrão varejo');
  assert(getOfficialWhatsappPriceQuote(rows, 'Quanto custa a trufa 30g?', '2026-11-03') === null, 'não citar preço antes da vigência');
  assert(getOfficialWhatsappPriceQuote(rows.filter(r => r.name !== 'TRUFA ARTESANAL 40G'), 'Qual o preço das trufas?', today) === null, 'sem ambos os produtos não deve usar preço parcial como total');
  assert(getOfficialWhatsappPriceQuote([...rows, rows[0]], 'Qual o valor das trufas?', today) === null, 'produto duplicado deve bloquear');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 40G', 5438, today) === 1.30, '5438 un. de 40g reunidas por sabores usam Atacado 5');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 200, today) === 1.30, 'limite 200 é Atacado 1');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 201, today) === 1.25, '201 já entra no Atacado 2');
  assert(getOfficialWhatsappTierPrice(rows, 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', 10, today) === 32, '10 bandejas com preço por bandeja');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 0, today) === null, 'quantidade inválida não permite cotação');
  assert(getOfficialWhatsappTierPrice(rows, 'TRUFA ARTESANAL 30G', 20.5, today) === null, 'quantidade fracionária não permite cotação');
  assert(getOfficialWhatsappTierPrice([], 'TRUFA ARTESANAL 30G', 30, today) === null, 'sem fonte não há preço');
  assert(getOfficialWhatsappPriceQuote(rows,'Valor de 36 unidades de alfajor',today)?.includes('R$ 35,00 por bandeja'),'não tratar unidades como bandejas');
  const wholesale=getOfficialWhatsappPriceQuote(rows,'Tabela para revenda de Chocoim e alfajor',today);
  assert(wholesale?.includes('21–200: R$ 1,30') && wholesale.includes('2–10: R$ 32,00') && wholesale.includes('não mínimo obrigatório'),'faixas de revenda sem inventar mínimo');
  assert(getOfficialWhatsappPriceQuote(rows,'60 trufas 40 g e alfajor',today)?.includes('Trufa 40g: R$ 1,60'),'não aplicar mesma quantidade a famílias diferentes');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa a trufa Doce Essência 30g?',today)===null,'não cotar artesanal no lugar de Doce Essência');
  const exact40=getOfficialWhatsappPriceQuote(rows,'Quanto fica 100 trufas artesanais de 40 g?',today);
  assert(exact40?.includes('Trufa 40g: R$ 1,50')&&!exact40.includes('Trufa 30g'),'peso e linha explícitos');
  assert(getOfficialWhatsappPriceQuote(rows,'Quanto custa trufa 50g?',today)===null,'peso sem fonte não vira outro produto');
  const decimal=getOfficialWhatsappPriceQuote(rows,'Quanto fica 1,5 trufas 30g?',today);
  assert(decimal?.includes('varejo (')&&decimal.includes('Valores de referência')&&!decimal.includes('5 unidades ·'),'decimal não vira quantidade inteira por sufixo');
  const changed=structuredClone(rows);
  changed[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].price_brl=1.75;
  assert(getOfficialWhatsappPriceQuote(changed,'Quanto fica 100 trufas 30g?',today)?.includes('R$ 1,75'),'mudança da tabela altera cotação sem alterar código');
  const withIds=rows.map((r,i)=>({...r,id:'p'+i}));
  const incompatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[]);
  assert(incompatible?.includes('R$ 35,00 por bandeja')&&incompatible.includes('equivalência')&&!incompatible.includes('26 bandejas ·'),'sem apresentação ativa, só referência');
  const compatible=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de alfajor?',today,[{product_id:'p3',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}]);
  assert(compatible?.includes('R$ 30,00 por bandeja'),'equivalência aprovada lida do cadastro');
  const caseirinho=getOfficialWhatsappPriceQuote(withIds,'Quanto custa 26 bandejas de Caseirinho?',today,[{product_id:'p4',is_active:true,commercial_unit_label:'caixa',conversion_factor:30}]);
  assert(caseirinho?.includes('equivalência')&&!caseirinho.includes('26 bandejas ·'),'caixa não equivale a bandeja');
  const wrong = structuredClone(rows);
  wrong[0].attributes!.crm_direct_whatsapp_price_table!.prices[1].min_qty = 23;
  assert(getOfficialWhatsappPriceQuote(wrong, 'Qual o preço da trufa 30g?', today) === null, 'faixas com lacunas bloqueadas');
}
run();
