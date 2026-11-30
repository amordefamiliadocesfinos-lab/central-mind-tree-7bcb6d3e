import {
  decodeLocalText, interpretLocalDocument, validateLocalDocumentMetadata, validateLocalPdfHeader,
  LOCAL_DOCUMENT_MAX_CHARS, LOCAL_DOCUMENT_MAX_PAGES,
  type LocalDocumentKind, type LocalDocumentPage, type LocalDocumentResult,
} from './localDocumentEvidence';

/** Browser-only processing of a user-selected File, not an attachment URL.
 * PDF.js and worker are bundled assets; do not enable URL/file loading or OCR. */
export async function readLocalCrmDocument(
  kind: LocalDocumentKind, file: File, signal: AbortSignal,
): Promise<LocalDocumentResult> {
  validateLocalDocumentMetadata(kind, file);
  const check = () => { if (signal.aborted) throw new Error('Leitura cancelada.'); };
  check();
  const bytes = new Uint8Array(await file.arrayBuffer());
  check();
  if (kind === 'text_file') {
    return interpretLocalDocument([{ page: 1, text: decodeLocalText(bytes) }]);
  }
  validateLocalPdfHeader(bytes);
  const pdfjs: any = await import('pdfjs-dist/build/pdf.mjs');
  const workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default;
  check();
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const task = pdfjs.getDocument({
    data: bytes,
    disableRange: true, disableStream: true, disableAutoFetch: true,
    useWorkerFetch: false, useWasm: false, enableXfa: false,
    isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
    stopAtErrors: true,
  });
  const destroy = () => { void task.destroy().catch(() => undefined); };
  signal.addEventListener('abort', destroy, { once: true });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async (): Promise<LocalDocumentResult> => {
      const pdf = await task.promise;
      check();
      const pages: LocalDocumentPage[] = [];
      let chars = 0;
      let limitReached = pdf.numPages > LOCAL_DOCUMENT_MAX_PAGES;
      for (let index = 1; index <= Math.min(pdf.numPages, LOCAL_DOCUMENT_MAX_PAGES); index++) {
        check();
        const page = await pdf.getPage(index);
        // Stream extraction so the text budget applies before materializing an entire page.
        const stream = page.streamTextContent();
        const reader = stream.getReader();
        let text = '';
        let overflow = false;
        try {
          while (true) {
            check();
            const chunk = await reader.read();
            if (chunk.done) break;
            for (const item of chunk.value.items) {
              if (typeof item.str !== 'string') continue;
              const next = item.str + (item.hasEOL ? '\n' : ' ');
              if (chars + text.length + next.length > LOCAL_DOCUMENT_MAX_CHARS) { overflow = true; break; }
              text += next;
            }
            if (overflow) break;
          }
        } finally {
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        }
        page.cleanup();
        if (overflow) { limitReached = true; break; }
        chars += text.length;
        pages.push({ page: index, text });
      }
      check();
      const result = interpretLocalDocument(pages);
      return { ...result, partial: result.partial || limitReached };
    };
    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => { destroy(); reject(new Error('Limite de tempo de leitura atingido.')); }, 15000);
    });
    return await Promise.race([read(), deadline]);
  } finally {
    if (timeout) clearTimeout(timeout);
    signal.removeEventListener('abort', destroy);
    destroy();
  }
}
