const LABEL_BUCKET = 'shopee-labels';
const LABEL_MAX_BYTES = 4 * 1024 * 1024;

/** @returns {Promise<{status:number,error:string}|{orderId:string,storagePath:string,existingId:string|null}>} */
async function labelDocumentLocator(
  core, payload, activeChannelAccount,
) {
  const channelAccountId = String(payload.channel_account_id);
  const shopId = Number(payload.shop_id);
  const orderSn = String(payload.order_sn);
  const packageNumber = payload.package_number === null ? null : String(payload.package_number);

  const account = await activeChannelAccount(core, channelAccountId);
  if (account.unavailable) return { status: 503, error: 'core_unavailable' };
  if (!account.ok) return { status: 409, error: 'channel_account_unavailable' };

  const [oauth, found] = await Promise.all([
    core.from('shopee_oauth_connections').select('shop_id')
      .eq('channel_account_id', channelAccountId).eq('environment', 'live').maybeSingle(),
    core.from('orders').select('id,order_number')
      .eq('channel_account_id', channelAccountId)
      .eq('order_number', orderSn)
      .eq('sale_origin', 'shopee_open_platform')
      .limit(2),
  ]);
  if (oauth.error || found.error) return { status: 503, error: 'label_reference_lookup_failed' };
  if (Number(oauth.data?.shop_id) !== shopId || (found.data ?? []).length !== 1) {
    return { status: 409, error: 'label_order_account_mismatch' };
  }

  const orderId = String(found.data[0].id);
  const keyBytes = new TextEncoder().encode([channelAccountId, shopId, orderSn, packageNumber ?? ''].join(':'));
  const digest = await crypto.subtle.digest('SHA-256', keyBytes);
  const key = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const storagePath = orderId + '/shopee-' + key + '.pdf';
  const existing = await core.from('order_documents')
    .select('id,order_id,document_type,source').eq('storage_bucket', LABEL_BUCKET)
    .eq('storage_path', storagePath).limit(2);
  if (existing.error) return { status: 503, error: 'label_document_lookup_failed' };
  if ((existing.data ?? []).length > 1) return { status: 409, error: 'label_document_duplicate' };
  if (existing.data?.length === 1 && (
    existing.data[0].order_id !== orderId
    || existing.data[0].document_type !== 'shipping_label'
    || existing.data[0].source !== 'shopee_open_platform'
  )) return { status: 409, error: 'label_document_conflict' };
  return { orderId, storagePath, existingId: existing.data?.[0]?.id ?? null };
}

/** @returns {Promise<{status:number,body:Record<string,unknown>}>} */
export async function executeLabelAction(core, payload, { activeChannelAccount }) {
  const locator = await labelDocumentLocator(core, payload, activeChannelAccount);
  if ('error' in locator) return { status: locator.status, body: { error: locator.error } };
  if (locator.existingId) {
    return {
      status: 200,
      body: { status: 'ok', action: payload.action, already_exists: true, document_id: locator.existingId },
    };
  }

  // Recover using the identity-bound private object's own fingerprint.
  // A subsequent Shopee download can regenerate PDF metadata and bytes.
  const downloaded = await core.storage.from(LABEL_BUCKET).download(locator.storagePath);
  if (downloaded.error || !downloaded.data) {
    const missing = ['404', 'not_found', 'NoSuchKey'].includes(String(downloaded.error?.statusCode ?? downloaded.error?.status ?? downloaded.error?.code));
    if (payload.action !== 'shopee.shipping_label.prepare') return { status: missing ? 409 : 503,
      body: { error: missing ? 'label_upload_missing' : 'label_storage_unavailable' } };
    if (!missing) return { status: 503, body: { error: 'label_storage_unavailable' } };
    const { data, error } = await core.storage.from(LABEL_BUCKET).createSignedUploadUrl(locator.storagePath);
    if (error || !data?.signedUrl) return { status: 503, body: { error: 'label_upload_prepare_failed' } };
    return { status: 200, body: { status: 'ok', action: payload.action, already_exists: false,
      upload_url: data.signedUrl, storage_path: locator.storagePath } };
  }
  if (downloaded.data.size > LABEL_MAX_BYTES) return { status: 409, body: { error: 'label_pdf_invalid' } };
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  if (bytes.length > LABEL_MAX_BYTES || bytes.length < 16
      || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    return { status: 409, body: { error: 'label_pdf_invalid' } };
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actualHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (payload.action === 'shopee.shipping_label.prepare') {
    return { status: 200, body: { status: 'ok', action: payload.action, already_exists: false,
      stored_object: true, sha256: actualHash, file_size: bytes.length } };
  }
  if (actualHash !== payload.sha256 || bytes.length !== Number(payload.file_size)) {
    return { status: 409, body: { error: 'label_integrity_mismatch' } };
  }

  const inserted = await core.from('order_documents').insert({
    order_id: locator.orderId,
    document_type: 'shipping_label',
    file_url: null,
    file_name: 'shopee-' + String(payload.order_sn) + '.pdf',
    source: 'shopee_open_platform',
    storage_bucket: LABEL_BUCKET,
    storage_path: locator.storagePath,
    mime_type: 'application/pdf',
    file_size: bytes.length,
  }).select('id').single();
  if (inserted.error || !inserted.data?.id) {
    if (inserted.error?.code === '23505') {
      const concurrent = await labelDocumentLocator(core, payload, activeChannelAccount);
      if (!('error' in concurrent) && concurrent.existingId) return { status: 200,
        body: { status: 'ok', action: payload.action, already_exists: true, document_id: concurrent.existingId } };
    }
    return { status: 503, body: { error: 'label_document_persistence_failed' } };
  }
  return { status: 200, body: { status: 'ok', action: payload.action,
    already_exists: false, document_id: String(inserted.data.id) } };
}
