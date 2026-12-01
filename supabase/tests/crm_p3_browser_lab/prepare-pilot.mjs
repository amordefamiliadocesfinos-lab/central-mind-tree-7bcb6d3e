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
// Bind the exact distributed WASM/JS bytes to the locked npm core and source notices.
const upstream=JSON.parse(readFileSync('notice-evidence/manifest.json','utf8'));
if(upstream.core_revision!=='3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884'||upstream.source_dependencies.length!==9||core.version!=='6.1.2')throw Error('source provenance mismatch');
const entries=[...upstream.source_dependencies.flatMap(x=>x.files),...upstream.emscripten_notices,...upstream.build_evidence,...upstream.bundle_adjacent];
const seen=new Set();
for(const e of entries){
 if(!/^[A-Za-z0-9_.@+/-]+$/.test(e.path)||e.path.startsWith('/')||e.path.split('/').some(x=>!x||x==='..'||x==='.')||seen.has(e.path))throw Error('unsafe or duplicate notice path');
 seen.add(e.path);
 const src=join('notice-evidence',e.path),buf=readFileSync(src);
 if(buf.length!==e.bytes||createHash('sha256').update(buf).digest('hex')!==e.sha256)throw Error('notice integrity mismatch '+e.path);
 copy(src,'licenses/upstream-evidence/'+e.path);
}
copy('notice-evidence/manifest.json','licenses/upstream-evidence/manifest.json');
const distributedCore=files.filter(x=>x.path.startsWith('ocr/core/'));
if(!distributedCore.length||!distributedCore.some(x=>x.path.endsWith('.wasm')))throw Error('missing distributed WASM');
for(const e of distributedCore){
 const src=join(core.path,e.path.slice('ocr/core/'.length)),buf=readFileSync(src);
 if(buf.length!==e.bytes||createHash('sha256').update(buf).digest('hex')!==e.sha256)throw Error('npm core asset mismatch '+e.path);
}
const requiredNotices=['leptonica/src_allheaders.h.txt','zlib/zlib.h.txt','tesseract/src_api_pdf_ttf.h.txt','tesseract/font-provenance.json','tesseract/src_api_pdfrenderer.cpp.txt'];
for(const p of requiredNotices)if(!seen.has(p))throw Error('missing supplementary attribution '+p);
const index=[
 'OCR third-party attribution index — candidate only, not authorized for distribution',
 'This software is based in part on the work of the Independent JPEG Group.',
 'GlyphLessFont: Tesseract pdf_ttf.h, Zdenko Podobny, Copyright 2020 Google Inc., Apache-2.0; see font-provenance.json and original notice.',
 'Tesseract.js and Core, PDF.js: Apache-2.0. Portuguese/English traineddata: npm package MIT metadata; upstream tessdata_best Apache-2.0, see model provenance in manifest.',
 'Source notice evidence includes nine declared static dependencies and Emscripten runtime evidence. It is not a link map or legal clearance.',
 'Installed package licenses include transitive dependencies; adjacent bundle notices preserve upstream attribution. Optional/test dependencies are not asserted to be shipped as code.',
 'Review-only evidence must not be exposed as executable HTML or scripts in production. Final serving layout and attribution access require approval.',
 '', 'Pinned source notices:', ...[...seen].sort().map(p=>'licenses/upstream-evidence/'+p),
 '', 'Installed package notices:', ...files.filter(x=>x.path.startsWith('licenses/')&&!x.path.startsWith('licenses/upstream-evidence/')).map(x=>x.path).sort()
].join('\n')+'\n';
writeFileSync(join(target,'THIRD_PARTY_NOTICES.txt'),index);
const indexBytes=readFileSync(join(target,'THIRD_PARTY_NOTICES.txt'));
files.push({path:'THIRD_PARTY_NOTICES.txt',bytes:indexBytes.length,sha256:createHash('sha256').update(indexBytes).digest('hex')});
const distributionEvidence={scope:'byte equality to lock-integrity-verified npm installation; not a reproducible upstream build or legal clearance',coreVersion:core.version,coreIntegrity:core.integrity,sourceRevision:upstream.core_revision,emscriptenRevision:upstream.emscripten_source_revision,noticeCount:seen.size,distributedCore,sourceNoticeManifest:'licenses/upstream-evidence/manifest.json',attributionIndex:'THIRD_PARTY_NOTICES.txt',releaseAuthorized:false};
const report={distributionEvidence,scope:'candidate review only; not authorized for deployment',modelProvenance:{variant:'4.0.0_best_int',upstream:'https://github.com/tesseract-ocr/tessdata_best',distribution:'https://github.com/naptha/tessdata/blob/gh-pages/README.md',transformation:'integerized by upstream distribution',license:'Apache-2.0'},packages:notices,unresolved:['upstream release/build equivalence and linked component obligations','final attribution review','production distribution authorization'],assets:files};
writeFileSync(join(target,'manifest.json'),JSON.stringify(report,null,2));
console.log('CRM_PRE_P4_CANDIDATE_PACKAGE_READY',files.length,notices.length);
