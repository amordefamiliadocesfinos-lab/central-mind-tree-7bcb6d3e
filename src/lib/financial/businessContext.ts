// Stable identity assigned by FIN-MC transition A. Not an authorization token.
// Deploy consumers only after the Core migration; do not fall back to unscoped reads.
export const BUSINESS_FINANCIAL_CONTEXT_ID = '10000000-0000-4000-8000-000000000001' as const;
export function businessFinancialRow<T extends object>(row:T):T & {context_id:typeof BUSINESS_FINANCIAL_CONTEXT_ID}{
 return {...row,context_id:BUSINESS_FINANCIAL_CONTEXT_ID};
}

// Generated Supabase types still describe the pre-transition schema. Keep the
// existing typed query result and isolate the temporary schema extension here.
export function scopeBusinessQuery<T>(query:T):T{
 return (query as unknown as {eq(column:string,value:string):T}).eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID);
}
