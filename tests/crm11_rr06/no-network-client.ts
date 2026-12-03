// RR06 LAB ONLY. Any call to a production integration fails closed.
export const supabase = new Proxy({}, {get(_target, key){throw Error('RR06 blocked integration access: '+String(key))}});
