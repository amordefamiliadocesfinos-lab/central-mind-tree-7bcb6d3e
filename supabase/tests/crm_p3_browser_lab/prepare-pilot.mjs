// Build a review-only static bundle from the locked, tested assets.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync,rmSync,existsSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(readFileSync('dist/manifest.json')),lock=JSON.parse(readFileSync('package-lock.json'));
const target='pilot-dist';rmSync(target,{force:true,recursive:true});mkdirSync(target,{recursive:true});
const files=[];
const copy=(src,dst)=>{const output=join(target,dst);mkdirSync(dirname(output),{recursive:true});copyFileSync(src,output);const b=readFileSync(output);files.push({path:dst,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')})};
for(const asset of manifest.assets){
 if(['fixture.mjs','index.html','review-fixture.mjs','review.html'].includes(asset.path)||asset.path.startsWith('licenses/'))continue;
 const src=join('dist',asset.path),buf=readFileSync(src);
 if(createHash('sha256').update(buf).digest('hex')!==asset.sha256)throw Error('asset changed');
 copy(src,asset.path);
}
copy('panel-entry.mjs','panel-entry.mjs');
const notices=[];
for(const [path,pkg] of Object.entries(lock.packages)){
 if(!path)continue;
 const installed=existsSync(path);
 const list=installed?readdirSync(path).filter(x=>/^(license|licence|notice|copying|copyright)(\.|$)/i.test(x)):[];
 for(const name of list)copy(join(path,name),'licenses/'+path.replaceAll('/','_')+'/'+name);
 notices.push({path,version:pkg.version,license:pkg.license??'not_declared',integrity:pkg.integrity,installed,files:list});
}
const core=notices.find(x=>x.path==='node_modules/tesseract.js-core');
const apache=core?.files.find(x=>/^license(\.|$)/i.test(x));
if(!apache)throw Error('Apache license text missing from core package');
const license=readFileSync(join(core.path,apache),'utf8');
if(!license.includes('Apache License')||!license.includes('Version 2.0'))throw Error('Apache license text not verified');
copy(join(core.path,apache),'licenses/tessdata_best/APACHE-2.0.txt');
const report={scope:'candidate review only; not authorized for deployment',modelProvenance:{variant:'4.0.0_best_int',upstream:'https://github.com/tesseract-ocr/tessdata_best',distribution:'https://github.com/naptha/tessdata/blob/gh-pages/README.md',transformation:'integerized by upstream distribution',license:'Apache-2.0'},packages:notices,unresolved:['core third_party exact submodule notices','transitive bundle attribution and vulnerability review','production distribution authorization'],assets:files};
writeFileSync(join(target,'manifest.json'),JSON.stringify(report,null,2));
console.log('CRM_PRE_P4_CANDIDATE_PACKAGE_READY',files.length,notices.length);
