// Read-only, bounded, deterministic Shopee mapping catalog loader.
// Supabase/PostgREST may cap each request to 1000 rows; all pages must be read.
// Never partially recognize an order when a page or component fails.
const PAGE_SIZE = 200;
const MAX_MAPPINGS = 2000;
const MAX_COMPONENTS = 20000;
const COMPONENT_BATCH = 80;

async function allPages(makeQuery, max, errorCode) {
  const rows = [];
  for (let offset=0; offset<=max; offset+=PAGE_SIZE) {
    let response;
    try { response = await makeQuery().range(offset,offset+PAGE_SIZE-1); }
    catch { return {error:errorCode}; }
    if (response?.error || !Array.isArray(response?.data)) return {error:errorCode};
    // Detect backend cap/truncation by continuing on full pages.
    if (rows.length+response.data.length>max) return {error:errorCode};
    rows.push(...response.data);
    if (response.data.length<PAGE_SIZE) return {rows};
  }
  return {error:errorCode};
}

// The protected D11 receipt contains exactly the order being reconciled.
// Keep ALL models of every referenced Item (not just the matching Model):
// their presence is the Hub's authoritative veto of unsafe legacy fallback.
// Keep incomplete official identities and all legacy mappings conservatively.
// Unknown/malformed scope deliberately retains the complete catalog.
function relevantItemIds(orderItems) {
  if (!Array.isArray(orderItems) || !orderItems.length) return null;
  const ids=new Set();
  for (const item of orderItems) {
    const v=item?.item_id;
    if (!['string','number'].includes(typeof v) ||
        (typeof v==='number' && !Number.isSafeInteger(v)) ||
        !/^[0-9]+$/.test(String(v).trim())) return null;
    ids.add(String(v).trim());
  }
  return ids;
}

export async function readShopeeScopedMappingCatalog(core, channelAccountId, marketplaceAccount, {orderItems=null}={}) {
  if (!channelAccountId || !marketplaceAccount) return {error:'intake_mapping_read_failed'};
  const select='id,marketplace,marketplace_account,external_item_key,external_item_id,external_model_id,product_id,variant_id,physical_multiplier,channel_account_id';
  const [scoped,legacy]=await Promise.all([
    allPages(() => core.from('marketplace_product_mappings').select(select)
    .eq('marketplace','shopee').eq('channel_account_id',channelAccountId)
    .order('id',{ascending:true}),MAX_MAPPINGS,'intake_mapping_read_failed'),
    allPages(() => core.from('marketplace_product_mappings').select(select)
    .eq('marketplace','shopee').is('channel_account_id',null)
    .eq('marketplace_account',marketplaceAccount)
    .order('id',{ascending:true}),MAX_MAPPINGS,'intake_mapping_read_failed'),
  ]);
  if (scoped.error)return scoped;
  if (legacy.error)return legacy;
  const mappingById=new Map();
  for(const m of [...scoped.rows,...legacy.rows]){
    if(!m?.id || mappingById.has(String(m.id)))return {error:'intake_mapping_catalog_ambiguous'};
    mappingById.set(String(m.id),m);
    if(mappingById.size>MAX_MAPPINGS)return {error:'intake_mapping_catalog_too_large'};
  }
  // Complete header pagination and ambiguity/size checks above are unchanged.
  // Only narrow the expensive component/physical expansion, after reading
  // the complete account catalog. Legacy callers omit orderItems.
  const relevant=relevantItemIds(orderItems);
  if(relevant) for(const [id,m] of mappingById) {
    const item=String(m.external_item_id??'').trim();
    const model=String(m.external_model_id??'').trim();
    if(item && model && !relevant.has(item)) mappingById.delete(id);
  }
  const componentsByMapping=new Map();
  let componentTotal=0;
  const ids=[...mappingById.keys()];
  // Independent component batches: bounded concurrency preserves pagination,
  // deterministic assembly and the existing fail-closed limits.
  const chunks=[];
  for(let offset=0;offset<ids.length;offset+=COMPONENT_BATCH)
    chunks.push(ids.slice(offset,offset+COMPONENT_BATCH));
  for(let offset=0;offset<chunks.length;offset+=4){
    const results=await Promise.all(chunks.slice(offset,offset+4).map(chunk=>
      allPages(()=>core.from('marketplace_product_mapping_items')
        .select('id,mapping_id,product_id,variant_id,physical_multiplier,position')
        .in('mapping_id',chunk).order('id',{ascending:true}),
        MAX_COMPONENTS,'intake_mapping_component_read_failed')));
    for(const result of results){
      if(result.error)return result;
      componentTotal+=result.rows.length;
      if(componentTotal>MAX_COMPONENTS)return {error:'intake_mapping_component_read_failed'};
      for(const row of result.rows){
        const id=String(row?.mapping_id ?? '');
        if(!mappingById.has(id))return {error:'intake_mapping_component_read_failed'};
        const list=componentsByMapping.get(id)??[];
        list.push(row);
        componentsByMapping.set(id,list);
      }
    }
  }
  return {mappings:[...mappingById.values()].map(m=>({...m,
    components:(componentsByMapping.get(String(m.id))??[])
      .sort((a,b)=>Number(a.position)-Number(b.position)||String(a.id).localeCompare(String(b.id)))}))};
}
