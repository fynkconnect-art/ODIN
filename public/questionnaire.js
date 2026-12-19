export const QUESTIONNAIRE_VERSION = "Q-1.0";
export const CONSENT_VERSION = "C-1.0";
export const PARTY_CONFIGURATION_VERSION = "P-1.0";

export const Q1_CLOSING_OPTIONS = [
  ["OTHER", "Other party"],
  ["INDEPENDENT", "Independent"],
  ["NOTA", "NOTA"],
  ["WOULD_NOT_VOTE", "Would not vote"],
  ["CANT_SAY", "Can't say"],
  ["REFUSED", "Refused"]
];

export const Q4_CLOSING_OPTIONS = [
  ["DID_NOT_VOTE", "Did not vote"],
  ["NOT_ELIGIBLE", "Not eligible"],
  ["REFUSED", "Refused"]
];

export function shuffleItems(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

async function createDedupToken(waveId, sessionId, questionCode) {
  const input = new TextEncoder().encode(`${waveId}\u0000${sessionId}\u0000${questionCode}`);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function requireValue(values, key) {
  if (!nonEmpty(values[key])) throw new Error(`Complete the required ${key.replaceAll("_", " ")} field.`);
}

export async function buildQuestionnaireResponsesFromValues(values, profile, partyConfig) {
  for (const key of [
    "wave_id",
    "geography_level",
    "geography_id",
    "organisation_name",
    "sponsor_disclosure",
    "contact_line",
    "consent_language",
    "language_used",
    "retention_until",
    "s1",
    "s2"
  ]) {
    requireValue(values, key);
  }
  if (values.consent_recorded !== "true") throw new Error("Consent must be recorded before the questionnaire can be queued.");

  const partyCodes = new Set(partyConfig.map((party) => String(party.abbreviation)));
  const sessionId = crypto.randomUUID();
  const base = {
    wave_id: values.wave_id,
    geography_level: values.geography_level,
    geography_id: values.geography_id.trim(),
    collection_channel: values.collection_channel,
    consent_recorded: true,
    collected_at: new Date().toISOString(),
    retention_until: values.retention_until,
    enumerator_id: profile.user_id,
    duration_seconds: values.duration_seconds ? Number(values.duration_seconds) : undefined,
    location_verified: values.location_verified === "yes",
    consent_language: values.consent_language,
    consent_version: CONSENT_VERSION,
    organisation_name: values.organisation_name.trim(),
    sponsor_disclosure: values.sponsor_disclosure.trim(),
    contact_line: values.contact_line.trim(),
    language_used: values.language_used
  };

  const entries = [
    ["S1", values.s1],
    ["S2", values.s2]
  ];

  if (values.s1 === "yes" && values.s2 === "yes") {
    for (const key of ["q1", "q2", "q3", "q4", "q5", "d1", "d2", "d3"]) {
      requireValue(values, key);
    }
    entries.push(["Q1", values.q1]);
    if (partyCodes.has(values.q1)) {
      requireValue(values, "q1b");
      entries.push(["Q1b", values.q1b]);
    }
    entries.push(
      ["Q2", values.q2],
      ["Q3", values.q3],
      ["Q4", values.q4],
      ["Q5", values.q5],
      ["D1", values.d1],
      ["D2", values.d2],
      ["D3", values.d3]
    );
    if (values.d4) entries.push(["D4", values.d4]);
  }

  const responses = [];
  for (const [questionCode, responseCode] of entries) {
    responses.push({
      ...base,
      response_id: crypto.randomUUID(),
      question_code: questionCode,
      response_code: responseCode,
      age_band: values.d1 || null,
      gender_band: values.d2 || null,
      dedup_token: await createDedupToken(values.wave_id, sessionId, questionCode)
    });
  }
  return responses;
}

export async function buildQuestionnaireResponses(form, profile, partyConfig) {
  return buildQuestionnaireResponsesFromValues(Object.fromEntries(new FormData(form)), profile, partyConfig);
}
