import test from "node:test";
import assert from "node:assert/strict";
import { buildQuestionnaireResponsesFromValues } from "../public/questionnaire.js";

const profile = { user_id: "enumerator-1" };
const partyConfig = [
  { abbreviation: "TDP", display_name: "Telugu Desam" },
  { abbreviation: "YSRCP", display_name: "Yuvajana Sramika Rythu Congress Party" }
];

test("builds one Q-1.0 response row per answered question", async () => {
  const responses = await buildQuestionnaireResponsesFromValues({
    wave_id: "W0",
    geography_level: "constituency",
    geography_id: "anantapur_urban",
    organisation_name: "The Real Ground India",
    sponsor_disclosure: "Independent research",
    contact_line: "field@example.test",
    consent_language: "Telugu",
    language_used: "Telugu",
    retention_until: "2029-12-31",
    consent_recorded: "true",
    s1: "yes",
    s2: "yes",
    q1: "TDP",
    q1b: "DEFINITE",
    q2: "GOOD",
    q3: "ROADS",
    q4: "YSRCP",
    q5: "PARTY",
    d1: "25-34",
    d2: "FEMALE",
    d3: "URBAN",
    d4: "BC",
    collection_channel: "offline_app",
    location_verified: "yes"
  }, profile, partyConfig);

  assert.equal(responses.length, 12);
  assert.deepEqual(responses.map((response) => response.question_code), [
    "S1", "S2", "Q1", "Q1b", "Q2", "Q3", "Q4", "Q5", "D1", "D2", "D3", "D4"
  ]);
  assert.equal(responses[0].consent_version, "C-1.0");
  assert.equal(responses[0].age_band, "25-34");
  assert.equal(responses[0].gender_band, "FEMALE");
  assert.equal(responses[0].dedup_token.length, 64);
  assert.equal("phone_number" in responses[0], false);
  assert.equal("voter_id" in responses[0], false);
});

test("queues only screening answers when the respondent is outside the target population", async () => {
  const responses = await buildQuestionnaireResponsesFromValues({
    wave_id: "W0",
    geography_level: "constituency",
    geography_id: "kadiri",
    organisation_name: "The Real Ground India",
    sponsor_disclosure: "Independent research",
    contact_line: "field@example.test",
    consent_language: "English",
    language_used: "English",
    retention_until: "2029-12-31",
    consent_recorded: "true",
    s1: "yes",
    s2: "unknown",
    collection_channel: "offline_app",
    location_verified: "no"
  }, profile, partyConfig);

  assert.deepEqual(responses.map((response) => response.question_code), ["S1", "S2"]);
});
