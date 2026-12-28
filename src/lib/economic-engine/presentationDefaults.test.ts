import test from 'node:test';
import assert from 'node:assert/strict';
import {preferredPresentationConfiguration as choose} from './presentationDefaults.ts';

const cp='cp-A02';
const b2={id:'label',code:'B2-MATRIZ-V11-A02',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const b3={id:'box',code:'B3-MATRIZ-V11-A02',block:'B3' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const old={id:'old-h18',code:'B2-H18',block:'B2' as const,commercialPresentationId:cp,isZeroConfirmed:false};
const zero={id:'no-extra',code:'B3-SEM-EXTRA',block:'B3' as const,commercialPresentationId:cp,isZeroConfirmed:true};
const options=[old,zero,b2,b3];
const shopee={channel:'shopee',destination:null};
test('A02 chooses label-only matrix over historical H18 and preserves manual alternatives',()=>{
 assert.equal(choose(options,'B2',cp,1,shopee),'label');
 assert.ok(options.includes(old));
});
test('B3 is suggested only for one shipped offer, not for pickup or two offers',()=>{
 assert.equal(choose(options,'B3',cp,1,shopee),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'mercado_livre',destination:'transportadora'}),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:'transportadora'}),'box');
 assert.equal(choose(options,'B3',cp,1,{channel:'shopee',destination:'retirada_fabrica'}),null);
 assert.equal(choose(options,'B3',cp,1,{channel:'direto',destination:null}),null);
 assert.equal(choose(options,'B3',cp,2,shopee),null);
});
test('no blind selection for missing identity, inactive method, duplicated rules, zero or other presentation',()=>{
 assert.equal(choose(options,'B2',null,1,shopee),null);
 assert.equal(choose(options,'B3','other-cp',1,shopee),null);
 assert.equal(choose(options,'B2',cp,0,shopee),null);
 assert.equal(choose([old,zero],'B2',cp,1,shopee),null);
 assert.equal(choose([...options,{...b3,id:'duplicate'}],'B3',cp,1,shopee),null);
});
