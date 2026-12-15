import test from "node:test";
import assert from "node:assert/strict";
import { resolveMcpSupabaseConfig, createMcpUserClient, McpConfigError } from "./supabaseUserClient.ts";

const url = "https://example.invalid";
const current = "sb_publishable_fixture_default";
const compat = "sb_publishable_fixture_compat";
const jwt = (role: string) => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ role })).toString("base64url"), "fixture"].join(".");
const anon = jwt("anon"), privileged = jwt("service_role");
const reader = (env: Record<string,string> = {}) => (name: string) => ({ SUPABASE_URL:url, ...env } as Record<string,string>)[name];
test("official default dictionary precedes public fallbacks", () => {
  assert.deepEqual(resolveMcpSupabaseConfig(reader({SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:current,other:compat}),SUPABASE_ANON_KEY:anon,SUPABASE_PUBLISHABLE_KEY:compat})),{url,key:current});
});
test("legacy public key, singular compatibility and malformed dictionary", () => {
  assert.deepEqual(resolveMcpSupabaseConfig(reader({SUPABASE_PUBLISHABLE_KEYS:"{broken",SUPABASE_ANON_KEY:anon})),{url,key:anon});
  assert.deepEqual(resolveMcpSupabaseConfig(reader({SUPABASE_PUBLISHABLE_KEY:compat})),{url,key:compat});
  assert.deepEqual(resolveMcpSupabaseConfig(reader({SUPABASE_PUBLISHABLE_KEY:anon})),{url,key:anon});
});
test("never use arbitrary named or elevated keys, even in the public variable", () => {
  for(const env of [{SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({other:current})},{SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:"sb_secret_fixture"})},{SUPABASE_ANON_KEY:privileged},{SUPABASE_PUBLISHABLE_KEY:privileged},{SUPABASE_SERVICE_ROLE_KEY:privileged},{SUPABASE_SECRET_KEYS:JSON.stringify({default:"sb_secret_fixture"})},{SUPABASE_PUBLISHABLE_KEYS:"null"},{SUPABASE_URL:"",SUPABASE_ANON_KEY:anon},{}]){
    assert.equal(resolveMcpSupabaseConfig(reader(env)),null);
  }
  assert.deepEqual(resolveMcpSupabaseConfig(reader({SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:"sb_secret_fixture"}),SUPABASE_ANON_KEY:anon})),{url,key:anon});
});
test("real Supabase client forwards caller token and public key without network access", async () => {
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async (input,init)=>{
    calls++;
    const req=new Request(input,init);
    assert.equal(req.headers.get("authorization"),"Bearer "+jwt("authenticated"));
    assert.equal(req.headers.get("apikey"),current);
    assert.equal(new URL(req.url).origin,url);
    return new Response(JSON.stringify({accounts:[],categories:[]}),{headers:{"Content-Type":"application/json"}});
  };
  try {
    const ctx={isAuthenticated:()=>true,getToken:()=>jwt("authenticated")};
    const client=createMcpUserClient(ctx,reader({SUPABASE_PUBLISHABLE_KEYS:JSON.stringify({default:current})}));
    const result=await client.rpc("fin_mc_oauth_references_v1");
    assert.deepEqual(result.data,{accounts:[],categories:[]});
    assert.equal(result.error,null);
    assert.equal(calls,1);
    assert.throws(()=>createMcpUserClient(ctx,reader()),McpConfigError);
    assert.throws(()=>createMcpUserClient({isAuthenticated:()=>false,getToken:()=>jwt("authenticated")},reader({SUPABASE_ANON_KEY:anon})),/Não autenticado/);
    assert.throws(()=>createMcpUserClient({isAuthenticated:()=>true,getToken:()=>""},reader({SUPABASE_ANON_KEY:anon})),/Não autenticado/);
    assert.equal(calls,1);
  } finally { globalThis.fetch=original; }
});
