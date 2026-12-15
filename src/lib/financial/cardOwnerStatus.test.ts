import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCardWriterStatus} from './cardOwnerStatus.ts';
const base={contract:'fin-e3-card-v1',account_id:'card',ready:false};
test('owner can use ordinary and owner review without legacy temporary grant',()=>assert.deepEqual(decodeCardWriterStatus({...base,ordinary_ready:true,owner_ready:true},'card'),{ordinary:true,legacyReview:false,ownerReview:true}));
test('legacy session remains compatible; never infers owner',()=>assert.deepEqual(decodeCardWriterStatus({...base,ready:true},'card'),{ordinary:true,legacyReview:true,ownerReview:false}));
test('reject stale account, malformed contract and error',()=>{for(const x of [decodeCardWriterStatus({...base,ordinary_ready:true,owner_ready:true},'other'),decodeCardWriterStatus({...base,contract:'wrong',ordinary_ready:true,owner_ready:true},'card'),decodeCardWriterStatus({...base,ordinary_ready:true,owner_ready:true},'card',new Error('network'))])assert.deepEqual(x,{ordinary:false,legacyReview:false,ownerReview:false});});
test('explicit negative ordinary status cannot be overridden by owner flag',()=>assert.deepEqual(decodeCardWriterStatus({...base,ordinary_ready:false,owner_ready:true},'card'),{ordinary:false,legacyReview:false,ownerReview:false}));
