import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/** Server-only Supabase client. The key never reaches the browser. All access goes through public.gc_* RPCs. */
export function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_KEY (or SUPABASE_KEY) must be set");
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

export type Row = Record<string, unknown>;

/** Run one read-only SELECT through the guarded executor (role gc_reader, 3 s timeout, 500 rows). */
export async function sql(q: string, asOf?: string | null, maxRows = 500): Promise<Row[]> {
  const { data, error } = await db().rpc("gc_sql", { q, as_of: asOf ?? null, max_rows: maxRows });
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}
