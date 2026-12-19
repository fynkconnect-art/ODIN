import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabasePublishableKey = publishableKey;

export const isSupabaseConfigured = Boolean(
  url &&
  publishableKey &&
  !publishableKey.includes("replace_with")
);

export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

export function getFunctionUrl(functionName) {
  if (!isSupabaseConfigured) return "";
  return `${url.replace(/\/$/, "")}/functions/v1/${functionName}`;
}
