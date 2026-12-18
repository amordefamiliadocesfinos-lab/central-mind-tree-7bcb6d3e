import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { finalizeOrderSeparation } from '@/lib/orderStock';
import { isSeparationEligible } from '@/lib/orders/operationalStatus';
import { updateOrderOperationalDestination as persistOperationalDestination } from '@/lib/orders/operationalDestination';
import { uploadOrderDocument } from '@/lib/orders/orderDocuments';
import { mercadoLivrePdfHash, isMercadoLivrePdfOrder } from '@/lib/orders/mercadoLivrePdfSeparation';
import type { OperationalDestination } from '@/lib/orders/operationalDestination';
import type { OrderDocumentType } from '@/lib/orders/orderDocuments';
import type { Order } from '@/hooks/useOrders';

const db = supabase as any;

export type SeparationStatus = 'todo' | 'preparing' | 'finalized';

export interface OrderSeparation {
  id: string;
  order_id: string;
  separation_status: SeparationStatus;
  first_printed_at: string | null;
  print_count: number;
  finalized_at: string | null;
}

export interface OrderDocument {
  id: string;
  order_id: string;
  document_type: OrderDocumentType;
  file_url: string | null;
  file_name: string | null;
  source: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  mime_type: string | null;
  file_size: number | null;
  created_at?: string;
  created_by?: string | null;
}

export function useOrderSeparation(orders: Order[]) {
  const [separations, setSeparations] = useState<OrderSeparation[]>([]);
  const [documents, setDocuments] = useState<OrderDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchSeparation = useCallback(async () => {
    const activeIds = orders.filter(isSeparationEligible).map(order => order.id);
    if (activeIds.length === 0) {
      setSeparations([]);
      setDocuments([]);
      setLoading(false);
      return;
    }
    const [separationResult, documentsResult] = await Promise.all([
      db.from('order_separation').select('*').in('order_id', activeIds),
      db.from('order_documents').select('*').in('order_id', activeIds).order('created_at', { ascending: false }),
    ]);
    if (!separationResult.error) setSeparations((separationResult.data ?? []) as OrderSeparation[]);
    if (!documentsResult.error) setDocuments((documentsResult.data ?? []) as OrderDocument[]);
    setLoading(false);
  }, [orders]);

  useEffect(() => { void fetchSeparation(); }, [fetchSeparation]);

  useEffect(() => {
    const channel = supabase.channel('order-separation-v1')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_separation' }, () => void fetchSeparation())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_documents' }, () => void fetchSeparation())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [fetchSeparation]);

  const separationByOrderId = useMemo(
    () => new Map(separations.map(separation => [separation.order_id, separation])),
    [separations],
  );
  const documentsByOrderId = useMemo(() => {
    const grouped = new Map<string, OrderDocument[]>();
    documents.forEach(document => grouped.set(document.order_id, [...(grouped.get(document.order_id) ?? []), document]));
    return grouped;
  }, [documents]);

  const markPrinted = useCallback(async (orderId: string) => {
    const { error } = await db.rpc('mark_order_separation_printed', { p_order_id: orderId });
    if (error) throw error;
    await fetchSeparation();
  }, [fetchSeparation]);

  const finalize = useCallback(async (orderId: string) => {
    const data = await finalizeOrderSeparation(orderId);
    await fetchSeparation();
    return data as { already_finalized: boolean; stock_result: { already_applied?: boolean; movement_count?: number } | null };
  }, [fetchSeparation]);

  const updateOrderOperationalDestination = useCallback(async (
    orderId: string,
    destination: OperationalDestination | null,
    options: { logisticsMode?: string | null; details?: Record<string, unknown> } = {},
  ) => {
    await persistOperationalDestination(orderId, {
      destination,
      logisticsMode: options.logisticsMode,
      details: options.details,
    });
    await fetchSeparation();
  }, [fetchSeparation]);

  const uploadDocument = useCallback(async ({ orderId, documentType, file }: {
    orderId: string;
    documentType: OrderDocument['document_type'];
    file: File;
  }) => {
    const order=orders.find(o=>o.id===orderId);
    const expectedSha256=order&&isMercadoLivrePdfOrder(order)&&documentType==='order_pdf'?mercadoLivrePdfHash(order):null;
    const data = await uploadOrderDocument({ orderId, documentType, file, source: 'operacoes',expectedSha256 });
    await fetchSeparation();
    return data as OrderDocument;
  }, [fetchSeparation,orders]);

  /** Sincroniza o anexo de um pedido recém-criado sem depender do ciclo da lista. */
  const refreshDocumentsForOrder = useCallback(async (orderId: string) => {
    const { data, error } = await db
      .from('order_documents')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    setDocuments(current => [
      ...current.filter(document => document.order_id !== orderId),
      ...((data ?? []) as OrderDocument[]),
    ]);
  }, []);

  const openDocument = useCallback(async (document: OrderDocument, expectedSha256?: string|null) => {
    if (document.storage_bucket && document.storage_path) {
      const documentWindow = window.open('', '_blank');
      if (!documentWindow) throw new Error('O navegador bloqueou a abertura do documento.');
      documentWindow.opener = null;
      try {
        if(expectedSha256) {
          const {data:blob,error:downloadError}=await db.storage.from(document.storage_bucket).download(document.storage_path);
          if(downloadError||!blob)throw new Error('Não foi possível carregar o PDF original.');
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
          if(hash!==expectedSha256)throw new Error('O documento anexado não corresponde ao PDF original. Anexe novamente o arquivo importado.');
          const url=URL.createObjectURL(new Blob([blob],{type:'application/pdf'}));
          documentWindow.location.assign(url);
          window.setTimeout(()=>URL.revokeObjectURL(url),300000);
          return;
        }
        const { data, error } = await db.storage
          .from(document.storage_bucket)
          .createSignedUrl(document.storage_path, 60 * 5);
        if (error) throw error;
        if (!documentWindow) throw new Error('O navegador bloqueou a abertura do documento.');
        documentWindow.location.assign(data.signedUrl);
      } catch (error) {
        documentWindow?.close();
        throw error;
      }
      return;
    }
    if(expectedSha256)throw new Error('O PDF original deve estar no armazenamento privado.');
    if (!document.file_url) throw new Error('Documento sem local de arquivo disponível.');
    const documentWindow = window.open('', '_blank');
    if (!documentWindow) throw new Error('O navegador bloqueou a abertura do documento.');
    documentWindow.opener = null;
    try {
      documentWindow.location.assign(document.file_url);
    } catch (error) {
      documentWindow.close();
      throw error;
    }
  }, []);

  return { loading, separationByOrderId, documentsByOrderId, markPrinted, finalize, updateOrderOperationalDestination, uploadDocument, refreshDocumentsForOrder, openDocument, refetch: fetchSeparation };
}
