import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { demoClient } from '@/demo/client';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const hasSupabase = Boolean(url && key && /^https?:\/\//.test(url));

/**
 * Demo mode: no Supabase env vars (or VITE_DEMO=1). Data lives in this browser only
 * (see src/demo). Setting both env vars switches to the real database.
 */
export const isDemo = !hasSupabase || import.meta.env.VITE_DEMO === '1';

/** Always true now: demo mode stands in when Supabase is not configured. */
export const isConfigured = true;

export const supabase: SupabaseClient | null = isDemo
  ? (demoClient as unknown as SupabaseClient)
  : createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 5 } },
    });

export function db(): SupabaseClient {
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

const PAGE = 1000;

/** PostgREST caps responses at 1000 rows; this pages through everything. */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
    if (from > 200000) break; // safety stop
  }
  return out;
}
