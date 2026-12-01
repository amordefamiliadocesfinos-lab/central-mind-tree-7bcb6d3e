import type {Food} from "../hooks/useHealthNutritionM5";
// TBCA weights for edible portions, consulted 2026-12-01. Nutrition remains the selected TACO reference.
// Approximate correspondence, not an assertion that TBCA and TACO samples or preparation are identical.
export const householdReferences = [
  {
    "code": "rice-white-spoon",
    "key": "3",
    "name": "Arroz, tipo 1, cozido",
    "tbca": "BRC0018A",
    "label": "Colher de sopa cheia",
    "grams": 20,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D"
  },
  {
    "code": "rice-white-serving",
    "key": "3",
    "name": "Arroz, tipo 1, cozido",
    "tbca": "BRC0018A",
    "label": "Colher de servir cheia",
    "grams": 55,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D"
  },
  {
    "code": "rice-white-skimmer",
    "key": "3",
    "name": "Arroz, tipo 1, cozido",
    "tbca": "BRC0018A",
    "label": "Escumadeira cheia",
    "grams": 85,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2AzHNNWifINK%2Bp7xdNbzVA%3D%3D"
  },
  {
    "code": "rice-brown-spoon",
    "key": "1",
    "name": "Arroz, integral, cozido",
    "tbca": "BRC0016A",
    "label": "Colher de sopa cheia",
    "grams": 20,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D"
  },
  {
    "code": "rice-brown-serving",
    "key": "1",
    "name": "Arroz, integral, cozido",
    "tbca": "BRC0016A",
    "label": "Colher de servir cheia",
    "grams": 55,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D"
  },
  {
    "code": "rice-brown-skimmer",
    "key": "1",
    "name": "Arroz, integral, cozido",
    "tbca": "BRC0016A",
    "label": "Escumadeira cheia",
    "grams": 85,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=xUx7kaGWvtxyEPd9EX4wAg%3D%3D"
  },
  {
    "code": "bean-ladle-full",
    "key": "561",
    "name": "Feijão, carioca, cozido",
    "tbca": "BRC0001T",
    "label": "Concha cheia",
    "grams": 140,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D"
  },
  {
    "code": "bean-ladle-shallow",
    "key": "561",
    "name": "Feijão, carioca, cozido",
    "tbca": "BRC0001T",
    "label": "Concha rasa",
    "grams": 80,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D"
  },
  {
    "code": "bean-serving",
    "key": "561",
    "name": "Feijão, carioca, cozido",
    "tbca": "BRC0001T",
    "label": "Colher de servir cheia",
    "grams": 35,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D"
  },
  {
    "code": "bean-spoon",
    "key": "561",
    "name": "Feijão, carioca, cozido",
    "tbca": "BRC0001T",
    "label": "Colher de sopa cheia",
    "grams": 17,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=pIqRrKBm8h1amgooDYSLHw%3D%3D"
  },
  {
    "code": "banana-unit",
    "key": "182",
    "name": "Banana, prata, crua",
    "tbca": "BRC0011C",
    "label": "Unidade média",
    "grams": 40,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=2TForHUFkQoNZIv4AIRJVA%3D%3D"
  },
  {
    "code": "egg-unit",
    "key": "488",
    "name": "Ovo, de galinha, inteiro, cozido/10minutos",
    "tbca": "BRC0010J",
    "label": "Unidade média",
    "grams": 50,
    "url": "https://www.tbca.net.br/base-dados/int_composicao_alimentos.php?n0REd3kv7e86D%2BViXWYUnQ%3D%3D=eLfu6UDeKVunpDwry%2FKA1A%3D%3D"
  }
] as const;
export function portionsFor(food:Food|undefined){
 return food?.source_version==="TACO 4ª ed. 2011"&&food.basis_unit==="g"?householdReferences.filter(p=>p.key===food.source_food_key&&p.name===food.canonical_name):[];
}
export function householdWeight(grams:number,count:string){
 if(!/^\d+(?:[.,]\d{1,3})?$/.test(count.trim()))return null;
 const n=Number(count.replace(",","."));
 const weight=Math.round(n*grams*1000)/1000;
 return n>0&&Number.isFinite(weight)&&weight>0&&weight<=10000?weight:null;
}
