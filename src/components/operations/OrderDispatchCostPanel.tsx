import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/integrations/supabase/client';
import {useDispatchHybrid} from '@/hooks/useDispatchHybrid';
import {useOrderDispatchCost} from '@/hooks/useOrderDispatchCost';
import type {Order} from '@/hooks/useOrders';
import {DISPATCH_CATEGORY_NAME, DISPATCH_MODE_LABELS, resolveDispatchApplicability} from '@/lib/economic-engine/b4Dispatch';
import {formatCurrency} from '@/lib/utils';

const pendingLabel={
  pickup:'Retirada informada: não gera deslocamento previsto. Não confirma custo zero.',
  candidate:'Destino com possibilidade de deslocamento da empresa.',
  verify:'O destino não informa se a empresa fez o deslocamento.',
  unknown:'Destino sem indicação suficiente de deslocamento.',
  no_company_trip:'Retirada por terceiro prevista; não gera deslocamento próprio previsto. Não comprova custo zero.',
};

export function OrderDispatchCostPanel({order}:{order:Order}) {
  const date=order.delivery_date||order.due_date||order.order_date||null;
  const destination=order.operational_destination??null;
  const accountId=order.channel_account_id??null;
  const open=order.status!=='cancelado'&&['todo','preparing'].includes(order.operational_status??'');
  const account=useQuery({
    queryKey:['order-dispatch-account',accountId],
    enabled:!!accountId&&open&&(!destination||destination==='marketplace_logistica'),
    queryFn:async({signal})=>{
      const {data,error}=await (supabase as any).from('channel_accounts')
        .select('id,is_active,dispatch_default_mode,platform:digital_platforms!channel_accounts_platform_id_fkey(is_active,dispatch_default_mode)').eq('id',accountId).abortSignal(signal).maybeSingle();
      if(error) throw error;
      return data as {id:string;is_active:boolean;dispatch_default_mode:unknown;platform:{is_active:boolean;dispatch_default_mode:unknown}|null}|null;
    },
  });
  const applicability=resolveDispatchApplicability({destination,
    orderMode:order.operational_destination_details?.dispatch_mode,
    accountMode:account.data?.dispatch_default_mode,
    accountActive:!account.isError&&account.data?.id===accountId&&account.data?.is_active===true,
    platformMode:account.data?.platform?.dispatch_default_mode,platformActive:account.data?.platform?.is_active,
    operationalStatus:order.operational_status,orderStatus:order.status,
  });
  const finalized=order.operational_status==='finalized'&&order.status!=='cancelado';
  const finalizedRead=useQuery({queryKey:['dispatch-finalized-date',order.id],enabled:finalized,queryFn:async({signal})=>{
    const {data,error}=await (supabase as any).from('order_separation').select('finalized_at').eq('order_id',order.id).eq('separation_status','finalized').abortSignal(signal).maybeSingle();
    if(error)throw error;return data?.finalized_at?new Date(data.finalized_at).toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7):'';
  }});
  const hybrid=useDispatchHybrid(finalizedRead.data??'',finalized);
  const estimateRows=hybrid.data?.report?[...hybrid.data.report.month.rows,...hybrid.data.report.routeGroups.flatMap(g=>g.pool.rows)].filter(r=>r.id===order.id):[];
  const estimates=estimateRows.filter(r=>r.amountCents!==null);
  const reference=estimates.length?estimates.reduce((sum,r)=>sum+(r.amountCents??0),0)/100:null;
  const evidence=useOrderDispatchCost(order.id,date,destination);
  const result=evidence.data;
  return <div className="rounded border p-2 space-y-1 text-sm">
    <strong>B4 · Deslocamento para expedição</strong>
    {applicability.source==='account_default'&&applicability.mode&&<p>
      Modalidade prevista pelo padrão da conta: <strong>{DISPATCH_MODE_LABELS[applicability.mode]}</strong>.
    </p>}
    {applicability.source==='platform_default'&&applicability.mode&&<p>Modalidade prevista pelo padrão da plataforma: <strong>{DISPATCH_MODE_LABELS[applicability.mode]}</strong>.</p>}
    {applicability.source==='order_destination'&&applicability.mode&&<p>Modalidade pelo destino: <strong>{DISPATCH_MODE_LABELS[applicability.mode]}</strong>.</p>}
    {applicability.source==='order_mode'&&applicability.mode&&<p>Modalidade informada no pedido: <strong>{DISPATCH_MODE_LABELS[applicability.mode]}</strong>.</p>}
    {account.isError&&open&&!destination&&applicability.source==='unresolved'&&<p className="text-muted-foreground">Padrão da conta indisponível; não será presumido deslocamento.</p>}
    {evidence.isLoading?<p>Consultando o Financeiro…</p>:evidence.isError?<p>Não apurado: não foi possível conferir o Financeiro.</p>:<>
      {result?.amount!=null?<p>Custo pago vinculado ao pedido: <strong>{formatCurrency(result.amount)}</strong>.</p>
        :<p>Não apurado. {pendingLabel[applicability.eligibility]}</p>}
      {result?.pending&&<p className="text-muted-foreground">Há despesa vinculada ainda sem baixa integral conferida ou com vínculo inconsistente.</p>}
      {!result?.configured&&<p className="text-muted-foreground">Categoria {DISPATCH_CATEGORY_NAME} não disponível no Financeiro.</p>}
      {result?.periodPaid!=null&&result.period&&<p className="text-muted-foreground">
        Total pago na categoria em {result.period.start.slice(5,7)}/{result.period.start.slice(0,4)}: {formatCurrency(result.periodPaid)}. Referência do mês, não é somada ao pedido.
      </p>}
      {!!result?.facts.length&&<ul className="text-xs text-muted-foreground">
        {result.facts.map(f=><li key={f.entryId}>Origem: {f.entryId} · baixa em {f.paidDates.map(date=>date.split('-').reverse().join('/')).join(', ')}</li>)}
      </ul>}
    </>}
    {finalized&&<div className="border-t pt-2"><strong>Referência do rateio gerencial</strong><p>{hybrid.isFetching?'Consultando…':reference===null?'Não apurado':formatCurrency(reference)}</p><p className="text-xs text-muted-foreground">Referência do mês da finalização, separada de despesa vinculada e frete. Pode estar parcial e não constitui custo realizado.</p></div>}
    <p className="text-xs text-muted-foreground">Leitura automática, separada do frete. Não cria lançamento nem bloqueia a expedição.</p>
  </div>;
}
