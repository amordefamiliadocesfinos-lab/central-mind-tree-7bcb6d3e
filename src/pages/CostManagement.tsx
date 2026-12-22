import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { startOfMonth, endOfMonth } from 'date-fns';
import { Calculator, ArrowUpRight } from 'lucide-react';
import { MobileHeader } from '@/components/ui/mobile-header';
import { Button } from '@/components/ui/button';
import { FinancialPeriodPicker } from '@/components/financial/FinancialPeriodPicker';
import { EconomicCoveragePanel } from '@/components/financial/EconomicCoveragePanel';
import { IndustrialEvidencePanel } from '@/components/financial/IndustrialEvidencePanel';
import { SalesCostCoveragePanel } from '@/components/financial/SalesCostCoveragePanel';
import { StructuralEvidencePanel } from '@/components/financial/StructuralEvidencePanel';
import { PatrimonialStockEvidence } from '@/components/financial/PatrimonialStockEvidence';
import { ShopeeEconomicMotor } from '@/components/financial/ShopeeEconomicMotor';
import { ProductCostManagementPanel } from '@/components/financial/ProductCostManagementPanel';
import { DispatchPeriodCostPanel } from '@/components/financial/DispatchPeriodCostPanel';
import { COST_BLOCK_GUIDE, costArea, costManagementPath, type CostArea } from '@/lib/financial/costManagementNavigation';

const areas: {id:CostArea;name:string;description:string}[]=[
  {id:'orders',name:'Pedidos e cobertura',description:'Previsões congeladas, comparações e cobertura B1–B7; métricas reais de preparação.'},
  {id:'industrial',name:'Produto e fabricação',description:'Referências de aquisição e fatos industriais. Consulte o cadastro original para corrigir a origem.'},
  {id:'commercial',name:'Logística e canais',description:'Fretes, deslocamento, repasses e atribuições financeiras; bases distintas, sem somá-las.'},
  {id:'structure',name:'Ocorrências e estrutura',description:'Ocorrências em todos os períodos; despesas estruturais candidatas por vencimento.'},
  {id:'capital',name:'Capital e estoque',description:'Evidências patrimoniais atuais; não constituem capital médio nem avaliação homologada.'},
  {id:'simulation',name:'Simulação e precificação',description:'Motor econômico Shopee existente. Resultados simulados não são custos realizados.'},
];

export default function CostManagement() {
  const [params]=useSearchParams();
  const area=costArea(params.toString());
  const [period,setPeriod]=useState({startDate:startOfMonth(new Date()),endDate:endOfMonth(new Date())});
  const [dispatchMonth,setDispatchMonth]=useState(()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7));
  const active=areas.find(a=>a.id===area)!;
  return <div className="min-h-screen bg-background">
    <MobileHeader title="Gestão de Custos" showBack backTo="/financeiro"/>
    <main className="mx-auto max-w-[1440px] px-4 py-5 pb-24 space-y-5">
      <header className="rounded-2xl border bg-card p-5 space-y-3">
        <div className="flex gap-3 items-center"><Calculator className="h-8 w-8 text-primary shrink-0"/><div>
          <p className="text-xs font-medium text-muted-foreground">Amor de Família · Gestão empresarial</p>
          <h1 className="text-xl sm:text-2xl font-semibold">Painel de Gestão de Custos B1–B9</h1>
        </div></div>
        <p className="text-sm text-muted-foreground">Uma visão transversal para investigar custos, conferir evidências e simular decisões. Os registros continuam nas suas origens; a consulta não gera lançamentos. As previsões do simulador mantêm seus controles existentes.</p>
        <div className="flex flex-wrap gap-2 text-xs">
          {['Previsto · configuração ou simulação','Observado · fonte identificada, pode ser parcial','Não apurado · dado ou critério ausente'].map(s=><span key={s} className="rounded-full border px-3 py-1">{s}</span>)}
        </div>
        <p className="text-sm font-medium">Margem realizada e resultado estrutural: não homologados enquanto faltarem evidências integrais e critérios de B8/B9.</p>
      </header>
      <section aria-label="Mapa dos blocos de custo" className="space-y-2">
        <div className="grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-9 gap-2">
          {COST_BLOCK_GUIDE.map(b=><Link key={b.id} to={costManagementPath(b.area)} className={`rounded-lg border p-2 hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary ${b.area===area?'border-primary bg-primary/5':'bg-card'}`}>
            <span className="block font-semibold text-primary">{b.id}</span><span className="block text-xs leading-tight">{b.title}</span>
          </Link>)}
        </div>
        <details className="rounded-lg border bg-card px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">Mapa de responsabilidades e critérios B1–B9</summary>
          <div className="grid gap-2 mt-3 sm:grid-cols-2 lg:grid-cols-3">{COST_BLOCK_GUIDE.map(b=><Link key={b.id} to={costManagementPath(b.area)} className="rounded-lg border p-3 space-y-1 hover:bg-muted">
            <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-sm">{b.id} · {b.title}</h2><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground"/></div>
            <p className="text-xs text-muted-foreground">{b.boundary}</p><p className="text-xs font-medium">Origem: {b.source}</p>
          </Link>)}</div>
        </details>
      </section>
      <nav aria-label="Áreas de gestão de custos" className="flex flex-wrap gap-2">
        {areas.map(a=><Button key={a.id} asChild variant={area===a.id?'default':'outline'} size="sm"><Link aria-current={area===a.id?'page':undefined} to={costManagementPath(a.id)}>{a.name}</Link></Button>)}
      </nav>
      <section aria-label={active.name} className="space-y-3">
        <h2 className="text-lg font-semibold">{active.name}</h2><p className="text-sm text-muted-foreground">{active.description}</p>
        {area==='orders'&&<EconomicCoveragePanel/>}
        {area==='industrial'&&<><div className="flex flex-wrap gap-2">{[['purchases','Compras'],['products','Produtos e custos'],['production','Fabricação']].map(([tab,label])=><Button key={tab} asChild variant="outline" size="sm"><Link to={'/operacoes?tab='+tab}>{label}</Link></Button>)}</div><ProductCostManagementPanel/><IndustrialEvidencePanel/></>}
        {area==='commercial'&&<><DispatchPeriodCostPanel month={dispatchMonth} onMonthChange={setDispatchMonth}/><SalesCostCoveragePanel/><Button asChild variant="outline" size="sm"><Link to="/financeiro">Abrir Financeiro empresarial</Link></Button></>}
        {area==='structure'&&<><FinancialPeriodPicker startDate={period.startDate} endDate={period.endDate} onChange={(start,end)=>{if(start&&end)setPeriod({startDate:start,endDate:end});}}/><StructuralEvidencePanel filters={period}/></>}
        {area==='capital'&&<><div className="rounded border p-3 text-sm"><strong>B9 · Não apurado</strong><p>Não aplicar percentual automático ao saldo de estoque ou à dívida. A base média de capital, a taxa, o período e o critério de incidência precisam ser validados.</p><Button asChild size="sm" variant="outline" className="mt-2"><Link to="/operacoes?tab=inventory">Abrir Estoque</Link></Button></div><PatrimonialStockEvidence refreshToken="cost-management"/></>}
        {area==='simulation'&&<ShopeeEconomicMotor/>}
      </section>
    </main>
  </div>;
}
