const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("institution pricing is UGX 300,000 annually in API and account UI", () => {
  const lib = read("api/_lib.js");
  const billing = read("api/billing.js");
  const ui = read("static/monetization.js");
  assert.match(lib, /institution:\{label:"Institution",amount_ugx:300000,duration_days:365/);
  assert.match(billing, /institution:300000/);
  assert.match(ui, /300,000 UGX \/ year/);
  assert.doesNotMatch([lib,billing,ui].join("\n"), /750000|750,000 UGX/);
});

test("payment approval uses the atomic database review function", () => {
  const billing = read("api/billing.js");
  const migration = read("supabase/migrations/20261221000000_joes_studio_reliability_fixes.sql");
  assert.match(billing, /rpc\/review_payment_request_v2/);
  assert.doesNotMatch(billing, /hours\?hours\*3600000/);
  assert.match(migration, /create unique index if not exists payment_requests_payment_reference_unique/);
  assert.match(migration, /create or replace function public\.review_payment_request_v2/);
});

test("batch actions are reserved and only committed after successful output", () => {
  const billing = read("api/billing.js");
  const monetization = read("static/monetization.js");
  const batch = read("static/student-batch.js");
  const migration = read("supabase/migrations/20261221000000_joes_studio_reliability_fixes.sql");
  assert.match(billing, /rpc\/reserve_batch_action_v3/);
  assert.match(monetization, /result===true/);
  assert.match(monetization, /action:"release_batch"/);
  assert.match(batch, /return true;[\s\S]*Batch generation failed/);
  assert.match(migration, /create or replace function public\.complete_batch_action_v3/);
  assert.match(migration, /create or replace function public\.release_batch_action_v3/);
});

test("batch watermark font selection is shared by HTML and canvas exports", () => {
  const batch = read("static/student-batch.js");
  assert.match(batch, /watermarkFontFamily/);
  assert.match(batch, /studentBatchWatermarkFont/);
  assert.match(batch, /ctx\.font = .*watermarkFontFamily/);
  assert.match(batch, /font-family:.*watermarkFontFamily/);
});

test("service worker preserves versioned asset cache keys and removes duplicate status loader", () => {
  const sw = read("sw.js");
  const html = read("index.html");
  assert.match(sw, /CACHE_PREFIX \+ "v12"/);
  assert.match(sw, /return url\.href/);
  assert.match(sw, /Versioned assets are network-first/);
  assert.match(sw, /fallback\.then\(response =>/);
  assert.doesNotMatch(sw, /if \(fallback\) return fallback/);
  assert.equal((html.match(/static\/offline-status\.js/g) || []).length, 1);
});
