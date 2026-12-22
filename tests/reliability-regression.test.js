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

 
test("card PDF downloads use a separate atomic two-per-month Free quota", () => {
  const billing = read("api/billing.js");
  const monetization = read("static/monetization.js");
  const batch = read("static/student-batch.js");
  const migration = read("supabase/migrations/20261221000001_card_pdf_download_quota.sql");
  assert.match(billing, /p_monthly_limit:2/);
  assert.match(billing, /p_bypass_limit:!!\(isAdmin\|\|ent\.active\)/);
  assert.match(billing, /reserve_card_pdf_download/);
  assert.match(monetization, /action:"reserve_pdf_download"/);
  assert.match(monetization, /action:"complete_pdf_download"/);
  assert.match(monetization, /action:"release_pdf_download"/);
  assert.match(monetization, /const generate=b\.generate;[\s\S]*pdfGuard\.call\(this,generate,args\)/);
  assert.match(monetization, /const print=b\.print;[\s\S]*guard\.call\(this,print,args\)/);
  assert.match(batch, /new window\.jspdf\.jsPDF/);
  assert.match(migration, /downloads < greatest\(0,p_monthly_limit\)/);
  assert.match(migration, /p_bypass_limit/);
});

test("SVG template loader normalizes exported SVG wrappers and validates the XML root", () => {
  const html = read("index.html");
  assert.match(html, /replace\(\/\^\\uFEFF\//);
  assert.match(html, /replace\(\/\^<\\\?xml/);
  assert.match(html, /replace\(\/<!DOCTYPE\[\\s\\S\]/);
  assert.match(html, /svgRoot\.localName\?\.toLowerCase\(\) !== "svg"/);
  assert.match(html, /getElementsByTagName\("parsererror"\)/);
  assert.match(html, /new XMLSerializer\(\)\.serializeToString\(svgRoot\)/);
});

test("batch logo binding does not classify every unlabelled image as a logo", () => {
  const batch = read("static/student-batch.js");
  assert.match(batch, /const badgeField = boundField \|\| idAttr \|\| classAttr/);
  assert.match(batch, /Unlabelled images are not automatically logos/);
  assert.match(batch, /badge\|logo\|crest\|emblem\|seal/);
  assert.match(batch, /batch printing requires an HTML card template/);
});

test("batch print defaults to four cards per landscape page", () => {
  const batch = read("static/student-batch.js");
  const html = read("index.html");
  assert.match(batch, /orientation: "landscape"/);
  assert.match(batch, /cardsPerPage: 4/);
  assert.match(html, /<option value="landscape" selected>Landscape<\/option>/);
  assert.match(html, /id="studentBatchCardsPerPage" type="number" min="1" max="40" step="1" value="4"/);
});

test("template gallery catalogue has unique IDs and complete display metadata", () => {
  const entries = JSON.parse(read("templates/templates.json"));
  assert.ok(entries.length >= 1);
  const ids = entries.map(entry => entry.id);
  assert.equal(new Set(ids).size, ids.length, "template IDs must be unique");
  for (const entry of entries) {
    assert.ok(entry.id && entry.name && entry.type, "every gallery entry needs an ID, name and type");
  }
});



test("image processing allowances are tiered and reserved atomically", () => {
  const lib = read("api/_lib.js");
  const billing = read("api/billing.js");
  const monetization = read("static/monetization.js");
  const batch = read("static/student-batch.js");
  const editor = read("static/joes-image-editor.js");
  const migration = read("supabase/image-processing-quota.sql");
  assert.match(lib, /free:\{label:"Free"[^}]*image_processing_limit:20/);
  assert.match(lib, /pro:\{label:"Pro"[^}]*image_processing_limit:500/);
  assert.match(lib, /business:\{label:"Business"[^}]*image_processing_limit:3000/);
  assert.match(lib, /institution:\{label:"Institution"[^}]*image_processing_limit:10000/);
  assert.match(billing, /rpc\/reserve_image_processing/);
  assert.match(billing, /const rpc=action==="complete_image_processing"\?"complete_image_processing":"release_image_processing"/);
  assert.match(billing, /L\.db\("rpc\/"\+rpc/);
  assert.match(monetization, /Images processed this month:/);
  assert.match(monetization, /action:"reserve_image_processing"/);
  assert.match(batch, /!isPreview && window\.JoesStudioImageQuota\?\.run/);
  assert.match(editor, /window\.JoesStudioImageQuota\?\.run/);
  assert.match(migration, /for update/);
  assert.match(migration, /images_processed=images_processed\+1/);
});

test("portrait AI upscaling reports real success or an explicit fallback reason", () => {
  const enhancer = read("static/student-photo-enhancer.js");
  const editor = read("static/joes-image-editor.js");
  const html = read("index.html");
  assert.match(enhancer, /upscaleReport = \{ requested: opt\.aiUpscale === true, applied: false, reason: null \}/);
  assert.match(enhancer, /this\.lastReport\.upscale = upscaleReport/);
  assert.match(enhancer, /The AI upscaler is not available; standard enhancement was kept/);
  assert.match(editor, /AI 4× recovery was skipped/);
  assert.match(html, /AI 4× recovery was skipped/);
});


test("batch photo quality review tracks per-student reports and warns before PDF export", () => {
  const batch = read("static/student-batch.js");
  const enhancer = read("static/student-photo-enhancer.js");
  assert.match(batch, /photoQualityReports: \[\]/);
  assert.match(batch, /recordPhotoQualityReport\(row, field, report, sourcePreview/);
  assert.match(batch, /renderPhotoQualityReview\(\)/);
  assert.match(batch, /Photo quality review:/);
  assert.match(batch, /sourceWidth \|\| report\.width/);
  assert.match(enhancer, /sourceWidth = Number\(im\.naturalWidth \|\| im\.width\)/);
  assert.match(enhancer, /Very low source resolution; replace this portrait before printing/);
});




test("individual card editor authorizes every save and regeneration on the server", () => {
  const api = read("api/card-editor.js");
  const editor = read("static/individual-card-editor.js");
  const html = read("index.html");
  assert.match(api, /L\.requireUser\(req\)/);
  assert.match(api, /L\.effectiveAccessFor\(user\.id, user\.email\)/);
  assert.match(api, /L\.entitlementFor\(access\.subscription, isAdmin\)/);
  assert.match(api, /if \(!entitlement\.active\)/);
  assert.match(api, /L\.canGenerateForRole\(access\.role\)/);
  assert.match(api, /action === "save_card"/);
  assert.match(api, /action === "regenerate"/);
  assert.match(api, /MAX_VALUE_LENGTH = 500/);
  assert.match(editor, /authorize\(\{ action: "save_card"/);
  assert.match(editor, /authorize\(\{ action: "regenerate" \}\)/);
  assert.match(editor, /Object\.assign\(row, result\.changes\)/);
  assert.match(editor, /getAccessToken\?\.\(\)/);
  assert.match(html, /individual-card-editor\.js/);
});

test("batch pre-generation validation summarizes unmapped fields and missing data safely", () => {
  const batch = read("static/student-batch.js");
  assert.match(batch, /batchValidationSummary\(\)/);
  assert.match(batch, /rowsWithMissingValues/);
  assert.match(batch, /rowsWithMissingPhotos/);
  assert.match(batch, /ensureBatchValidationPanel\(\)/);
  assert.match(batch, /renderBatchValidation\(\)/);
  assert.match(batch, /warnings\.map\(warning => "<li>" \+ escapeHtml\(warning\)/);
  assert.match(batch, /this\.renderBatchValidation\(\)/);
  assert.match(batch, /Preview a few records before exporting/);
});

test("batch photo review provides before-and-after previews and per-student replacement", () => {
  const batch = read("static/student-batch.js");
  assert.match(batch, /makePhotoReviewThumbnail/);
  assert.match(batch, /sourcePreview, outputPreview/);
  assert.match(batch, /Original/);
  assert.match(batch, /Enhanced/);
  assert.match(batch, /choosePhotoReplacement/);
  assert.match(batch, /row\.__photoOverrides\[item\.field\] = dataUrl/);
});


test("export presets preserve the four-card landscape default and enforce premium actions on the server", () => {
  const api = read("api/export-presets.js");
  const presets = read("static/export-presets.js");
  const batch = read("static/student-batch.js");
  const html = read("index.html");
  assert.ok(api.includes("L.requireUser(req)"));
  assert.ok(api.includes("L.effectiveAccessFor(user.id, user.email)"));
  assert.ok(api.includes("L.entitlementFor(access.subscription, isAdmin)"));
  assert.ok(api.includes("L.canGenerateForRole(access.role)"));
  assert.ok(api.includes('action === "save_custom"'));
  assert.ok(api.includes('presetId !== "standard-a4-landscape"'));
  assert.ok(api.includes("sameSettings(settings, builtIn)"));
  assert.ok(!api.includes("body.premium"));
  assert.ok(api.includes("cardsPerPage > 40"));
  assert.ok(presets.includes("Standard A4 · Landscape · 4/page"));
  assert.ok(presets.includes("cardsPerPage: 4, resolution: 300"));
  assert.ok(presets.includes('action: "apply", preset_id: preset.savedPreset ? "custom" : preset.id'));
  assert.ok(presets.includes('action: "save_custom"'));
  assert.ok(presets.includes(".slice(0, 8)"));
  assert.ok(batch.includes('orientation: "landscape"'));
  assert.ok(batch.includes("cardsPerPage: 4"));
  assert.ok(html.includes("export-presets.js"));
});


test("image-processing allowances in the plan comparison match server-enforced monthly quotas", () => {
  const lib = read("api/_lib.js");
  const billing = read("api/billing.js");
  const monetization = read("static/monetization.js");
  assert.ok(lib.includes("image_processing_limit:20"));
  assert.ok(lib.includes("image_processing_limit:500"));
  assert.ok(lib.includes("image_processing_limit:3000"));
  assert.ok(lib.includes("image_processing_limit:10000"));
  assert.ok(billing.includes('action==="reserve_image_processing"'));
  assert.ok(billing.includes("p_monthly_limit:imageLimit"));
  assert.ok(monetization.includes("Image processing has a separate monthly allowance"));
  assert.ok(!monetization.includes("not currently assigned a separate numeric image quota"));
});
