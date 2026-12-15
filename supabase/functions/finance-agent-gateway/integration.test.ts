import { PGlite } from "npm:@electric-sql/pglite@0.3.14";
import { strict as assert } from "node:assert";
import { OWNER, createHandler, RpcError } from "./handler.ts";
const folder = new URL(".", import.meta.url);
const migrations = new URL("../../../drizzle/migrations/", folder);

Deno.test("native SQL integration: authority, batch atomicity, G3 link, replay, ACL and audit", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(await Deno.readTextFile(new URL("fixture.sql", folder)));
    for (const name of ["0011_fin_e3_card_session_endpoint", "0012_fin_e3_card_authorization_channel", "0016_fin_op02_card_reviewed_residual", "0027_fin_g3_owner_policy", "0029_fix_card_session_admin_jwt", "0030_finance_agent_gateway_support"]) {
      await db.exec(await Deno.readTextFile(new URL(name + ".sql", migrations)));
    }
    // Exercise the observed Core purchase guard in addition to the native G3 algorithms.
    const core = await Deno.readTextFile(new URL("../../tests/fin_e3_core_trigger_contract_disposable.sql", folder));
    const start = core.indexOf("CREATE OR REPLACE FUNCTION public.guard_purchase_financial_entry()");
    assert.ok(start >= 0);
    const end = core.indexOf("$function$;", core.indexOf("AS $function$", start));
    await db.exec(core.slice(start, end + "$function$;".length));
    await db.exec("CREATE TRIGGER trg_guard_purchase_financial_entry BEFORE DELETE OR UPDATE ON public.financial_entries FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_financial_entry()");
    const scalar = async (sql: string) => (await db.query(sql)).rows[0] as Record<string, unknown>;
    const account = crypto.randomUUID(), card = crypto.randomUUID(), category = crypto.randomUUID(), inactive = crypto.randomUUID(), entry = crypto.randomUUID(), second = crypto.randomUUID(), po = crypto.randomUUID(), obligation = crypto.randomUUID();
    await db.query("INSERT INTO financial_accounts(id,name,type) VALUES($1,'Bank','corrente'),($2,'Card','cartao')", [account, card]);
    await db.query("INSERT INTO financial_categories(id,name,type,is_active) VALUES($1,'Expense','pagar',true),($2,'Inactive','pagar',false)", [category, inactive]);
    await db.query("INSERT INTO financial_entries(id,type,description,value,due_date,account_id) VALUES($1,'pagar','A',10,'2026-12-01',$3),($2,'pagar','B',20,'2026-12-01',$3)", [entry, second, account]);
    await db.query("INSERT INTO purchase_orders VALUES($1,'PC-00046')", [po]);
    await db.query("INSERT INTO financial_entries(id,type,description,value,due_date,purchase_order_id,purchase_installment_number) VALUES($1,'pagar','PC installment',528.88,'2026-12-20',$2,1)", [obligation, po]);
    async function dispatch(action: string, payload: unknown, key: string | null = null, actor = OWNER) {
      return await db.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE service_role");
        return (await tx.query("SELECT public.finance_agent_dispatch_v1($1,$2,$3::jsonb,$4) AS result", [actor, action, JSON.stringify(payload), key])).rows[0] as { result: Record<string, unknown> };
      });
    }
    const failed = async (action: string, payload: unknown, key: string | null = null) => assert.rejects(() => dispatch(action, payload, key));
    const before = await scalar("SELECT pg_get_functiondef('fin_e3_card_private.session_admin()'::regprocedure) AS definition");
    await assert.rejects(() => dispatch("list_reference_data", {}, null, crypto.randomUUID()));
    await db.exec("UPDATE app_admin_capabilities SET active=false WHERE capability='finance_g3_owner'");
    await failed("list_reference_data", {});
    const handler = createHandler({ apiKey: "k".repeat(48), dispatch: async (b) => { try { return await dispatch(b.action, b.payload); } catch (e) { throw new RpcError((e as { code: string }).code); } } });
    assert.equal((await handler(new Request("https://example.com", { method: "POST", headers: { Authorization: "Bearer " + "k".repeat(48), "Content-Type": "application/json" }, body: JSON.stringify({ action: "list_reference_data", payload: {} }) }))).status, 403);
    await db.exec("UPDATE app_admin_capabilities SET active=true WHERE capability='finance_g3_owner'");
    const items = [{ transaction_id: entry, category_id: category }, { transaction_id: second, category_id: inactive }];
    await failed("batch_update_categories", { items });
    assert.equal((await scalar("SELECT count(*)::int AS n FROM financial_entries WHERE category_id IS NOT NULL")).n, 0);
    items[1].category_id = category;
    assert.equal((await dispatch("batch_update_categories", { items }, "batch-0001")).result.affected_count, 2);
    assert.equal((await dispatch("batch_update_categories", { items }, "batch-0001")).result.replayed, true);
    await failed("batch_update_categories", { items: items.slice(0, 1) }, "batch-0001");
    const creation = { account_id: account, category_id: category, type: "pagar", description: "new", amount: "12.34", due_date: "2026-12-15" };
    assert.equal((await dispatch("create_transaction", creation, "create-001")).result.affected_count, 1);
    assert.equal((await dispatch("create_transaction", creation, "create-001")).result.replayed, true);
    await failed("create_transaction", creation, "create-002");
    await failed("create_transaction", { ...creation, account_id: card }, "create-003");
    const link = { account_id: card, file_name: "statement.ofx", file_digest: "a".repeat(64), items: [{ transaction_id: obligation, category_id: category, source_date: "2026-12-01", due_date: "2026-12-20", amount: "528.88", description: "OFX Purchase", external_id: "FITID-46" }] };
    await failed("link_card_obligation", { ...link, items: [{ ...link.items[0], amount: "500.00" }] }, "link-bad-1");
    assert.equal((await scalar("SELECT count(*)::int AS n FROM fin_e3_card_private.reviewed_residuals")).n, 0);
    const balances = await scalar("SELECT jsonb_object_agg(id,current_balance) AS b FROM financial_accounts");
    const count = await scalar("SELECT count(*)::int AS n FROM financial_entries");
    assert.equal((await dispatch("link_card_obligation", link, "link-00001")).result.affected_count, 1);
    assert.equal((await dispatch("link_card_obligation", link, "link-00001")).result.replayed, true);
    await failed("link_card_obligation", link, "link-00002");
    const linked = (await db.query("SELECT account_id,purchase_order_id,purchase_installment_number,due_date::text,import_source,imported_by FROM financial_entries WHERE id=$1", [obligation])).rows[0];
    assert.deepEqual(linked, { account_id: card, purchase_order_id: po, purchase_installment_number: 1, due_date: "2026-12-20", import_source: "extrato_cartao", imported_by: OWNER });
    assert.deepEqual(await scalar("SELECT jsonb_object_agg(id,current_balance) AS b FROM financial_accounts"), balances);
    assert.deepEqual(await scalar("SELECT count(*)::int AS n FROM financial_entries"), count);
    assert.equal((await scalar("SELECT count(*)::int AS n FROM financial_movements")).n, 0);
    assert.equal((await scalar("SELECT count(*)::int AS n FROM finance_agent_private.actions")).n, 3);
    assert.equal((await scalar("SELECT count(*)::int AS n FROM finance_agent_private.actions WHERE actor_id<>'701c0612-a2da-4a8e-b9f1-4322d801ca8c'")).n, 0);
    await db.exec("UPDATE app_admin_capabilities SET active=false,revoked_at=now() WHERE capability='finance_g3_owner'");
    await failed("link_card_obligation", link, "link-00001"); // revocation also blocks replay
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await scalar(`SELECT has_function_privilege('${role}','public.finance_agent_dispatch_v1(uuid,text,jsonb,text)','EXECUTE') AS ok`)).ok, false);
      await assert.rejects(() => db.transaction(async tx => { await tx.exec(`SET LOCAL ROLE ${role}`); await tx.query("SELECT public.finance_agent_dispatch_v1($1,'list_reference_data','{}',NULL)", [OWNER]); }));
    }
    assert.equal((await scalar("SELECT has_function_privilege('service_role','fin_e3_card_private.agent_prepare_owner_residual(uuid,uuid,uuid,text,text,jsonb)','EXECUTE') AS ok")).ok, false);
    assert.equal((await scalar("SELECT has_table_privilege('service_role','finance_agent_private.actions','SELECT') AS ok")).ok, false);
    assert.equal((await scalar("SELECT auth.uid() AS uid")).uid, null);
    assert.deepEqual(await scalar("SELECT pg_get_functiondef('fin_e3_card_private.session_admin()'::regprocedure) AS definition"), before);
  } finally { await db.close(); }
});
