import type { SupabaseClient } from "@supabase/supabase-js";

export async function loadSupabase(): Promise<SupabaseClient | null> {
  return (await import("./supabase")).getSupabase();
}

export function hasStoredSupabaseSession(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!url) return false;
  try {
    const project = new URL(url).hostname.split(".")[0];
    return localStorage.getItem("sb-" + project + "-auth-token") !== null;
  } catch {
    return false;
  }
}
