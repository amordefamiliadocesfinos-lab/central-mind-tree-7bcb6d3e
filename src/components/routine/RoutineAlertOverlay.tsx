import { useEffect, useRef, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, BellOff, Check, Clock, X, Volume2, VolumeX, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { getNextRecurrence, type RecurrenceType } from '@/hooks/useRoutine';
import { toast } from 'sonner';
import { useActiveUser } from '@/hooks/useActiveUser';
import { selectDueRoutineBlocks, startRoutineAlertSync } from '@/lib/routineAlertSync';

interface ChecklistItem { id: string; text: string; done: boolean }

interface PendingBlock {
  id: string;
  title: string;
  date: string;
  planned_start: string | null;
  duration_minutes: number;
  notes: string | null;
  checklist: ChecklistItem[];
  recurrence: RecurrenceType | null;
  recurrence_parent_id: string | null;
  block_type: string;
  focus: string;
  node_id: string | null;
  task_id: string | null;
  template_id: string | null;
  assigned_user_id: string | null;
  alert_offset_minutes: number;
  snooze_until?: string | null;
  mt_id: string | null;
  module_key: string | null;
  destination_path: string | null;
  source_type: string | null;
  source_id: string | null;
  completion_criterion: string | null;
  recurrence_series_id: string | null;
}

const SOUND_KEY = 'pc.routine.sound.enabled';
const DISMISSED_KEY = 'pc.routine.alert.dismissed';
const HIDDEN_KEY = 'pc.routine.alerts.hidden';
let routineChannelSequence = 0;
export const ROUTINE_ALERTS_TOGGLE_EVENT = 'pc:routine-alerts-toggle';
export const ROUTINE_ALERTS_COUNT_EVENT = 'pc:routine-alerts-count';

function playBeep() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
    o.start(); o.stop(ctx.currentTime + 0.65);
    setTimeout(() => {
      const o2 = ctx.createOscillator(); const g2 = ctx.createGain();
      o2.connect(g2); g2.connect(ctx.destination);
      o2.type = 'sine'; o2.frequency.value = 1175;
      g2.gain.setValueAtTime(0.0001, ctx.currentTime);
      g2.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      g2.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      o2.start(); o2.stop(ctx.currentTime + 0.65);
    }, 250);
  } catch {}
}

export function RoutineAlertOverlay() {
  const { activeUserId, loading: userLoading } = useActiveUser();
  const [pending, setPending] = useState<PendingBlock[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    const v = localStorage.getItem(SOUND_KEY);
    return v === null ? true : v === 'true';
  });
  const [hidden, setHidden] = useState<boolean>(() => localStorage.getItem(HIDDEN_KEY) === 'true');
  const alertedRef = useRef<Set<string>>(new Set());
  const pendingOwnerRef = useRef<string | null | undefined>(undefined);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const syncRef = useRef<ReturnType<typeof startRoutineAlertSync<PendingBlock>> | null>(null);

  useEffect(() => {
    const onToggle = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const next = typeof detail?.hidden === 'boolean' ? detail.hidden : !hidden;
      setHidden(next);
      localStorage.setItem(HIDDEN_KEY, String(next));
    };
    window.addEventListener(ROUTINE_ALERTS_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(ROUTINE_ALERTS_TOGGLE_EVENT, onToggle);
  }, [hidden]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(ROUTINE_ALERTS_COUNT_EVENT, {
      detail: { count: pending.length, hidden },
    }));
  }, [pending.length, hidden]);


  const getDismissed = useCallback((): Record<string, string> => {
    try { return JSON.parse(localStorage.getItem(DISMISSED_KEY) || '{}'); } catch { return {}; }
  }, []);
  const setDismissed = (m: Record<string, string>) => localStorage.setItem(DISMISSED_KEY, JSON.stringify(m));

  useEffect(() => {
    pendingOwnerRef.current = undefined;
    setPending([]);
    if (userLoading) return;

    const sync = startRoutineAlertSync<PendingBlock>({
      day: () => format(new Date(), 'yyyy-MM-dd'),
      load: async (today, signal) => {
        const { data, error } = await supabase
          .from('routine_blocks')
          .select('*')
          .eq('date', today)
          .eq('status', 'pendente')
          .eq('is_active', true)
          .order('planned_start', { ascending: true })
          .abortSignal(signal);
        if (error || !data) throw new Error('Routine alerts unavailable');
        return (data as unknown as PendingBlock[]).map(b => ({
          ...b, checklist: Array.isArray(b.checklist) ? b.checklist : [],
        }));
      },
      evaluate: (rows, today) => {
        const now = new Date();
        const dismissed = getDismissed();
        const cutoff = now.getTime() - 86400_000;
        let dirty = false;
        Object.keys(dismissed).forEach(k => {
          if (new Date(dismissed[k]).getTime() < cutoff) { delete dismissed[k]; dirty = true; }
        });
        if (dirty) localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
        const due = selectDueRoutineBlocks(rows, today, now, activeUserId, dismissed);
        pendingOwnerRef.current = activeUserId;
        setPending(due);
        if (soundRef.current) {
          due.forEach(b => {
            const k = `${b.id}:${b.planned_start}`;
            if (!alertedRef.current.has(k)) {
              alertedRef.current.add(k);
              playBeep();
            }
          });
        }
      },
      subscribe: (changed, health) => {
        const channel = supabase
          .channel(`routine-alert-overlay-${++routineChannelSequence}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'routine_blocks' }, changed)
          .subscribe(status => health(status === 'SUBSCRIBED'));
        return () => { void supabase.removeChannel(channel); };
      },
    });
    syncRef.current = sync;
    const onVisible = () => { if (!document.hidden) sync.wake(); };
    const onOnline = () => sync.wake();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      syncRef.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onOnline);
      sync.stop();
    };
  }, [activeUserId, userLoading, getDismissed]);

  const toggleSound = () => {
    const v = !soundEnabled;
    setSoundEnabled(v);
    localStorage.setItem(SOUND_KEY, String(v));
  };

  const updateChecklist = async (block: PendingBlock, idx: number) => {
    const next = block.checklist.map((c, i) => i === idx ? { ...c, done: !c.done } : c);
    setPending(prev => prev.map(p => p.id === block.id ? { ...p, checklist: next } : p));
    const sync = syncRef.current;
    const { error } = await supabase.from('routine_blocks').update({ checklist: next as any }).eq('id', block.id);
    if (error) { toast.error('Não foi possível atualizar a atividade'); sync?.refresh(); return; }
    sync?.reconcileMutation(rows => rows.map(row => row.id === block.id ? { ...row, checklist: next } : row));
  };

  const completeBlock = async (block: PendingBlock) => {
    const sync = syncRef.current;
    const { error } = await supabase.from('routine_blocks').update({
      status: 'concluido',
      actual_end: new Date().toISOString(),
    }).eq('id', block.id);
    if (error) { toast.error('Não foi possível concluir a atividade'); sync?.refresh(); return; }
    sync?.reconcileMutation(rows => rows.filter(row => row.id !== block.id));

    if (block.recurrence) {
      const next = getNextRecurrence(block.date, block.planned_start, block.recurrence);
      const seriesId = block.recurrence_series_id || block.recurrence_parent_id || block.id;
      let occurrenceQuery = supabase.from('routine_blocks').select('id')
        .eq('recurrence_series_id', seriesId).eq('date', next.date).eq('planned_start', next.time).eq('is_active', true);
      occurrenceQuery = block.assigned_user_id
        ? occurrenceQuery.eq('assigned_user_id', block.assigned_user_id)
        : occurrenceQuery.is('assigned_user_id', null);
      const { data: existingOccurrence } = await occurrenceQuery.maybeSingle();
      if (!existingOccurrence) await supabase.from('routine_blocks').insert({
        date: next.date,
        title: block.title,
        block_type: block.block_type,
        focus: block.focus,
        duration_minutes: block.duration_minutes,
        planned_start: next.time,
        node_id: block.node_id,
        task_id: block.task_id,
        template_id: block.template_id,
        notes: block.notes,
        checklist: block.checklist.map(c => ({ ...c, done: false })) as any,
        recurrence: block.recurrence,
        assigned_user_id: block.assigned_user_id,
        alert_offset_minutes: block.alert_offset_minutes || 0,
        mt_id: block.mt_id,
        module_key: block.module_key,
        destination_path: block.destination_path,
        source_type: block.source_type,
        source_id: block.source_id,
        completion_criterion: block.completion_criterion,
        recurrence_series_id: seriesId,
        recurrence_parent_id: block.recurrence_parent_id || block.id,
        status: 'pendente',
      });
      toast.success(`✅ "${block.title}" concluído`, { description: `🔁 Próxima às ${next.time} (${next.date})` });
    } else {
      toast.success(`✅ "${block.title}" concluído`);
    }
    setPending(prev => prev.filter(p => p.id !== block.id));
  };

  const snoozeBlock = async (block: PendingBlock, minutes: number) => {
    const until = new Date(Date.now() + minutes * 60_000).toISOString();
    const sync = syncRef.current;
    const { error } = await supabase.from('routine_blocks').update({ snooze_until: until }).eq('id', block.id);
    if (error) { toast.error('Não foi possível adiar a atividade'); sync?.refresh(); return; }
    sync?.reconcileMutation(rows => rows.map(row => row.id === block.id ? { ...row, snooze_until: until } : row));
    setPending(prev => prev.filter(p => p.id !== block.id));
    toast.info(`⏰ Adiado ${minutes} min`);
  };

  const dismiss = (block: PendingBlock) => {
    const d = getDismissed();
    d[`${block.id}:${block.planned_start}`] = new Date().toISOString();
    setDismissed(d);
    setPending(prev => prev.filter(p => p.id !== block.id));
  };

  if (userLoading || pendingOwnerRef.current !== activeUserId || pending.length === 0 || hidden) return null;

  const minimizeAll = () => {
    setHidden(true);
    localStorage.setItem(HIDDEN_KEY, 'true');
  };

  return (
    <div className="fixed z-[60] flex flex-col gap-2 pointer-events-none
                    max-md:left-2 max-md:right-2 max-md:bottom-20
                    md:right-4 md:bottom-4 md:max-w-sm md:w-full">
      <div className="pointer-events-auto self-end">
        <button
          onClick={minimizeAll}
          className="inline-flex items-center gap-1 rounded-full bg-card/95 backdrop-blur border border-primary/30 shadow px-2.5 py-1 text-xs hover:bg-card"
          title="Minimizar todos"
        >
          <Minus className="h-3 w-3" /> Minimizar todos ({pending.length})
        </button>
      </div>
      <AnimatePresence initial={false}>

        {pending.slice(0, 3).map((block) => (
          <motion.div
            key={block.id}
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className={cn(
              'pointer-events-auto rounded-xl border bg-card/95 backdrop-blur-md shadow-2xl',
              'border-primary/40 ring-1 ring-primary/20 overflow-hidden'
            )}
          >
            <div className="flex items-center gap-2 px-3 py-2 bg-primary/10 border-b border-primary/20">
              <Bell className="h-4 w-4 text-primary animate-pulse shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs text-muted-foreground">
                  Rotina · {block.planned_start} · {block.duration_minutes}min
                </div>
                <div className="font-semibold text-sm truncate">{block.title}</div>
              </div>
              <button
                onClick={toggleSound}
                title={soundEnabled ? 'Silenciar' : 'Ativar som'}
                className="p-1 rounded hover:bg-background/50"
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-muted-foreground" />}
              </button>
              <button
                onClick={() => dismiss(block)}
                title="Fechar"
                className="p-1 rounded hover:bg-background/50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {block.checklist.length > 0 && (
              <div className="px-3 py-2 max-h-44 overflow-y-auto space-y-1.5">
                {block.checklist.map((item, idx) => (
                  <label key={item.id || idx} className="flex items-start gap-2 text-sm cursor-pointer">
                    <Checkbox
                      checked={item.done}
                      onCheckedChange={() => updateChecklist(block, idx)}
                      className="mt-0.5"
                    />
                    <span className={cn(item.done && 'line-through text-muted-foreground')}>{item.text}</span>
                  </label>
                ))}
              </div>
            )}

            {block.notes && !block.checklist.length && (
              <p className="px-3 py-2 text-xs text-muted-foreground line-clamp-2">{block.notes}</p>
            )}

            <div className="grid grid-cols-3 gap-1 p-2 border-t bg-muted/30">
              <Button size="sm" variant="default" onClick={() => completeBlock(block)} className="h-9">
                <Check className="h-4 w-4 mr-1" /> Concluir
              </Button>
              <Button size="sm" variant="outline" onClick={() => snoozeBlock(block, 10)} className="h-9">
                <Clock className="h-4 w-4 mr-1" /> +10min
              </Button>
              <Button size="sm" variant="ghost" onClick={() => dismiss(block)} className="h-9">
                <BellOff className="h-4 w-4 mr-1" /> Fechar
              </Button>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
