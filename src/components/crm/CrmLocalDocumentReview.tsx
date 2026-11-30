import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { readLocalCrmDocument } from '@/lib/crm/readLocalCrmDocument';
import type { LocalDocumentKind, LocalDocumentResult } from '@/lib/crm/localDocumentEvidence';

export function CrmLocalDocumentReview({
  contactId, conversationId, messageId, kind, onClose,
}: {
  contactId: string; conversationId: string; messageId: string;
  kind: LocalDocumentKind; onClose: () => void;
}) {
  const [declared, setDeclared] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LocalDocumentResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const clear = () => {
    active.current?.abort();
    active.current = null;
    setLoading(false);
    setResult(null);
    setError(null);
  };

  const analyze = async (file: File) => {
    if (!declared || loading || active.current) return;
    setResult(null);
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    active.current = controller;
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user || controller.signal.aborted) throw new Error('Sessão autenticada necessária.');
      const { data: conversation, error: conversationError } = await supabase.from('service_conversations')
        .select('id,contact_id').eq('id', conversationId).eq('contact_id', contactId).maybeSingle();
      if (conversationError || !conversation || controller.signal.aborted) throw new Error('Conversa não confirmada.');
      const { data: message, error: messageError } = await supabase.from('service_messages')
        .select('id,message_type,media_mime_type').eq('id', messageId).eq('conversation_id', conversationId)
        .eq('sender', 'customer').maybeSingle();
      const mime = String(message?.media_mime_type ?? '').split(';')[0].trim().toLowerCase();
      if (messageError || !message || !['document', 'file'].includes(message.message_type)
        || mime !== (kind === 'pdf' ? 'application/pdf' : 'text/plain') || controller.signal.aborted) {
        throw new Error('Metadados do anexo alterados; confira novamente a conversa.');
      }
      const next = await readLocalCrmDocument(kind, file, controller.signal);
      if (controller.signal.aborted || active.current !== controller) return;
      setResult(next);
    } catch {
      if (!controller.signal.aborted && active.current === controller) setError('Não foi possível concluir a leitura local. Confira sessão, formato, tamanho, codificação, proteção do arquivo e limites.');
    } finally {
      if (active.current === controller && !controller.signal.aborted) {
        active.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <section aria-label="Leitura consultiva local do documento" className="space-y-2 rounded border p-2">
      <div className="flex items-center justify-between gap-2">
        <h5 className="font-semibold">Leitura local de {kind === 'pdf' ? 'PDF textual' : 'TXT UTF-8'}</h5>
        <Button type="button" size="sm" variant="ghost" onClick={() => { clear(); onClose(); }}>Fechar</Button>
      </div>
      <p className="text-muted-foreground">Escolha uma cópia local obtida legitimamente na conversa original. Não acessamos a URL do anexo. O vínculo da cópia com a mensagem é declarado por você, não verificado por hash ou assinatura.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={declared} disabled={loading}
          onChange={event => { clear(); setDeclared(event.target.checked); }} />
        <span>Tenho autorização para consultar o documento e conferi que esta cópia corresponde ao anexo selecionado.</span>
      </label>
      <label className="block">
        <span>Selecionar arquivo local (até 5 MiB; PDF até 10 páginas)</span>
        <input type="file" accept={kind === 'pdf' ? '.pdf,application/pdf' : '.txt,text/plain'}
          className="mt-1 block w-full text-xs" disabled={!declared || loading}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void analyze(file); }} />
      </label>
      {loading && <div className="flex items-center gap-2"><span role="status">Lendo conteúdo no navegador…</span><Button type="button" size="sm" variant="outline" onClick={clear}>Cancelar</Button></div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {result && (
        <div className="space-y-1" aria-label="Resultado consultivo do documento">
          <p className="font-medium">Cópia local — {result.pagesRead} unidade(s) de texto examinada(s)</p>
          <p className="text-muted-foreground">Fonte declarada: mensagem {messageId}. Não comprova conteúdo integral, titularidade, assinatura, pedido ou pagamento. Nada será salvo na ficha.</p>
          {result.partial && <p role="alert" className="text-amber-700 dark:text-amber-300">Leitura parcial: limite atingido ou página sem texto extraível. Não interpretar ausência de resultado como ausência de informação.</p>}
          {result.pagesWithoutText > 0 && <p>{result.pagesWithoutText} página(s) sem texto — OCR não disponível.</p>}
          {result.hints.length === 0 && <p>Nenhum campo rotulado reconhecido no conteúdo examinado.</p>}
          {result.hints.map((hint, i) => <div className="rounded border p-1.5" key={i}>
            <p>{hint.label}: {hint.value}</p><p className="text-muted-foreground">Página {hint.page} · linha extraída {hint.line} · somente consulta</p>
          </div>)}
          <Button type="button" size="sm" variant="outline" onClick={clear}>Limpar resultado local</Button>
        </div>
      )}
    </section>
  );
}
