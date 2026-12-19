import { isSupabaseConfigured, supabase } from "./supabase-client.js";
import { callApi } from "./api.js";
import { isRestrictedHeader, parseCsv, validateCsvHeaders } from "./csv-validation.js";
import { normalizeImportRows } from "./import-normalization.js";
import { enqueueResponse, listQueuedResponses, removeQueuedResponse } from "./offline-queue.js";
import { disposeGeography3d, mountGeography3d } from "./geography-3d.js";
import {
  buildQuestionnaireResponses,
  CONSENT_VERSION,
  Q1_CLOSING_OPTIONS,
  Q4_CLOSING_OPTIONS,
  QUESTIONNAIRE_VERSION,
  shuffleItems
} from "./questionnaire.js";

const TERMS_VERSION = "AP2029-T&C-v1";
const TERMS_ACCEPTANCE_KEY = "ap2029_terms_acceptance";

const appContent = document.querySelector("#app-content");
const topbarSection = document.querySelector("#topbar-section");
const authButton = document.querySelector("#auth-button");
const authDialog = document.querySelector("#auth-dialog");
const authForm = document.querySelector("#auth-form");
const authError = document.querySelector("#auth-error");
const authSubmit = document.querySelector("#auth-submit");
const authSignup = document.querySelector("#auth-signup");
const sidebar = document.querySelector("#sidebar");
const toastRegion = document.querySelector("#toast-region");
const geoInput = document.querySelector("#geojson-input");
const csvInput = document.querySelector("#csv-input");
const profileName = document.querySelector("#profile-name");
const profileDetail = document.querySelector("#profile-detail");
const profileStatus = document.querySelector("#profile-status");
const connectionStatus = document.querySelector("#connection-status");
const footerConnection = document.querySelector("#footer-connection");

const state = {
  view: "overview",
  geojson: null,
  selectedFeature: null,
  selectedIndex: null,
  geojsonPersisted: false,
  boundaryLoaded: false,
  boundaryHasMore: false,
  boundaryNextOffset: 0,
  boundaryKind: "constituency",
  authenticated: false,
  sources: [],
  waves: [],
  electionRecords: [],
  aggregates: [],
  importLog: [],
  csvData: null,
  profile: null,
  queuedResponses: [],
  partyConfig: [],
  partyOrder: [],
  mapMode: "3d",
  termsAccepted: localStorage.getItem(TERMS_ACCEPTANCE_KEY) === TERMS_VERSION
};

const viewNames = {
  overview: "Overview",
  geography: "Map & geography",
  elections: "Election records",
  surveys: "Survey waves",
  sources: "Source register",
  imports: "Data imports",
  safeguards: "Privacy & safeguards",
  terms: "Terms & conditions"
};

const iconPaths = {
  map: '<path d="M3 5.5 8 3l8 2.5 5-2.5v15l-5 2.5-8-2.5-5 2.5z"/><path d="M8 3v15M16 5.5v15"/>',
  upload: '<path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M5 14v5h14v-5"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
  source: '<path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 11h6M9 15h6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/>',
  shield: '<path d="M12 2 4 5v6c0 5 3.4 9 8 11 4.6-2 8-6 8-11V5z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  poll: '<path d="M5 20V10M12 20V4M19 20v-7"/><path d="M3 20h18"/>',
  eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 12h6M9 16h6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};

function icon(name, className = "icon") {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.info}</svg>`;
}

async function addElectionResult(form) {
  const values = Object.fromEntries(new FormData(form));
  if (!state.profile || !isSupabaseConfigured) {
    toast("Sign in with a production role to add election records.", true);
    openAuth();
    return;
  }
  const result = {
    election_year: Number(values.election_year),
    election_type: values.election_type,
    constituency_id: values.constituency_id.trim(),
    candidate_id: values.candidate_id?.trim() || undefined,
    party_id: values.party_id?.trim() || undefined,
    votes: Number(values.votes),
    valid_votes: values.valid_votes ? Number(values.valid_votes) : undefined,
    electors: values.electors ? Number(values.electors) : undefined,
    votes_polled: values.votes_polled ? Number(values.votes_polled) : undefined,
    source_id: values.source_id
  };
  try {
    await callApi("imports/election-results", { method: "POST", body: { rows: [result] } });
    await loadProductionData();
    addLog(`${result.election_year} ${result.election_type}`, "Election", `${result.constituency_id} · ${result.votes} votes`);
    form.reset();
    render();
    toast("Election result added.");
  } catch (error) {
    toast(error.message || "Could not add election result.", true);
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[character]));
}

function toast(message, isError = false) {
  const element = document.createElement("div");
  element.className = `toast${isError ? " toast-error" : ""}`;
  element.textContent = message;
  toastRegion.append(element);
  setTimeout(() => element.remove(), 4200);
}

function pageHeading(kicker, title, description, action = "") {
  return `<section class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${description}</p></div>${action ? `<div class="heading-action">${action}</div>` : ""}</section>`;
}

function workspaceNotice() {
  if (!isSupabaseConfigured) {
    return `<div class="prototype-notice"><span class="notice-symbol">!</span><div><strong>Workspace connection is not configured</strong><p>Add the Supabase project URL and publishable key to enable sign-in and shared records.</p></div><button class="notice-link" data-view="safeguards">Review safeguards ${icon("arrow")}</button></div>`;
  }
  if (!state.profile) {
    return `<div class="prototype-notice"><span class="notice-symbol">i</span><div><strong>Sign in to use shared workspace data</strong><p>Records are stored in the connected database. New accounts need an assigned platform role.</p></div><button class="notice-link" data-action="open-auth">Sign in ${icon("arrow")}</button></div>`;
  }
  const scope = state.profile.scope_level
    ? `${state.profile.scope_level}${state.profile.scope_id ? ` · ${state.profile.scope_id}` : ""}`
    : "Statewide";
  return `<div class="prototype-notice"><span class="notice-symbol">✓</span><div><strong>Connected workspace · ${escapeHtml(state.profile.role)}</strong><p>Changes are saved to the shared database. Access scope: ${escapeHtml(scope)}.</p></div><button class="notice-link" data-view="safeguards">Review safeguards ${icon("arrow")}</button></div>`;
}

function metricCard(label, value, sub, foot, iconName, color = "green") {
  return `<article class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-icon ${color}">${icon(iconName)}</span></div><div class="metric-value">${value}</div><div class="metric-sub">${sub}</div><div class="metric-foot"><span>${foot}</span><span class="tag tag-neutral">${state.profile ? "Live" : "Pending"}</span></div></article>`;
}

function emptyInline(title, description, action = "") {
  return `<div class="empty-inline"><span class="empty-icon">${icon("database")}</span><div><strong>${title}</strong><p>${description}</p></div>${action}</div>`;
}

function overviewView() {
  const sourceCount = state.sources.length;
  const featureCount = state.geojson?.features?.length || 0;
  const importCount = state.importLog.length;
  const queueCount = state.queuedResponses.length;
  return `${pageHeading("STATEWIDE WORKSPACE", "Statewide intelligence overview", "A privacy-first workspace for geography, election records, public-opinion research and source provenance.", `<button class="button button-primary" data-action="open-geo">${icon("upload")} Import boundaries</button>`)}
  ${workspaceNotice()}
  <section class="metric-grid">
    ${metricCard("BOUNDARY FEATURES", featureCount, state.geojsonPersisted ? "Stored boundary features." : "Preview loaded in this browser.", "GeoJSON", "map", "green")}
    ${metricCard("SOURCE RECORDS", sourceCount, "Registered source records.", "Provenance", "source", "blue")}
    ${metricCard("SURVEY WAVES", state.waves.length, "Saved fieldwork plans.", "Research", "poll", "lilac")}
    ${metricCard("IMPORTS", importCount, `${queueCount} offline response${queueCount === 1 ? "" : "s"} queued.`, "Validation log", "upload", "amber")}
  </section>
  <section class="dashboard-grid">
    <article class="panel map-panel">
      <div class="panel-heading"><div><div class="panel-kicker">GEOGRAPHY</div><h2>Boundary preview</h2><p>Preview a local GeoJSON file without uploading it.</p></div><button class="text-button" data-view="geography">Open map ${icon("arrow")}</button></div>
      ${state.geojson ? mapCanvas(state.geojson, true) : `<div class="map-canvas map-empty"><div class="map-grid-pattern"></div><div class="map-empty-content"><span class="map-empty-icon">${icon("map")}</span><strong>No boundary file loaded</strong><span>Load a GeoJSON file to inspect polygons and feature properties.</span><button class="button button-primary button-small" data-action="open-geo">${icon("upload")} Choose GeoJSON</button></div><div class="map-scale"><span></span>Local preview</div></div>`}
      <div class="map-legend"><span><i class="legend-dot"></i> Loaded geometry</span><span class="map-footnote">Browser memory only</span></div>
    </article>
    <article class="panel readiness-panel">
      <div class="panel-heading"><div><div class="panel-kicker">READINESS</div><h2>Workspace checks</h2><p>Live connection and data status.</p></div></div>
      <div class="readiness-list">
        ${readinessRow("Local geometry preview", "GeoJSON polygons and feature properties", Boolean(state.geojson))}
        ${readinessRow("Source register", "Provenance and publication details", sourceCount > 0)}
        ${readinessRow("Survey planning", "Wave metadata and safeguards", state.waves.length > 0)}
        ${readinessRow("Production API", "Authenticated Supabase connection", Boolean(state.profile))}
      </div>
      <button class="text-button readiness-link" data-view="safeguards">Review production requirements ${icon("arrow")}</button>
    </article>
  </section>
  <article class="panel lower-panel"><div class="panel-heading"><div><div class="panel-kicker">RECENT ACTIVITY</div><h2>Workspace activity</h2></div><span class="tag tag-muted">${state.profile ? "Current session" : "Sign in required"}</span></div>${state.importLog.length ? `<div class="activity-list">${state.importLog.slice(-4).reverse().map((entry) => `<div class="activity-item"><span class="activity-bullet"></span><span><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(entry.detail)}</small></span><span class="activity-time">${escapeHtml(entry.time)}</span></div>`).join("")}</div>` : emptyInline("No recent activity", "Saved imports and source entries will appear here.")}</article>`;
}

function readinessRow(title, description, ready) {
  return `<div class="readiness-row"><span class="readiness-status ${ready ? "ready" : ""}">${ready ? icon("check") : "–"}</span><span><strong>${title}</strong><small>${description}</small></span><span class="readiness-state">${ready ? "Ready" : "Pending"}</span></div>`;
}

function geometryToPath(geometry, bounds) {
  const project = ([lon, lat]) => {
    const x = ((lon - bounds.minX) / (bounds.maxX - bounds.minX || 1)) * 930 + 35;
    const y = 615 - ((lat - bounds.minY) / (bounds.maxY - bounds.minY || 1)) * 570;
    return [x, y];
  };
  const ring = (points) => points.map((point, index) => {
    const [x, y] = project(point);
    return `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ") + " Z";
  if (geometry.type === "Polygon") return geometry.coordinates.map(ring).join(" ");
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flatMap((polygon) => polygon.map(ring)).join(" ");
  return "";
}

function geometryBounds(geojson) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (coordinate) => {
    if (typeof coordinate[0] === "number") {
      minX = Math.min(minX, coordinate[0]); maxX = Math.max(maxX, coordinate[0]);
      minY = Math.min(minY, coordinate[1]); maxY = Math.max(maxY, coordinate[1]);
    } else coordinate.forEach(visit);
  };
  (geojson.features || []).forEach((feature) => feature.geometry && visit(feature.geometry.coordinates));
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  return { minX, minY, maxX, maxY };
}

function mapCanvas(geojson, compact = false) {
  if (!compact && state.mapMode === "3d") {
    return `<div class="map-canvas map-loaded geography-3d-shell"><div id="geography-3d" class="geography-3d"></div><div class="map-3d-controls"><button type="button" data-action="reset-3d">Reset view</button><span>Drag to orbit · Scroll to zoom</span></div><div class="map-overlay"><strong>${geojson.features.length} features</strong><span>${state.geojsonPersisted ? "Saved boundary data" : "Local GeoJSON preview"}</span></div></div>`;
  }
  const bounds = geometryBounds(geojson);
  const features = (geojson.features || []).slice(0, compact ? 80 : 400);
  const shapes = features.map((feature, index) => {
    const path = geometryToPath(feature.geometry, bounds);
    const selected = state.selectedIndex === index ? " selected" : "";
    return path ? `<path class="boundary-shape${selected}" data-feature-index="${index}" d="${path}" tabindex="0" role="button" aria-label="Feature ${index + 1}"></path>` : "";
  }).join("");
  return `<div class="map-canvas map-loaded"><svg class="boundary-svg" viewBox="0 0 1000 650" preserveAspectRatio="xMidYMid meet" aria-label="GeoJSON boundary preview">${shapes}</svg><div class="map-overlay"><strong>${features.length} features</strong><span>${state.geojsonPersisted ? "Saved boundary data" : "Local GeoJSON preview"}</span></div></div>`;
}

function geographyView() {
  const hasMap = Boolean(state.geojson);
  const detail = state.selectedIndex !== null && state.geojson?.features?.[state.selectedIndex]
    ? featureDetail(state.geojson.features[state.selectedIndex])
    : `<div class="details-empty"><span class="empty-icon">${icon("eye")}</span><strong>Select a feature</strong><p>Choose a polygon to inspect its non-sensitive properties.</p></div>`;
  return `${pageHeading("GEOGRAPHY", "Map & geography", "Explore verified administrative boundary geometry in interactive 2D or 3D.", `<button class="button button-primary" data-action="open-geo">${icon("upload")} Import GeoJSON</button>`)}
  <div class="map-toolbar panel"><div class="scope-search"><label>Search feature properties</label><input id="feature-search" placeholder="Search names or properties"></div><div class="map-view-toggle" aria-label="Map view"><button type="button" class="button ${state.mapMode === "2d" ? "button-primary" : "button-secondary"}" data-action="map-2d">2D</button><button type="button" class="button ${state.mapMode === "3d" ? "button-primary" : "button-secondary"}" data-action="map-3d">3D</button></div><button class="button button-secondary" data-action="open-geo">${icon("map")} Load boundary file</button></div>
  <section class="geography-layout"><article class="panel large-map-panel"><div class="panel-heading"><div><div class="panel-kicker">BOUNDARY PREVIEW</div><h2>${hasMap ? "Loaded geometry" : "No geometry loaded"}</h2><p>${hasMap ? "Select a polygon to inspect properties." : "Load saved boundaries or preview a GeoJSON file."}</p></div><span class="tag tag-neutral">${hasMap ? `${state.geojson.features.length} features` : "Empty"}</span></div>${hasMap ? mapCanvas(state.geojson) : `<div class="map-canvas map-empty"><div class="map-grid-pattern"></div><div class="map-empty-content"><span class="map-empty-icon">${icon("map")}</span><strong>No boundary features available</strong><span>Import administrative units before saving their boundary geometry.</span><button class="button button-primary" data-action="open-geo">${icon("upload")} Choose GeoJSON</button></div></div>`}</article>
  <aside class="panel geography-side"><div class="panel-heading"><div><div class="panel-kicker">FEATURE DETAIL</div><h2>Properties</h2></div></div>${detail}<div class="side-divider"></div><div class="panel-kicker">LAYERS</div><div class="layer-row"><span><input type="checkbox" checked disabled> Boundary geometry</span><span class="tag tag-green">Active</span></div><p class="side-caption">Personal coordinates and direct identifiers are excluded from detail panels.</p></aside></section>
  ${hasMap ? `${boundaryImportPanel()}<article class="panel table-panel"><div class="panel-heading"><div><div class="panel-kicker">FEATURE TABLE</div><h2>Loaded features</h2></div><span class="table-caption">${state.geojson.features.length} records</span></div>${featureTable(state.geojson.features)}</article>${state.boundaryHasMore ? `<button class="button button-secondary full-button" data-action="load-more-boundaries">Load more saved boundaries</button>` : ""}` : ""}`;
}

function boundaryImportPanel() {
  const features = state.geojson?.features || [];
  const propertyKeys = [...new Set(features.flatMap((feature) => Object.keys(feature.properties || {})))]
    .filter((key) => !isRestrictedHeader(key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")));
  const propertyOptions = propertyKeys.map((key) => `<option value="${escapeHtml(key)}">${escapeHtml(key)}</option>`).join("");
  const sourceOptions = state.sources.map((source) => `<option value="${escapeHtml(source.source_id)}">${escapeHtml(source.dataset_name)} (${escapeHtml(source.source_id)})</option>`).join("");
  const canImport = state.profile && ["platform_admin", "state_analyst"].includes(state.profile.role);
  return `<article class="panel import-target-panel"><div class="panel-heading"><div><div class="panel-kicker">PERSIST BOUNDARIES</div><h2>Save to the shared workspace</h2><p>Each feature ID must match an existing administrative unit or constituency.</p></div></div><form id="boundary-import-form" class="survey-form">
    <label>Boundary type <span class="required">*</span><select name="boundary_kind" required><option value="admin">Administrative unit</option><option value="constituency">Assembly constituency</option></select></label>
    <label>Feature property containing boundary IDs <span class="required">*</span><select name="unit_id_property" required ${propertyOptions ? "" : "disabled"}><option value="">Select a property</option>${propertyOptions}</select></label>
    <div class="form-row"><label>Boundary version <span class="required">*</span><input name="boundary_version" required placeholder="e.g. 2026-official-v1"></label><label>Valid from <span class="required">*</span><input name="valid_from" type="date" required></label></div>
    <label>Source <span class="required">*</span><select name="source_id" required ${sourceOptions ? "" : "disabled"}><option value="">Select a registered source</option>${sourceOptions}</select></label>
    <button class="button button-primary full-button" type="submit" ${canImport ? "" : "disabled"}>${icon("upload")} Save ${features.length} boundaries</button>
    ${!canImport ? `<p class="file-hint">Sign in with a platform_admin or state_analyst role to import boundaries.</p>` : ""}
  </form></article>`;
}

function featureDetail(feature) {
  const properties = feature.properties || {};
  const entries = Object.entries(properties).filter(([key]) => {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return !isRestrictedHeader(normalized);
  });

  return `<div class="feature-detail"><span class="detail-chip">${escapeHtml(feature.geometry?.type || "Geometry")}</span><h3>${escapeHtml(featureLabel(properties, state.selectedIndex))}</h3><dl>${entries.slice(0, 12).map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${escapeHtml(typeof value === "object" ? JSON.stringify(value) : value)}</dd></div>`).join("") || "<div><dt>Properties</dt><dd>No safe properties</dd></div>"}</dl></div>`;
}

function featureTable(features) {
  const rows = features.slice(0, 100).map((feature, index) => {
    const properties = feature.properties || {};
    const name = featureLabel(properties, index);
    return `<tr><td><strong>${escapeHtml(name)}</strong></td><td>${escapeHtml(feature.geometry?.type || "—")}</td><td>${Object.keys(properties).length}</td><td><button class="table-link" data-feature-index="${index}">Inspect</button></td></tr>`;
  }).join("");
  return `<div class="table-scroll"><table><thead><tr><th>Name</th><th>Geometry</th><th>Properties</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function featureLabel(properties, index) {
  const safeCodes = ["admin_unit_id", "official_code", "admin_code", "district_code", "constituency_code", "mandal_code", "geography_id"];
  const code = safeCodes.find((key) => properties[key] !== undefined && properties[key] !== "");
  return code ? properties[code] : `Feature ${index + 1}`;
}

function electionsView() {
  const records = state.electionRecords;
  const years = [...new Set(records.map((record) => record.election_year))].sort((a, b) => b - a);
  const types = [...new Set(records.map((record) => record.election_type))].sort();
  const sourceOptions = state.sources.map((source) => `<option value="${escapeHtml(source.source_id)}">${escapeHtml(source.dataset_name)} (${escapeHtml(source.source_id)})</option>`).join("");
  const rows = records.map((record) => `<tr class="election-record-row" data-year="${escapeHtml(record.election_year)}" data-type="${escapeHtml(record.election_type)}"><td><strong>${escapeHtml(record.election_year)} · ${escapeHtml(record.election_type)}</strong><span class="cell-sub">${escapeHtml(record.source_id)}</span></td><td>${escapeHtml(record.constituency_name || record.constituency_id)}</td><td>${escapeHtml(record.candidate_name || record.candidate_id || "—")}</td><td>${escapeHtml(record.party_name || record.party_id || "—")}</td><td>${escapeHtml(record.votes)}</td><td><span class="tag tag-green">Source linked</span></td></tr>`).join("");
  return `${pageHeading("ELECTIONS", "Election records", "Review official, source-linked election results with year, type and constituency filters.", `<button class="button button-secondary" data-view="imports">${icon("upload")} Import data</button>`)}
  ${workspaceNotice()}
  <section class="election-toolbar panel">
    <div class="scope-select"><label>Election year</label><select id="election-year"><option value="">All years</option>${years.map((year) => `<option>${year}</option>`).join("")}</select></div>
    <div class="scope-select"><label>Election type</label><select id="election-type"><option value="">All types</option>${types.map((type) => `<option>${escapeHtml(type)}</option>`).join("")}</select></div>
    <div class="scope-search"><label>Constituency ID or name</label><input id="election-search" placeholder="Search records"></div>
    <button class="button button-secondary" data-action="clear-election-filters">Clear filters</button>
  </section>
  ${records.length ? `<article class="panel table-panel"><div class="panel-heading"><div><div class="panel-kicker">OFFICIAL RECORDS</div><h2>Election result rows</h2><p>Source-linked records loaded from the production API.</p></div><span class="tag tag-neutral">${records.length} rows</span></div><div class="table-scroll"><table><thead><tr><th>Election</th><th>Constituency</th><th>Candidate</th><th>Party</th><th>Votes</th><th>Provenance</th></tr></thead><tbody>${rows}</tbody></table></div></article>` : `<article class="panel empty-data-panel"><span class="empty-illustration">${icon("poll")}</span><div class="eyebrow">NO OFFICIAL DATA</div><h2>Election records are intentionally empty</h2><p>Sign in with an assigned role to load reviewed, source-linked election records.</p><button class="button button-secondary" data-action="open-auth">${icon("lock")} Sign in</button></article>`}
  <section class="election-import-grid">
    <article class="panel election-form-panel"><div class="panel-kicker">SOURCE-LINKED ENTRY</div><h2>Add an election result</h2><p class="form-description">Use reviewed official values. The API validates the result before writing it.</p><form id="election-form">
      <div class="form-row"><label>Election year <span class="required">*</span><input name="election_year" type="number" min="1900" max="2100" required></label><label>Election type <span class="required">*</span><select name="election_type" required><option value="">Select type</option><option value="assembly">Assembly</option><option value="lok_sabha">Lok Sabha</option></select></label></div>
      <label>Constituency ID <span class="required">*</span><input name="constituency_id" required placeholder="e.g. AP-AC-01"></label>
      <div class="form-row"><label>Candidate ID<input name="candidate_id" placeholder="Optional"></label><label>Party ID<input name="party_id" placeholder="Optional"></label></div>
      <div class="form-row"><label>Votes <span class="required">*</span><input name="votes" type="number" min="0" step="1" required></label><label>Valid votes<input name="valid_votes" type="number" min="0" step="1"></label></div>
      <div class="form-row"><label>Electors<input name="electors" type="number" min="0" step="1"></label><label>Votes polled<input name="votes_polled" type="number" min="0" step="1"></label></div>
      <label>Source <span class="required">*</span><select name="source_id" required ${sourceOptions ? "" : "disabled"}><option value="">Select source</option>${sourceOptions}</select></label>
      <button class="button button-primary full-button" type="submit">${icon("plus")} Add election result</button>
    </form></article>
    <article class="panel election-guidance"><div class="panel-kicker">REQUIRED REVIEW</div><h2>Before publishing</h2><ul><li>Verify constituency and election-year identifiers.</li><li>Confirm votes, valid votes and electors are consistent.</li><li>Use a registered source and preserve the official publication reference.</li><li>Keep booth-level records restricted to approved scopes.</li></ul></article>
  </section>
  <article class="panel note-panel"><span class="note-icon">${icon("shield")}</span><div><strong>Election-law and data-use review required</strong><p>Verify current legal permissions, source authority and retention rules before using election records for research or campaign activity.</p></div></article>`;
}

function questionnaireRadioGroup(name, options, required = true) {
  return options.map(([code, label]) => `<label class="questionnaire-radio"><input type="radio" name="${name}" value="${escapeHtml(code)}" ${required ? "required" : ""}><span>${escapeHtml(label)}</span></label>`).join("");
}

function questionnaireFormHtml(waveOptions) {
  const partyOptions = state.partyOrder.map((party) => [party.abbreviation, party.display_name]);
  const q1Options = [...partyOptions, ...Q1_CLOSING_OPTIONS];
  const q4Options = [...partyOptions, ...Q4_CLOSING_OPTIONS];
  const q2Options = shuffleItems([
    ["GOOD", "Good / బాగుంది"],
    ["AVERAGE", "Average / పర్వాలేదు"],
    ["BAD", "Bad / బాగాలేదు"],
    ["CANT_SAY", "Can't say / చెప్పలేను"]
  ]);
  const q3Options = shuffleItems([
    ["DRINKING_WATER", "Drinking water"],
    ["ROADS", "Roads"],
    ["IRRIGATION", "Irrigation"],
    ["ELECTRICITY", "Electricity"],
    ["JOBS", "Jobs"],
    ["PENSIONS_WELFARE", "Pensions / welfare"],
    ["HEALTH", "Health"],
    ["EDUCATION", "Education"],
    ["PRICES", "Prices"],
    ["LAW_ORDER", "Law and order"],
    ["OTHER", "Other"],
    ["CANT_SAY", "Can't say"]
  ]);
  const q5Options = shuffleItems([
    ["PARTY", "Party"],
    ["LOCAL_CANDIDATE", "Local candidate"],
    ["PARTY_LEADER_CM", "Party leader / CM face"],
    ["GOVERNMENT_SCHEMES", "Government schemes"],
    ["OTHER", "Other"],
    ["CANT_SAY", "Can't say"]
  ]);

  return `<article class="panel survey-form-panel questionnaire-panel"><div class="panel-kicker">Q-1.0 QUESTIONNAIRE</div><h2>W0 pilot interview</h2><p class="form-description">Use only for the approved W0 pilot. Consent is required before any question.</p><form id="response-form" class="survey-form">
    <label>Survey wave <span class="required">*</span><select name="wave_id" required ${waveOptions ? "" : "disabled"}><option value="">Select a wave</option>${waveOptions}</select></label>
    <div class="form-row"><label>Geography level <span class="required">*</span><select name="geography_level" required><option value="">Select level</option><option value="state">State</option><option value="district">District</option><option value="constituency">Constituency</option><option value="mandal">Mandal</option></select></label><label>Geography ID <span class="required">*</span><input name="geography_id" required placeholder="e.g. Anantapur"></label></div>
    <div class="form-row"><label>Consent language <span class="required">*</span><select name="consent_language" required><option value="">Select language</option><option value="English">English</option><option value="Telugu">Telugu</option></select></label><label>Language used <span class="required">*</span><select name="language_used" required><option value="">Select language</option><option value="English">English</option><option value="Telugu">Telugu</option></select></label></div>
    <label>Organisation / sponsor name <span class="required">*</span><input name="organisation_name" required placeholder="Approved organisation or sponsor"></label>
    <label>Sponsor disclosure statement <span class="required">*</span><textarea name="sponsor_disclosure" required placeholder="Read the approved sponsor statement"></textarea></label>
    <label>Contact line <span class="required">*</span><input name="contact_line" required placeholder="Approved contact details"></label>
    <label>Retention until <span class="required">*</span><input name="retention_until" type="date" value="2029-12-31" required></label>
    <div class="consent-script"><strong>Consent script</strong><p>Hello, my name is [enumerator]. I am conducting a public-opinion survey for [organisation]. [Sponsor statement]. It takes about 3–4 minutes. Participation is voluntary. You may skip any question or stop at any time. We will not ask for or record your name, phone number, voter ID or home address. Answers are combined into overall statistics. We will keep the answers until the retention date and then delete them. Do you agree to take part?</p><p>నమస్కారం. నా పేరు [పేరు]. నేను [సంస్థ పేరు] తరఫున ప్రజాభిప్రాయ సర్వే చేస్తున్నాను. [ప్రాయోజకుడు వివరాలు.] ఇది సుమారు 3–4 నిమిషాలు పట్టుతుంది. పాల్గొనడం పూర్తిగా మీ ఇష్టం. ఏ ప్రశ్నకైనా సమాధానం ఇవ్వకపోవచ్చు, ఎప్పుడైనా ఆపేయవచ్చు. మీ పేరు, ఫోన్ నంబర్, ఓటర్ ఐడి, ఇంటి చిరునామా అడగము లేదా నమోదు చేయము. మీ సమాధానాలు మొత్తం గణాంకాలుగా మాత్రమే వాడతాం. మీరు పాల్గొనడానికి అంగీకరిస్తారా?</p></div>
    <label class="consent-row"><input name="consent_recorded" type="checkbox" value="true" required><span>Respondent gave voluntary consent after hearing the approved script.</span></label>
    <fieldset class="questionnaire-section"><legend>Screening</legend>
      <div class="questionnaire-question"><strong>S1 — Are you 18 or older?</strong><span>మీ వయస్సు 18 సంవత్సరాలు లేదా అంతకంటే ఎక్కువా?</span><div class="questionnaire-options">${questionnaireRadioGroup("s1", [["yes", "Yes / అవును"], ["no", "No / కాదు"]])}</div></div>
      <div class="questionnaire-question"><strong>S2 — Are you registered to vote in this constituency?</strong><span>మీరు ఈ నియోజకవర్గంలో ఓటరుగా నమోదై ఉన్నారా?</span><div class="questionnaire-options">${questionnaireRadioGroup("s2", [["yes", "Yes / అవును"], ["no", "No / కాదు"], ["unknown", "Don't know / తెలియదు"]])}</div></div>
    </fieldset>
    <div class="questionnaire-end" data-questionnaire-end hidden><strong>Interview ends</strong><p>The respondent does not meet the target population. Queue only the screening answers.</p></div>
    <div data-questionnaire-core hidden>
      <fieldset class="questionnaire-section"><legend>Core questions</legend>
        <div class="questionnaire-question"><strong>Q1 — If the Assembly election were held today, which party would you vote for?</strong><span>ఈరోజే అసెంబ్లీ ఎన్నికలు జరిగితే, మీరు ఏ పార్టీకి ఓటు వేస్తారు?</span><div class="questionnaire-private">Respondent taps the answer privately. Enumerator looks away.</div><div class="questionnaire-options">${questionnaireRadioGroup("q1", q1Options)}</div></div>
        <div class="questionnaire-question" data-q1b hidden><strong>Q1b — How firm is your choice?</strong><span>మీ నిర్ణయం ఎంత ఖచ్చితమైనది?</span><div class="questionnaire-options">${questionnaireRadioGroup("q1b", [["DEFINITE", "Definitely this one"], ["MAYBE", "Probably this one"], ["COULD_CHANGE", "Could change"], ["CANT_SAY", "Can't say"]])}</div></div>
        <div class="questionnaire-question"><strong>Q2 — What is your opinion of the state government’s performance?</strong><span>రాష్ట్ర ప్రభుత్వ పనితీరు గురించి మీ అభిప్రాయం ఏమిటి?</span><div class="questionnaire-options">${questionnaireRadioGroup("q2", q2Options)}</div></div>
        <div class="questionnaire-question"><strong>Q3 — What is the single most important problem in your village/ward?</strong><span>మీ గ్రామం/వార్డ్లో అత్యంత ముఖ్యమైన సమస్య ఏది?</span><div class="questionnaire-options">${questionnaireRadioGroup("q3", q3Options)}</div></div>
        <div class="questionnaire-question"><strong>Q4 — Which party did you vote for in the 2024 Assembly election?</strong><span>2024 అసెంబ్లీ ఎన్నికల్లో మీరు ఏ పార్టీకి ఓటు వేశారు?</span><div class="questionnaire-private">Respondent taps the answer privately. Enumerator looks away.</div><div class="questionnaire-options">${questionnaireRadioGroup("q4", q4Options)}</div></div>
        <div class="questionnaire-question"><strong>Q5 — What matters most when you vote?</strong><span>ఓటు వేసేటప్పుడు మీకు ఏది ఎక్కువ ముఖ్యం?</span><div class="questionnaire-options">${questionnaireRadioGroup("q5", q5Options)}</div></div>
      </fieldset>
      <fieldset class="questionnaire-section"><legend>Demographics — asked last</legend>
        <div class="questionnaire-question"><strong>D1 — Age band</strong><div class="questionnaire-options">${questionnaireRadioGroup("d1", [["18-24", "18–24"], ["25-34", "25–34"], ["35-44", "35–44"], ["45-59", "45–59"], ["60+", "60+"]])}</div></div>
        <div class="questionnaire-question"><strong>D2 — Gender</strong><div class="questionnaire-options">${questionnaireRadioGroup("d2", [["MALE", "Male / పురుషుడు"], ["FEMALE", "Female / స్త్రీ"], ["OTHER", "Other / ఇతరం"], ["PREFER_NOT_TO_SAY", "Prefer not to say / చెప్పను"]])}</div></div>
        <div class="questionnaire-question"><strong>D3 — Rural / urban</strong><span>Interviewer records.</span><div class="questionnaire-options">${questionnaireRadioGroup("d3", [["RURAL", "Rural"], ["URBAN", "Urban"]])}</div></div>
        <div class="questionnaire-question"><strong>D4 — Broad social category (optional)</strong><div class="questionnaire-options">${questionnaireRadioGroup("d4", [["SC", "SC"], ["ST", "ST"], ["BC", "BC"], ["OC", "OC"], ["MINORITY", "Minority"], ["PREFER_NOT_TO_SAY", "Prefer not to say"]], false)}</div></div>
      </fieldset>
      <div class="form-row"><label>Collection channel <span class="required">*</span><select name="collection_channel" required><option value="offline_app">Offline app</option><option value="web">Web</option><option value="phone">Phone</option></select></label><label>Duration (seconds)<input name="duration_seconds" type="number" min="0" step="1" placeholder="Optional"></label></div>
      <label>GPS match <span class="required">*</span><select name="location_verified" required><option value="">Select result</option><option value="yes">Yes — within station area</option><option value="no">No / not verified</option></select></label>
    </div>
    <button class="button button-primary full-button" type="submit">${icon("plus")} Queue Q-1.0 response</button>
  </form></article>`;
}

function surveysView() {
  const waveOptions = state.waves
    .filter((wave) => wave.status === "fieldwork" && wave.legal_review_reference)
    .map((wave) => `<option value="${escapeHtml(wave.wave_id)}">${escapeHtml(wave.wave_name)} (${escapeHtml(wave.wave_id)})</option>`)
    .join("");
  const sourceOptions = state.sources.map((source) => `<option value="${escapeHtml(source.source_id)}">${escapeHtml(source.dataset_name)} (${escapeHtml(source.source_id)})</option>`).join("");
  const queueRows = state.queuedResponses.map((response) => `<tr><td><strong>${escapeHtml(response.question_code)}</strong><span class="cell-sub">${escapeHtml(response.response_code)}</span></td><td>${escapeHtml(response.geography_level)} · ${escapeHtml(response.geography_id)}</td><td>${escapeHtml(response.wave_id)}</td><td><span class="tag tag-amber">Queued</span></td></tr>`).join("");
  const aggregateRows = state.aggregates.map((aggregate) => `<tr><td><strong>${escapeHtml(aggregate.question_code)}</strong><span class="cell-sub">${escapeHtml(aggregate.response_code)}</span></td><td>${escapeHtml(aggregate.geography_level)} · ${escapeHtml(aggregate.geography_id)}</td><td>${escapeHtml(aggregate.unweighted_count)}</td><td>${aggregate.suppressed ? '<span class="tag tag-red">Suppressed</span>' : '<span class="tag tag-green">Published</span>'}</td></tr>`).join("");
  return `${pageHeading("SURVEY RESEARCH", "Survey waves", "Plan fieldwork metadata and synchronize aggregate outputs with privacy safeguards.", `<button class="button button-primary" data-action="focus-wave">${icon("plus")} Create wave</button>`)}
  ${workspaceNotice()}
  <section class="survey-guidance-grid">
    ${guidanceCard("01", "Define the wave", "Set dates, sampling design, questionnaire version and consent version.")}
    ${guidanceCard("02", "Capture consent", "Fieldwork requires consent records and bounded retention for restricted responses.")}
    ${guidanceCard("03", "Publish aggregates", "Only geography-level outputs with suppression metadata are suitable for shared analysis.")}
  </section>
  <article class="panel survey-form-panel"><div class="panel-kicker">NEW SURVEY WAVE</div><h2>Plan a wave</h2><p class="form-description">Enter reviewed fieldwork details. The wave is saved to the shared database.</p><form id="survey-wave-form" class="survey-form">
    <div class="form-row"><label>Wave ID <input name="wave_id" placeholder="Optional; generated if blank"></label><label>Wave name <span class="required">*</span><input name="wave_name" required></label></div>
    <div class="form-row"><label>Start date <span class="required">*</span><input name="start_date" type="date" required></label><label>End date <span class="required">*</span><input name="end_date" type="date" required></label></div>
    <label>Sampling design <span class="required">*</span><textarea name="sampling_design" required></textarea></label>
    <div class="form-row"><label>Questionnaire version <span class="required">*</span><input name="questionnaire_version" required></label><label>Consent version <span class="required">*</span><input name="consent_version" required></label></div>
    <label>Status <span class="required">*</span><select name="status" required><option value="planned">Planned</option><option value="fieldwork">Fieldwork</option><option value="closed">Closed</option><option value="analysed">Analysed</option><option value="withdrawn">Withdrawn</option></select></label>
    <label>Legal review reference<input name="legal_review_reference" placeholder="Required before fieldwork"></label>
    <button class="button button-primary full-button" type="submit">${icon("plus")} Save survey wave</button>
  </form></article>
  ${state.waves.length ? `<article class="panel table-panel"><div class="panel-heading"><div><div class="panel-kicker">PLANNED WAVES</div><h2>Wave metadata</h2></div></div><div class="table-scroll"><table><thead><tr><th>Wave</th><th>Dates</th><th>Status</th><th>Legal review</th><th>Sampling</th></tr></thead><tbody>${state.waves.map((wave) => `<tr><td><strong>${escapeHtml(wave.wave_name)}</strong><span class="cell-sub">${escapeHtml(wave.wave_id)}</span></td><td>${escapeHtml(wave.start_date)} – ${escapeHtml(wave.end_date)}</td><td><span class="tag tag-green">${escapeHtml(wave.status)}</span></td><td>${wave.legal_review_reference ? `<span class="tag tag-green">Reference provided</span>` : `<span class="tag tag-amber">Pending</span>`}</td><td>${escapeHtml(wave.sampling_design)}</td></tr>`).join("")}</tbody></table></div></article>` : `<article class="panel empty-data-panel"><span class="empty-illustration">${icon("poll")}</span><div class="eyebrow">NO WAVES PLANNED</div><h2>No survey waves yet</h2><p>Create a reviewed wave to enable response capture and aggregate reporting.</p><button class="button button-primary" data-action="focus-wave">${icon("plus")} Create wave</button></article>`}
  <section class="survey-workflow-grid">
    ${questionnaireFormHtml(waveOptions)}
    <article class="panel queue-panel"><div class="panel-heading"><div><div class="panel-kicker">OFFLINE QUEUE</div><h2>Pending responses</h2><p>Responses remain on this device until synchronized.</p></div><span class="tag tag-neutral">${state.queuedResponses.length} queued</span></div>${state.queuedResponses.length ? `<div class="table-scroll"><table><thead><tr><th>Question</th><th>Geography</th><th>Wave</th><th>Status</th></tr></thead><tbody>${queueRows}</tbody></table></div><button class="button button-secondary full-button" data-action="sync-queue">${icon("upload")} Synchronize queue</button>` : emptyInline("Queue is empty", "Queued responses will appear here.")}</article>
  </section>
  <section class="survey-workflow-grid">
    <article class="panel survey-form-panel"><div class="panel-kicker">AGGREGATE OUTPUT</div><h2>Publish a geography-level aggregate</h2><p class="form-description">Only publish reviewed, source-linked aggregates with small-cell suppression metadata.</p><form id="aggregate-form" class="survey-form">
      <label>Survey wave <span class="required">*</span><select name="wave_id" required ${waveOptions ? "" : "disabled"}><option value="">Select a wave</option>${waveOptions}</select></label>
      <div class="form-row"><label>Geography level <span class="required">*</span><select name="geography_level" required><option value="">Select level</option><option value="state">State</option><option value="district">District</option><option value="constituency">Constituency</option><option value="mandal">Mandal</option></select></label><label>Geography ID <span class="required">*</span><input name="geography_id" required placeholder="e.g. AP-D-01"></label></div>
      <div class="form-row"><label>Question code <span class="required">*</span><input name="question_code" required placeholder="Q01"></label><label>Response code <span class="required">*</span><input name="response_code" required placeholder="OPT_A"></label></div>
      <label>Source <span class="required">*</span><select name="source_id" required ${sourceOptions ? "" : "disabled"}><option value="">Select a source</option>${sourceOptions}</select></label>
      <div class="form-row"><label>Unweighted count <span class="required">*</span><input name="unweighted_count" type="number" min="0" step="1" required></label><label>Weighted estimate (%)<input name="weighted_estimate_pct" type="number" min="0" max="100" step="0.01"></label></div>
      <label>Methodology note<textarea name="methodology_note" placeholder="Review basis, weighting or suppression note"></textarea></label>
      <label class="consent-row"><input name="suppressed" type="checkbox" value="true"><span>Suppress this aggregate for disclosure protection.</span></label>
      <button class="button button-primary full-button" type="submit">${icon("shield")} Publish aggregate</button>
    </form></article>
    <article class="panel aggregate-panel"><div class="panel-heading"><div><div class="panel-kicker">PUBLISHED AGGREGATES</div><h2>Reviewable outputs</h2><p>Geography-level records loaded from the production API.</p></div><span class="tag tag-neutral">${state.aggregates.length} records</span></div>${state.aggregates.length ? `<div class="table-scroll"><table><thead><tr><th>Question</th><th>Geography</th><th>Count</th><th>Disclosure</th></tr></thead><tbody>${aggregateRows}</tbody></table></div>` : emptyInline("No aggregates loaded", "Sign in to load and publish reviewed outputs.")}</article>
  </section>
  <article class="panel suppression-panel"><span class="suppression-mark">!</span><div><strong>Small-cell suppression is mandatory</strong><p>Never publish aggregates that expose individuals. Suppressed outputs should carry the reason and review status.</p></div><button class="text-button" data-view="safeguards">Read safeguards ${icon("arrow")}</button></article>`;
}

function guidanceCard(number, title, description) {
  return `<article class="panel guidance-card"><span class="guidance-number">${number}</span><div><strong>${title}</strong><p>${description}</p></div></article>`;
}

function sourcesView() {
  return `${pageHeading("PROVENANCE", "Source register", "Track publisher, dataset, publication date and retrieval details before importing data.", `<button class="button button-primary" data-action="focus-source">${icon("plus")} Add source</button>`)}
  ${workspaceNotice()}
  <section class="source-layout">
    <article class="panel source-form-panel"><div class="panel-kicker">NEW REGISTER ENTRY</div><h2>Add a source</h2><p class="form-description">Use a stable source ID and a direct HTTPS URL when available.</p><form id="source-form">
      <label>Source ID <span class="required">*</span><input name="source_id" required placeholder="e.g. CEO-AP-2024"></label>
      <label>Publisher <span class="required">*</span><input name="publisher" required placeholder="Publishing organization"></label>
      <label>Dataset name <span class="required">*</span><input name="dataset_name" required placeholder="Dataset title"></label>
      <div class="form-row"><label>Publication date<input name="publication_date" type="date"></label><label>Quality rating<select name="quality_rating"><option value="primary">Primary</option><option value="official_secondary">Official secondary</option><option value="secondary">Secondary</option><option value="unverified">Unverified</option></select></label></div>
      <label>Source URL<input name="source_url" type="url" placeholder="https://example.gov/..."></label>
      <label>License terms<input name="license_terms" placeholder="License or reuse terms"></label>
      <label>Notes<textarea name="notes" placeholder="Scope, version or limitations"></textarea></label>
      <button class="button button-primary full-button" type="submit">${icon("plus")} Register source</button>
    </form></article>
    <article class="panel source-list-panel"><div class="panel-heading"><div><div class="panel-kicker">REGISTERED SOURCES</div><h2>Source entries</h2><p>Shared provenance records used by imports and research outputs.</p></div><span class="tag tag-neutral">${state.sources.length} entries</span></div>${state.sources.length ? `<div class="table-scroll"><table><thead><tr><th>Source</th><th>Publisher</th><th>Quality</th><th>Retrieved</th></tr></thead><tbody>${state.sources.map((source) => `<tr><td><strong>${escapeHtml(source.dataset_name)}</strong><span class="cell-sub">${escapeHtml(source.source_id)}</span></td><td>${escapeHtml(source.publisher)}</td><td><span class="tag tag-green">${escapeHtml(source.quality_rating)}</span></td><td>${escapeHtml(source.retrieved_at?.slice(0, 10) || "—")}</td></tr>`).join("")}</tbody></table></div>` : emptyInline("No sources registered", "Add a source before importing linked data.")}</article>
  </section>`;
}

function importsView() {
  const csv = state.csvData;
  const previewHeaders = csv?.headers.slice(0, 8) || [];
  const previewRows = csv?.data.slice(0, 10) || [];
  return `${pageHeading("DATA WORKFLOW", "Data imports", "Validate local files before any production import. Files are read in the browser and are not uploaded.", `<a class="button button-secondary" href="/template" download>${icon("file")} Download template</a>`)}
  ${workspaceNotice()}
  <section class="import-cards">
    <article class="panel import-card"><span class="import-icon green">${icon("map")}</span><div class="panel-kicker">BOUNDARY GEOMETRY</div><h2>GeoJSON boundary file</h2><p>Preview polygons, then save them with a source and administrative-unit ID mapping.</p><button class="button button-primary" data-action="open-geo">${icon("upload")} Choose GeoJSON</button><span class="file-hint">.geojson or .json · save from Map &amp; geography</span></article>
    <article class="panel import-card"><span class="import-icon blue">${icon("database")}</span><div class="panel-kicker">STRUCTURED DATA</div><h2>CSV validation</h2><p>Check provenance, required columns and prohibited individual-response fields before import.</p><button class="button button-primary" data-action="open-csv">${icon("upload")} Choose CSV</button><span class="file-hint">.csv · local validation only</span></article>
  </section>
  ${csv ? `<article class="panel validation-panel"><span class="validation-icon">${icon("check")}</span><div><strong>${escapeHtml(csv.fileName)} validated</strong><p>${csv.rows} rows · ${csv.headers.length} columns · source-linked structure accepted</p></div><button class="text-button" data-action="clear-csv">Clear ${icon("arrow")}</button></article>
  <section class="import-review-grid"><article class="panel import-target-panel"><div class="panel-kicker">PRODUCTION TARGET</div><h2>Review and import</h2><p class="form-description">Select the destination table, then import only after verifying the preview.</p><label>Import type<select id="import-target" required><option value="">Select destination</option><option value="admin-units">Admin units</option><option value="constituencies">Constituencies</option><option value="polling-stations">Polling stations</option><option value="parties">Political parties</option><option value="candidates">Candidates</option><option value="election-results">Election results</option><option value="aggregates">Survey aggregates</option></select></label><button class="button button-primary full-button" data-action="run-import">${icon("upload")} Import to production</button><p class="file-hint">Requires sign-in and platform_admin or state_analyst role.</p></article>
  <article class="panel import-preview-panel"><div class="panel-heading"><div><div class="panel-kicker">ROW PREVIEW</div><h2>First ${previewRows.length} validated rows</h2></div><span class="tag tag-neutral">${csv.rows} total</span></div><div class="table-scroll"><table><thead><tr>${previewHeaders.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${previewRows.map((row) => `<tr>${previewHeaders.map((header) => `<td>${escapeHtml(row[header])}</td>`).join("")}</tr>`).join("")}</tbody></table></div></article></section>` : ""}
  <article class="panel table-panel"><div class="panel-heading"><div><div class="panel-kicker">IMPORT LOG</div><h2>Session validation history</h2></div><span class="tag tag-neutral">${state.importLog.length} entries</span></div>${state.importLog.length ? `<div class="table-scroll"><table><thead><tr><th>File or entry</th><th>Type</th><th>Detail</th><th>Time</th></tr></thead><tbody>${state.importLog.map((entry) => `<tr><td><strong>${escapeHtml(entry.name)}</strong></td><td>${escapeHtml(entry.type)}</td><td>${escapeHtml(entry.detail)}</td><td>${escapeHtml(entry.time)}</td></tr>`).join("")}</tbody></table></div>` : emptyInline("No files validated", "Choose a GeoJSON or CSV file to start a local check.")}</article>`;
}

function safeguardsView() {
  const cards = [
    ["01", "Data minimization", "Collect only fields needed for the stated research purpose.", ["No direct identifiers", "No raw individual response exports", "Bounded retention"]],
    ["02", "Access control", "Production access requires authentication, role assignment and geography scope.", ["Least-privilege roles", "Session checks", "Administrative audit events"]],
    ["03", "Aggregate disclosure", "Shared outputs must be geography-level and small-cell suppressed.", ["Weighted estimates only", "Suppression metadata", "Review before publication"]],
    ["04", "Source provenance", "Every dataset needs a stable source ID and retrieval information.", ["Publisher and dataset", "Publication date", "Quality and limitations"]]
  ];
  return `${pageHeading("PROTECTION", "Privacy & safeguards", "Operational guardrails for responsible statewide research and production deployment.", "")}
  <div class="safeguard-banner"><span>${icon("shield")}</span><div><strong>Use only approved, source-linked research data</strong><p>Do not store direct identifiers or person-level political profiles. Confirm legal approvals, retention, backup, and device protections before fieldwork.</p></div></div>
  <section class="safeguards-grid">${cards.map(([number, title, description, bullets]) => `<article class="panel safeguard-card"><span class="safeguard-index">${number}</span><div><h2>${title}</h2><p>${description}</p><ul>${bullets.map((bullet) => `<li>${bullet}</li>`).join("")}</ul></div></article>`).join("")}</section>
  <article class="panel legal-note note-panel"><span class="note-icon">${icon("info")}</span><div><strong>Before production use</strong><p>Obtain current privacy, election-law, fieldwork and data-sharing approvals. Review the SQL migrations and edge-function policies with a security-qualified reviewer.</p></div></article>`;
}

function termsView() {
  const sections = [
    ["01", "Purpose", "AP 2029 is a research and planning workspace for approved geography, election, survey and source-provenance data. It is not a prediction, campaign, voter-targeting or individual profiling service."],
    ["02", "Eligibility", "Use is limited to approved accounts and assigned roles. You must not share credentials or access data outside your approved geography scope."],
    ["03", "Consent and survey participation", "Every respondent must receive the approved consent script, be told who sponsors the survey, and voluntarily agree before questions begin. A respondent may skip questions or stop at any time."],
    ["04", "Data minimization", "Do not collect or store names, phone numbers, voter IDs, exact addresses, exact coordinates or other direct identifiers. Only the approved response fields may be captured."],
    ["05", "Privacy and retention", "Restricted responses must use the approved retention date and deletion process. Aggregate outputs must use geography-level reporting and small-cell suppression."],
    ["06", "Election-law and disclosure rules", "Election schedules, model-code periods, silence periods, exit-poll restrictions and campaign-use rules must be checked by qualified counsel before fieldwork or publication."],
    ["07", "Data accuracy", "Data is source-linked but may contain limitations. You must verify official references before legal, election, campaign or public-use decisions."],
    ["08", "Responsible use", "Do not use the platform to harass, discriminate, manipulate, target or identify individuals. No survey result may be presented as a guaranteed election outcome."]
  ];
  const accepted = state.termsAccepted
    ? `<div class="safeguard-banner"><span>${icon("check")}</span><div><strong>Terms accepted</strong><p>${TERMS_VERSION} was accepted on this browser. You still need legal review and fieldwork approval.</p></div></div>`
    : `<div class="safeguard-banner"><span>${icon("info")}</span><div><strong>Acceptance required for fieldwork</strong><p>Read the terms below, then accept them before creating a fieldwork wave.</p></div></div>`;
  return `${pageHeading("LEGAL", "Terms & conditions", "Review the rules for responsible use of AP 2029 and survey fieldwork.", "")}
  ${accepted}
  <section class="safeguards-grid">${sections.map(([number, title, description]) => `<article class="panel safeguard-card"><span class="safeguard-index">${number}</span><div><h2>${title}</h2><p>${description}</p></div></article>`).join("")}</section>
  <article class="panel legal-note note-panel"><span class="note-icon">${icon("info")}</span><div><strong>Terms acceptance is not legal approval</strong><p>These terms are operational guidance, not legal advice. Qualified counsel must approve consent, DPDP, election-law, sponsor-disclosure and retention requirements before fieldwork.</p></div></article>
  <article class="panel import-target-panel"><div class="panel-heading"><div><div class="panel-kicker">ACCEPTANCE</div><h2>${TERMS_VERSION}</h2><p>Acceptance is recorded in this browser and attached to fieldwork-wave creation.</p></div></div><button class="button button-primary" data-action="accept-terms" ${state.termsAccepted ? "disabled" : ""}>${state.termsAccepted ? "Terms accepted" : "I accept these terms"}</button></article>`;
}

function render() {
  const renderers = { overview: overviewView, geography: geographyView, elections: electionsView, surveys: surveysView, sources: sourcesView, imports: importsView, safeguards: safeguardsView, terms: termsView };
  appContent.innerHTML = renderers[state.view]();
  topbarSection.textContent = viewNames[state.view];
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.view === state.view));
  updateAccountUi();
  updateQuestionnaireEligibility();
  updateQ1b();
  mountActiveGeography();
  appContent.focus({ preventScroll: true });
}

function mountActiveGeography() {
  if (state.view !== "geography" || state.mapMode !== "3d" || !state.geojson) {
    disposeGeography3d();
    return;
  }
  const container = document.querySelector("#geography-3d");
  if (container) {
    mountGeography3d(container, state.geojson, (featureIndex) => {
      state.selectedIndex = featureIndex;
      state.selectedFeature = state.geojson.features[featureIndex];
      render();
    });
  }
}

function updateAccountUi() {
  const signedIn = state.authenticated;
  const connected = Boolean(state.profile);
  authButton.textContent = signedIn ? "Sign out" : "Sign in";
  profileName.textContent = connected ? state.profile.role.replaceAll("_", " ") : signedIn ? "Account needs approval" : "Not signed in";
  profileDetail.textContent = connected
    ? state.profile.scope_level
      ? `${state.profile.scope_level}${state.profile.scope_id ? ` · ${state.profile.scope_id}` : ""}`
      : "Statewide access"
    : isSupabaseConfigured
      ? signedIn ? "Ask an administrator to assign your role" : "Sign in to use shared records"
      : "Connection not configured";
  profileStatus.title = connected ? "Connected" : isSupabaseConfigured ? "Sign-in required" : "Not configured";
  connectionStatus.innerHTML = `<span></span>${connected ? "Connected" : isSupabaseConfigured ? signedIn ? "Role required" : "Sign in required" : "Setup required"}`;
  footerConnection.innerHTML = `Shared workspace <span class="footer-dot">·</span> ${connected ? "Connected" : isSupabaseConfigured ? "Sign in required" : "Not configured"}`;
}

function switchView(view) {
  if (!viewNames[view]) return;
  state.view = view;
  sidebar.classList.remove("sidebar-open");
  render();
  if (view === "geography" && state.profile && !state.geojson && !state.boundaryLoaded) {
    loadBoundaryPage(0).catch((error) => toast(error.message || "Could not load saved boundaries.", true));
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function addLog(name, type, detail) {
  state.importLog.unshift({ name, type, detail, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
  state.importLog = state.importLog.slice(0, 30);
}

async function handleGeoFile(file) {
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed.type !== "FeatureCollection" || !Array.isArray(parsed.features)) throw new Error("GeoJSON must be a FeatureCollection.");
    if (parsed.features.length === 0 || parsed.features.length > 5000) throw new Error("GeoJSON must contain 1 to 5000 features.");
    if (!parsed.features.every((feature) => feature?.geometry && ["Polygon", "MultiPolygon"].includes(feature.geometry.type))) throw new Error("Only Polygon and MultiPolygon geometries are supported.");
    state.geojson = parsed;
    state.geojsonPersisted = false;
    state.boundaryLoaded = true;
    state.boundaryHasMore = false;
    state.csvData = null;
    state.importLog = [];
    state.queuedResponses = [];
    state.selectedFeature = null;
    state.selectedIndex = null;
    state.view = "geography";
    addLog(file.name, "GeoJSON", `${parsed.features.length} polygon features`);
    render();
    toast(`${file.name} loaded. Review it, then save verified features to the workspace.`);
  } catch (error) {
    toast(error.message || "Could not read GeoJSON.", true);
  } finally {
    geoInput.value = "";
  }
}

async function importBoundaryGeometry(form) {
  if (!state.profile || !["platform_admin", "state_analyst"].includes(state.profile.role)) {
    toast("Sign in with a platform_admin or state_analyst role to import boundaries.", true);
    openAuth();
    return;
  }
  if (!state.geojson) {
    toast("Choose a GeoJSON file first.", true);
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  const boundaryKind = values.boundary_kind === "constituency" ? "constituency" : "admin";
  const propertyKey = String(values.unit_id_property || "");
  const features = state.geojson.features;
  const ids = features.map((feature) => String(feature.properties?.[propertyKey] ?? "").trim());
  if (!propertyKey || ids.some((id) => !id)) {
    toast("Every feature must have a non-empty administrative unit ID in the selected property.", true);
    return;
  }
  if (new Set(ids).size !== ids.length) {
    toast("Administrative unit IDs must be unique within this boundary file.", true);
    return;
  }
  const rows = features.map((feature, index) => ({
    [boundaryKind === "constituency" ? "constituency_id" : "admin_unit_id"]: ids[index],
    boundary_version: String(values.boundary_version).trim(),
    valid_from: values.valid_from,
    source_id: values.source_id,
    geom: feature.geometry
  }));
  try {
    state.boundaryKind = boundaryKind;
    const importPath = boundaryKind === "constituency" ? "imports/constituency-boundaries" : "imports/boundaries";
    const result = await callApi(importPath, { method: "POST", body: { rows } });
    state.geojsonPersisted = features.length > 0;
    state.boundaryLoaded = false;
    addLog("Administrative boundaries", "Production import", `${result.rows} features saved`);
    try {
      await loadBoundaryPage(0);
    } catch (error) {
      render();
      toast(`Boundaries were saved, but the map could not be refreshed: ${error.message}`, true);
      return;
    }
    render();
    toast(`${result.rows} boundary features saved to the shared workspace.`);
  } catch (error) {
    toast(error.message || "Boundary import failed.", true);
  }
}

async function loadBoundaryPage(offset) {
  const result = await callApi(`boundaries?kind=${state.boundaryKind}&limit=500&offset=${offset}`);
  const features = result.features || [];
  if (offset === 0) {
    state.geojson = features.length ? { type: "FeatureCollection", features } : null;
    state.selectedFeature = null;
    state.selectedIndex = null;
  } else if (state.geojson) {
    state.geojson.features.push(...features);
  }
  state.geojsonPersisted = true;
  state.boundaryLoaded = true;
  state.boundaryHasMore = Boolean(result.has_more);
  state.boundaryNextOffset = Number(result.next_offset) || 0;
  render();
}

async function handleCsvFile(file) {
  try {
    const parsed = parseCsv(await file.text());
    validateCsvHeaders(parsed.normalizedHeaders);
    state.csvData = { fileName: file.name, rows: parsed.rows, headers: parsed.normalizedHeaders, data: parsed.data };
    addLog(file.name, "CSV", `${parsed.rows} rows validated`);
    render();
    toast(`${file.name} passed local validation.`);
  } catch (error) {
    toast(error.message || "CSV validation failed.", true);
  } finally {
    csvInput.value = "";
  }
}

async function importCsvData() {
  if (!state.csvData) {
    toast("Validate a CSV file first.", true);
    return;
  }
  const target = document.querySelector("#import-target")?.value;
  if (!target) {
    toast("Select a production destination.", true);
    return;
  }
  if (!state.profile || !isSupabaseConfigured) {
    toast("Sign in with a production role to import records.", true);
    openAuth();
    return;
  }
  try {
    const rows = normalizeImportRows(state.csvData.data);
    const response = await callApi(`imports/${target}`, {
      method: "POST",
      body: { rows }
    });
    state.csvData.imported = true;
    addLog(state.csvData.fileName, "Production import", `${response.rows} rows -> ${target}`);
    await loadProductionData();
    render();
    toast(`${response.rows} rows imported to ${target}.`);
  } catch (error) {
    toast(error.message || "Production import failed.", true);
  }
}

async function registerSource(form) {
  if (!state.profile) {
    toast("Sign in with an assigned role to save source records.", true);
    openAuth();
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  const sourceId = values.source_id.trim();
  if (!sourceId || !values.publisher.trim() || !values.dataset_name.trim()) {
    toast("Source ID, publisher and dataset name are required.", true);
    return;
  }
  if (values.source_url && !/^https:\/\/[^/\s]+/i.test(values.source_url)) {
    toast("Source URL must use HTTPS.", true);
    return;
  }
  const source = {
    source_id: sourceId,
    publisher: values.publisher.trim(),
    dataset_name: values.dataset_name.trim(),
    source_url: values.source_url.trim() || null,
    publication_date: values.publication_date || null,
    license_terms: values.license_terms.trim() || null,
    notes: values.notes.trim() || null,
    retrieved_at: new Date().toISOString(),
    quality_rating: values.quality_rating || "unverified"
  };
  try {
    await callApi("sources", { method: "POST", body: source });
    await loadProductionData();
    addLog(source.dataset_name, "Source", `${source.source_id} · ${source.publisher}`);
    form.reset();
    render();
    toast("Source saved to the shared workspace.");
  } catch (error) {
    toast(error.message || "Could not register source.", true);
  }
}

async function saveSurveyWave(form) {
  if (!state.profile) {
    toast("Sign in with an assigned role to save survey waves.", true);
    openAuth();
    return;
  }
  const values = Object.fromEntries(new FormData(form));
  if (values.status === "fieldwork" && !state.termsAccepted) {
    toast("Accept the Terms & Conditions before creating a fieldwork wave.", true);
    switchView("terms");
    return;
  }
  if (values.status === "fieldwork" && !String(values.legal_review_reference || "").trim()) {
    toast("A legal review reference is required before fieldwork.", true);
    return;
  }
  const wave = {
    wave_id: String(values.wave_id || `WAVE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`).trim(),
    wave_name: String(values.wave_name).trim(),
    start_date: values.start_date,
    end_date: values.end_date,
    sampling_design: String(values.sampling_design).trim(),
    questionnaire_version: String(values.questionnaire_version).trim(),
    consent_version: String(values.consent_version).trim(),
    status: values.status,
    legal_review_reference: String(values.legal_review_reference || "").trim() || null,
    terms_accepted: values.status === "fieldwork" ? state.termsAccepted : false
  };
  try {
    await callApi("survey-waves", { method: "POST", body: wave });
    await loadProductionData();
    addLog(wave.wave_name, "Survey wave", "Saved to the shared workspace");
    form.reset();
    render();
    toast("Survey wave saved.");
  } catch (error) {
    toast(error.message || "Could not create survey wave.", true);
  }
}

function updateQuestionnaireEligibility() {
  const form = document.querySelector("#response-form");
  const core = form?.querySelector("[data-questionnaire-core]");
  const end = form?.querySelector("[data-questionnaire-end]");
  if (!form || !core || !end) return;
  const eligible = form.elements.s1?.value === "yes" && form.elements.s2?.value === "yes";
  core.hidden = !eligible;
  end.hidden = eligible;
  core.querySelectorAll("input, select, textarea").forEach((control) => {
    control.disabled = !eligible;
  });
  if (eligible) updateQ1b();
}

function updateQ1b() {
  const form = document.querySelector("#response-form");
  const q1b = form?.querySelector("[data-q1b]");
  if (!form || !q1b) return;
  const selected = form.elements.q1?.value || "";
  const isParty = state.partyConfig.some((party) => party.abbreviation === selected);
  q1b.hidden = !isParty;
  q1b.querySelectorAll("input").forEach((input) => {
    input.disabled = !isParty;
    input.required = isParty;
  });
}

async function queueQuestionnaire(form) {
  if (!state.profile || !["enumerator", "platform_admin"].includes(state.profile.role)) {
    toast("Sign in with an enumerator or platform_admin role to capture responses.", true);
    openAuth();
    return;
  }
  try {
    const responses = await buildQuestionnaireResponses(form, state.profile, state.partyConfig);
    for (const response of responses) {
      await enqueueResponse(response);
    }
    await loadQueuedResponses();
    form.reset();
    render();
    toast(`${responses.length} questionnaire response${responses.length === 1 ? "" : "s"} queued on this device.`);
  } catch (error) {
    toast(error.message || "Could not queue response.", true);
  }
}

async function publishAggregate(form) {
  const values = Object.fromEntries(new FormData(form));
  if (!state.profile || !isSupabaseConfigured) {
    toast("Sign in with a production role to publish aggregates.", true);
    openAuth();
    return;
  }
  const aggregate = {
    wave_id: values.wave_id,
    geography_level: values.geography_level,
    geography_id: values.geography_id.trim(),
    question_code: values.question_code.trim(),
    response_code: values.response_code.trim(),
    source_id: values.source_id,
    unweighted_count: Number(values.unweighted_count),
    weighted_estimate_pct: values.weighted_estimate_pct ? Number(values.weighted_estimate_pct) : undefined,
    suppressed: values.suppressed === "true",
    methodology_note: values.methodology_note?.trim() || undefined
  };
  try {
    await callApi("survey-aggregates", { method: "POST", body: aggregate });
    await loadProductionData();
    addLog(`${aggregate.question_code} · ${aggregate.response_code}`, "Aggregate", `${aggregate.geography_level} · ${aggregate.geography_id}`);
    form.reset();
    render();
    toast("Survey aggregate published.");
  } catch (error) {
    toast(error.message || "Could not publish aggregate.", true);
  }
}

async function syncQueuedResponses() {
  if (!isSupabaseConfigured || !supabase) {
    toast("Production sync requires Supabase configuration.", true);
    return;
  }
  try {
    const session = await supabase.auth.getSession();
    if (!session.data.session) {
      toast("Sign in before synchronizing responses.", true);
      openAuth();
      return;
    }
    await loadQueuedResponses();
    const queued = state.queuedResponses;
    for (const response of queued) {
      await callApi("survey-responses", {
        method: "POST",
        body: {
          ...response,
          enumerator_id: state.profile?.user_id || response.enumerator_id
        }
      });
      await removeQueuedResponse(response.response_id);
    }
    await loadQueuedResponses();
    render();
    toast(`${queued.length} response${queued.length === 1 ? "" : "s"} synchronized.`);
  } catch (error) {
    toast(error.message || "Synchronization failed.", true);
  }
}

function openAuth() {
  if (!isSupabaseConfigured || !supabase) {
    toast("Supabase is not configured for production access.", true);
    return;
  }
  authError.hidden = true;
  authDialog.showModal();
}

async function loadProductionData() {
  const [sourcesResponse, wavesResponse, aggregatesResponse, electionsResponse, partyConfigResponse] = await Promise.all([
    callApi("sources"),
    callApi("survey-waves"),
    callApi("survey-aggregates"),
    callApi("election-results"),
    callApi("survey-party-config")
  ]);
  state.sources = sourcesResponse.sources || [];
  state.waves = wavesResponse.waves || [];
  state.aggregates = aggregatesResponse.aggregates || [];
  state.electionRecords = electionsResponse.records || [];
  state.partyConfig = partyConfigResponse.parties || [];
  state.partyOrder = shuffleItems(state.partyConfig);
  await loadQueuedResponses();
}

async function loadQueuedResponses() {
  if (!state.profile) {
    state.queuedResponses = [];
    return;
  }
  const queued = await listQueuedResponses();
  state.queuedResponses = queued.filter((response) => response.enumerator_id === state.profile.user_id);
}

async function authenticate(event) {
  event.preventDefault();
  const form = new FormData(authForm);
  const email = String(form.get("email") || "").trim();
  const password = String(form.get("password") || "");
  authSubmit.disabled = true;
  authError.hidden = true;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    state.authenticated = Boolean(data.session);
    updateAccountUi();
    const profileResponse = await callApi("me");
    state.profile = profileResponse.profile;
    await loadProductionData();
    authDialog.close();
    updateAccountUi();
    toast(`Signed in as ${email}.`);
  } catch (error) {
    updateAccountUi();
    authError.textContent = error.message || "Sign-in failed.";
    authError.hidden = false;
  } finally {
    authSubmit.disabled = false;
  }

}

async function signUp() {
  const form = new FormData(authForm);
  const email = String(form.get("email") || "").trim();
  const password = String(form.get("password") || "");
  if (!email || password.length < 8) {
    authError.textContent = "Enter an email and a password of at least 8 characters.";
    authError.hidden = false;
    return;
  }
  try {
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    authError.textContent = "Account created. Confirm your email, then ask an administrator to assign your platform role.";
    authError.hidden = false;
  } catch (error) {
    authError.textContent = error.message || "Account creation failed.";
    authError.hidden = false;
  }
}

async function refreshSession() {
  if (!supabase) return;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  state.authenticated = Boolean(data.session);
  updateAccountUi();
  if (data.session) {
    try {
      const response = await callApi("me");
      state.profile = response.profile;
      await loadProductionData();
      updateAccountUi();
    } catch (error) {
      state.profile = null;
      updateAccountUi();
      toast(error.message || "Could not load production records.", true);
    }
  }
}

async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    toast(error.message || "Could not sign out.", true);
    return;
  }
  state.authenticated = false;
  state.profile = null;
  state.sources = [];
  state.waves = [];
  state.electionRecords = [];
  state.aggregates = [];
  state.partyConfig = [];
  state.partyOrder = [];
  state.geojson = null;
  state.geojsonPersisted = false;
  state.boundaryLoaded = false;
  state.boundaryHasMore = false;
  state.boundaryNextOffset = 0;
  state.boundaryKind = "constituency";
  state.selectedFeature = null;
  state.selectedIndex = null;
  updateAccountUi();
  render();
  toast("Signed out.");
}

document.addEventListener("click", (event) => {
  const viewTarget = event.target.closest("[data-view]");
  if (viewTarget) switchView(viewTarget.dataset.view);
  const actionTarget = event.target.closest("[data-action]");
  if (!actionTarget) return;
  const action = actionTarget.dataset.action;
  if (action === "open-geo") geoInput.click();
  if (action === "open-csv") csvInput.click();
  if (action === "clear-csv") {
    state.csvData = null;
    render();
  }
  if (action === "focus-wave") document.querySelector("[name='wave_name']")?.focus();
  if (action === "focus-source") document.querySelector("[name='source_id']")?.focus();
  if (action === "load-more-boundaries") {
    loadBoundaryPage(state.boundaryNextOffset).catch((error) => toast(error.message || "Could not load more boundaries.", true));
  }
  if (action === "close-auth") authDialog.close();
  if (action === "sync-queue") syncQueuedResponses();
  if (action === "open-auth") openAuth();
  if (action === "map-2d") {
    disposeGeography3d();
    state.mapMode = "2d";
    render();
  }
  if (action === "map-3d") {
    state.mapMode = "3d";
    render();
  }
  if (action === "reset-3d") {
    disposeGeography3d();
    const container = document.querySelector("#geography-3d");
    if (container && state.geojson) {
      mountGeography3d(container, state.geojson, (featureIndex) => {
        state.selectedIndex = featureIndex;
        state.selectedFeature = state.geojson.features[featureIndex];
        render();
      });
    }
  }
  if (action === "accept-terms") {
    localStorage.setItem(TERMS_ACCEPTANCE_KEY, TERMS_VERSION);
    state.termsAccepted = true;
    render();
    toast("Terms & Conditions accepted.");
  }
  if (action === "run-import") importCsvData();
  if (action === "clear-election-filters") {
    const year = document.querySelector("#election-year");
    const type = document.querySelector("#election-type");
    const search = document.querySelector("#election-search");
    if (year) year.value = "";
    if (type) type.value = "";
    if (search) search.value = "";
    document.querySelectorAll(".election-record-row").forEach((row) => { row.hidden = false; });
  }
});

document.addEventListener("change", (event) => {
  if (event.target.id === "election-year" || event.target.id === "election-type") {
    applyElectionFilters();
  }
  if (event.target.name === "s1" || event.target.name === "s2") updateQuestionnaireEligibility();
  if (event.target.name === "q1") updateQ1b();
});

document.addEventListener("submit", (event) => {
  if (event.target.id === "source-form") {
    event.preventDefault();
    registerSource(event.target);
  }
  if (event.target.id === "survey-wave-form") {
    event.preventDefault();
    saveSurveyWave(event.target);
  }
  if (event.target.id === "boundary-import-form") {
    event.preventDefault();
    importBoundaryGeometry(event.target);
  }
  if (event.target.id === "response-form") {
    event.preventDefault();
    queueQuestionnaire(event.target);
  }
  if (event.target.id === "aggregate-form") {
    event.preventDefault();
    publishAggregate(event.target);
  }
  if (event.target.id === "election-form") {
    event.preventDefault();
    addElectionResult(event.target);
  }
});

document.addEventListener("input", (event) => {
  if (event.target.id === "feature-search" && state.geojson) {
    const query = event.target.value.trim().toLowerCase();
    document.querySelectorAll(".boundary-shape").forEach((shape) => {
      const feature = state.geojson.features[Number(shape.dataset.featureIndex)];
      const text = JSON.stringify(feature.properties || {}).toLowerCase();
      shape.classList.toggle("layer-hidden", query && !text.includes(query));
    });
  }
  if (event.target.id === "election-search") {
    applyElectionFilters();
  }
});

function applyElectionFilters() {
  const year = document.querySelector("#election-year")?.value;
  const type = document.querySelector("#election-type")?.value;
  const query = document.querySelector("#election-search")?.value.trim().toLowerCase();
  document.querySelectorAll(".election-record-row").forEach((row) => {
    const matchesYear = !year || row.dataset.year === year;
    const matchesType = !type || row.dataset.type === type;
    const matchesQuery = !query || row.textContent.toLowerCase().includes(query);
    row.hidden = !(matchesYear && matchesType && matchesQuery);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.target.matches(".boundary-shape") && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    event.target.click();
  }
});

document.addEventListener("click", (event) => {
  const featureTarget = event.target.closest("[data-feature-index]");
  if (!featureTarget) return;
  const index = Number(featureTarget.dataset.featureIndex);
  state.selectedIndex = index;
  state.selectedFeature = state.geojson.features[index];
  render();
});

document.querySelector("#mobile-menu").addEventListener("click", () => sidebar.classList.toggle("sidebar-open"));
authButton.addEventListener("click", () => state.authenticated ? signOut() : openAuth());
authForm.addEventListener("submit", authenticate);
authSignup.addEventListener("click", signUp);
geoInput.addEventListener("change", () => {
  const file = geoInput.files?.[0];
  if (file) handleGeoFile(file);
});
csvInput.addEventListener("change", () => {
  const file = csvInput.files?.[0];
  if (file) handleCsvFile(file);
});

async function initialize() {
  try {
    await refreshSession();
  } catch (error) {
    toast(error.message || "Could not restore the sign-in session.", true);
  }
  render();
}

initialize();
