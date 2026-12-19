const integerFields = new Set([
  "eci_number", "election_year", "votes", "valid_votes", "electors", "votes_polled",
  "unweighted_count", "effective_sample_size"
]);

const decimalFields = new Set([
  "weighted_estimate_pct", "uncertainty_low", "uncertainty_high"
]);

export function normalizeImportRows(rows) {
  return rows.map((row) => {
    const normalized = { ...row };
    for (const field of integerFields) {
      if (normalized[field] !== undefined && normalized[field] !== "") {
        normalized[field] = Number(normalized[field]);
      }
    }
    for (const field of decimalFields) {
      if (normalized[field] !== undefined && normalized[field] !== "") {
        normalized[field] = Number(normalized[field]);
      }
    }
    if (normalized.suppressed !== undefined) {
      normalized.suppressed = ["true", "1", "yes"].includes(String(normalized.suppressed).toLowerCase());
    }
    return normalized;
  });
}
