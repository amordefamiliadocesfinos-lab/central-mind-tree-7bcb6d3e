import { scopeBusinessQuery } from '../../financial/businessContext';
import { createClient } from "@supabase/supabase-js";
import { defineTool, type ToolContext } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { canReadFinancialSummary, validateDuePeriod, summarizeDuePeriod, type DueSummaryRow } from "../../financial/dueSummary";
import { readFinancialPages } from "../../financial/readFinancialPages";

function sb(ctx: ToolContext) {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${ctx.getToken()}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export default defineTool({
  name: "financial_summary",
  title: "Resumo financeiro",
  description: "Retorna obrigações ativas a receber e a pagar por vencimento, com totais, saldos abertos e pagamentos acumulados. Não representa caixa realizado no período ou lucro.",
  inputSchema: {
    from_date: z.string().describe("Data inicial YYYY-MM-DD (due_date)."),
    to_date: z.string().describe("Data final YYYY-MM-DD (due_date)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ from_date, to_date }, ctx) => {
    const denied=()=>({content:[{type:"text" as const,text:"Acesso financeiro não autorizado."}],isError:true});
    if (!ctx.isAuthenticated()) return denied();
    try {
      validateDuePeriod(from_date,to_date);
      const client=sb(ctx);
      const {data:authData,error:authError}=await client.auth.getUser(ctx.getToken());
      if(authError||!authData.user)return denied();
      const {data:profile,error:profileError}=await client.from("app_users")
        .select("is_active,access_model,role").eq("auth_user_id",authData.user.id).eq("is_active",true).maybeSingle();
      if(profileError||!canReadFinancialSummary(profile))return denied();
      const rows=await readFinancialPages<DueSummaryRow>(async(from,to)=>{
        const response=await scopeBusinessQuery(client.from("financial_entries")
          .select("id,type,value:value::text,value_paid:value_paid::text,value_supplier_credit:value_supplier_credit::text,value_historical_settlement:value_historical_settlement::text,due_date",{count:"exact"}))
          .eq("lifecycle_status","active").gte("due_date",from_date).lte("due_date",to_date).order("id").range(from,to);
        return {...response,data:response.data as unknown as DueSummaryRow[]|null};
      });
      const totals=summarizeDuePeriod(rows,from_date,to_date);
      return {content:[{type:"text",text:JSON.stringify(totals)}],structuredContent:totals};
    }catch(e){
      return {content:[{type:"text",text:e instanceof Error?e.message:"Resumo financeiro indisponível."}],isError:true};
    }
  },
});
