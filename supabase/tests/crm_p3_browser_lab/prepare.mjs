import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const root=process.cwd(),dist=join(root,'dist');
const pkg=JSON.parse(readFileSync('package.json')),lock=JSON.parse(readFileSync('package-lock.json'));
if(lock.lockfileVersion!==3)throw Error('lock version');
for(const [name,version] of Object.entries(pkg.dependencies)){
 if(lock.packages['node_modules/'+name]?.version!==version)throw Error('direct version drift '+name);
}
for(const [name,item] of Object.entries(lock.packages)){
 if(!name)continue;
 if(!item.resolved?.startsWith('https://registry.npmjs.org/')||!/^sha512-[A-Za-z0-9+/]+=*$/.test(item.integrity||''))throw Error('unverified lock entry '+name);
}
rmSync(dist,{recursive:true,force:true});mkdirSync(dist,{recursive:true});
const manifest={packages:[],assets:[]};
function copy(src,dst){const target=join(dist,dst);mkdirSync(join(target,'..'),{recursive:true});copyFileSync(src,target);const b=readFileSync(target);manifest.assets.push({path:dst,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});}
for(const [name,version] of Object.entries(pkg.dependencies)){
 const path=join('node_modules',name),p=JSON.parse(readFileSync(join(path,'package.json')));
 if(p.version!==version||!['Apache-2.0','MIT'].includes(p.license))throw Error('license/version review needed '+name+' '+p.license);
 manifest.packages.push({name,version,license:p.license,integrity:lock.packages['node_modules/'+name].integrity});
 for(const file of readdirSync(path).filter(s=>/^(license|notice|copying)(\.|$)/i.test(s)))copy(join(path,file),'licenses/'+name.replace('/','_')+'/'+file);
}
copy('node_modules/tesseract.js/dist/tesseract.min.js','ocr/tesseract.min.js');
copy('node_modules/tesseract.js/dist/worker.min.js','ocr/worker.min.js');
for(const name of readdirSync('node_modules/tesseract.js-core').filter(n=>/^tesseract-core.*\.(?:js|wasm)$/.test(n)))copy('node_modules/tesseract.js-core/'+name,'ocr/core/'+name);
for(const name of ['tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'])if(!existsSync(join(dist,'ocr/core',name)))throw Error('core missing');
for(const lang of ['por','eng'])copy('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz','ocr/lang/'+lang+'.traineddata.gz');
for(const name of ['pdf.mjs','pdf.worker.mjs'])copy('node_modules/pdfjs-dist/build/'+name,'pdf/'+name);
copy('../../candidates/crm_p3_browser_ocr_contract_LAB_ONLY.mjs','contract.mjs');
for(const name of ['adapter.mjs','fixture.mjs','index.html','review-panel.mjs','review-fixture.mjs','review.html'])copy(name,name);
writeFileSync(join(dist,'manifest.json'),JSON.stringify(manifest,null,2));
console.log('CRM_P3_LOCAL_ASSETS_READY',manifest.packages.length,manifest.assets.length);
