import test from "node:test";
import assert from "node:assert/strict";
import { normalizeImportRows } from "../public/import-normalization.js";

test("normalizes CSV numeric and boolean fields for production imports", () => {
  const rows = normalizeImportRows([{
    election_year: "2024",
    votes: "1250",
    weighted_estimate_pct: "42.5",
    suppressed: "true"
  }]);

  assert.deepEqual(rows, [{
    election_year: 2024,
    votes: 1250,
    weighted_estimate_pct: 42.5,
    suppressed: true
  }]);
});

test("preserves empty optional values and normalizes false-like booleans", () => {
  const rows = normalizeImportRows([{
    valid_votes: "",
    weighted_estimate_pct: "",
    suppressed: "false"
  }]);

  assert.deepEqual(rows, [{
    valid_votes: "",
    weighted_estimate_pct: "",
    suppressed: false
  }]);
});
