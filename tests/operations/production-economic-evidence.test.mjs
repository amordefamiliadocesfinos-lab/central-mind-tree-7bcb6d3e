import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
test('production real reuses the same financial industrial evidence component', () => {
 const production = read('src/components/operations/ProductionTab.tsx');
 const financial = read('src/components/financial/FinancialDashboard.tsx');
 const page = read('src/pages/Operacoes.tsx');
 assert.match(financial, /<IndustrialEvidencePanel\s*\/>/);
 assert.match(production, /import \{ IndustrialEvidencePanel \} from '@\/components\/financial\/IndustrialEvidencePanel'/);
 assert.match(production, /showEconomicEvidence = false/);
 assert.match(production, /\{showEconomicEvidence && \(/);
 assert.match(production, /economicEvidenceOpen && activeSubTab === 'real' && <IndustrialEvidencePanel/);
 assert.match(page, /showEconomicEvidence=\{appUser\?\.role\?\.trim\(\)\.toLocaleUpperCase\('pt-BR'\) === 'ADMINISTRADOR'\}/);
 assert.match(production, /<ProductionFactMobile/);
 assert.doesNotMatch(production, /\.from\(|\.rpc\(|\.insert\(|\.update\(/);
});
