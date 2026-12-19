const restrictedHeaders = new Set([
  "name", "voter_name", "voter_id", "epic", "epic_number", "phone", "mobile", "email",
  "address", "household_id", "respondent_name", "respondent_id", "respondent_phone",
  "phone_hash", "device_hash", "ip_address", "latitude", "longitude", "gps_latitude",
  "gps_longitude", "exact_location", "q1_vote", "q2_govt_rating", "vote_intention", "govt_rating",
  "response_id", "survey_response_id", "enumerator_id", "answer", "response"
]);

export function isRestrictedHeader(header) {
  return restrictedHeaders.has(header) ||
    /(?:^|_)(?:phone|mobile|telephone|email|epic|latitude|longitude|ip_address|device_hash|device_fingerprint|fingerprint|household_id)(?:_|$)/.test(header) ||
    /^(?:voter|respondent|survey_response|raw_response)_(?:name|id|phone|mobile|email|address|card|epic)(?:_|$)/.test(header) ||
    /^q[1-9](?:_(?:vote|rating|issue))?$/.test(header);
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  if (rows.length === 0) throw new Error("CSV is empty.");

  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  if (headers.some((header) => !header)) throw new Error("CSV contains an empty column name.");
  const normalizedHeaders = headers.map((header) => header.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) throw new Error("CSV has duplicate column names.");
  if (rows.some((entry) => entry.length !== headers.length)) throw new Error("CSV rows have different numbers of columns.");

  const sourceIndex = normalizedHeaders.indexOf("source_id");
  if (sourceIndex >= 0 && rows.slice(1).some((entry) => !entry[sourceIndex].trim())) {
    throw new Error("Every CSV row must include a source_id value.");
  }
  return {
    headers,
    normalizedHeaders,
    rows: rows.length - 1,
    data: rows.slice(1).map((values) =>
      Object.fromEntries(normalizedHeaders.map((header, index) => [header, values[index].trim()]))
    )
  };
}

export function validateCsvHeaders(headers) {
  const blocked = headers.filter(isRestrictedHeader);
  if (blocked.length) {
    throw new Error(`Sensitive or individual-response columns are not accepted: ${blocked.join(", ")}.`);
  }
  if (!headers.includes("source_id")) {
    throw new Error("CSV must include a source_id column so records retain provenance.");
  }
  if (headers.includes("response_code")) {
    const aggregateFields = ["weighted_estimate_pct", "geography_level", "geography_id", "wave_id", "question_code", "unweighted_count", "suppressed"];
    if (aggregateFields.some((field) => !headers.includes(field))) {
      throw new Error("Survey response codes are accepted only in complete, geography-level aggregate rows.");
    }
  }
  if (headers.includes("weighted_estimate_pct") && (!headers.includes("geography_level") || !headers.includes("geography_id"))) {
    throw new Error("Survey aggregate CSVs must identify an aggregate geography level and ID.");
  }
}
