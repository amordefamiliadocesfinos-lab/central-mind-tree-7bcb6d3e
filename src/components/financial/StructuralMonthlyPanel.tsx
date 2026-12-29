import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {useAuth} from '@/contexts/AuthContext';
import {useStructuralMonthly,setStructuralMonthlyPolicy} from '@/hooks/useStructuralMonthly';
import {B8_SALARY_CATEGORY,isStructuralOption} from '@/lib/economic-engine/b8Monthly';
import {formatCurrency} from '@/lib/utils';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
const money=(n:number|null)=>n===null?'Não apurado':formatCurrency(n/100);
export function StructuralMonthlyPanel({initialMonth}:{initialMonth:string}){
 const {appUser}=useAuth(),manager=appUser?.role?.trim().toLocaleUpperCase('pt-BR')==='ADMINISTRADOR';
 const [month,setMonth]=useState(initialMonth),[selected,setSelected]=useState<string[]>([]),[saving,setSaving]=useState(false),[search,setSearch]=useState(''),[page,setPage]=useState(0);
 const query=useStructuralMonthly(month,manager),client=useQueryClient(),data=query.data,report=data?.report,pool=data?.pool;
 const currentMonth=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Sao_Paulo'}).slice(0,7);
 useEffect(()=>{setMonth(initialMonth);setPage(0);},[initialMonth]);
 useEffect(()=>{setSelected(data?.rule?.parameters.categoryIds??[]);setPage(0);},[data?.rule?.id,month]);
 const categories=useMemo(()=>{const grouped=new Map<string,{name:string;eligible:number;review:number;count:number}>();for(const r of pool?.rows??[]){if(r.status==='outside')continue;const key=r.categoryId??'none',g=grouped.get(key)??{name:r.name,eligible:0,review:0,count:0};if(r.status==='eligible')g.eligible+=r.cents??0;else if(['missing_competence','salary_review','invalid'].includes(r.status))g.review+=r.cents??0;g.count++;grouped.set(key,g);}return [...grouped.values()];},[pool]);
 const groups=useMemo(()=>{const m=new Map<string,{channel:string;account:string;orders:number;known:number;revenue:number;allocation:number}>();for(const r of report?.rows??[]){const key=r.channel+'|'+r.account,g=m.get(key)??{channel:r.channel,account:r.account,orders:0,known:0,revenue:0,allocation:0};g.orders++;if(r.revenueCents!==null){g.known++;g.revenue+=r.revenueCents;}g.allocation+=r.amountCents??0;m.set(key,g);}return [...m.values()].sort((a,b)=>a.channel.localeCompare(b.channel)||a.account.localeCompare(b.account));},[report]);
 const filtered=(report?.rows??[]).filter(r=>[r.reference,r.channel,r.account,r.source].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 const save=async()=>{setSaving(true);try{await setStructuralMonthlyPolicy({driver:'commercial_revenue',categoryIds:selected});await client.invalidateQueries({queryKey:['structural-monthly']});toast.success('Categorias estruturais atualizadas.');}catch(e){toast.error(e instanceof Error?e.message:'Não foi possível atualizar.');}finally{setSaving(false);}};
 if(!manager)return <p className="text-xs text-muted-foreground">Rateio estrutural mensal disponível à gestão empresarial.</p>;
 return <section className="border rounded p-3 space-y-3 text-sm">
  <div className="flex justify-between gap-2"><h4 className="font-semibold">B8 · Rateio estrutural gerencial mensal</h4><Button size="sm" variant="outline" disabled={query.isFetching} onClick={()=>query.refetch()}>Atualizar</Button></div>
  <label className="block">Mês da competência<Input className="max-w-xs" type="month" value={month} onChange={e=>{setMonth(e.target.value);setPage(0);}}/></label>
  <p className="text-xs text-muted-foreground">Despesas estruturais da competência explícita. Receita comercial de mercadorias dos pedidos com data de venda no mês e conclusão operacional, não faturamento fiscal, repasse ou caixa. Preço dos itens após descontos comerciais identificados, sem frete repassado e antes de tarifas; descontos do pedido que a origem não comprova não são presumidos. Método gerencial, revisável; não grava custo realizado ou margem.</p>
  {query.isFetching?<p role="status">Consultando competências, vendas e folha salarial…</p>:query.isError?<p role="alert" className="text-destructive">Não foi possível conferir todas as fontes. Nenhum rateio será presumido.</p>:!data?.rule||!pool||!report?<p>Política não disponível neste mês. Não apurado.</p>:<>
   <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
    <div className="border rounded p-2">Estrutura gerencial · competência<strong className="block">{money(pool.total)}</strong></div>
    <div className="border rounded p-2">Receita comercial com fonte<strong className="block">{money(report.knownRevenue)}</strong><span className="text-xs">{report.complete?'Cobertura completa':'Subtotal parcial'}</span></div>
    <div className="border rounded p-2">Rateio gerencial<strong className="block">{money(report.allocated)}</strong></div>
    <div className="border rounded p-2">Saldo elegível não distribuído<strong className="block">{money(report.pending)}</strong></div>
   </div>
   <p>{report.knownCount} pedidos com base comparável · {report.pendingCount} sem base · {data.openOrders} ainda não concluídos no mês · {data.excludedLoss} perda(s) por avaria sem cobrança excluída(s).</p>
   <p className="text-xs">Política {data.rule.rule_version}: distribuição proporcional à receita comparável. Sem base para todos os pedidos concluídos, o pool não é distribuído entre apenas os conhecidos. Sem despesa elegível não se presume custo zero.</p>
   {pool.invalid&&<p role="alert">Há obrigação, categoria ou vínculo inválido. Pool pendente de revisão.</p>}
   <div className="grid sm:grid-cols-3 gap-2">
    <div className="border rounded p-2">Sem competência explícita (vencimento no mês)<strong className="block">{pool.missingCount?money(pool.missingCompetence):'Sem candidato'}</strong></div>
    <div className="border rounded p-2">Vínculos financeiros · competência explícita<strong className="block">{money(pool.salaryAlreadyAttributed)}</strong></div>
    <div className="border rounded p-2">Lançamentos salariais a revisar<strong className="block">{money(pool.salaryAwaitingReview)}</strong></div>
   </div>
   <p className="text-xs">Obrigações com vínculo direto ou fechamento salarial não entram novamente como despesa individual. Adiantamentos, cartões e saldo são formas de quitação, não apropriação industrial.</p>
   <h5 className="font-medium">Folha fixa e mão de obra por atividade · apropriação gerencial</h5>
   <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
    <div className="border rounded p-2">Previsão mensal fixa · cadastro<strong className="block">{money(pool.salary.forecastTotal)}</strong></div>
    <div className="border rounded p-2">Folha fixa confirmada na competência<strong className="block">{money(pool.salary.hasFixed?pool.salary.confirmedFixed:null)}</strong></div>
    <div className="border rounded p-2">Parte operacional (referência)<strong className="block">{money(pool.salary.hasFixed?pool.salary.operational:null)}</strong></div>
    <div className="border rounded p-2">Saldo fixo na estrutura (provisório)<strong className="block">{money(pool.salary.hasFixed?pool.salary.structure:null)}</strong></div>
   </div>
   <p className="text-xs">Estrutura sem folha: {money(pool.nonPayrollTotal)}. Folha por produção confirmada: {money(pool.salary.production)}. O B8 incorpora somente o saldo da remuneração fixa; a atividade mensurada é referência econômica, não pagamento adicional. Sem métrica identificada, o fixo permanece provisoriamente na estrutura. Tempo de separação sem vínculo pessoal não prova apropriação salarial. Não somar novamente uma estimativa de mão de obra como custo realizado. <Link className="underline" to="/financeiro?custos=1&area=orders">Consultar referência B3 de mão de obra da preparação</Link>.</p>
   {pool.salary.pending>0&&<p role="alert">{pool.salary.pending} origem(ns) salarial(is) em conflito. Rateio pendente.</p>}
   {pool.salary.excess>0&&<p role="alert">Referência operacional acima da remuneração fixa: {money(pool.salary.excess)}. Excedente não representa salário extra; revisar métrica.</p>}
   <details className="border rounded p-2"><summary className="cursor-pointer font-medium">Detalhes por pessoa e quinzena</summary>
   <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Pessoa / competência</th><th>Remuneração confirmada</th><th>Referência de atividade</th><th>Saldo B8</th></tr></thead><tbody>{pool.salary.rows.map(r=><tr key={r.closing_id+'|'+r.contact_id} className="border-t"><td>{r.name}<br/>{r.competence_start} · {r.mode==='fixed'?'Fixo':'Produção'}{!r.valid?' · Revisar':''}</td><td>{money(r.valid?r.grossCents:null)}</td><td>{r.source_count?money(r.referenceCents):'Sem medição'}</td><td>{money(r.structure)}</td></tr>)}</tbody></table></div>
   <p className="text-xs mt-2">Previsão por pessoa (cadastro salarial vigente): {pool.salary.forecast.map(f=>f.name+': '+money(f.cents)).join(' · ')||'Não apurada'}. Ajustes de salário permanecem no cadastro salarial do Financeiro e valores por processo no cadastro de processos; este painel não cria lançamentos nem contratos. A previsão não entra no rateio como realizada.</p></details>
   {month===currentMonth&&<details className="border rounded p-2"><summary className="cursor-pointer font-medium">Ajustar categorias de estrutura (gestão)</summary>
    <p className="text-xs my-2">A nova versão vale a partir do mês corrente. Não muda a categoria de nenhum lançamento. A folha fixa confirmada é consumida automaticamente, independentemente da seleção; a categoria Salários somente habilita lançamentos avulsos indiretos, sem vínculo, por competência. Não inclui resíduos já vinculados.</p>
    <div className="grid sm:grid-cols-2 gap-2">{data.categories.filter(c=>isStructuralOption(c)||selected.includes(c.id)).map(c=><label key={c.id} className="flex items-center gap-2"><input type="checkbox" checked={selected.includes(c.id)} disabled={!isStructuralOption(c)&&!selected.includes(c.id)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,c.id]:ids.filter(id=>id!==c.id))}/>{c.name}{c.id===B8_SALARY_CATEGORY?' (somente lançamento avulso indireto)':''}</label>)}</div>
    <Button className="mt-2" size="sm" disabled={saving||!selected.length} onClick={()=>void save()}>Salvar categorias</Button>
   </details>}
   <h5 className="font-medium">Categorias da competência e pendências</h5>
   <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>Categoria</th><th>Obrigações</th><th>Estrutura elegível</th><th>Valor a revisar*</th></tr></thead><tbody>{categories.map(g=><tr key={g.name} className="border-t"><td>{g.name}</td><td>{g.count}</td><td>{g.eligible?money(g.eligible):'—'}</td><td>{g.review?money(g.review):'—'}</td></tr>)}</tbody></table></div>
   <p className="text-xs">*Não somar a elegível; ausências, competência pendente e folha sem vínculo exigem classificação.</p>
   <h5 className="font-medium">Por canal e conta</h5>
   <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Canal</th><th>Conta</th><th>Pedidos com fonte / total</th><th>Receita comercial parcial</th><th>Estrutura alocada</th></tr></thead><tbody>{groups.map(g=><tr key={g.channel+'|'+g.account} className="border-t"><td>{g.channel}</td><td>{g.account}</td><td>{g.known}/{g.orders}</td><td>{money(g.known?g.revenue:null)}</td><td>{money(report.allocated===null?null:g.allocation)}</td></tr>)}</tbody></table></div>
   <h5 className="font-medium">Por pedido</h5>
   <Input placeholder="Buscar pedido, canal ou conta" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
   <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr><th>Pedido</th><th>Fonte</th><th>Receita referência</th><th>Rateio B8</th></tr></thead><tbody>{filtered.slice(page*20,page*20+20).map(r=><tr key={r.id} className="border-t"><td>{r.reference}<br/>{r.account}</td><td>{r.source}</td><td>{money(r.revenueCents)}</td><td>{money(r.amountCents)}</td></tr>)}</tbody></table></div>
   {filtered.length>20&&<div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={!page} onClick={()=>setPage(p=>p-1)}>Anterior</Button>{page+1}/{Math.ceil(filtered.length/20)}<Button size="sm" variant="outline" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div>}
  </>}
 </section>;
}
