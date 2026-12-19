import { getFunctionUrl, supabase, supabasePublishableKey } from "./supabase-client.js";

export async function callApi(path, options = {}) {
  if (!supabase) throw new Error("Supabase is not configured. Add VITE_SUPABASE_PUBLISHABLE_KEY to .env.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sign in before using the production workspace.");

  const response = await fetch(`${getFunctionUrl("ap2029-api")}/${path}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabasePublishableKey,
      "Content-Type": "application/json",
      ...options.headers
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const payload = await response.json().catch(() => ({ error: "Invalid server response" }));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

export async function callBoundaryApi(rows) {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sign in before importing boundaries.");

  const response = await fetch(`${getFunctionUrl("ap2029-boundary-api")}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabasePublishableKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ rows })
  });
  const payload = await response.json().catch(() => ({ error: "Invalid server response" }));
  if (!response.ok) throw new Error(payload.error || `Boundary import failed (${response.status})`);
  return payload;
}
