import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Users, Factory, ArrowRight, ShieldCheck, Wallet } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { readPersonalContexts } from '@/lib/financial/contextPositionSource';
import { type PersonalContext } from '@/lib/financial/personalContextCatalog';
import { FINANCE_BUSINESS_PATH, financialContextPath, FINANCE_MANAGEMENT_PATH } from '@/lib/financial/financialNavigation';
import { MobileHeader } from '@/components/ui/mobile-header';

type FamilyContext = { id: string; name: string; model: 'family'; access_level: 'owner'|'editor'|'viewer' };
type FamilyAccess = { actor_id: string; contexts: Array<FamilyContext | {id:string;name:string;model:'personal';access_level:string}>; shares: unknown[] };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Central = seleção. A autenticação e a autorização continuam nas consultas existentes do FIN-MC.
export default function FinancialContextCentral() {
  const [personal, setPersonal] = useState<PersonalContext[] | null>(null);
  const [families, setFamilies] = useState<FamilyContext[] | null>(null);
  const [personalError, setPersonalError] = useState(false);
  const [familyError, setFamilyError] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const {data:{subscription}} = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        setPersonal(null); setFamilies(null); setPersonalError(false); setFamilyError(false);
        setRevision(value => value + 1);
      }
    });
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setPersonal(null); setFamilies(null); setPersonalError(false); setFamilyError(false);
    readPersonalContexts(controller.signal)
      .then(rows => { if (!controller.signal.aborted) setPersonal(rows); })
      .catch(() => { if (!controller.signal.aborted) setPersonalError(true); });
    (supabase as any).rpc('fin_mc_family_access_v1')
      .then(({data,error}:{data:FamilyAccess|null;error:unknown}) => {
        if (controller.signal.aborted) return;
        if (error || !data || !uuid.test(data.actor_id) || !Array.isArray(data.contexts)) throw Error('invalid context list');
        const rows = data.contexts.filter((c):c is FamilyContext => (
          c?.model==='family' && uuid.test(c.id) && typeof c.name === 'string' && Boolean(c.name.trim())
          && ['owner','editor','viewer'].includes(c.access_level)
        ));
        setFamilies(rows);
      })
      .catch(() => { if (!controller.signal.aborted) setFamilyError(true); });
    return () => controller.abort();
  }, [revision]);

  const card = 'group flex min-h-[172px] flex-col rounded-[20px] border border-[#dce6f4] bg-white p-5 shadow-[0_10px_25px_-22px_rgba(23,78,166,.45)] transition-colors hover:border-[#9ec4f2] hover:bg-[#f8fbff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8]';

  return <div className="min-h-screen bg-[#f6f9ff] text-[#202124]">
    <MobileHeader title="Central Financeira" showBack />
    <main className="mx-auto max-w-[1160px] space-y-5 px-4 py-6">
      <header className="rounded-[24px] border border-[#e1e6ee] bg-gradient-to-r from-white via-[#f2f8ff] to-[#d9ecff] p-6">
        <div className="flex items-center gap-3"><span className="rounded-xl bg-[#e8f0fe] p-3 text-[#1a73e8]"><Wallet className="h-6 w-6"/></span>
          <div><h1 className="text-2xl font-semibold">Suas operações financeiras</h1>
            <p className="text-sm text-muted-foreground">Selecione um contexto autorizado para entrar no respectivo Financeiro.</p>
          </div>
        </div>
      </header>
      <section aria-label="Contextos financeiros disponíveis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link className={card} to={FINANCE_BUSINESS_PATH}>
          <span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]"><Factory className="h-6 w-6"/></span>
          <h2 className="font-semibold">Amor de Família</h2>
          <p className="mt-1 text-sm text-muted-foreground">Empresarial · Financeiro existente</p>
          <span className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-medium text-[#174ea6]">Abrir Financeiro <ArrowRight className="h-4 w-4"/></span>
        </Link>
        {personal?.map(ctx => <Link key={ctx.id} className={card} to={financialContextPath('personal',ctx.id)}>
          <span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#e7f9f0] text-[#168455]"><Wallet className="h-6 w-6"/></span>
          <h2 className="font-semibold">{ctx.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">Pessoal · Contexto autorizado</p>
          <span className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-medium text-[#174ea6]">Abrir Financeiro <ArrowRight className="h-4 w-4"/></span>
        </Link>)}
        {families?.map(ctx => <Link key={ctx.id} className={card} to={financialContextPath('family',ctx.id)}>
          <span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#f0ebff] text-[#7152bc]"><Users className="h-6 w-6"/></span>
          <h2 className="font-semibold">{ctx.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">Familiar · Visão autorizada</p>
          <span className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-medium text-[#174ea6]">Abrir visão familiar <ArrowRight className="h-4 w-4"/></span>
        </Link>)}
      </section>
      {(personal===null&&!personalError || families===null&&!familyError)&&<p role="status" className="text-sm text-muted-foreground">Consultando contextos autorizados…</p>}
      {(personalError||familyError)&&<p role="alert" className="text-sm text-amber-700">Parte do catálogo não pôde ser consultada. Contextos sem autorização confirmada não são exibidos.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e1e6ee] pt-4">
        <p className="text-xs text-muted-foreground">Cada contexto mantém seus próprios dados, regras e permissões. A Central não executa operações financeiras.</p>
        <Link to={FINANCE_MANAGEMENT_PATH} className="inline-flex items-center gap-2 text-sm font-medium text-[#174ea6] underline underline-offset-4"><ShieldCheck className="h-4 w-4"/> Gerenciar contextos e autorizações</Link>
      </div>
    </main>
  </div>;
}
