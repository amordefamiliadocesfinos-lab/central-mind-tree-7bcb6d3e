import { useRef, useState } from 'react';
import { ShopeeEngineOverview } from './ShopeeEngineOverview';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

// The existing RPC enforces the dedicated capability and real auth.uid().
// No privileged client, token export, direct policy insert or simulated session.
type Account = { id: string; name: string; mode?: 'legacy' | 'transitioning' | 'd11' | 'unknown'; policy_revision?: number | null; fiscal_mode?: string | null };
const legacy = new Set(['8a8ad166-0317-4597-8be6-e43fb46b4d1b', 'b4027369-5abf-4ac1-ab24-862334fae892']);
const evidencePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:/#-]{0,299}$/;
const localMinute = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function ShopeeCyclePolicyControl() {
  const { user, appUser } = useAuth();
  const admin = !!user && appUser?.is_active === true && appUser.auth_user_id === user.id
    && (appUser.role ?? '').trim().toUpperCase() === 'ADMINISTRADOR';
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [account, setAccount] = useState('');
  const selected = accounts.find(a => a.id === account);
  const [revision, setRevision] = useState('0');
  const [operation, setOperation] = useState<'configure' | 'pause'>('configure');
  const [cutoff, setCutoff] = useState(localMinute);
  const [days, setDays] = useState('29');
  const [evidence, setEvidence] = useState('');
  const [fiscal, setFiscal] = useState('cpf_no_invoice_step');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState('');
  const lock = useRef(false);

  async function requireSession() {
    if (!admin || !user) throw new Error('Administrador autenticado obrigatório.');
    const { data, error } = await supabase.auth.getUser();
    if (error || data.user?.id !== user.id) throw new Error('Sessão não validada. Entre novamente.');
  }

  async function load() {
    if (!admin || lock.current || uncertain) return;
    lock.current = true; setBusy(true); setAccounts([]); setAccount(''); setConfirmed(false);
    try {
      await requireSession();
      const rpc = supabase.rpc.bind(supabase) as unknown as
        (name: 'read_shopee_engine_admin_accounts') => Promise<{data: unknown; error: {code?: string} | null}>;
      const projection = await rpc('read_shopee_engine_admin_accounts');
      if (!projection.error) {
        const result = projection.data as {status?: string; accounts?: Account[]} | null;
        if (result?.status !== 'ok' || !Array.isArray(result.accounts)
            || result.accounts.some(a => !a.id || !a.name || !['legacy','transitioning','d11','unknown'].includes(a.mode ?? '')
              || (a.policy_revision != null && (!Number.isSafeInteger(a.policy_revision) || a.policy_revision < 1)))) throw new Error('authority');
        setAccounts(result.accounts);
        setNotice('Autoridade consultada no Core. Somente contas D11 ou em transição podem configurar a política; configurar não conclui a migração.');
        return;
      }
      // Compatibility only when the RPC is absent in the old schema.
      // Permission errors or unavailable Core never trigger a fallback.
      if (projection.error.code !== 'PGRST202') throw projection.error;
      const p = await supabase.from('digital_platforms').select('id')
        .eq('group_type', 'marketplace').is('parent_id', null).eq('is_active', true).ilike('name', 'shopee%');
      if (p.error) throw p.error;
      const ids = (p.data ?? []).map(x => x.id);
      if (!ids.length) throw new Error('Plataforma Shopee ativa não encontrada.');
      const a = await supabase.from('channel_accounts').select('id,name').in('platform_id', ids)
        .eq('is_active', true).order('name');
      if (a.error) throw a.error;
      setAccounts((a.data ?? []).filter(x => !legacy.has(x.id)));
      setAccount(''); setConfirmed(false); setNotice('Selecione uma conta compatível. Adão e Viviane estão preservadas.');
    } catch {
      setNotice('Não foi possível conferir as contas e a sessão. Nenhuma política alterada.');
    } finally { lock.current = false; setBusy(false); }
  }

  async function submit() {
    if (!admin || lock.current || uncertain || !confirmed || !selected || (selected.mode !== undefined && selected.mode !== 'd11' && selected.mode !== 'transitioning')) return;
    const expected = Number(revision), duration = Number(days);
    const boundary = Math.floor(new Date(cutoff).getTime() / 1000);
    const now = Date.now();
    if (!revision.trim() || !Number.isSafeInteger(expected) || expected < 0 || !evidencePattern.test(evidence)
        || (operation === 'pause' && expected < 1)
        || (operation === 'configure' && (!Number.isSafeInteger(boundary) || boundary <= 0 || boundary > Math.floor(now / 1000)
          || !Number.isSafeInteger(duration) || duration < 1 || duration > 29
          || !['cpf_no_invoice_step', 'pj_shopee_issuer'].includes(fiscal)))) {
      setNotice('Revise a revisão esperada, data de corte, vigência e referência de evidência.');
      return;
    }
    lock.current = true; setBusy(true); setConfirmed(false);
    const request = crypto.randomUUID();
    let dispatched = false;
    try {
      await requireSession();
      const config = operation === 'pause' ? null : {
        capabilities: { discover: true, intake: true, ship: true, label: true, refresh: true },
        page_size: 5, max_actions_per_cycle: 1, work_budget_ms: 48000,
        history_cutoff: boundary, expires_at: new Date(now + duration * 86400000).toISOString(),
        fiscal_mode: fiscal, shipping_mode: 'simple_dropoff',
        shipping_evidence_ref: evidence, document_type: 'NORMAL_AIR_WAYBILL',
      };
      dispatched = true;
      const { data, error } = await supabase.rpc('append_shopee_cycle_policy_revision', {
        p_account: account, p_expected_revision: expected, p_request: request,
        p_operation: operation, p_config: config, p_evidence: evidence,
      });
      if (error) throw error;
      const result = data as { status?: string; revision?: number; current_revision?: number } | null;
      if (result && ['recorded', 'already_recorded'].includes(result.status ?? '') && result.revision === expected + 1) {
        const current = result.current_revision ?? result.revision;
        setRevision(String(current));
        setAccounts(previous => previous.map(a => a.id === account ? {...a, policy_revision: current} : a));
        setNotice('Política registrada pela RPC autenticada. Revisão ' + result.revision + '. Protocolo ' + request + '. A recorrência depende dos gates e do agendador.');
      } else if (result?.status && ['author_refused','account_refused','connection_refused','invalid_request','invalid_config','revision_conflict','policy_missing','account_state_missing','shop_change_requires_review','request_collision'].includes(result.status)) {
        setNotice('Política não confirmada: ' + result.status + '. Conferir no Core antes de nova tentativa.');
        setUncertain(true);
      } else throw new Error('Resposta não reconhecida');
    } catch {
      if (dispatched) {
        setUncertain(true);
        setNotice('Resultado não confirmado. Não repetir; conferir protocolo no Core: ' + request);
      } else setNotice('Sessão não validada. Nenhuma solicitação enviada.');
    } finally { lock.current = false; setBusy(false); }
  }

  if (!admin) return null;
  return (
    <div className="space-y-3">
    <ShopeeEngineOverview />
    <Card>
      <CardContent className="space-y-3 py-4">
        <details>
          <summary className="cursor-pointer font-medium">Recorrência Shopee — autorização operacional</summary>
          <div className="mt-3 space-y-3 text-sm">
            <p className="text-muted-foreground">Configura somente a política D11 pela sua sessão. Não altera anúncios, valores, estoque, nem inicia o agendador. Contas legadas só ficam disponíveis para configuração após início autenticado da transição. A configuração não finaliza a migração.</p>
            <Button type="button" variant="outline" onClick={() => void load()} disabled={busy || uncertain}>Conferir contas Shopee</Button>
            <label className="block">Conta
              <select className="mt-1 w-full rounded-md border bg-background p-2" value={account} disabled={busy || uncertain}
                onChange={e => { const a = accounts.find(x => x.id === e.target.value); setAccount(e.target.value); setRevision(String(a?.policy_revision ?? 0)); setFiscal(a?.fiscal_mode === 'pj_shopee_issuer' ? 'pj_shopee_issuer' : a?.fiscal_mode === 'cpf_no_invoice_step' ? 'cpf_no_invoice_step' : ''); setEvidence(''); setConfirmed(false); }}>
                <option value="">Selecione</option>
                {accounts.map(a => <option key={a.id} value={a.id} disabled={a.mode === 'legacy' || a.mode === 'unknown'}>{a.name}{a.mode === 'legacy' ? ' — legado' : a.mode === 'unknown' ? ' — não confirmado' : a.mode === 'transitioning' ? ' — em transição' : ''}</option>)}
              </select>
            </label>
            <label className="block">Operação
              <select className="mt-1 w-full rounded-md border bg-background p-2" value={operation} disabled={busy || uncertain}
                onChange={e => { setOperation(e.target.value === 'pause' ? 'pause' : 'configure'); setConfirmed(false); }}>
                <option value="configure">Configurar recorrência completa</option>
                <option value="pause">Pausar recorrência</option>
              </select>
            </label>
            <label className="block">Revisão esperada (0 para primeira configuração)
              <Input type="number" min={0} step={1} value={revision} disabled={busy || uncertain || selected?.mode !== undefined} onChange={e => { setRevision(e.target.value); setConfirmed(false); }} />
            </label>
            {operation === 'configure' && <>
              <label className="block">Não processar pedidos criados até esta data/hora (hora local)
                <Input type="datetime-local" value={cutoff} disabled={busy || uncertain} onChange={e => { setCutoff(e.target.value); setConfirmed(false); }} />
              </label>
              <label className="block">Vigência (1 a 29 dias)
                <Input type="number" min={1} max={29} step={1} value={days} disabled={busy || uncertain} onChange={e => { setDays(e.target.value); setConfirmed(false); }} />
              </label>
              <label className="block">Perfil fiscal comprovado
                <select className="mt-1 w-full rounded-md border bg-background p-2" value={fiscal} disabled={busy || uncertain} onChange={e => { setFiscal(e.target.value); setConfirmed(false); }}>
                  <option value="">Selecione o perfil comprovado</option>
                  <option value="cpf_no_invoice_step">CPF — sem etapa de nota fiscal</option>
                  <option value="pj_shopee_issuer">PJ — emissor Shopee</option>
                </select>
              </label>
              <p>Descoberta, importação, envio por postagem simples, etiqueta oficial e renovação OAuth. Até 5 pedidos por página, 1 claim externo por rodada, orçamento de 48s.</p>
            </>}
            <label className="block">Referência da decisão / evidência
              <Input value={evidence} maxLength={300} disabled={busy || uncertain} onChange={e => { setEvidence(e.target.value); setConfirmed(false); }} placeholder="URL do checkpoint homologado" />
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={confirmed} disabled={busy || uncertain || !account} onChange={e => setConfirmed(e.target.checked)} />
              Confirmo esta decisão para a conta selecionada, com as condições exibidas.
            </label>
            <Button type="button" disabled={busy || uncertain || !account || !confirmed} onClick={() => void submit()}>
              {busy ? 'Conferindo...' : 'Registrar autorização Shopee'}
            </Button>
            {notice && <p role="status" className="break-words">{notice}</p>}
          </div>
        </details>
      </CardContent>
    </Card>
    </div>
  );
}
