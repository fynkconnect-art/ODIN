import { createClient } from "@supabase/supabase-js";

const allowedOrigin = "https://ap-2029-statewide-platform.vercel.app";

const cors = {
  "Access-Control-Allow-Origin": allowedOrigin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (origin && origin.replace(/\/+$/, "") !== allowedOrigin) {
    return new Response("Origin not allowed", { status: 403, headers: cors });
  }

  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: cors });
  }
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const authClient = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const db = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Missing bearer token" }, 401);

    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Invalid session" }, 401);

    const { data: profile, error: profileError } = await db
      .from("audit.app_user")
      .select("role, active")
      .eq("user_id", authData.user.id)
      .eq("active", true)
      .maybeSingle();

    if (profileError || !profile || !["platform_admin", "state_analyst"].includes(profile.role)) {
      return json({ error: "Insufficient role" }, 403);
    }

    const body = await request.json();
    const rows = body?.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 5000) {
      return json({ error: "rows must contain 1 to 5000 boundary features" }, 400);
    }

    for (const row of rows) {
      if (!row || typeof row !== "object" || !row.admin_unit_id || !row.boundary_version ||
          !row.valid_from || !row.source_id || !row.geom) {
        return json({
          error: "Every row requires admin_unit_id, boundary_version, valid_from, source_id and geom",
        }, 400);
      }
      const { error } = await db.rpc("import_boundary_feature", {
        p_admin_unit_id: row.admin_unit_id,
        p_boundary_version: row.boundary_version,
        p_valid_from: row.valid_from,
        p_valid_to: row.valid_to ?? null,
        p_geom: row.geom,
        p_source_id: row.source_id,
      });
      if (error) throw error;
    }

    await db.from("audit.event_log").insert({
      actor_id: authData.user.id,
      action: "boundary_import.upsert",
      object_type: "core.admin_boundary",
      purpose: "Verified boundary geometry import",
      metadata: { rows: rows.length },
    });

    return json({ ok: true, rows: rows.length });
  } catch (error) {
    console.error(error);
    return json({
      error: error instanceof Error ? error.message : "Unexpected server error",
    }, 500);
  }
});
