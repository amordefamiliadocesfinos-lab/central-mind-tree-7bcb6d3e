import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2, CalendarIcon, Clock, User, AlertTriangle, X } from 'lucide-react';
import { format, parseISO, isBefore, startOfDay, addDays } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { clearCrmNextAction, completeCrmNextAction, CRM_TASK_SOURCE, setCrmNextAction } from '@/lib/crm/nextAction';
import { clearCrmReactivation, CRM_REACTIVATION_SOURCE, setCrmReactivation } from '@/lib/crm/reactivation';
import { hasConfirmedCrmTask, classifyCrmTaskDisplayStatus, type CrmTaskReadbackExpectation } from '@/lib/crm/attendanceCommandSafety';
import { crmAssignmentSelection, crmContinuityBasis, crmContinuityStillCurrent, crmContinuityFactsMatch, type CrmContinuityBasis, type CrmContinuityEvidence } from '@/lib/crm/continuityReview';

interface Task {
  id: string;
  title: string;
  status: string;
  scheduled_date: string | null;
  scheduled_time: string | null;
  due_date: string | null;
  assigned_to: string | null;
  contact_id: string | null;
  source: string | null;
  created_at: string;
}

interface AppUser { id: string; name: string; }

const PRESETS = [
  { label: 'Ligar amanhã', title: 'Ligar para o cliente', daysOffset: 1, time: '10:00' },
  { label: 'Enviar orçamento', title: 'Enviar orçamento', daysOffset: 0, time: null },
  { label: 'Cobrar retorno', title: 'Cobrar retorno', daysOffset: 2, time: '14:00' },
  { label: 'Visitar cliente', title: 'Visitar cliente', daysOffset: 3, time: '09:00' },
];

type TaskKind = 'next_action' | 'reactivation';

export function ContactTasksPanel({ contactId, commercialOptOut = false, continuityKey, currentAction, continuityEvidence, onContinuitySaved, onReviewChange }: { contactId: string; commercialOptOut?: boolean; continuityKey?: string; currentAction?: { contactId: string; title: string | null; dueAt: string | null; source: 'official_task' | 'contact' } | null; continuityEvidence?: CrmContinuityEvidence | null; onContinuitySaved?: () => void; onReviewChange?: (active:boolean)=>void }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState(false);
  const [readScope, setReadScope] = useState<string | null>(null);
  const currentScope = JSON.stringify([contactId,continuityKey??'',currentAction??null,commercialOptOut,continuityEvidence??null]);
  const currentScopeRef = useRef(currentScope);
  currentScopeRef.current = currentScope;
  const [showForm, setShowForm] = useState(false);
  const [taskKind, setTaskKind] = useState<TaskKind>('next_action');
  type Receipt = { expected: CrmTaskReadbackExpectation; status: 'writing'|'reading'|'confirmed'|'uncertain'; startedAt: number; elapsedMs?: number };
  const receiptsRef = useRef<Record<string, Receipt>>({});
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({});
  const currentContactRef = useRef(contactId);
  currentContactRef.current = contactId;
  const readSequence = useRef(0);
  const mountedRef=useRef(false);
  useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;readSequence.current++}},[]);
  const receipt = receipts[contactId];
  const blocked = Boolean(receipt && receipt.status !== 'confirmed');
  const putReceipt = (id: string, value: Receipt) => {
    receiptsRef.current = { ...receiptsRef.current, [id]: value };
    setReceipts(receiptsRef.current);
  };

  // form state
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<Date | undefined>();
  const [time, setTime] = useState('');
  const [assignee, setAssignee] = useState<string>('');
  const [continuityReview,setContinuityReview]=useState<CrmContinuityBasis|null>(null);
  const [preparing,setPreparing]=useState(false);
  const preparingRef=useRef(false);
  useEffect(()=>{onReviewChange?.(Boolean(continuityReview&&showForm));return()=>onReviewChange?.(false)},[continuityReview,showForm,onReviewChange]);

  const fetchTasks = useCallback(async () => {
    const sequence = ++readSequence.current;
    const scope = currentScope;
    setLoading(true);
    setReadError(false);
    const { data, error } = await supabase
      .from('tasks')
      .select('id, title, status, scheduled_date, scheduled_time, due_date, assigned_to, contact_id, source, created_at')
      .eq('contact_id', contactId)
      .in('source', [CRM_TASK_SOURCE, CRM_REACTIVATION_SOURCE])
      .is('deleted_at', null)
      .order('scheduled_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (currentContactRef.current !== contactId || currentScopeRef.current !== scope || readSequence.current !== sequence) return null;
    setLoading(false);
    if (error) { setReadError(true); toast.warning('Não foi possível conferir as obrigações.'); return null; }
    setReadScope(scope);
    const rows = (data || []) as Task[];
    setTasks(rows);
    return rows;
  }, [contactId, currentScope]);

  useEffect(() => {
    setContinuityReview(null); setTasks([]); setShowForm(false); setTitle(''); setDate(undefined); setTime(''); setAssignee(''); setTaskKind('next_action');
    supabase.from('app_users').select('id, name').eq('is_active', true).order('name').then(({ data }) => {
      setUsers((data || []) as AppUser[]);
    });
  }, [contactId]);

  // RR01: re-read only the selected contact when the official Inbox projection changes.
  // A continuity refresh must not reset the in-progress form.
  useEffect(() => { void fetchTasks(); }, [fetchTasks]);

  const resetForm = () => {
    setContinuityReview(null);
    setTitle(''); setDate(undefined); setTime(''); setAssignee(''); setTaskKind('next_action'); setShowForm(false);
  };

  const applyPreset = (p: typeof PRESETS[number]) => {
    setTaskKind('next_action');
    setTitle(p.title);
    setDate(addDays(startOfDay(new Date()), p.daysOffset));
    setTime(p.time || '');
    setShowForm(true);
  };

  const startReactivation = (days?: number) => {
    if (commercialOptOut) { toast.error('Este contato está marcado como Não deseja contato'); return; }
    setTaskKind('reactivation');
    setTitle('Reativação comercial');
    setDate(days ? addDays(startOfDay(new Date()), days) : undefined);
    setTime('09:00');
    setShowForm(true);
  };

  const verifyReceipt = async (id: string, current: Receipt) => {
    const rows = await fetchTasks();
    if (receiptsRef.current[id] !== current || currentContactRef.current !== id) return;
    if (current.status === 'reading' && hasConfirmedCrmTask(current.expected, rows)) {
      putReceipt(id, { ...current, status: 'confirmed', elapsedMs: Math.round(performance.now() - current.startedAt) });
      toast.success('Obrigação gravada e conferida na lista oficial.');
      onContinuitySaved?.();
    }
  };
  const createTask = async () => {
    const previous = receiptsRef.current[contactId];
    if (preparingRef.current || (previous && previous.status !== 'confirmed')) return;
    if (!title.trim()) { toast.error('Informe um título'); return; }
    if (!date) { toast.error('Defina a data da próxima ação'); return; }
    if (continuityReview?.taskId===null && title.trim()!==continuityReview.title) { toast.error('Mantenha a ação canônica revisada'); return; }
    if (continuityReview?.taskId===null && !assignee) { toast.error('Escolha um responsável ou declare sem responsável'); return; }
    if (continuityReview && !time) { toast.error('Defina o horário, sem presumir uma hora'); return; }
    const assignment=taskKind==='next_action'?crmAssignmentSelection(assignee):undefined;
    if(typeof assignment==='string'&&!users.some(u=>u.id===assignment)){toast.error('Responsável não está disponível');return;}
    const dueAt = new Date(`${format(date, 'yyyy-MM-dd')}T${time || '09:00'}:00`);
    if (Number.isNaN(dueAt.getTime())) { toast.error('Data inválida'); return; }
    if(continuityReview?.taskId===null&&dueAt.getTime()<=Date.now()){toast.error('Defina um momento futuro para a retomada');return;}
    const id = contactId;
    if(continuityReview){
      const scope=currentScope;
      preparingRef.current=true;setPreparing(true);
      try{
        if(continuityReview.taskId===null){
          const e=continuityEvidence;
          if(!e?.conversationId)return;
          const [conversation,result]=await Promise.all([
            supabase.from('service_conversations').select('id,status,needs_reply,return_at,last_inbound_at,last_message_at').eq('id',e.conversationId).eq('contact_id',id).maybeSingle(),
            supabase.from('contact_history').select('interaction_date,event_metadata').eq('contact_id',id).not('event_metadata->>result_code','is',null).neq('event_code','stage_changed').order('interaction_date',{ascending:false}).limit(1).maybeSingle(),
          ]);
          if(conversation.error||result.error||!crmContinuityFactsMatch(e,conversation.data,result.data)){toast.warning('Fatos comerciais alterados ou não conferidos. Nada foi gravado.');return;}
        }
        const rows=await fetchTasks();
        const fresh=crmContinuityBasis({contactId:id,scope,action:currentAction??null,rows,restricted:commercialOptOut,evidence:continuityEvidence});
        if(!mountedRef.current||currentScopeRef.current!==scope||!crmContinuityStillCurrent(continuityReview,fresh)){
          toast.warning('Obrigação alterada ou leitura indisponível. Revise novamente; nada foi gravado.');return;
        }
      }catch(error){console.error(error);toast.warning('Não foi possível conferir a obrigação; nada foi gravado.');return;}
      finally{preparingRef.current=false;setPreparing(false)}
    }
    const expected: CrmTaskReadbackExpectation = { contactId: id, source: taskKind === 'reactivation' ? CRM_REACTIVATION_SOURCE : CRM_TASK_SOURCE, title: title.trim(), day: format(dueAt,'yyyy-MM-dd'), time: format(dueAt,'HH:mm'), assignedTo: assignment===undefined?continuityReview?.assignedTo:assignment, taskId:continuityReview?.taskId??undefined };
    const attempt: Receipt = { expected, status:'writing', startedAt: performance.now() };
    putReceipt(id, attempt);
    try {
      if (taskKind === 'reactivation') {
        await setCrmReactivation(contactId, { title: title.trim(), dueAt: dueAt.toISOString() });
      } else {
        await setCrmNextAction({ contactId, title: title.trim(), dueAt: dueAt.toISOString(), assignedTo:assignment,expectedTaskId:continuityReview?.taskId,expectedContactTitle:continuityReview?.taskId===null?continuityReview.title:undefined,expectedContactStage:continuityReview?.taskId===null?continuityEvidence?.stage:undefined });
      }
    } catch (error) {
      console.error(error);
      putReceipt(id, { ...attempt, status:'uncertain' });
      if (currentContactRef.current === id) {
        toast.error('Não foi possível confirmar toda a gravação. Confira a obrigação sem repetir.');
        void fetchTasks();
      }
      return;
    }
    const reading: Receipt = { ...attempt, status:'reading' };
    putReceipt(id, reading);
    if (currentContactRef.current !== id) return;
    resetForm();
    await verifyReceipt(id, reading);
  };

  const toggleDone = async (task: Task) => {
    if (preparingRef.current || (receiptsRef.current[contactId] && receiptsRef.current[contactId].status !== 'confirmed')) return;
    if (task.source === CRM_TASK_SOURCE && !task.status.includes('concl')) {
      await completeCrmNextAction(contactId);
      fetchTasks();
      return;
    }
    if (task.source === CRM_REACTIVATION_SOURCE && !task.status.includes('concl')) {
      await clearCrmReactivation(contactId);
      fetchTasks();
      return;
    }
    const newStatus = task.status === 'concluído' ? 'pendente' : 'concluído';
    await supabase.from('tasks').update({ status: newStatus }).eq('id', task.id);
    fetchTasks();
  };

  const deleteTask = async (task: Task) => {
    if (preparingRef.current || (receiptsRef.current[contactId] && receiptsRef.current[contactId].status !== 'confirmed')) return;
    if (task.source === CRM_REACTIVATION_SOURCE) await clearCrmReactivation(contactId);
    else await clearCrmNextAction(contactId);
    fetchTasks();
  };

  const today = startOfDay(new Date());
  const tasksCurrent = !loading && !readError && readScope === currentScope;
  const overdueCount = tasksCurrent ? tasks.filter(t => classifyCrmTaskDisplayStatus(t.status) === 'active' && t.scheduled_date && isBefore(parseISO(t.scheduled_date), today)).length : 0;
  const action = currentAction?.contactId === contactId ? currentAction : null;
  const basis=crmContinuityBasis({contactId,scope:currentScope,action,rows:tasksCurrent?tasks:null,restricted:commercialOptOut,evidence:continuityEvidence});
  const staleReview=Boolean(continuityReview&&!crmContinuityStillCurrent(continuityReview,basis));
  const openContinuityReview=()=>{
    if(!basis||showForm||blocked||preparingRef.current)return;
    setContinuityReview(basis);setTaskKind('next_action');setTitle(basis.title);
    setDate(basis.day?parseISO(basis.day):undefined);setTime(basis.time??'');setAssignee(basis.taskId?'__preserve__':'');setShowForm(true);
  };
  const sortedTasks = [...tasks].sort((a,b) => ({active:0,review:1,historical:2}[classifyCrmTaskDisplayStatus(a.status)] - {active:0,review:1,historical:2}[classifyCrmTaskDisplayStatus(b.status)]));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">Obrigações CRM</h3>
          {overdueCount > 0 && (
            <Badge variant="destructive" className="gap-1 text-[10px]">
              <AlertTriangle className="h-3 w-3" />
              {overdueCount} vencida{overdueCount > 1 ? 's' : ''}
            </Badge>
          )}
        </div>
        {!showForm && !blocked && (
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => { setTaskKind('next_action'); setShowForm(true); }}>
            <Plus className="h-3 w-3" /> Nova
          </Button>
        )}
      </div>

      {receipt && (
        <div role="status" className="rounded-md border p-2 text-xs space-y-1">
          <p className="font-medium">{receipt.status === 'writing' ? 'Gravando obrigação…' : receipt.status === 'reading' ? 'Gravação retornada · leitura pendente' : receipt.status === 'confirmed' ? 'Obrigação conferida' : 'Efeito incerto · não repetir'}</p>
          <p>{receipt.expected.title} · {receipt.expected.day.split('-').reverse().join('/')} às {receipt.expected.time}</p>
          {receipt.status === 'confirmed' && <p className="text-muted-foreground">Confirmação em {receipt.elapsedMs} ms.</p>}
          {receipt.status === 'uncertain' && <p>Confira os dados oficiais e solicite reconciliação antes de gravar novamente.</p>}
          {(receipt.status === 'reading' || receipt.status === 'uncertain') && <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void verifyReceipt(contactId, receipt)}>Conferir lista (sem gravar)</Button>}
        </div>
      )}
      {/* Presets */}
      {!showForm && !blocked && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(p => (
              <Badge key={p.label} variant="outline" className="cursor-pointer text-[10px] hover:bg-accent" onClick={() => applyPreset(p)}>
                + {p.label}
              </Badge>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] text-muted-foreground">Reativar / recompra:</span>
            {[15, 30, 60, 90].map((days) => (
              <Badge key={days} variant="secondary" className={cn('text-[10px]', commercialOptOut ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-secondary/70')} onClick={() => startReactivation(days)}>
                + {days} dias
              </Badge>
            ))}
            <Badge variant="secondary" className={cn('text-[10px]', commercialOptOut ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-secondary/70')} onClick={() => startReactivation()}>
              Data personalizada
            </Badge>
          </div>
        </>
      )}

      {/* Form */}
      {showForm && (
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          {continuityReview&&<div className="space-y-1 text-xs" aria-label="Revisão de continuidade"><p className="font-semibold">{continuityReview.taskId?'Revisar obrigação existente · ajustes ainda não registrados':'Preparar retomada · nenhuma tarefa registrada'}</p><p>{continuityReview.taskId?'O formulário atualiza a obrigação oficial, sem registrar novo Resultado.':'Intenção registrada e Resultado compatível. Confirme motivo, data, horário e responsável antes de programar. Não registra novo Resultado.'}</p>{continuityReview.reason&&<p>Motivo canônico: {continuityReview.reason}</p>}<p>Responsável registrado: {continuityReview.assignedTo?(users.find(u=>u.id===continuityReview.assignedTo)?.name??'Atribuído · identificação indisponível'):'Não atribuído'}</p>{staleReview&&<p role="status" className="text-destructive">Contexto alterado ou leitura indisponível. Cancele e revise novamente; sua edição foi preservada.</p>}</div>}
          <Input
            disabled={preparing||blocked||continuityReview?.taskId===null}
            placeholder={taskKind === 'reactivation' ? 'Motivo da reativação...' : 'Próxima ação...'}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-9 text-sm"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            {continuityReview?<Input type="date" aria-label="Data da próxima ação" value={date?format(date,'yyyy-MM-dd'):''} disabled={preparing||blocked} onChange={e=>setDate(e.target.value?parseISO(e.target.value):undefined)} className="h-9 text-xs"/>:<Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn("h-9 justify-start text-xs font-normal", !date && "text-muted-foreground")}>
                  <CalendarIcon className="h-3 w-3 mr-1.5" />
                  {date ? format(date, 'dd/MM/yyyy', { locale: ptBR }) : 'Data'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 pointer-events-auto" align="start">
                <Calendar mode="single" selected={date} onSelect={value=>{if(!preparing&&!blocked)setDate(value)}} initialFocus locale={ptBR} className="p-3 pointer-events-auto" />
              </PopoverContent>
            </Popover>}
            <div className="relative">
              <Clock className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground pointer-events-none" />
              <Input
                type="time"
                aria-label="Horário da próxima ação"
                disabled={preparing||blocked}
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="h-9 text-xs pl-7"
              />
            </div>
          </div>
          {taskKind==='next_action'&&<Select value={assignee||(continuityReview?.taskId===null?'':'__preserve__')} onValueChange={setAssignee} disabled={preparing||blocked}>
            <SelectTrigger aria-label="Responsável da tarefa" className="h-9 text-xs">
              <User className="h-3 w-3 mr-1.5" />
              <SelectValue placeholder="Responsável (opcional)" />
            </SelectTrigger>
            <SelectContent>
              {continuityReview?.taskId!==null&&<SelectItem value="__preserve__" className="text-xs">Manter responsável existente</SelectItem>}
              <SelectItem value="__unassigned__" className="text-xs">Sem responsável (explícito)</SelectItem>
              {users.map(u => (
                <SelectItem key={u.id} value={u.id} className="text-xs">{u.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={preparing} onClick={resetForm}>
              <X className="h-3 w-3 mr-1" /> {continuityReview?'Rejeitar revisão / cancelar':'Cancelar'}
            </Button>
            <Button size="sm" className="h-7 text-xs" onClick={createTask} disabled={!title.trim() || blocked || preparing || staleReview}>
              {continuityReview?'Confirmar continuidade':taskKind === 'reactivation' ? 'Programar reativação' : 'Criar próxima ação'}
            </Button>
          </div>
        </div>
      )}

      {action && (
        <div className="rounded-md border p-2 text-xs space-y-1">
          <p className="font-medium">{action.source === 'official_task' ? 'Obrigação oficial na Inbox' : 'Próxima Ação registrada no contato'}</p>
          <p>{action.title || 'Sem título registrado'}{basis?` · ${basis.day??'sem data'}${basis.time?' às '+basis.time:' · horário não definido'}`:action.source==='official_task'?' · confira prazo na lista oficial':action.dueAt?' · '+new Date(action.dueAt).toLocaleString('pt-BR'):' · sem prazo registrado'}</p>
          {basis&&!showForm&&!blocked&&<Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={openContinuityReview}>{basis.taskId?'Revisar continuidade':'Preparar retomada'}</Button>}
          {action.source === 'contact' && <p className="text-muted-foreground">Referência de continuidade; não equivale a uma tarefa agendada. Confira o trabalho ainda necessário.</p>}
        </div>
      )}
      {/* Tasks list */}
      {readError ? (
        <div role="status" className="text-xs space-y-1"><p>Leitura das obrigações indisponível. Não é possível afirmar que não há tarefas ativas.</p><Button type="button" size="sm" variant="outline" onClick={() => void fetchTasks()}>Atualizar lista</Button></div>
      ) : !tasksCurrent ? (
        <p className="text-xs text-muted-foreground text-center py-3">Carregando...</p>
      ) : tasks.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-3">Nenhuma obrigação CRM para este contato</p>
      ) : (
        <div className="space-y-1.5">
          {!tasks.some(t => classifyCrmTaskDisplayStatus(t.status) === 'active') && <p className="text-xs text-muted-foreground">Nenhuma tarefa ativa na lista conferida. Isso não encerra a Próxima Ação registrada no contato.</p>}
          {sortedTasks.map(t => {
            const displayStatus = classifyCrmTaskDisplayStatus(t.status);
            const isDone = displayStatus === 'historical';
            const overdue = displayStatus === 'active' && t.scheduled_date && isBefore(parseISO(t.scheduled_date), today);
            const userName = users.find(u => u.id === t.assigned_to)?.name;
            return (
              <div key={t.id} className={cn(
                "group flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors",
                overdue && "border-destructive/50 bg-destructive/5",
                isDone && "opacity-60"
              )}>
                <Checkbox checked={isDone} disabled={blocked||preparing} onCheckedChange={() => toggleDone(t)} className="mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className={cn("font-medium", isDone && "line-through")}>{t.title}</p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-muted-foreground">
                    <Badge variant={t.source === CRM_REACTIVATION_SOURCE ? 'secondary' : 'outline'} className="h-4 text-[9px] px-1.5">
                      {t.source === CRM_REACTIVATION_SOURCE ? 'Reativação / recompra' : 'Próxima ação'}
                    </Badge>
                    <span className="font-medium">{displayStatus === 'active' ? 'Ativa' : displayStatus === 'historical' ? 'Histórico · concluída no sistema (não confirma execução)' : 'Situação a conferir'}</span>
                    {t.scheduled_date && (
                      <span className={cn("flex items-center gap-0.5", overdue && "text-destructive font-medium")}>
                        <CalendarIcon className="h-2.5 w-2.5" />
                        {format(parseISO(t.scheduled_date), 'dd/MM/yyyy', { locale: ptBR })}
                        {t.scheduled_time && ` • ${t.scheduled_time.slice(0, 5)}`}
                        {overdue && ' (vencida)'}
                      </span>
                    )}
                    {userName && (
                      <span className="flex items-center gap-0.5">
                        <User className="h-2.5 w-2.5" /> {userName}
                      </span>
                    )}
                  </div>
                </div>
                <Button size="icon" variant="ghost" className="h-6 w-6 opacity-0 group-hover:opacity-100" disabled={blocked||preparing} onClick={() => deleteTask(t)} title={t.source === CRM_REACTIVATION_SOURCE ? 'Cancelar reativação' : 'Cancelar próxima ação'}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
