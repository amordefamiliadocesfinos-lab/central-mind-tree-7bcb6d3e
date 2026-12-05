import { createDispatch, createHandler } from "./handler.ts";
const apiKey = Deno.env.get("CHATGPT_FINANCE_API_KEY") ?? "";
const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
Deno.serve(url && serviceKey ? createHandler({ apiKey, dispatch: createDispatch(url, serviceKey) }) :
  () => Response.json({ error: { code: "GATEWAY_NOT_CONFIGURED" } }, { status: 503 }));
