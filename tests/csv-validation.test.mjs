import test from "node:test";
import assert from "node:assert/strict";
import { isRestrictedHeader, parseCsv, validateCsvHeaders } from "../public/csv-validation.js";

test("parses quoted CSV fields and validates source provenance", () => {
  const parsed = parseCsv('source_id,name_en\r\nCEO-AP,"Anakapalli, AP"\r\n');
  assert.equal(parsed.rows, 1);
  assert.deepEqual(parsed.normalizedHeaders, ["source_id", "name_en"]);
  assert.deepEqual(parsed.data, [{ source_id: "CEO-AP", name_en: "Anakapalli, AP" }]);
  assert.doesNotThrow(() => validateCsvHeaders(parsed.normalizedHeaders));
});

test("rejects CSV rows without a source ID value", () => {
  assert.throws(() => parseCsv("source_id,admin_unit_id\n,AP-D-01\n"), /every CSV row must include a source_id/i);
});

test("rejects personal identifiers and individual response columns", () => {
  assert.throws(() => validateCsvHeaders(["source_id", "voter_id"]), /individual-response columns/i);
  assert.throws(() => validateCsvHeaders(["source_id", "voter_phone_number"]), /individual-response columns/i);
  assert.throws(() => validateCsvHeaders(["source_id", "device_fingerprint"]), /individual-response columns/i);
  assert.throws(() => validateCsvHeaders(["source_id", "q1_vote"]), /individual-response columns/i);
  assert.throws(() => validateCsvHeaders(["source_id", "response_id"]), /individual-response columns/i);
});

test("filters personal fields from GeoJSON feature detail panels", () => {
  assert.equal(isRestrictedHeader("respondent_email"), true);
  assert.equal(isRestrictedHeader("latitude"), true);
  assert.equal(isRestrictedHeader("official_code"), false);
});

test("rejects survey response codes without aggregate geography and suppression metadata", () => {
  assert.throws(() => validateCsvHeaders(["source_id", "response_code"]), /complete, geography-level aggregate/i);
});

test("accepts a source-linked, geography-level survey aggregate", () => {
  assert.doesNotThrow(() => validateCsvHeaders([
    "source_id", "wave_id", "geography_level", "geography_id", "question_code",
    "response_code", "weighted_estimate_pct", "unweighted_count", "suppressed"
  ]));
});
