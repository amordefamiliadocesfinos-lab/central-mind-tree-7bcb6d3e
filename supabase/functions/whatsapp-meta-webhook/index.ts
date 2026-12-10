// CLEAN-02 (PR #1613): o conector Meta preserva o conteúdo disponível de eventos system e order.
import { createClient } from "npm:@supabase/supabase-js@2";
import { normalizeBrPhone } from "../_shared/whatsapp/connector.ts";
import { getWhatsAppConnector } from "../_shared/whatsapp/meta-connector.ts";
import { refreshLiveContextAfterEvent } from "../_shared/crm/live-context.ts";
import { applyInboundTemporalAuthority } from "../_shared/crm/temporal-authority-inbound.ts";
import { applyOutboundOperationalEffects } from "../_shared/crm/outbound-operational.ts";
import {
  decideCrmWebhookConversationEffect,
  guardCrmWebhookConversationMutation,
} from "../_shared/crm/webhook-event-guard.ts";

import {
  resolvePrivateInboundProtectedScope,
  receiveOfficialPrivateDocument,
  stageOfficialPrivatePrelink,
  recoverOfficialPrivateReplay,
} from "../_shared/crm/private-documents/official.mjs";

const MAX_BODY_BYTES = 256 * 1024;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

type ContactMatch = {
  id: string;
  name: string | null;
  funnel_status: string | null;
  type: string | null;
  is_active: boolean | null;
};

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function mediaExtension(mimeType?: string, filename?: string) {
  const fromName = filename
    ?.split(".")
    .pop()
    ?.replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
  if (fromName) return fromName;
  const extensions: Record<string, string> = {
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "application/pdf": "pdf",
  };
  return extensions[String(mimeType ?? "").split(";")[0]] ?? "bin";
}

function normalizeName(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

async function validSignature(raw: string, signature: string | null, secret: string) {
  if (!signature?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const expected = `sha256=${Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")}`;
  return constantTimeEqual(expected, signature);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const verifyToken = Deno.env.get("META_WHATSAPP_VERIFY_TOKEN") ?? "";

  if (req.method === "GET") {
    const valid =
      url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === verifyToken &&
      Boolean(verifyToken);
    return valid
      ? new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 })
      : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const appSecret = Deno.env.get("META_APP_SECRET") ?? "";
  if (!appSecret) return json({ error: "Webhook não configurado" }, 503);
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Payload muito grande" }, 413);
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256"), appSecret)))
    return json({ error: "Assinatura inválida" }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const connector = getWhatsAppConnector();
  const events = connector.normalizeWebhooks(payload);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  let processed = 0;

  for (const evt of events) {
    if (!evt.accepted || !evt.deduplicationKey) continue;
    // Preserve protected contacts on suspension; unrelated contacts keep existing flow.
    const privateAttachment = await resolvePrivateInboundProtectedScope(
      evt,
      async (instance: string, sender: string) => {
        const { data, error } = await supabase.rpc("crm_private_document_protected_sender", {
          p_instance: instance,
          p_sender: sender,
        });
        if (error) throw error;
        return data;
      },
    );
    let privateAttachmentPending = false;
    const receiptWrite = supabase.from("integration_webhook_receipts").insert({
      provider_name: evt.providerName,
      provider_instance_ref: evt.providerInstanceRef,
      event_type: evt.eventType,
      deduplication_key: evt.deduplicationKey,
      processing_status: "processing",
    });
    const { data: privateReceipt, error: receiptError } = privateAttachment
      ? await receiptWrite.select("id").single()
      : await receiptWrite;
    if (receiptError?.code === "23505") {
      // Signed duplicate: recover only the exact previously staged attachment.
      // Never replay message/contact/conversation effects.
      if (privateAttachment) await recoverOfficialPrivateReplay(evt, (name: string) => Deno.env.get(name), req.signal);
      continue;
    }
    if (receiptError) {
      console.error("receipt failed", receiptError.message);
      continue;
    }

    const finish = async (status: string, error?: string) => {
      await supabase
        .from("integration_webhook_receipts")
        .update({
          processing_status: status,
          error_message: privateAttachmentPending
            ? error
              ? error + "; private_document_pending"
              : "private_document_pending"
            : (error ?? null),
          processed_at: new Date().toISOString(),
        })
        .eq("deduplication_key", evt.deduplicationKey!);
    };

    try {
      await supabase.from("whatsapp_integrations").upsert(
        {
          provider: evt.providerName,
          instance_reference: evt.providerInstanceRef,
          connection_status: "connected",
          last_webhook_at: new Date().toISOString(),
          last_checked_at: new Date().toISOString(),
        },
        { onConflict: "instance_reference" },
      );

      if (evt.eventType === "status") {
        await supabase
          .from("service_messages")
          .update({
            // Status de entrega/leitura não é a data da mensagem original.
            // Preservar provider_timestamp para ordenação e autoridade temporal do CRM.
            delivery_status: evt.content,
            error_code: evt.errorCode ?? null,
          })
          .eq("provider_name", evt.providerName)
          .eq("provider_instance_ref", evt.providerInstanceRef)
          .eq("external_message_id", evt.externalMessageId);
        await finish("processed");
        processed++;
        continue;
      }

      // Reações são metadados de mensagem, não novo atendimento P0.
      if (evt.messageType === "reaction") {
        await finish("ignored", "reaction_not_a_customer_message");
        processed++;
        continue;
      }

      const phone = normalizeBrPhone(evt.contactPhoneRaw);
      if (!phone) {
        await finish("ignored", "telefone inválido");
        continue;
      }
      const inbound = evt.direction !== "outbound";

      // Primeiro respeita um vínculo de conversa já existente para este número.
      // Isso é a autoridade mais forte quando há contatos duplicados no cadastro.
      let conversation: {
        id: string;
        unread_count?: number | null;
        contact_id?: string | null;
        attendance_state?: string | null;
        return_at?: string | null;
        last_inbound_at?: string | null;
        last_outbound_at?: string | null;
        funnel_stage?: string | null;
      } | null = null;
      const byHandle = await supabase
        .from("service_conversations")
        .select("id,unread_count,contact_id,attendance_state,return_at,last_inbound_at,last_outbound_at,funnel_stage")
        .eq("contact_handle", phone)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (byHandle.error) throw byHandle.error;
      conversation = byHandle.data;

      let contact: ContactMatch | null = null;
      if (conversation?.contact_id) {
        const existingContact = await supabase
          .from("contacts")
          .select("id,name,funnel_status,type,is_active")
          .eq("id", conversation.contact_id)
          .maybeSingle();
        if (existingContact.error) throw existingContact.error;
        contact = existingContact.data as ContactMatch | null;
      }

      if (!contact) {
        const matchResult = await supabase
          .from("contacts")
          .select("id,name,funnel_status,type,is_active")
          .eq("phone_normalized", phone)
          .limit(5);
        if (matchResult.error) throw matchResult.error;
        const matches = (matchResult.data ?? []) as ContactMatch[];

        if (matches.length === 1) {
          contact = matches[0];
        } else if (matches.length > 1) {
          // Em duplicidade, tenta uma resolução inequívoca antes de desistir.
          // Nunca cria conversa órfã silenciosamente.
          const eventName = normalizeName(evt.contactName);
          const sameName = eventName ? matches.filter((candidate) => normalizeName(candidate.name) === eventName) : [];
          if (sameName.length === 1) {
            contact = sameName[0];
          } else {
            const staged = matches.filter(
              (candidate) =>
                candidate.is_active !== false && candidate.type !== "fornecedor" && Boolean(candidate.funnel_status),
            );
            if (staged.length === 1) {
              contact = staged[0];
            } else {
              const active = matches.filter((candidate) => candidate.is_active !== false);
              if (active.length === 1) contact = active[0];
            }
          }
          if (!contact) throw new Error("identidade WhatsApp ambígua: múltiplos contatos para o mesmo telefone");
        } else {
          const created = await supabase
            .from("contacts")
            .insert({
              name: evt.contactName?.trim() || `Contato WhatsApp ${phone.slice(-4)}`,
              whatsapp: phone,
              origem_lead: "WhatsApp",
              funnel_status: "novo_lead",
              is_active: true,
            })
            .select("id,name,funnel_status,type,is_active")
            .single();
          if (created.error) throw created.error;
          contact = created.data as ContactMatch;
        }
      }

      // Repara conversa antiga sem contact_id quando o número agora pôde ser
      // resolvido de forma inequívoca.
      if (conversation && contact && conversation.contact_id !== contact.id) {
        const linked = await supabase
          .from("service_conversations")
          .update({
            contact_id: contact.id,
            contact_name: contact.name ?? evt.contactName ?? null,
            ...(contact.funnel_status ? { funnel_stage: contact.funnel_status } : {}),
          })
          .eq("id", conversation.id);
        if (linked.error) throw linked.error;
        conversation = { ...conversation, contact_id: contact.id };
      }

      if (!conversation && contact) {
        const result = await supabase
          .from("service_conversations")
          .select("id,unread_count,contact_id,attendance_state,return_at,last_inbound_at,last_outbound_at,funnel_stage")
          .eq("contact_id", contact.id)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (result.error) throw result.error;
        conversation = result.data;
      }
      if (!conversation) {
        const result = await supabase
          .from("service_conversations")
          .insert({
            contact_id: contact!.id,
            contact_name: contact!.name ?? evt.contactName ?? null,
            contact_handle: phone,
            status: "open",
            funnel_stage: contact!.funnel_status ?? "novo_lead",
            channel: "whatsapp",
          })
          .select("id,contact_id,unread_count,attendance_state,return_at,last_inbound_at,last_outbound_at,funnel_stage")
          .single();
        if (result.error) throw result.error;
        conversation = result.data;
      }

      const now = evt.providerTimestamp ?? new Date().toISOString();
      // Receipts e restrição de unicidade devem impedir também eco de envio
      // já gravado em whatsapp-send, não só duplicação do próprio webhook.
      if (evt.externalMessageId) {
        const { data: stored, error: lookupError } = await supabase
          .from("service_messages")
          .select("id")
          .eq("conversation_id", conversation!.id)
          .eq("external_message_id", evt.externalMessageId)
          .limit(1)
          .maybeSingle();
        if (lookupError) throw lookupError;
        if (stored) {
          await finish("ignored", "duplicate_message");
          processed++;
          continue;
        }
      }

      let mediaUrl: string | null = null;
      let mediaMimeType: string | null = evt.mediaMimeType ?? null;
      if (!privateAttachment && evt.mediaId && connector.downloadMedia) {
        try {
          const media = await connector.downloadMedia(evt.mediaId);
          mediaMimeType = media.mimeType || mediaMimeType;
          const extension = mediaExtension(mediaMimeType ?? undefined, evt.mediaFilename);
          const safeMessageId = String(evt.externalMessageId ?? crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, "_");
          const path = `whatsapp/${evt.providerInstanceRef}/${safeMessageId}.${extension}`;
          const { error: uploadError } = await supabase.storage.from("media").upload(path, media.bytes, {
            contentType: mediaMimeType ?? "application/octet-stream",
            upsert: true,
          });
          if (uploadError) throw uploadError;
          mediaUrl = supabase.storage.from("media").getPublicUrl(path).data.publicUrl;
        } catch (mediaError) {
          console.error("meta media persistence failed", (mediaError as Error).message);
        }
      }
      const privateMessageId = privateAttachment ? crypto.randomUUID() : undefined;
      const privateContext = {
        receiptId: privateReceipt?.id,
        providerReceiptId: privateReceipt?.id,
        messageId: privateMessageId,
        conversationId: conversation!.id,
        contactId: conversation!.contact_id,
      };
      const prelinked = privateAttachment
        ? await stageOfficialPrivatePrelink(evt, privateContext, (name: string) => Deno.env.get(name), req.signal)
        : false;
      // Journal failure must not erase the message; the private attachment
      // stays pending and never falls back to public media.
      if (privateAttachment && !prelinked) privateAttachmentPending = true;
      const messageWrite = supabase.from("service_messages").insert({
        ...(privateAttachment ? { id: privateMessageId } : {}),
        conversation_id: conversation!.id,
        sender: inbound ? "customer" : "agent",
        content: evt.content ?? "Mensagem não suportada",
        is_ai_suggested: false,
        external_message_id: evt.externalMessageId,
        direction: evt.direction ?? "inbound",
        message_type: evt.messageType ?? "text",
        delivery_status: inbound ? "received" : "sent",
        provider_timestamp: now,
        source: evt.source ?? "provider",
        provider_name: evt.providerName,
        provider_instance_ref: evt.providerInstanceRef,
        media_url: mediaUrl,
        media_mime_type: mediaMimeType,
        media_filename: evt.mediaFilename ?? null,
        media_caption: evt.mediaCaption ?? null,
      });
      const { data: privateMessage, error: messageError } = privateAttachment
        ? await messageWrite.select("id,conversation_id").single()
        : await messageWrite;
      if (messageError && messageError.code !== "23505") throw messageError;
      if (messageError?.code === "23505") {
        await finish("ignored", "duplicate_message");
        processed++;
        continue;
      }

      // Private candidate: existing signature/receipt and canonical message first.
      // No public fallback even on failure. Preserve existing commercial effects.
      if (privateAttachment && prelinked && privateMessage?.id === privateMessageId) {
        const outcome = await receiveOfficialPrivateDocument(
          evt,
          {
            receiptId: privateReceipt?.id,
            providerReceiptId: privateReceipt?.id,
            messageId: privateMessage?.id,
            conversationId: privateMessage?.conversation_id,
            contactId: conversation!.contact_id,
          },
          (name: string) => Deno.env.get(name),
          req.signal,
        );
        privateAttachmentPending = !["ready", "existing"].includes(outcome.state);
      }

      // A inserção histórica não é permissão para reabrir a conversa. Releitura
      // imediatamente antes do writer evita usar snapshot velho do webhook.
      const { data: latest, error: latestError } = await supabase
        .from("service_conversations")
        .select(
          "id,contact_id,unread_count,attendance_state,return_at,last_inbound_at,last_outbound_at,last_message_at,resolved_at,status,funnel_stage",
        )
        .eq("id", conversation!.id)
        .maybeSingle();
      if (latestError || !latest) throw latestError || new Error("Conversa indisponível");
      const disposition = decideCrmWebhookConversationEffect({
        direction: inbound ? "inbound" : "outbound",
        messageType: evt.messageType,
        occurredAt: now,
        snapshot: latest,
      });
      if (!disposition.apply) {
        await finish("ignored", disposition.reason);
        processed++;
        continue;
      }

      // Inbound real reativa o contato e, quando ele ainda nunca entrou no CRM,
      // inicia a etapa canônica de Novo Lead. Etapas já existentes são preservadas.
      if (inbound && contact) {
        const contactPatch: Record<string, unknown> = {};
        if (contact.is_active === false) contactPatch.is_active = true;
        if (!contact.funnel_status && contact.type !== "fornecedor") contactPatch.funnel_status = "novo_lead";
        if (Object.keys(contactPatch).length > 0) {
          const updated = await supabase.from("contacts").update(contactPatch).eq("id", contact.id);
          if (updated.error) throw updated.error;
          contact = {
            ...contact,
            is_active: contactPatch.is_active === true ? true : contact.is_active,
            funnel_status:
              typeof contactPatch.funnel_status === "string" ? contactPatch.funnel_status : contact.funnel_status,
          };
        }
      }

      if (inbound) {
        let mutation = supabase
          .from("service_conversations")
          .update({
            last_message_at: now,
            ...(contact?.funnel_status ? { funnel_stage: contact.funnel_status } : {}),
            last_inbound_at: now,
            needs_reply: true,
            status: "open",
            resolved_at: null,
            attendance_state: "responder",
            unread_count: (latest.unread_count ?? 0) + 1,
            last_message_preview: (evt.content ?? "").slice(0, 100),
          })
          .eq("id", latest.id);
        mutation = guardCrmWebhookConversationMutation(mutation, latest);
        const { data: confirmed, error: conversationError } = await mutation.select("id").maybeSingle();
        if (conversationError) throw conversationError;
        if (!confirmed) {
          await finish("ignored", "conversation_changed_during_webhook");
          processed++;
          continue;
        }

        await applyInboundTemporalAuthority(supabase, {
          contactId: latest.contact_id ?? contact?.id ?? null,
          conversationId: latest.id,
          occurredAt: now,
        });
        await refreshLiveContextAfterEvent(supabase, {
          contactId: latest.contact_id ?? contact?.id,
          type: "inbound",
          occurredAt: now,
          summary: `Mensagem recebida: ${(evt.content ?? "").slice(0, 240)}`,
        });
      } else {
        // Eco móvel: escritor existente, porém condicionado ao estado vigente.
        await applyOutboundOperationalEffects(supabase, {
          conversation: { ...conversation!, ...latest },
          occurredAt: now,
          preview: evt.content ?? "",
          summaryText: evt.content ?? "",
          webhookSnapshot: latest,
        });
      }
      await finish("processed");
      processed++;
    } catch (error) {
      console.error("meta webhook processing failed", (error as Error).message);
      await finish("error", (error as Error).message);
    }
  }
  return json({ ok: true, received: events.length, processed });
});
