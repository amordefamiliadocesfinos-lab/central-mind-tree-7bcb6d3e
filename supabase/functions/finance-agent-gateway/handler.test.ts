import { strict as assert } from "node:assert";
import { createHandler, createDispatch, OWNER, RpcError, secureEqual } from "./handler.ts";
const key = "x".repeat(48);
const id = "00000000-0000-4000-8000-000000000001";
function request(body: unknown, token: string | null = key) {
  return new Request("https://example.com", { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
}
const read = { action: "list_reference_data", payload: {} };
Deno.test("401 before parsing or dispatch for missing/invalid credentials", async () => {
  let called = false;
  const h = createHandler({ apiKey: key, dispatch: async () => { called = true; } });
  for (const token of [null, "bad", key.slice(0, -1) + "y"]) assert.equal((await h(request(read, token))).status, 401);
  assert.equal(called, false);
  assert.equal(await secureEqual(key, key), true);
});
Deno.test("fail closed configuration, x-api-key and ambiguous headers", async () => {
  const h = createHandler({ apiKey: key, dispatch: async () => ({ ok: true }) });
  const req = new Request("https://example.com", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": key }, body: JSON.stringify(read) });
  assert.equal((await h(req)).status, 200);
  const ambiguous = request(read); ambiguous.headers.set("x-api-key", key);
  assert.equal((await h(ambiguous)).status, 401);
  assert.equal((await createHandler({ apiKey: "", dispatch: async () => null })(request(read))).status, 503);
});
Deno.test("schema rejects forged actors, arbitrary actions and impossible dates", async () => {
  const h = createHandler({ apiKey: key, dispatch: async () => ({}) });
  for (const body of [{ ...read, actor_id: OWNER }, { action: "delete", payload: {} }, { action: "query_uncategorized", payload: { from_date: "2026-02-30" } }, { action: "query_uncategorized", payload: { from_date: "2026-12-01", to_date: "2026-01-01" } }]) assert.equal((await h(request(body))).status, 400);
});
Deno.test("batch rejects duplicate targets and preserves context", async () => {
  const item = { transaction_id: id, category_id: id, context: "reviewed" };
  let count = 0;
  const h = createHandler({ apiKey: key, dispatch: async (b) => { count++; assert.equal(b.action, "batch_update_categories"); return { affected_count: 1 }; } });
  assert.equal((await h(request({ action: "batch_update_categories", payload: { items: [item, item] } }))).status, 400);
  assert.equal((await h(request({ action: "batch_update_categories", payload: { items: [item] } }))).status, 200);
  assert.equal(count, 1);
});
Deno.test("owner revocation and database conflicts use structured errors", async () => {
  for (const [code, status] of [["42501", 403], ["23505", 409], ["P0001", 422], ["XX000", 500]] as const) {
    const response = await createHandler({ apiKey: key, dispatch: async () => { throw new RpcError(code); } })(request(read));
    assert.equal(response.status, status);
    assert.ok((await response.json()).error.request_id);
  }
});
Deno.test("link requires idempotency, explicit target and valid monetary cents", async () => {
  const payload = { account_id: id, file_name: "statement.ofx", file_digest: "a".repeat(64), items: [{ transaction_id: id, category_id: id, source_date: "2026-12-01", due_date: "2026-12-20", amount: "123.45", description: "Purchase", external_id: "FITID-1" }] };
  const h = createHandler({ apiKey: key, dispatch: async () => ({ affected_count: 1 }) });
  assert.equal((await h(request({ action: "link_card_obligation", payload }))).status, 400);
  assert.equal((await h(request({ action: "link_card_obligation", idempotency_key: "link-12345", payload }))).status, 200);
  payload.items[0].amount = "123.456";
  assert.equal((await h(request({ action: "link_card_obligation", idempotency_key: "link-12345", payload }))).status, 400);
});
Deno.test("upstream RPC always fixes owner and keeps service key server-side", async () => {
  const dispatch = createDispatch("https://example.com", "server-secret", (async (_url, init) => {
    const body = JSON.parse(init!.body as string);
    assert.equal(body.p_actor, OWNER); assert.equal(body.p_action, "list_reference_data");
    assert.equal(new Headers(init!.headers).get("authorization"), "Bearer server-secret");
    return Response.json({ owner_ready: true });
  }) as typeof fetch);
  assert.deepEqual(await dispatch({ action: "list_reference_data", payload: { limit: 100, offset: 0 } }), { owner_ready: true });
});
Deno.test("streamed oversized body is rejected", async () => {
  const h = createHandler({ apiKey: key, dispatch: async () => ({}) });
  assert.equal((await h(request({ payload: "x".repeat(262145) }))).status, 413);
});
