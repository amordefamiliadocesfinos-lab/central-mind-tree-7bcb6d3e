// Optional isolated browser check. Run from the repo root with Playwright and Chromium installed:
// node tests/operations/production-mobile.browser.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const css = await postcss([tailwindcss('./tailwind.config.ts')]).process(
  await readFile('src/index.css', 'utf8'), { from: 'src/index.css' },
);

// Mount the real wizard, but replace the database client before bundling.
const { outputFiles } = await build({
  write: false, bundle: true, jsx: 'automatic', alias: { '@': resolve('src') },
  stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { ProductionFactMobile } from '@/components/operations/ProductionFactMobile';
    const product = { id: 'test', is_active: true, is_manufactured: true,
      name: 'ALFAJOR ARTESANAL 60G DOCE DE LEITE', variation_mode: 'variacoes_fisicas' };
    for (let i = 1; i <= 4; i++) localStorage.setItem('production:last-operator:test:' + i, 'a');
    createRoot(document.getElementById('root')).render(<ProductionFactMobile products={[product]} />);
  ` },
  plugins: [{
    name: 'fixture',
    setup(plugin) {
      plugin.onResolve({ filter: /integrations\/supabase\/client$/ }, () => ({ path: 'mock', namespace: 'fixture' }));
      plugin.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
        const tables = {
          app_users: [{id:'a',name:'MARIANA FERREIRA DOS SANTOS'}, {id:'b',name:'ANA SOUZA'}],
          product_variants: [{id:'white',variant_name:'Chocolate Branco'}, {id:'dark',variant_name:'Chocolate'}],
          product_processes: [1,2,3,4].map(id => ({process:{id:String(id), name:'BANHO DE CHOCOLATE ALFAJOR'}}))
        };
        export const supabase = {
          auth: {getUser:async () => ({data:{user:null}})},
          from: table => ({data:tables[table] ?? [], select(){return this}, eq(){return this}, order(){return this}}),
          rpc: () => {throw Error('Unexpected production write')}
        };
      ` }));
    },
  }],
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: {width:393, height:577} });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.request().isNavigationRequest() ? route.fulfill({
    contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <div id="root"></div><div style="position:fixed;inset:auto 0 0;z-index:9999;height:68px"></div>`,
  }) : route.abort());
  await page.goto('https://example.invalid/');
  await page.addStyleTag({ content: css.css });
  await page.addScriptTag({ content: outputFiles[0].text });
  const button = name => page.getByRole('button', {name, exact:true});
  const next = button('Avançar');
  await page.getByText('TOQUE PARA ESCOLHER').tap();
  await page.getByText('Chocolate Branco', {exact:true}).tap();
  await page.locator('input').fill('400');
  await next.tap();
  await page.getByText('MARIANA FERREIRA DOS SANTOS').waitFor();
  for (const [width,height] of [[393,577],[320,568],[360,640],[390,844],[568,320],[667,375]]) {
    await page.setViewportSize({width,height});
    const back = await button('Voltar').boundingBox();
    const product = await page.getByText(/400 un/).boundingBox();
    const person = await page.getByText('MARIANA FERREIRA DOS SANTOS').boundingBox();
    const action = await next.boundingBox();
    assert.ok(product.y >= back.y + back.height, 'header overlaps product');
    assert.ok(person.y + person.height <= action.y, 'operator hidden behind next action');
    assert.ok(action.height >= 44 && action.y + action.height <= height, 'next action clipped');
    assert.equal(await next.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
    }), true, 'next action obstructed by global navigation');
    console.log('PASS', width, height);
  }
  await button('Próximo operador').tap();
  await page.getByText('ANA SOUZA').waitFor();
  for (let i=0; i<4; i++) await next.tap();
  await page.getByText('Conferir lançamento').waitFor();
  const confirm = button('CONFIRMAR PRODUÇÃO');
  await confirm.scrollIntoViewIfNeeded();
  await confirm.tap({trial:true});
  await button('Voltar').tap();
  await page.getByText('Processo 4 de 4').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS review and back without writing a production fact');
} finally {
  await browser.close();
}
