import { z } from "npm:zod@3.25.76";

export const OWNER = "701c0612-a2da-4a8e-b9f1-4322d801ca8c";
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "0001-01-01";
}, "Invalid calendar date");
const amount = z.string().regex(/^(0|[1-9]\d{0,8})\.\d{2}$/).refine((s) => Number(s) > 0);
const pagination = { limit: z.number().int().min(1).max(500).default(100), offset: z.number().int().min(0).max(1000000).default(0) };
const key = z.string().min(8).max(128).regex(/^[A-Za-z0-9_.:-]+$/);
export const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list_reference_data"), payload: z.object(pagination).strict() }).strict(),
  z.object({ action: z.literal("query_uncategorized"), payload: z.object({ ...pagination, from_date: date.optional(), to_date: date.optional(), account_id: uuid.optional() }).strict() }).strict(),
  z.object({ action: z.literal("batch_update_categories"), idempotency_key: key.optional(), payload: z.object({ items: z.array(z.object({ transaction_id: uuid, category_id: uuid, context: z.string().max(500).optional() }).strict()).min(1).max(300) }).strict() }).strict(),
  z.object({ action: z.literal("create_transaction"), idempotency_key: key, payload: z.object({ account_id: uuid, category_id: uuid, type: z.enum(["pagar", "receber"]), description: z.string().trim().min(1).max(1000), amount, due_date: date }).strict() }).strict(),
  z.object({ action: z.literal("link_card_obligation"), idempotency_key: key, payload: z.object({ account_id: uuid, file_name: z.string().min(5).max(255).regex(/\.ofx$/i), file_digest: z.string().regex(/^[a-f0-9]{64}$/), items: z.array(z.object({ transaction_id: uuid, category_id: uuid, source_date: date, due_date: date, amount, description: z.string().trim().min(1).max(1000), external_id: z.string().trim().min(1).max(512) }).strict()).min(1).max(100) }).strict() }).strict(),
]);

export type GatewayRequest = z.infer<typeof requestSchema>;
export class RpcError extends Error {
  constructor(public code: string) { super(code); }
}
type Dependencies = { apiKey: string; dispatch: (request: GatewayRequest) => Promise<unknown> };
const respond = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

// Compare fixed-length SHA-256 digests, so no early return depends on a matching prefix.
export async function secureEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [left, right] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  const x = new Uint8Array(left), y = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}

async function readLimited(req: Request): Promise<string> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 262144) { await reader.cancel(); throw new RpcError("BODY_TOO_LARGE"); }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

export function createHandler(deps: Dependencies) {
  return async (req: Request): Promise<Response> => {
    const request_id = crypto.randomUUID();
    const error = (status: number, code: string) => respond(status, { error: { code, request_id } });
    if (deps.apiKey.length < 32) return error(503, "GATEWAY_NOT_CONFIGURED");
    const authorization = req.headers.get("authorization");
    const bearer = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1];
    const alternate = req.headers.get("x-api-key");
    if ((authorization && !bearer) || (bearer && alternate) || !(bearer ?? alternate) ||
      (bearer ?? alternate)!.length > 1024 || !await secureEqual(bearer ?? alternate ?? "", deps.apiKey)) return error(401, "UNAUTHORIZED");
    if (req.method !== "POST") return error(405, "METHOD_NOT_ALLOWED");
    if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return error(415, "JSON_REQUIRED");
    try {
      const parsed = requestSchema.safeParse(JSON.parse(await readLimited(req)));
      if (!parsed.success) return error(400, "INVALID_REQUEST");
      const body = parsed.data;
      if (body.action === "query_uncategorized" && body.payload.from_date && body.payload.to_date && body.payload.from_date > body.payload.to_date) return error(400, "INVALID_DATE_RANGE");
      if (body.action === "batch_update_categories" || body.action === "link_card_obligation") {
        if (new Set(body.payload.items.map((i) => i.transaction_id)).size !== body.payload.items.length) return error(400, "DUPLICATE_TARGET");
      }
      return respond(200, { data: await deps.dispatch(body), request_id });
    } catch (e) {
      if (e instanceof SyntaxError || e instanceof TypeError) return error(400, "INVALID_JSON");
      if (e instanceof RpcError) {
        if (e.code === "BODY_TOO_LARGE") return error(413, e.code);
        if (e.code === "42501") return error(403, "OWNER_AUTHORITY_REQUIRED");
        if (["23505", "55P03", "40001", "40P01"].includes(e.code)) return error(409, "CONFLICT");
        if (["22023", "22P02", "22007", "22008", "23514", "23503", "P0001"].includes(e.code)) return error(422, "BUSINESS_RULE_REJECTED");
        if (e.code === "UPSTREAM_UNAVAILABLE") return error(503, e.code);
      }
      return error(500, "INTERNAL_ERROR");
    }
  };
}

// No caller-supplied actor, SQL, table name, or service credentials cross this boundary.
export function createDispatch(url: string, serviceKey: string, fetcher: typeof fetch = fetch): Dependencies["dispatch"] {
  const endpoint = new URL("/rest/v1/rpc/finance_agent_dispatch_v1", url);
  if (endpoint.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(endpoint.hostname)) throw new Error("HTTPS required");
  return async (body) => {
    let response: Response;
    try {
      response = await fetcher(endpoint, { method: "POST", headers: { "Authorization": `Bearer ${serviceKey}`, "apikey": serviceKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_actor: OWNER, p_action: body.action, p_payload: body.payload, p_idempotency_key: "idempotency_key" in body ? body.idempotency_key ?? null : null }),
        signal: AbortSignal.timeout(25000), redirect: "error" });
    } catch { throw new RpcError("UPSTREAM_UNAVAILABLE"); }
    if (!response.ok) {
      const failure = await response.json().catch(() => ({}));
      throw new RpcError(failure.code ?? "UPSTREAM_UNAVAILABLE");
    }
    return await response.json();
  };
}
