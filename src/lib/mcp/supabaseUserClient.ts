import { createClient } from "@supabase/supabase-js";
import type { ToolContext } from "@lovable.dev/mcp-js";

type EnvReader = (name: string) => string | undefined;
type UserContext = Pick<ToolContext, "isAuthenticated" | "getToken">;

// Resolve per invocation, never at module initialization (native manifest extraction
// and local CI do not have production credentials). Prefer Deno's official Edge API.
function runtimeEnv(name: string): string | undefined {
  const edge = (globalThis as typeof globalThis & { Deno?: { env?: { get(name: string): string | undefined } } }).Deno;
  return edge?.env?.get(name) ?? (typeof process !== "undefined" ? process.env[name] : undefined);
}

function publicKey(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const key = value.trim();
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return key;
  // Legacy anon JWT only. This classification does not authenticate the JWT;
  // the gateway verifies it. Never accept service_role or sb_secret_ keys.
  const parts = key.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return undefined;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.role === "anon" ? key : undefined;
  } catch {
    return undefined;
  }
}

export function resolveMcpSupabaseConfig(read: EnvReader = runtimeEnv) {
  const url = read("SUPABASE_URL")?.trim();
  if (!url) return null;
  let defaultPublicKey: string | undefined;
  try {
    const keys = JSON.parse(read("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    // Supabase documents the default entry; never select an arbitrary key.
    defaultPublicKey = publicKey(keys?.default);
  } catch {
    /* allow the documented legacy public key fallback */
  }
  const key = defaultPublicKey ?? publicKey(read("SUPABASE_ANON_KEY")) ?? publicKey(read("SUPABASE_PUBLISHABLE_KEY"));
  return key ? { url, key } : null;
}

export class McpConfigError extends Error {
  constructor() {
    super("Canal MCP indisponível.");
    this.name = "McpConfigError";
  }
}

// Keep the caller's OAuth access token as Authorization. The public API key
// identifies the project only and cannot substitute for the caller's identity.
export function createMcpUserClient(ctx: UserContext, read: EnvReader = runtimeEnv) {
  if (!ctx.isAuthenticated()) throw new Error("Não autenticado");
  const token = ctx.getToken();
  if (!token || !token.trim()) throw new Error("Não autenticado");
  const config = resolveMcpSupabaseConfig(read);
  if (!config) throw new McpConfigError();
  return createClient(config.url, config.key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
