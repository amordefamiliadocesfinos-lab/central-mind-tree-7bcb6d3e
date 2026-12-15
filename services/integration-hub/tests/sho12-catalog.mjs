// Offline only. Pipe the single JSON value from SHO_F12_CATALOGO.sql.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {attachMappingPhysicalCatalog} from '../../../supabase/functions/integration-core-bridge/mapping-physical-catalog.mjs';
import {mappingPhysicalBlocker} from '../src/shopee-mapping-physical-guard.mjs';

export async function auditCatalog(snapshot){
 const core={from:table=>({select:()=>({in:(key,ids)=>({
  limit:n=>({data:snapshot[table].filter(r=>ids.includes(r[key])).slice(0,n)})
 })})})};
 const counts=new Map(),key=m=>JSON.stringify([m.channel_account_id,m.external_item_id,m.external_model_id]);
 for(const m of snapshot.mappings)counts.set(key(m),(counts.get(key(m))??0)+1);
 const rows=[];
 for(const m of snapshot.mappings){
  const {mappings,error}=await attachMappingPhysicalCatalog(core,[m]);
  const item={itemId:m.external_item_id,modelId:m.external_model_id,quantity:1};
  const reason=error??(!m.channel_account_id||!item.itemId||!item.modelId?'incomplete_identity':
   counts.get(key(m))!==1?'duplicate_identity':
   mappingPhysicalBlocker(item,mappings[0],{channelAccountId:m.channel_account_id}));
  rows.push({account:m.channel_account_id,item:item.itemId,model:item.modelId,
   components:m.components?.length||1,review:reason??null});
 }
 return {checked:rows.length,accounts:new Set(rows.map(r=>r.account)).size,review:rows.filter(r=>r.review)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 console.log(JSON.stringify(await auditCatalog(JSON.parse(readFileSync(0,'utf8')))));
}
