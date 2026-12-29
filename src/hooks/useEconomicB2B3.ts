import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  buildConfiguredBlockComponents,
  configurationOccurrencesForScope,
  matchesEconomicConfigurationScope,
  type EconomicConfiguration,
  type EconomicConfigurationLine,
} from '@/lib/economic-engine/configuration';
import { PREPARATION_ESTIMATE_ID, buildPreparationEstimate, preparationEstimateConfiguration, SHIPPING_RESOURCE_PRODUCTS, type PreparationResource, type PreparationEstimateInput } from '@/lib/economic-engine/preparationEstimate';
import { composeEconomicResult } from '@/lib/economic-engine/composer';
import { acquisitionReference, type Acquisition } from '@/lib/financial/industrialEvidence';

import { catalogCostCandidates } from '@/lib/economic-engine/costReference';
import { preferredPresentationConfiguration,pendingMatrixB3Costs,matrixShippingFamily,matrixProductLabelCode,hasConvertedTapeLine,PREPARATION_PRINT_ENGINE,PREPARATION_PRINT_RULE,resolvePrintReference,currentPrintDate,type PrintPolicyRow } from '@/lib/economic-engine/presentationDefaults';

const db = supabase as any;

type ConfigurationRow = {
  id: string;
  block: 'B2' | 'B3';
  product_id: string;
  variant_id: string | null;
  commercial_presentation_id: string | null;
  code: string;
  name: string;
  is_active: boolean;
  is_zero_confirmed: boolean;
  notes: string | null;
};

type ConfigurationComponentRow = {
  id: string;
  configuration_id: string;
  component_product_id: string;
  component_variant_id: string | null;
  subcategory: string | null;
  quantity: number;
  incidence: 'I-A' | 'I-P' | 'I-V' | 'I-H' | 'I-E' | 'I-Q';
  notes: string | null;
  component?: { id: string; name: string; unit: string | null; cost: number | null; is_active: boolean; variation_mode: string } | null;
  component_variant?: { id: string; variant_name: string; unit: string | null; cost_override: number | null; is_active: boolean; product_id: string } | null;
};

type PurchaseRow = Acquisition;

function toConfiguration(row: ConfigurationRow): EconomicConfiguration {
  return {
    id: row.id,
    block: row.block,
    code: row.code,
    name: row.name,
    isZeroConfirmed: row.is_zero_confirmed,
    productId: row.product_id,
    variantId: row.variant_id,
    commercialPresentationId: row.commercial_presentation_id,
    notes: row.notes,
  };
}

export function useEconomicB2B3(
  productId: string | null,
  variantId: string | null,
  commercialPresentationId: string | null,
  effectiveAt: string | null,
  b2ConfigurationId: string | null,
  b3ConfigurationId: string | null,
  commercialQuantityQ: number,
  volumeCount: number | null = null,
  estimate?: {input:PreparationEstimateInput;physicalQty:number},
  kitComponentVariantIds?: readonly string[],
  autoSuggestion?: { channel: string|null|undefined; destination: string|null|undefined; physicalPerPresentation:number|null },
  presentationOnly = false,
) {
  const kitVariantKey = kitComponentVariantIds?.join(',') ?? null;
  const identityKey = JSON.stringify([productId, variantId, commercialPresentationId, kitVariantKey, presentationOnly]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configurations, setConfigurations] = useState<ConfigurationRow[]>([]);
  const [configurationComponents, setConfigurationComponents] = useState<ConfigurationComponentRow[]>([]);
  const [shippingRows,setShippingRows] = useState<any[]>([]);
  const [excludedResources,setExcludedResources] = useState<Set<string>>(new Set());
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [printPolicies,setPrintPolicies]=useState<PrintPolicyRow[]>([]);

  useEffect(() => {
    if (!productId) {
      setLoadedKey(null);
      setConfigurations([]);
      setConfigurationComponents([]);
      setPurchases([]);
      setPrintPolicies([]);
      setShippingRows([]);
      setExcludedResources(new Set());
      setError(null);
      return;
    }

    let cancelled = false;

    const load = async () => {
      setLoadedKey(null);
      setLoading(true);
      setError(null);

      const configurationResult = await db
        .from('economic_cost_configurations')
        .select('*')
        .eq('product_id', productId)
        .eq('is_active', true)
        .in('block', presentationOnly ? ['B2'] : ['B2', 'B3'])
        .order('block')
        .order('name');

      if (cancelled) return;
      if (configurationResult.error) {
        setError(configurationResult.error.message || 'Não foi possível carregar configurações B2/B3.');
        setLoading(false);
        return;
      }

      const proof={productId,physicalPerPresentation:autoSuggestion?.physicalPerPresentation};
      const shippingFamily=matrixShippingFamily({productId,physicalPerPresentation:autoSuggestion?.physicalPerPresentation},commercialPresentationId);
      const labelFamily=matrixProductLabelCode(proof,commercialPresentationId);
      const rows = ((configurationResult.data ?? []) as ConfigurationRow[]).filter((row) => {
        if (!matchesEconomicConfigurationScope(
          { block: row.block, code:row.code, variantId: row.variant_id, commercialPresentationId: row.commercial_presentation_id },
          { variantId, commercialPresentationId, isCompositeKit: kitVariantKey !== null },
        )) return false;
        if(row.code.startsWith('B2-MATRIZ-V11-ROTULO-'))return row.code===labelFamily;
        // The B3 fulfillment profile belongs to the order: choose exactly the
        // family verified from commercial scope, not every flavor/size profile.
        return !row.code.startsWith('B3-MATRIZ-V11-') ||
          (!!shippingFamily && row.code==='B3-MATRIZ-V11-'+shippingFamily);
      });

      const configurationIds = rows.map((row) => row.id);
      let componentRows: ConfigurationComponentRow[] = [];

      if (configurationIds.length > 0) {
        const componentsResult = await db
          .from('economic_cost_configuration_components')
          .select(`
            id,configuration_id,component_product_id,component_variant_id,subcategory,quantity,incidence,notes,
            component:products!economic_cost_configuration_component_component_product_id_fkey(id,name,unit,cost,is_active,variation_mode),
            component_variant:product_variants!economic_cost_configuration_component_component_variant_id_fkey(id,variant_name,unit,cost_override,is_active,product_id)
          `)
          .in('configuration_id', configurationIds)
          .order('sort_order');

        if (cancelled) return;
        if (componentsResult.error) {
          setError(componentsResult.error.message || 'Não foi possível carregar componentes B2/B3.');
          setLoading(false);
          return;
        }
        componentRows = (componentsResult.data ?? []) as ConfigurationComponentRow[];
      }

      // Read canonical catalogue and the actual BOM before offering additional resources.
      const [shipping,bom] = presentationOnly ? [{data:[],error:null},{data:[],error:null}] : await Promise.all([
        db.from('products').select('id,name,unit,cost,variation_mode,variants:product_variants(id,product_id,variant_name,unit,cost_override,is_active)').in('id',SHIPPING_RESOURCE_PRODUCTS).eq('is_active',true).eq('category','Embalagens').is('deleted_at',null),
        db.from('product_components').select('component_id,variant_id,product_variant_id').eq('product_id',productId),
      ]);
      if(cancelled)return;
      const resourceReadOk=!shipping.error&&!bom.error;
      // A supplemental catalogue read must not disable the established B2/B3 configuration flow.
      const verifiedShipping=resourceReadOk?(shipping.data??[]):[];
      const identity=(id:string,v:string|null)=>id+':'+(v??'base');
      const relevantVariants = new Set([variantId, ...(kitVariantKey?.split(',') ?? [])]);
      const excluded=new Set<string>((bom.data??[]).filter((line:any)=>line.product_variant_id===null||relevantVariants.has(line.product_variant_id)).map((line:any)=>identity(line.component_id,line.variant_id)));
      for(const row of componentRows)if(rows.some(c=>c.id===row.configuration_id&&c.block==='B2'))excluded.add(identity(row.component_product_id,row.component_variant_id));
      for (const relevantVariant of relevantVariants) excluded.add(identity(productId,relevantVariant));
      setShippingRows(verifiedShipping);
      setExcludedResources(excluded);
      const componentProductIds = Array.from(new Set([...componentRows.map((row) => row.component_product_id),...verifiedShipping.map((row:any)=>row.id)]));
      let purchaseRows: PurchaseRow[] = [];

      if (componentProductIds.length > 0) {
        const purchaseResult = await db
          .from('purchase_order_items')
          .select(`
            id,product_id,variant_id,unit_price,conversion_factor,stock_unit_label,presentation_snapshot,
            order:purchase_orders!purchase_order_items_purchase_order_id_fkey(status,billing_status,billed_at)
          `)
          .in('product_id', componentProductIds);

        if (cancelled) return;
        if (purchaseResult.error) {
          setError(purchaseResult.error.message || 'Não foi possível carregar custos dos componentes B2/B3.');
          setLoading(false);
          return;
        }
        purchaseRows = (purchaseResult.data ?? []) as PurchaseRow[];
      }

      const print= presentationOnly ? {data:[],error:null} : await db.from('economic_rule_versions').select('id,rule_version,effective_from,effective_to,parameters').eq('engine_key',PREPARATION_PRINT_ENGINE).eq('rule_key',PREPARATION_PRINT_RULE).eq('marketplace','all').eq('status','active').lte('effective_from',effectiveAt?.slice(0,10)??currentPrintDate()).or('effective_to.is.null,effective_to.gte.'+(effectiveAt?.slice(0,10)??currentPrintDate())).limit(2);
      if(cancelled)return;
      setPrintPolicies(print.error?[]:(print.data??[]));
      setConfigurations(rows);
      setConfigurationComponents(componentRows);
      setPurchases(purchaseRows);
      setLoadedKey(identityKey);
      setLoading(false);
    };

    void load();
    return () => { cancelled = true; };
  }, [productId, variantId, commercialPresentationId, kitVariantKey, identityKey, autoSuggestion?.physicalPerPresentation, presentationOnly, effectiveAt]);

  const resolved = useMemo(() => {
    if (loadedKey !== identityKey) return { b2Configurations: [], b3Configurations: [], preparationResources: [] as PreparationResource[], b2: null, b3: null, recommendedB2: null as string|null, recommendedB3: null as string|null, selectedB2: null as string|null, selectedB3: null as string|null };
    const b2Configurations = configurations.filter((row) => row.block === 'B2').map(toConfiguration);
    const b3Configurations = configurations.filter((row) => row.block === 'B3').map(toConfiguration);
    if(!presentationOnly && productId && estimate) b3Configurations.push(preparationEstimateConfiguration(productId,variantId));
    const recommendedB2 = autoSuggestion
      ? preferredPresentationConfiguration(b2Configurations,'B2',commercialPresentationId,commercialQuantityQ,autoSuggestion,{productId,physicalPerPresentation:autoSuggestion.physicalPerPresentation}) : null;
    const recommendedB3 = !presentationOnly && autoSuggestion
      ? preferredPresentationConfiguration(b3Configurations,'B3',commercialPresentationId,commercialQuantityQ,autoSuggestion,{productId,physicalPerPresentation:autoSuggestion.physicalPerPresentation}) : null;
    const selectedB2 = b2ConfigurationId === null && autoSuggestion ? recommendedB2 : b2ConfigurationId;
    const selectedB3 = b3ConfigurationId === null && autoSuggestion ? recommendedB3 : b3ConfigurationId;

    const preparationResources:PreparationResource[]=[];
    const cutoff=effectiveAt?effectiveAt.slice(0,10)+'T23:59:59.999Z':new Date().toISOString();
    for(const p of shippingRows){
      const variants=p.variation_mode==='sem_variacao'?[null]:p.variation_mode==='variacoes_fisicas'?(p.variants??[]).filter((v:any)=>v.is_active&&v.product_id===p.id):[];
      for(const v of variants){
        const key=p.id+':'+(v?.id??'base'), unit=v?.unit??p.unit;
        if(excludedResources.has(key)||unit!=='un')continue;
        const ref=acquisitionReference(purchases,p.id,v?.id??null,unit,cutoff);
        preparationResources.push({key,id:key,componentProductId:p.id,componentVariantId:v?.id??null,componentName:p.name,componentVariantName:v?.variant_name??null,unit,
          latestPurchase:ref?{source:'latest_purchase',unitCost:ref.cost,sourceId:ref.sourceId,occurredAt:purchases.find(x=>x.id===ref.sourceId)?.order?.billed_at??null}:null,
          ...catalogCostCandidates({productId:p.id,variantId:v?.id??null,unit,masterUnit:p.unit,masterCost:p.cost,variantCost:v?.cost_override})});
      }
    }
    const resolve = (configurationId: string | null, block: 'B2' | 'B3') => {
      if (!configurationId) return null;
      if(block==='B3' && configurationId===PREPARATION_ESTIMATE_ID && estimate && productId){
        const configuration=preparationEstimateConfiguration(productId,variantId);
        const components=buildPreparationEstimate(estimate.input,estimate.physicalQty,productId,variantId,preparationResources);
        return {configuration,components,composition:composeEconomicResult({components})};
      }
      const row = configurations.find((item) => item.id === configurationId && item.block === block);
      if (!row) return null;

      const lines: EconomicConfigurationLine[] = configurationComponents
        .filter((item) => item.configuration_id === row.id)
        .map((item) => {
          const p = item.component, v = item.component_variant;
          const identityValid = p?.is_active && p.id === item.component_product_id && (item.component_variant_id ? p.variation_mode === 'variacoes_fisicas' && v?.is_active && v.id === item.component_variant_id && v.product_id === p.id : p.variation_mode === 'sem_variacao');
          const unit = identityValid ? v?.unit ?? p?.unit ?? null : null;
          const reference = unit ? acquisitionReference(purchases, item.component_product_id, item.component_variant_id, unit, effectiveAt ? effectiveAt.slice(0, 10) + 'T23:59:59.999Z' : new Date().toISOString()) : null;
          const purchase = reference ? { unitCost: reference.cost, sourceId: reference.sourceId, occurredAt: purchases.find(p => p.id === reference.sourceId)?.order?.billed_at ?? null } : null;

          return {
            id: item.id,
            componentProductId: item.component_product_id,
            componentVariantId: item.component_variant_id,
            componentName: item.component?.name ?? 'Componente',
            componentVariantName: item.component_variant?.variant_name ?? null,
            unit,
            quantity: Number(item.quantity) || 0,
            incidence: item.incidence,
            subcategory: item.subcategory,
            latestPurchase: purchase ? {
              source: 'latest_purchase',
              unitCost: purchase.unitCost,
              occurredAt: purchase.occurredAt,
              sourceId: purchase.sourceId,
            } : null,
            ...catalogCostCandidates({productId:item.component_product_id,variantId:item.component_variant_id,unit,
              masterUnit:p?.unit,masterCost:p?.cost,variantCost:v?.cost_override}),
          };
        });

      const configuration = toConfiguration(row);
      // One simulated order; volumes are not inferred from item quantity.
      const occurrences = configurationOccurrencesForScope(block,commercialQuantityQ,volumeCount,presentationOnly||kitVariantKey!==null);
      const components = [
        ...buildConfiguredBlockComponents({ configuration, lines, occurrences }),
        ...pendingMatrixB3Costs(configuration,hasConvertedTapeLine(lines),{rate:resolvePrintReference(printPolicies,effectiveAt?.slice(0,10)??currentPrintDate()),lines}),
      ];
      const composition = composeEconomicResult({ components });
      return { configuration, components, composition };
    };

    return {
      b2Configurations,
      b3Configurations,
      preparationResources,
      recommendedB2,recommendedB3,selectedB2,selectedB3,
      b2: resolve(selectedB2, 'B2'),
      b3: presentationOnly ? null : resolve(selectedB3, 'B3'),
    };
  }, [
    configurations,
    configurationComponents,
    purchases, shippingRows, excludedResources, printPolicies,
    effectiveAt,
    b2ConfigurationId,
    b3ConfigurationId,
    commercialQuantityQ,
    volumeCount, loadedKey, identityKey, estimate, productId, variantId, kitVariantKey,
    autoSuggestion?.channel,autoSuggestion?.destination,autoSuggestion?.physicalPerPresentation,presentationOnly,
  ]);

  return { loading: loading || (!!productId && loadedKey !== identityKey && !error), error, ...resolved };
}
