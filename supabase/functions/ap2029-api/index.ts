import { createClient } from "@supabase/supabase-js";

const allowedOrigin = (Deno.env.get("AP2029_ALLOWED_ORIGIN")?.trim() ?? "").replace(/\/+$/, "");

const corsHeaders = {
  "Access-Control-Allow-Origin": allowedOrigin || "null",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TERMS_VERSION = "AP2029-T&C-v1";

const authClient = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false }
});

function fromSchema(qualifiedName: string) {
  const separator = qualifiedName.indexOf(".");
  if (separator < 1 || separator === qualifiedName.length - 1 || qualifiedName.indexOf(".", separator + 1) !== -1) {
    throw new Error(`Invalid table name: ${qualifiedName}`);
  }
  return serviceClient.schema(qualifiedName.slice(0, separator)).from(qualifiedName.slice(separator + 1));
}

type AppProfile = {
  user_id: string;
  role: "platform_admin" | "state_analyst" | "district_manager" | "mandal_coordinator" | "enumerator";
  scope_level: "state" | "district" | "constituency" | "mandal" | null;
  scope_id: string | null;
  active: boolean;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

async function authenticate(request: Request) {
  const authorization = request.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "").trim();
  if (!token) return { error: json({ error: "Missing bearer token" }, 401) };

  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) return { error: json({ error: "Invalid or expired session" }, 401) };

  const { data: profile, error: profileError } = await fromSchema("audit.app_user")
    .select("user_id, role, scope_level, scope_id, active")
    .eq("user_id", data.user.id)
    .eq("active", true)
    .maybeSingle();

  if (profileError || !profile) {
    return { error: json({ error: "No active platform role assigned" }, 403) };
  }
  return { user: data.user, profile: profile as AppProfile };
}

function requireRole(profile: AppProfile, allowed: AppProfile["role"][]) {
  return allowed.includes(profile.role);
}

function requireScope(profile: AppProfile, geographyLevel?: string, geographyId?: string) {
  if (profile.role === "platform_admin" || profile.role === "state_analyst") return true;
  if (!geographyLevel || !geographyId) return false;
  if (profile.scope_level === "state") return true;
  if (profile.scope_level === geographyLevel && profile.scope_id === geographyId) return true;
  return false;
}

async function auditEvent(
  userId: string,
  action: string,
  objectType: string,
  objectId?: string,
  purpose?: string,
  metadata?: Record<string, unknown>
) {
  const { error } = await fromSchema("audit.event_log").insert({
    actor_id: userId,
    action,
    object_type: objectType,
    object_id: objectId,
    purpose,
    metadata
  });
  if (error) throw error;
}

function requireHttpsSource(url: unknown) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "https:" && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function requireNonEmpty(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function requirePresent(value: unknown) {
  return requireNonEmpty(value) || (typeof value === "number" && Number.isFinite(value));
}

function isDate(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function validateSource(body: Record<string, unknown>) {
  if (!requireNonEmpty(body.source_id) || !requireNonEmpty(body.publisher) || !requireNonEmpty(body.dataset_name)) {
    throw new Error("source_id, publisher and dataset_name are required");
  }
  if (body.source_url && !requireHttpsSource(body.source_url)) {
    throw new Error("source_url must be an HTTPS URL without embedded credentials");
  }
  if (body.publication_date && !isDate(body.publication_date)) {
    throw new Error("publication_date must use YYYY-MM-DD");
  }
  if (body.retrieved_at && typeof body.retrieved_at !== "string") {
    throw new Error("retrieved_at must be a timestamp");
  }
  if (body.quality_rating && !["primary", "official_secondary", "secondary", "unverified"].includes(String(body.quality_rating))) {
    throw new Error("quality_rating is invalid");
  }
}

function validateWave(body: Record<string, unknown>) {
  for (const key of ["wave_id", "wave_name", "start_date", "end_date", "sampling_design", "questionnaire_version", "consent_version", "status"]) {
    if (!requireNonEmpty(body[key])) throw new Error(`${key} is required`);
  }
  if (!isDate(body.start_date) || !isDate(body.end_date) || String(body.end_date) < String(body.start_date)) {
    throw new Error("start_date and end_date must be valid and ordered");
  }
  if (!["planned", "fieldwork", "closed", "analysed", "withdrawn"].includes(String(body.status))) {
    throw new Error("status is invalid");
  }
  if (body.status === "fieldwork" && !requireNonEmpty(body.legal_review_reference)) {
    throw new Error("legal_review_reference is required before fieldwork");
  }
  if (body.status === "fieldwork" && body.terms_accepted !== true) {
    throw new Error("Terms & Conditions acceptance is required before fieldwork");
  }
}

function validateResponse(body: Record<string, unknown>) {
  for (const key of [
    "wave_id",
    "geography_level",
    "geography_id",
    "question_code",
    "response_code",
    "collection_channel",
    "collected_at",
    "retention_until",
    "consent_language",
    "consent_version",
    "organisation_name",
    "sponsor_disclosure",
    "contact_line",
    "language_used"
  ]) {
    if (!requireNonEmpty(body[key])) throw new Error(`${key} is required`);
  }
  if (!["state", "district", "constituency", "mandal"].includes(String(body.geography_level))) {
    throw new Error("geography_level is invalid");
  }
  if (body.consent_recorded !== true) throw new Error("consent_recorded must be true");
  if (!["English", "Telugu"].includes(String(body.consent_language))) throw new Error("consent_language is invalid");
  if (String(body.consent_version) !== "C-1.0") throw new Error("consent_version is invalid");
  if (!["English", "Telugu"].includes(String(body.language_used))) throw new Error("language_used is invalid");
  if (!isDate(body.retention_until)) throw new Error("retention_until must use YYYY-MM-DD");
  if (body.duration_seconds !== undefined && (!Number.isInteger(body.duration_seconds) || Number(body.duration_seconds) < 0)) {
    throw new Error("duration_seconds must be a non-negative integer");
  }
  if (body.location_verified !== undefined && typeof body.location_verified !== "boolean") {
    throw new Error("location_verified must be boolean");
  }
  if (body.dedup_token !== undefined && !requireNonEmpty(body.dedup_token)) {
    throw new Error("dedup_token must be a non-empty string");
  }
}

function validateElectionResult(body: Record<string, unknown>) {
  for (const key of ["election_year", "election_type", "constituency_id", "votes", "source_id"]) {
    if (body[key] === undefined || body[key] === null || body[key] === "") {
      throw new Error(`${key} is required`);
    }
  }
  if (!Number.isInteger(body.election_year) || Number(body.election_year) < 1900 || Number(body.election_year) > 2100) {
    throw new Error("election_year must be a valid integer");
  }
  if (!["assembly", "lok_sabha"].includes(String(body.election_type))) {
    throw new Error("election_type is invalid");
  }
  for (const key of ["votes", "valid_votes", "electors", "votes_polled"]) {
    if (body[key] !== undefined && (!Number.isInteger(body[key]) || Number(body[key]) < 0)) {
      throw new Error(`${key} must be a non-negative integer`);
    }
  }
}

function validateAggregate(body: Record<string, unknown>) {
  for (const key of ["wave_id", "geography_level", "geography_id", "question_code", "response_code", "source_id"]) {
    if (!requireNonEmpty(body[key])) throw new Error(`${key} is required`);
  }
  if (!Number.isInteger(body.unweighted_count) || Number(body.unweighted_count) < 0) {
    throw new Error("unweighted_count must be a non-negative integer");
  }
  if (body.weighted_estimate_pct !== undefined && (!Number.isFinite(body.weighted_estimate_pct) || body.weighted_estimate_pct < 0 || body.weighted_estimate_pct > 100)) {
    throw new Error("weighted_estimate_pct must be between 0 and 100");
  }
  if (body.suppressed !== undefined && typeof body.suppressed !== "boolean") {
    throw new Error("suppressed must be boolean");
  }
}

function validateRows(rows: unknown, required: string[]) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("rows must be a non-empty array");
  if (rows.length > 5000) throw new Error("A single import is limited to 5000 rows");
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Every row must be an object");
    for (const key of required) {
      if (!requirePresent((row as Record<string, unknown>)[key])) throw new Error(`Every row requires ${key}`);
    }
  }
}

function parsePath(url: URL) {
  const parts = url.pathname.split("/").filter(Boolean);
  const functionIndex = parts.indexOf("ap2029-api");
  return functionIndex >= 0 ? parts.slice(functionIndex + 1).join("/") : parts.join("/");
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (origin) {
    const normalizedOrigin = origin.replace(/\/+$/, "");
    if (!allowedOrigin || normalizedOrigin !== allowedOrigin) {
      return new Response("Origin not allowed", { status: 403, headers: corsHeaders });
    }
  }

  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const path = parsePath(url);

  try {
    if (request.method === "GET" && path === "health") {
      return json({ status: "ok", mode: "production-api" });
    }

    const auth = await authenticate(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;
    const body = request.method === "POST" ? await request.json() as Record<string, unknown> : {};

    if (request.method === "GET" && path === "me") {
      return json({ user: { id: user.id, email: user.email }, profile });
    }

    if (request.method === "GET" && path === "boundaries") {
      const kind = url.searchParams.get("kind") || "admin";
      if (!["admin", "constituency"].includes(kind)) {
        return json({ error: "kind must be admin or constituency" }, 400);
      }
      const requestedLimit = Number(url.searchParams.get("limit") || 500);
      const offset = Number(url.searchParams.get("offset") || 0);
      if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 500) {
        return json({ error: "limit must be an integer from 1 to 500" }, 400);
      }
      if (!Number.isInteger(offset) || offset < 0) {
        return json({ error: "offset must be a non-negative integer" }, 400);
      }
      const rpcName = kind === "constituency"
        ? "ap2029_list_constituency_boundaries"
        : "ap2029_list_admin_boundaries";
      const { data, error } = await serviceClient.rpc(rpcName, {
        p_limit: requestedLimit + 1,
        p_offset: offset
      });
      if (error) throw error;
      const rows = data ?? [];
      const features = rows.slice(0, requestedLimit).map((row) => ({
        type: "Feature",
        geometry: row.geom,
        properties: {
          [kind === "constituency" ? "constituency_id" : "admin_unit_id"]: kind === "constituency"
            ? row.constituency_id
            : row.admin_unit_id,
          boundary_version: row.boundary_version,
          valid_from: row.valid_from,
          valid_to: row.valid_to,
          source_id: row.source_id
        }
      }));
      return json({ features, has_more: rows.length > requestedLimit, next_offset: offset + features.length });
    }

    if (request.method === "GET" && path === "sources") {
      const { data, error } = await fromSchema("core.source_register")
        .select("*")
        .order("retrieved_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return json({ sources: data ?? [] });
    }

    if (request.method === "POST" && path === "sources") {
      if (!requireRole(profile, ["platform_admin", "state_analyst"])) return json({ error: "Insufficient role" }, 403);
      validateSource(body);
      const { error } = await fromSchema("core.source_register").upsert(body, { onConflict: "source_id" });
      if (error) throw error;
      await auditEvent(user.id, "source.upsert", "source_register", String(body.source_id), "Register source before data import");
      return json({ ok: true, source_id: body.source_id });
    }

    if (request.method === "GET" && path === "survey-waves") {
      const { data, error } = await fromSchema("research.survey_wave")
        .select("*")
        .order("start_date", { ascending: false })
        .limit(200);
      if (error) throw error;
      return json({ waves: data ?? [] });
    }

    if (request.method === "GET" && path === "survey-party-config") {
      const { data, error } = await fromSchema("research.party_config")
        .select("party_id, configuration_version, display_name, abbreviation, sort_order")
        .eq("configuration_version", "P-1.0")
        .eq("active", true)
        .order("sort_order", { ascending: true })
        .limit(20);
      if (error) throw error;
      return json({ parties: data ?? [] });
    }

    if (request.method === "POST" && path === "survey-waves") {
      if (!requireRole(profile, ["platform_admin", "state_analyst"])) return json({ error: "Insufficient role" }, 403);
      validateWave(body);
      const waveRow = { ...body };
      delete waveRow.terms_accepted;
      if (body.status === "fieldwork") {
        waveRow.terms_version = TERMS_VERSION;
        waveRow.terms_accepted_at = new Date().toISOString();
        waveRow.terms_accepted_by = user.id;
      }
      const { error } = await fromSchema("research.survey_wave").upsert(waveRow, { onConflict: "wave_id" });
      if (error) throw error;
      await auditEvent(user.id, "survey_wave.upsert", "survey_wave", String(body.wave_id), "Plan or update survey wave");
      return json({ ok: true, wave_id: body.wave_id });
    }

    if (request.method === "POST" && path === "survey-responses") {
      if (!requireRole(profile, ["enumerator", "platform_admin"])) return json({ error: "Insufficient role" }, 403);
      validateResponse(body);
      if (profile.role === "enumerator" && body.enumerator_id !== user.id) {
        return json({ error: "Enumerator ID must match the authenticated user" }, 403);
      }
      if (!requireScope(profile, String(body.geography_level), String(body.geography_id))) {
        return json({ error: "Geography is outside the assigned scope" }, 403);
      }
      const enumeratorId = String(body.enumerator_id || user.id);
      const { error: enumeratorError } = await fromSchema("research.enumerator").upsert({
        enumerator_id: enumeratorId,
        active: true
      }, { onConflict: "enumerator_id" });
      if (enumeratorError) throw enumeratorError;
      const { data: wave, error: waveError } = await fromSchema("research.survey_wave")
        .select("status, legal_review_reference, terms_version, terms_accepted_at, terms_accepted_by")
        .eq("wave_id", body.wave_id)
        .maybeSingle();
      if (waveError) throw waveError;
      if (
        !wave
        || wave.status !== "fieldwork"
        || !wave.legal_review_reference
        || wave.terms_version !== TERMS_VERSION
        || !wave.terms_accepted_at
        || !wave.terms_accepted_by
      ) {
        return json({ error: "Survey wave is not approved for fieldwork" }, 403);
      }
      const responseRow = {
        ...body,
        response_id: body.response_id || crypto.randomUUID(),
        enumerator_id: enumeratorId,
        quality_flag: body.quality_flag || "pending"
      };
      const { error } = await fromSchema("research.survey_response_restricted").insert(responseRow);
      if (error) throw error;
      await auditEvent(user.id, "survey_response.insert", "survey_response", String(responseRow.response_id), "Offline survey synchronization");
      return json({ ok: true, response_id: responseRow.response_id });
    }

    if (request.method === "GET" && path === "survey-aggregates") {
      const geographyLevel = url.searchParams.get("geography_level");
      const geographyId = url.searchParams.get("geography_id");
      let query = fromSchema("research.survey_aggregate").select("*").order("created_at", { ascending: false }).limit(500);
      if (geographyLevel) query = query.eq("geography_level", geographyLevel);
      if (geographyId) query = query.eq("geography_id", geographyId);
      if (!requireRole(profile, ["platform_admin", "state_analyst"])) query = query.eq("suppressed", false);
      const { data, error } = await query;
      if (error) throw error;
      return json({ aggregates: data ?? [] });
    }

    if (request.method === "GET" && path === "election-results") {
      const year = url.searchParams.get("election_year");
      const type = url.searchParams.get("election_type");
      const constituencyId = url.searchParams.get("constituency_id");
      let query = fromSchema("core.election_result")
        .select("*")
        .order("election_year", { ascending: false })
        .limit(500);
      if (year) query = query.eq("election_year", Number(year));
      if (type) query = query.eq("election_type", type);
      if (constituencyId) query = query.eq("constituency_id", constituencyId);
      const { data: results, error } = await query;
      if (error) throw error;

      const records = results ?? [];
      const candidateIds = [...new Set(records.map((record) => record.candidate_id).filter(Boolean))];
      const partyIds = [...new Set(records.map((record) => record.party_id).filter(Boolean))];
      const constituencyIds = [...new Set(records.map((record) => record.constituency_id).filter(Boolean))];
      const [candidateResponse, partyResponse, constituencyResponse] = await Promise.all([
        candidateIds.length
          ? fromSchema("core.candidate").select("candidate_id,name_as_published,party_id").in("candidate_id", candidateIds)
          : Promise.resolve({ data: [], error: null }),
        partyIds.length
          ? fromSchema("core.party").select("party_id,name_en,abbreviation").in("party_id", partyIds)
          : Promise.resolve({ data: [], error: null }),
        constituencyIds.length
          ? fromSchema("core.constituency").select("constituency_id,name_en,eci_number").in("constituency_id", constituencyIds)
          : Promise.resolve({ data: [], error: null })
      ]);
      if (candidateResponse.error) throw candidateResponse.error;
      if (partyResponse.error) throw partyResponse.error;
      if (constituencyResponse.error) throw constituencyResponse.error;
      const candidates = new Map((candidateResponse.data ?? []).map((candidate) => [candidate.candidate_id, candidate]));
      const parties = new Map((partyResponse.data ?? []).map((party) => [party.party_id, party]));
      const constituencies = new Map((constituencyResponse.data ?? []).map((constituency) => [constituency.constituency_id, constituency]));
      const enriched = records.map((record) => ({
        ...record,
        candidate_name: candidates.get(record.candidate_id)?.name_as_published,
        party_name: parties.get(record.party_id)?.name_en,
        party_abbreviation: parties.get(record.party_id)?.abbreviation,
        constituency_name: constituencies.get(record.constituency_id)?.name_en,
        constituency_eci_number: constituencies.get(record.constituency_id)?.eci_number
      }));
      return json({ records: enriched });
    }

    if (request.method === "POST" && path === "survey-aggregates") {
      if (!requireRole(profile, ["platform_admin", "state_analyst"])) return json({ error: "Insufficient role" }, 403);
      validateAggregate(body);
      const { error } = await fromSchema("research.survey_aggregate").insert(body);
      if (error) throw error;
      await auditEvent(user.id, "survey_aggregate.insert", "survey_aggregate", undefined, "Publish aggregate research output");
      return json({ ok: true });
    }

    if (request.method === "POST" && path.startsWith("imports/")) {
      if (!requireRole(profile, ["platform_admin", "state_analyst"])) return json({ error: "Insufficient role" }, 403);
      const rows = body.rows;
      const importType = path.replace("imports/", "");
      if (importType === "constituency-boundaries") {
        validateRows(rows, ["constituency_id", "boundary_version", "valid_from", "source_id"]);
        const boundaryRows = rows as Record<string, unknown>[];
        const ids = new Set<string>();
        for (const row of boundaryRows) {
          if (!row.geom || typeof row.geom !== "object" || Array.isArray(row.geom)) {
            throw new Error("Every constituency boundary row requires a GeoJSON geometry object");
          }
          if (!isDate(row.valid_from) || (row.valid_to && !isDate(row.valid_to))) {
            throw new Error("Constituency boundary validity dates must use YYYY-MM-DD");
          }
          const uniqueId = `${row.constituency_id}\u0000${row.boundary_version}`;
          if (ids.has(uniqueId)) throw new Error("Constituency and version pairs must be unique within an import");
          ids.add(uniqueId);
        }
        const { data, error } = await serviceClient.rpc("ap2029_import_constituency_boundaries", { p_rows: rows });
        if (error) throw error;
        await auditEvent(user.id, "constituency_boundary_import.upsert", "core.constituency_boundary", undefined, "Import verified constituency boundary geometry", { rows: (rows as unknown[]).length });
        return json({ ok: true, rows: data });
      }
      if (importType === "boundaries") {
        validateRows(rows, ["admin_unit_id", "boundary_version", "valid_from", "source_id"]);
        const boundaryRows = rows as Record<string, unknown>[];
        const ids = new Set<string>();
        for (const row of boundaryRows) {
          if (!row.geom || typeof row.geom !== "object" || Array.isArray(row.geom)) {
            throw new Error("Every boundary row requires a GeoJSON geometry object");
          }
          if (!isDate(row.valid_from) || (row.valid_to && !isDate(row.valid_to))) {
            throw new Error("Boundary validity dates must use YYYY-MM-DD");
          }
          const uniqueId = `${row.admin_unit_id}\u0000${row.boundary_version}`;
          if (ids.has(uniqueId)) throw new Error("Boundary unit and version pairs must be unique within an import");
          ids.add(uniqueId);
        }
        const { data, error } = await serviceClient.rpc("ap2029_import_admin_boundaries", { p_rows: rows });
        if (error) throw error;
        await auditEvent(user.id, "boundary_import.upsert", "core.admin_boundary", undefined, "Import verified boundary geometry", { rows: (rows as unknown[]).length });
        return json({ ok: true, rows: data });
      }
      const tables: Record<string, { table: string; required: string[] }> = {
        "admin-units": { table: "core.admin_unit", required: ["admin_unit_id", "unit_type", "name_en", "valid_from", "source_id"] },
        "constituencies": { table: "core.constituency", required: ["constituency_id", "eci_number", "name_en", "valid_from", "source_id"] },
        "polling-stations": { table: "core.polling_station", required: ["booth_id", "eci_part_no", "constituency_id", "station_name", "valid_from", "source_id"] },
        "parties": { table: "core.party", required: ["party_id", "name_en", "source_id"] },
        "candidates": { table: "core.candidate", required: ["candidate_id", "name_as_published", "constituency_id", "election_year", "source_id"] },
        "election-results": { table: "core.election_result", required: ["election_year", "election_type", "constituency_id", "votes", "source_id"] },
        "aggregates": { table: "research.survey_aggregate", required: ["wave_id", "geography_level", "geography_id", "question_code", "response_code", "unweighted_count", "source_id"] }
      };
      const target = tables[importType];
      if (!target) return json({ error: "Unknown import type" }, 400);
      validateRows(rows, importType === "election-results"
        ? ["election_type", "constituency_id", "source_id"]
        : target.required);
      if (importType === "election-results") {
        for (const row of rows as Record<string, unknown>[]) validateElectionResult(row);
      }
      const { error } = await fromSchema(target.table).upsert(rows as Record<string, unknown>[]);
      if (error) throw error;
      await auditEvent(user.id, "data_import.upsert", target.table, undefined, `Import ${importType}`, { rows: (rows as unknown[]).length });
      return json({ ok: true, rows: (rows as unknown[]).length });
    }

    if (request.method === "GET" && path === "dashboard") {
      const queries = [
        fromSchema("core.source_register").select("source_id", { count: "exact", head: true }),
        fromSchema("core.admin_unit").select("admin_unit_id", { count: "exact", head: true }),
        fromSchema("core.constituency").select("constituency_id", { count: "exact", head: true }),
        fromSchema("core.polling_station").select("booth_id", { count: "exact", head: true }),
        fromSchema("core.election_result").select("result_id", { count: "exact", head: true }),
        fromSchema("research.survey_wave").select("wave_id", { count: "exact", head: true }),
        fromSchema("research.survey_aggregate").select("aggregate_id", { count: "exact", head: true })
      ];
      const results = await Promise.all(queries);
      for (const result of results) if (result.error) throw result.error;
      return json({
        sources: results[0].count ?? 0,
        admin_units: results[1].count ?? 0,
        constituencies: results[2].count ?? 0,
        polling_stations: results[3].count ?? 0,
        election_results: results[4].count ?? 0,
        survey_waves: results[5].count ?? 0,
        survey_aggregates: results[6].count ?? 0
      });
    }

    return json({ error: "Route not found" }, 404);
  } catch (error) {
    console.error(error);
    return json({ error: "Internal server error" }, 500);
  }
});
