import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FINANCE_BUSINESS_PATH } from '@/lib/financial/financialNavigation';
import { Building2, TrendingUp, Coins, PlusCircle, Factory, LayoutDashboard, ArrowRight } from 'lucide-react';
import { FinanceAdminCard } from '@/components/financial/FinanceAdminCard';
import { FamilyFinancialCard } from '@/components/financial/FamilyFinancialCard';
import { PersonalFinancialCard } from '@/components/financial/PersonalFinancialCard';
import { MobileHeader } from '@/components/ui/mobile-header';

const models = [
 { title: 'Investimentos', description: 'Patrimônio, aportes e rendimentos', icon: TrendingUp },
 { title: 'Outras rendas', description: 'Atividades e receitas complementares', icon: Coins },
 { title: 'Nova empresa', description: 'Reutilização do modelo empresarial', icon: Building2 },
 { title: 'Consolidado', description: 'Visões autorizadas sem dupla contagem', icon: LayoutDashboard },
 { title: 'Criar operação', description: 'Escolher um modelo financeiro', icon: PlusCircle },
] as const;

// E02.1: personal read-only pilot uses the existing scoped position engine.
// The existing company route and future model previews remain unchanged.
export default function FinancialContextCentral() {
 const [personalRevision,setPersonalRevision]=useState(0);
 return <div className="min-h-screen bg-background">
  <MobileHeader title="Central Financeira" showBack />
  <main className="container mx-auto max-w-5xl space-y-5 p-4">
   <header><h1 className="text-2xl font-semibold tracking-tight">Suas operações financeiras</h1><p className="text-sm text-muted-foreground">Selecione a operação financeira que deseja utilizar. Os demais modelos serão liberados conforme a implantação.</p></header>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <Link to={FINANCE_BUSINESS_PATH} className="group rounded-xl border bg-card p-5 shadow-sm transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
     <Factory className="mb-3 h-7 w-7 text-emerald-600" aria-hidden="true"/>
     <h2 className="font-semibold">Amor de Família</h2>
     <p className="mt-1 text-sm text-muted-foreground">Financeiro empresarial existente</p>
     <span className="mt-4 inline-flex items-center gap-2 text-sm font-medium">Abrir Financeiro <ArrowRight className="h-4 w-4" aria-hidden="true"/></span>
    </Link>
    <PersonalFinancialCard key={personalRevision} />
    <FinanceAdminCard onChanged={()=>setPersonalRevision(v=>v+1)} />
    <FamilyFinancialCard onContextChanged={()=>setPersonalRevision(v=>v+1)} />
    {models.map(({title,description,icon:Icon})=><article key={title} className="rounded-xl border bg-card p-5">
      <Icon className="mb-3 h-7 w-7 text-muted-foreground" aria-hidden="true"/>
      <h2 className="font-semibold">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <p className="mt-4 text-xs text-muted-foreground">Modelo previsto · ainda não habilitado</p>
    </article>)}
   </div>
   <p className="text-xs text-muted-foreground">As operações são separadas por contexto e autorização. A operação empresarial mantém sua própria rota.</p>
  </main>
 </div>;
}
