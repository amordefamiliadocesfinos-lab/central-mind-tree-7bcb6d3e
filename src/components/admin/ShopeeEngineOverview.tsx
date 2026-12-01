import { useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ShopeeEngineMigrationControl } from './ShopeeEngineMigrationControl';

type EngineAccount = {
 id: string; name: string; mode: 'legacy' | 'transitioning' | 'd11' | 'unknown';
 generation: number | null; shop_id: number | null; policy_revision: number | null;
 enabled: boolean | null; paused: boolean | null; expires_at: string | null;
 history_cutoff: number | null; fiscal_mode: string | null; shipping_mode: string | null;
 cutover_receipt_id: string | null; cutover_receipt_expires_at: string | null;
 pending_orders: number; open_refresh: number; open_ship: number; open_label: number;
 lease_present: boolean; halted: boolean; access_current: boolean;
 refresh_current: boolean; authorization_current: boolean;
};
type Projection = { status: string; accounts?: EngineAccount[]; checked_at?: string };
const labels = { legacy: 'Motor legado', transitioning: 'Em transição', d11: 'Motor universal D11', unknown: 'Identidade não confirmada' };
const formatDate = (v: string | number | null) => v == null ? '—' : new Date(v).toLocaleString('pt-BR');
export function ShopeeEngineOverview() {
 const { user, appUser } = useAuth();
 const admin = !!user && appUser?.is_active === true && appUser.auth_user_id === user.id
  && (appUser.role ?? '').trim().toUpperCase() === 'ADMINISTRADOR';
 const [rows,setRows] = useState<EngineAccount[]>([]);
 const [checked,setChecked] = useState('');
 const [busy,setBusy] = useState(false);
 const [notice,setNotice] = useState('');
 const lock = useRef(false);
 async function load() {
  if (!admin || !user || lock.current) return;
  lock.current = true; setBusy(true); setRows([]); setChecked(''); setNotice('');
  try {
   const session = await supabase.auth.getUser();
   if (session.error || session.data.user?.id !== user.id) throw new Error('session');
   // Candidate RPC not yet in generated DB types. Narrow local contract;
   // same authenticated client, no service key, no direct table fallback.
   const rpc = supabase.rpc.bind(supabase) as unknown as
     (name: 'read_shopee_engine_admin_accounts') => Promise<{data: unknown; error: unknown}>;
   const {data,error} = await rpc('read_shopee_engine_admin_accounts');
   if (error) throw error;
   const result = data as Projection | null;
   if (result?.status !== 'ok' || !Array.isArray(result.accounts) || !result.checked_at
       || result.accounts.some(a => !a.id || !a.name || !Object.hasOwn(labels,a.mode))) throw new Error('scope');
   setRows(result.accounts); setChecked(result.checked_at);
   if (!result.accounts.length) setNotice('Nenhuma conta elegível para consulta.');
  } catch {
   setNotice('Consulta universal indisponível ou não autorizada. Nenhuma configuração foi alterada.');
  } finally { lock.current=false; setBusy(false); }
 }
 if (!admin) return null;
 return <Card><CardContent className="space-y-3 py-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <div><h3 className="font-semibold">Shopee — autoridade das contas</h3>
    <p className="text-xs text-muted-foreground">Consulta autenticada. Não inicia migração, não altera políticas nem pedidos.</p></div>
   <Button type="button" variant="outline" disabled={busy} onClick={() => void load()}>{busy?'Conferindo…':'Conferir quatro contas'}</Button>
  </div>
  {checked && <p className="text-xs text-muted-foreground">Core consultado: {formatDate(checked)}</p>}
  {notice && <p role="status" className="text-sm">{notice}</p>}
  <div className="grid gap-3 sm:grid-cols-2">
   {rows.map(a => <section key={a.id} className="rounded-md border p-3 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-1">
     <h4 className="font-medium">{a.name}</h4>
     <span className="rounded border px-2 py-1 text-xs">{labels[a.mode]}</span>
    </div>
    <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
     <dt>Shop ID</dt><dd>{a.shop_id ?? '—'}</dd>
     <dt>Geração</dt><dd>{a.generation ?? '—'}</dd>
     <dt>Política / revisão</dt><dd>{a.policy_revision == null?'Não registrada':(a.paused?'Pausada':a.enabled?'Habilitada':'Inativa')+' · '+a.policy_revision}</dd>
     <dt>Vigência</dt><dd>{formatDate(a.expires_at)}</dd>
     <dt>Corte histórico</dt><dd>{formatDate(a.history_cutoff==null?null:a.history_cutoff*1000)}</dd>
     <dt>Perfil fiscal</dt><dd>{a.fiscal_mode ?? 'Não comprovado'}</dd>
     <dt>Logística</dt><dd>{a.shipping_mode ?? 'Não comprovada'}</dd>
     <dt>OAuth acesso</dt><dd>{a.access_current?'Vigente':'Não vigente / não confirmado'}</dd>
     <dt>OAuth renovação</dt><dd>{a.refresh_current?'Vigente':'Não vigente / não confirmado'}</dd>
     <dt>Autorização</dt><dd>{a.authorization_current?'Vigente':'Não vigente / não confirmada'}</dd>
     <dt>Execução</dt><dd>{a.halted?'Bloqueada':a.lease_present?'Lease presente':'Sem lease registrado'}</dd>
    </dl>
    <ShopeeEngineMigrationControl account={a} onRecorded={() => {setRows([]); setChecked(''); setNotice('Transição registrada. Consulte novamente o Core antes de outra ação.');}} />
   </section>)}
  </div>
 </CardContent></Card>;
}
