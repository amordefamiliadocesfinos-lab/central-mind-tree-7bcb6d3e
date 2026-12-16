import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Wallet, FileInput, CreditCard, ArrowRightLeft, History, FolderOpen, Users, ShieldCheck, BarChart3, TrendingUp, TrendingDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MobileHeader } from '@/components/ui/mobile-header';
import { PersonalFinancialCard, type PersonalFinanceSection } from '@/components/financial/PersonalFinancialCard';
import { FamilyFinancialCard } from '@/components/financial/FamilyFinancialCard';
import { FinanceAdminCard } from '@/components/financial/FinanceAdminCard';
import { FINANCE_CENTRAL_PATH, FINANCE_MANAGEMENT_PATH, type FinancialContextKind } from '@/lib/financial/financialNavigation';

const personalSections = [
  {key:'overview',label:'Visão geral',icon:BarChart3,detail:'Posição registrada e contas'},
  {key:'analysis',label:'Fluxo de caixa e análises',icon:BarChart3,detail:'Movimentos realizados e projeção de compromissos'},
  {key:'receber',label:'Lançamentos a receber',icon:TrendingUp,detail:'Consultar e registrar recebíveis'},
  {key:'pagar',label:'Lançamentos a pagar',icon:TrendingDown,detail:'Consultar e registrar compromissos'},
  {key:'bank-import',label:'Extratos e conciliação',icon:FileInput,detail:'CSV, OFX e PDF autorizados'},
  {key:'card-import',label:'Cartões e importação',icon:CreditCard,detail:'Compras e faturas disponíveis'},
  {key:'transfers',label:'Transferências',icon:ArrowRightLeft,detail:'Conferência de operações existentes'},
  {key:'history',label:'Histórico e reversões',icon:History,detail:'Conforme os contratos atuais'},
  {key:'catalog',label:'Contas e categorias',icon:FolderOpen,detail:'Cadastros disponíveis'},
] as const;

export function FinancialContextWorkspace({kind,contextId}:{kind:FinancialContextKind;contextId:string}) {
  const [active,setActive]=useState<PersonalFinanceSection>('overview');
  const [authorizedContextName,setAuthorizedContextName]=useState('');
  useEffect(()=>{setAuthorizedContextName('');setActive('overview');},[contextId,kind]);
  const family=kind==='family';
  return <div className="financeiro-nucleo min-h-screen bg-[#f6f9ff] text-[#202124]">
    <MobileHeader title={family?'Financeiro familiar':'Financeiro pessoal'} showBack backTo={FINANCE_CENTRAL_PATH}/>
    <main className="financeiro-nucleo-main mx-auto max-w-[1580px] space-y-4 px-4 py-5">
      <header className="finux05-hero flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-[#e1e6ee] bg-gradient-to-r from-white via-[#f1f8ff] to-[#d8eaff] px-5 py-4 shadow-[0_10px_28px_-20px_rgba(60,64,67,0.35)]">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]">{family?<Users className="h-5 w-5"/>:<Wallet className="h-5 w-5"/>}</span>
          <div>
            <h1 className="text-xl font-semibold">{family?'Financeiro familiar':'Financeiro pessoal'}{authorizedContextName ? ` · ${authorizedContextName}` : ''}</h1>
            <p className="text-xs font-medium text-[#174ea6]">Painel Central · {authorizedContextName ? 'Contexto autorizado' : 'Verificando contexto'}</p>
            <p className="text-xs text-muted-foreground">{family?'Posição familiar autorizada, sem somar dados privados não compartilhados':'Ferramentas e posição exclusivamente do contexto pessoal autorizado'}</p>
          </div>
        </div>
        <Link className="inline-flex items-center gap-2 rounded-full border border-[#cdddf4] bg-white px-4 py-2 text-sm font-medium text-[#174ea6] hover:bg-[#e8f0fe]" to={FINANCE_CENTRAL_PATH}>
          <ArrowLeft className="h-4 w-4"/> Trocar operação
        </Link>
      </header>
      <div className="grid items-start gap-4 md:grid-cols-[225px_minmax(0,1fr)]">
        <nav aria-label="Áreas do contexto financeiro" className="space-y-3 rounded-[22px] border border-[#e1e6ee] bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-[#244d86]">Áreas do Financeiro</h2>
          {family ? <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-xl bg-[#1a73e8] px-3 py-3 text-sm font-medium text-white"><Users className="h-4 w-4"/> Posição familiar</div>
            <p className="text-xs text-muted-foreground">Somente saldos e contextos expressamente compartilhados. Outras operações familiares ainda não estão disponíveis.</p>
          </div> : <div className="space-y-2">
            {personalSections.map(({key,label,icon:Icon})=><Button key={key} type="button" variant={active===key?'default':'outline'}
              aria-current={active===key?'page':undefined}
              className={`h-auto min-h-10 w-full justify-start gap-2 whitespace-normal rounded-xl px-3 py-2 text-left text-xs ${active===key?'bg-[#1a73e8] text-white hover:bg-[#1769d6]':'border-[#dbe5f4] bg-white text-[#174ea6] hover:bg-[#eff6ff]'}`} onClick={()=>setActive(key)}>
              <Icon className="h-4 w-4 shrink-0"/>{label}
            </Button>)}
          </div>}
          <div className="border-t border-[#e1e6ee] pt-3">
            <Link to={FINANCE_MANAGEMENT_PATH} className="inline-flex items-center gap-2 text-xs font-medium text-[#174ea6] underline underline-offset-4">
              <ShieldCheck className="h-4 w-4"/> Contextos e autorizações
            </Link>
          </div>
        </nav>
        <section aria-label={family?'Posição familiar':'Operações financeiras pessoais'} className="min-w-0 space-y-3">
          {!family && active !== 'overview' && <p className="rounded-xl border border-[#dbe6f6] bg-white px-4 py-2 text-xs text-[#42618c]">
            {personalSections.find(item=>item.key===active)?.detail}. Os importadores, conciliações e cadastros permanecem sujeitos às permissões e confirmações originais.
          </p>}
          {family
            ? <FamilyFinancialCard key={contextId} contextId={contextId} positionOnly onContextChanged={()=>{}} onContextNameResolved={setAuthorizedContextName}/>
            : <PersonalFinancialCard key={contextId+':'+active} contextId={contextId} section={active} onContextNameResolved={setAuthorizedContextName}/>}
        </section>
      </div>
    </main>
  </div>;
}

export function FinancialContextManagement() {
  const [revision,setRevision]=useState(0);
  return <div className="min-h-screen bg-[#f6f9ff] text-[#202124]">
    <MobileHeader title="Gestão de contextos" showBack backTo={FINANCE_CENTRAL_PATH}/>
    <main className="mx-auto max-w-[1150px] space-y-4 p-4">
      <header className="rounded-[22px] border border-[#e1e6ee] bg-white p-5">
        <h1 className="text-2xl font-semibold">Contextos e autorizações</h1>
        <p className="mt-1 text-sm text-muted-foreground">Administração e compartilhamentos autorizados, separados da seleção de operações.</p>
        <Link to={FINANCE_CENTRAL_PATH} className="mt-3 inline-flex items-center gap-2 text-sm font-medium text-[#174ea6] underline"><ArrowLeft className="h-4 w-4"/> Voltar à Central Financeira</Link>
      </header>
      <div className="grid gap-4 lg:grid-cols-2">
        <FinanceAdminCard onChanged={()=>setRevision(v=>v+1)}/>
        <FamilyFinancialCard key={revision} onContextChanged={()=>setRevision(v=>v+1)}/>
      </div>
    </main>
  </div>;
}

export function InvalidFinancialContext() {
  return <div className="min-h-screen bg-[#f6f9ff] p-6">
    <h1 className="text-xl font-semibold">Contexto financeiro inválido</h1>
    <p className="my-3 text-sm text-muted-foreground">Selecione um contexto disponível na Central Financeira. Nenhuma operação foi realizada.</p>
    <Link className="text-sm font-medium text-[#174ea6] underline" to={FINANCE_CENTRAL_PATH}>Abrir Central Financeira</Link>
  </div>;
}
