import { createClient, SupabaseClient } from '@supabase/supabase-js';

let supabase: SupabaseClient;

export function getSupabase(): SupabaseClient {
  if (!supabase) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL e SUPABASE_SERVICE_KEY são obrigatórios');
    supabase = createClient(url, key);
  }
  return supabase;
}

// ============================================
// Helpers genéricos
// ============================================

export async function queryTable<T = Record<string, unknown>>(
  table: string,
  options?: {
    select?: string;
    filters?: Record<string, unknown>;
    gte?: Record<string, string>;
    lte?: Record<string, string>;
    eq?: Record<string, unknown>;
    order?: { column: string; ascending?: boolean };
    limit?: number;
  }
): Promise<T[]> {
  const sb = getSupabase();
  let query = sb.from(table).select(options?.select || '*');

  if (options?.eq) {
    for (const [col, val] of Object.entries(options.eq)) {
      query = query.eq(col, val);
    }
  }
  if (options?.gte) {
    for (const [col, val] of Object.entries(options.gte)) {
      query = query.gte(col, val);
    }
  }
  if (options?.lte) {
    for (const [col, val] of Object.entries(options.lte)) {
      query = query.lte(col, val);
    }
  }
  if (options?.order) {
    query = query.order(options.order.column, { ascending: options.order.ascending ?? false });
  }
  if (options?.limit) {
    query = query.limit(options.limit);
  }

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao consultar ${table}: ${error.message}`);
  return (data || []) as T[];
}

export async function queryView<T = Record<string, unknown>>(
  view: string,
  options?: {
    select?: string;
    eq?: Record<string, unknown>;
    gte?: Record<string, string>;
    lte?: Record<string, string>;
    order?: { column: string; ascending?: boolean };
    limit?: number;
  }
): Promise<T[]> {
  return queryTable<T>(view, options);
}

export async function rpcCall<T = unknown>(
  fn: string,
  params?: Record<string, unknown>
): Promise<T> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc(fn, params || {});
  if (error) throw new Error(`Erro ao chamar ${fn}: ${error.message}`);
  return data as T;
}
