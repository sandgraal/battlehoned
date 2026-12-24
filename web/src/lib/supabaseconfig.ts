export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

/** Both values, trimmed and non-empty, or null. */
export function supabaseConfig(env: Record<string, string | undefined>): SupabaseConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey) return null;
  if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)) {
    return null;
  }
  return { url, publishableKey };
}
