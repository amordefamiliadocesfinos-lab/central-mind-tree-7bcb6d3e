import { createClient } from "@supabase/supabase-js";
import { defineTool, type ToolContext } from "@lovable.dev/mcp-js";
import { z } from "zod";

const uuid = z.string().uuid();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "0001-01-01";
  });
const amount = z
  .string()
  .regex(/^(0|[1-9]\d{0,8})\.\d{2}$/)
  .refine((s) => Number(s) > 0);
const externalId = z
  .string()
  .min(1)
  .max(512)
  .refine((s) => s === s.trim());
const kind = z.enum(["bank", "card"]);
const file = {
  file_name: z.string().trim().min(1).max(255),
  file_type: z.enum(["ofx", "csv"]),
  file_digest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .describe("SHA-256 do arquivo original, calculado a partir dos bytes reais."),
};
const row = z
  .object({
    external_id: externalId,
    type: z.enum(["pagar", "receber"]),
    description: z.string().min(1).max(1000),
    value: amount,
    movement_date: day,
    due_date: day,
    category_id: uuid.optional(),
  })
  .strict();
const financialAccountScope = { context_id: uuid, account_id: uuid, kind };
const fail = (message: string) => ({ content: [{ type: "text" as const, text: message }], isError: true });
type Rpc =
  | "fin_mc_oauth_references_v1"
  | "fin_mc_oauth_account_state_v1"
  | "fin_mc_oauth_import_new_v1"
  | "fin_mc_oauth_reconcile_v1";
// No caller-supplied actor, SQL, credential or service role. The OAuth token
// is verified by Auth and the RPC independently resolves the delegation.
async function invoke(ctx: ToolContext, name: Rpc, args: Record<string, unknown> = {}) {
  if (!ctx.isAuthenticated()) return fail("Acesso financeiro não autenticado.");
  try {
    const url = process.env.SUPABASE_URL,
      key = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return fail("Canal financeiro indisponível.");
    const token = ctx.getToken();
    const client = createClient(url, key, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: identity, error: authError } = await client.auth.getUser(token);
    if (authError || !identity.user || identity.user.is_anonymous) return fail("Identidade financeira não autorizada.");
    const { data, error } = await client.rpc(name, args);
    if (error) {
      if (error.code === "42501") return fail("Contexto, conta ou autorização do conector indisponível.");
      if (error.code === "23505")
        return fail("Identidade repetida ou fato semelhante. Revise o registro existente antes de continuar.");
      if (["55P03", "40001", "40P01"].includes(error.code))
        return fail("Operação concorrente. Confira o resultado antes de repetir com os mesmos identificadores.");
      return fail("Operação financeira não confirmada. Consulte o contexto antes de repetir.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return fail("Resposta financeira não confirmada.");
    return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
  } catch {
    return fail("Canal financeiro indisponível. Nenhuma conclusão de registro pode ser assumida.");
  }
}
export const financialContextReferences = defineTool({
  name: "financial_context_references",
  title: "Contas autorizadas do Financeiro Multicontexto",
  description:
    "Consulta somente contextos, contas e categorias delegados ao conector OAuth. Não inclui a operação empresarial G3.",
  // SDK 0.20.0 converts a truly empty raw shape via its open-object fallback.
  // An optional never field has no valid JSON value: with additionalProperties
  // false, the only accepted JSON object is still {}. Native CI proves parity.
  inputSchema: { __no_arguments: z.never().optional() },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (_input, ctx) => invoke(ctx, "fin_mc_oauth_references_v1"),
});
export const financialContextAccountState = defineTool({
  name: "financial_context_account_state",
  title: "Consultar conta financeira autorizada",
  description:
    "Consulta saldo registrado, obrigações por vencimento e movimentos por data na conta autorizada. Não representa saldo bancário verificado. Paginação independente dos dois grupos.",
  inputSchema: {
    ...financialAccountScope,
    from_date: day,
    to_date: day,
    limit: z.number().int().min(1).max(300).optional(),
    offset: z.number().int().min(0).max(1000000).optional(),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (i, ctx) =>
    invoke(ctx, "fin_mc_oauth_account_state_v1", {
      p_context: i.context_id,
      p_account: i.account_id,
      p_kind: i.kind,
      p_from: i.from_date,
      p_to: i.to_date,
      p_limit: i.limit ?? 100,
      p_offset: i.offset ?? 0,
    }),
});
export const financialContextImport = defineTool({
  name: "financial_context_import_new",
  title: "Registrar fatos novos de extrato",
  description:
    "Registra fatos novos comprovados após revisão do extrato original. OFX/CSV bancário com identificadores estáveis; OFX de compras no cartão com vencimento de fatura. Não invente identidade, digest, valores ou datas. Não executa pagamentos externos. Repetir a mesma identidade não duplica fatos.",
  inputSchema: { ...financialAccountScope, ...file, rows: z.array(row).min(1).max(300) },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  handler: async (i, ctx) =>
    invoke(ctx, "fin_mc_oauth_import_new_v1", {
      p_context: i.context_id,
      p_account: i.account_id,
      p_kind: i.kind,
      p_file_name: i.file_name,
      p_file_type: i.file_type,
      p_file_digest: i.file_digest,
      p_rows: i.rows,
    }),
});
export const financialContextReconcile = defineTool({
  name: "financial_context_reconcile_bank",
  title: "Conciliar fato bancário com registro existente",
  description:
    "Após conferir evidência original e identificar exatamente uma obrigação (entry) ou movimento existente (movement), registra a baixa ou vincula evidência sem repetir o caixa. Não paga externamente, não liquida faturas ou estornos.",
  inputSchema: {
    context_id: uuid,
    account_id: uuid,
    ...file,
    mode: z.enum(["entry", "movement"]),
    target_id: uuid,
    external_id: externalId,
    type: z.enum(["pagar", "receber"]),
    description: z.string().min(1).max(1000),
    value: amount,
    movement_date: day,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  handler: async (i, ctx) =>
    invoke(ctx, "fin_mc_oauth_reconcile_v1", {
      p_context: i.context_id,
      p_account: i.account_id,
      p_mode: i.mode,
      p_target: i.target_id,
      p_file_name: i.file_name,
      p_file_type: i.file_type,
      p_file_digest: i.file_digest,
      p_external: i.external_id,
      p_type: i.type,
      p_description: i.description,
      p_value: i.value,
      p_date: i.movement_date,
    }),
});
// Do not register in deployed MCP until the migration, legacy scope and OAuth
// grant lifecycle are validated. This module is included in candidate tests.
