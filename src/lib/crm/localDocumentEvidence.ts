/** U4-B — consultative local document evidence, never a cadastral writer. */
export type LocalDocumentKind = 'pdf' | 'text_file';
export const LOCAL_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const LOCAL_DOCUMENT_MAX_PAGES = 10;
export const LOCAL_DOCUMENT_MAX_CHARS = 20000;
export const LOCAL_DOCUMENT_MAX_HINTS = 30;

export type LocalDocumentPage = { page: number; text: string };
export type LocalDocumentHint = {
  label: string;
  value: string;
  page: number;
  line: number;
};
export type LocalDocumentResult = {
  pagesRead: number;
  pagesWithoutText: number;
  hints: LocalDocumentHint[];
  partial: boolean;
};

/** Do not trust name or MIME alone. No remote source is accepted. */
export function validateLocalDocumentMetadata(kind: LocalDocumentKind, file: { name: string; size: number; type: string }) {
  const mime = file.type.trim().toLowerCase();
  const extension = file.name.toLowerCase().endsWith(kind === 'pdf' ? '.pdf' : '.txt');
  const mimeAllowed = !mime || mime === (kind === 'pdf' ? 'application/pdf' : 'text/plain');
  if (!extension || !mimeAllowed) throw new Error('Formato incompatível com o anexo selecionado.');
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > LOCAL_DOCUMENT_MAX_BYTES) throw new Error('Arquivo vazio ou acima de 5 MiB.');
}
export function decodeLocalText(bytes: Uint8Array): string {
  if (!bytes.length || bytes.length > LOCAL_DOCUMENT_MAX_BYTES) throw new Error('Arquivo fora do limite.');
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('TXT não é UTF-8 válido.'); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error('Arquivo de texto contém dados binários.');
  return text;
}
export function validateLocalPdfHeader(bytes: Uint8Array) {
  if (bytes.length < 8 || bytes.length > LOCAL_DOCUMENT_MAX_BYTES
    || String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Assinatura PDF não reconhecida.');
}

const labels: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'Nome / razão social', re: /^(?:nome completo|razão social|nome)\s*:\s*(.+)$/i },
  { label: 'Nome fantasia', re: /^nome fantasia\s*:\s*(.+)$/i },
  { label: 'Cidade', re: /^(?:cidade|município)\s*:\s*(.+)$/i },
  { label: 'UF', re: /^(?:uf|estado)\s*:\s*([A-Za-z]{2})$/i },
  { label: 'Produto', re: /^produto\s*:\s*(.+)$/i },
  { label: 'Quantidade declarada', re: /^quantidade\s*:\s*(.+)$/i },
  { label: 'Tipo declarado', re: /^(?:tipo de documento|documento)\s*:\s*(.+)$/i },
];
/** Minimize the preview: avoid contact numbers, credentials and financial/fiscal identifiers.
 * A filter is not an anonymization guarantee. Uncertain text stays unshown. */
function safePreview(value: string): boolean {
  const normalized = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return value.length > 0 && value.length <= 100
    && !/[<>{}\[\]@\\\x00-\x1f]/.test(value)
    && !/\d{4}|(?:\d[.\s\/-]*){7}|https?:|www\.|r\$/.test(normalized)
    && !/\b(?:cpf|cnpj|rg|pix|senha|token|cartao|banco|chave|conta bancaria|endereco|telefone|celular|e-?mail|ignore|instrucao|prompt|sistema|assistente)\b/.test(normalized);
}
/** Extract only explicitly labeled values, with page/line location. Never reuse
 * the customer-message extractor: a document is not a customer declaration. */
export function interpretLocalDocument(pages: readonly LocalDocumentPage[]): LocalDocumentResult {
  let chars = 0;
  let partial = pages.length > LOCAL_DOCUMENT_MAX_PAGES;
  let pagesWithoutText = 0;
  let pagesRead = 0;
  const hints: LocalDocumentHint[] = [];
  for (const page of pages.slice(0, LOCAL_DOCUMENT_MAX_PAGES)) {
    pagesRead++;
    if (!page.text.trim()) { pagesWithoutText++; partial = true; continue; }
    if (chars + page.text.length > LOCAL_DOCUMENT_MAX_CHARS) { partial = true; break; }
    chars += page.text.length;
    const lines = page.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      for (const entry of labels) {
        const match = entry.re.exec(line);
        if (!match) continue;
        const value = match[1].trim().replace(/\s+/g, ' ');
        if (!safePreview(value)) continue;
        if (hints.length >= LOCAL_DOCUMENT_MAX_HINTS) { partial = true; continue; }
        hints.push({ label: entry.label, value, page: page.page, line: i + 1 });
      }
    }
  }
  return { pagesRead, pagesWithoutText, hints, partial };
}
