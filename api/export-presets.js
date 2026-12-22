const L = require("./_lib");

const BUILT_INS = {
  "standard-a4-landscape": { sheetSize: "A4", orientation: "landscape", cardsPerPage: 4, resolution: 300 },
  "dense-a4-landscape": { sheetSize: "A4", orientation: "landscape", cardsPerPage: 8, resolution: 300 },
  "photo-a4-landscape": { sheetSize: "A4", orientation: "landscape", cardsPerPage: 4, resolution: 600 },
  "letter-landscape": { sheetSize: "Letter", orientation: "landscape", cardsPerPage: 4, resolution: 300 },
  "a4-portrait": { sheetSize: "A4", orientation: "portrait", cardsPerPage: 4, resolution: 300 }
};
const SHEETS = new Set(["A4", "A3", "A5", "B4", "B5", "Letter", "Legal"]);
const ORIENTATIONS = new Set(["portrait", "landscape"]);
const RESOLUTIONS = new Set([150, 200, 300, 600]);

function cleanSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const sheetSize = String(input.sheetSize || "");
  const orientation = String(input.orientation || "");
  const cardsPerPage = Number(input.cardsPerPage);
  const resolution = Number(input.resolution);
  if (!SHEETS.has(sheetSize) || !ORIENTATIONS.has(orientation) ||
      !Number.isInteger(cardsPerPage) || cardsPerPage < 1 || cardsPerPage > 40 ||
      !RESOLUTIONS.has(resolution)) return null;
  return { sheetSize, orientation, cardsPerPage, resolution };
}

function sameSettings(a, b) {
  return !!a && !!b && a.sheetSize === b.sheetSize && a.orientation === b.orientation &&
    a.cardsPerPage === b.cardsPerPage && a.resolution === b.resolution;
}

module.exports = async function (req, res) {
  if (L.handleCors(req, res)) return;
  if (req.method !== "POST") return L.json(res, 405, { error: "Method not allowed." });
  if (!L.configured()) return L.json(res, 503, { error: "Export preset authorization is not configured." });

  try {
    const body = L.bodyOf(req);
    const action = String(body.action || "");
    const { user, isAdmin } = await L.requireUser(req);
    await L.ensureProfile(user);
    const access = await L.effectiveAccessFor(user.id, user.email);
    const entitlement = L.entitlementFor(access.subscription, isAdmin);

    if (access.team && !access.team.active) {
      return L.json(res, 403, { error: "The institution subscription has expired. Contact the institution owner to renew it." });
    }
    if (access.team && !L.canGenerateForRole(access.role)) {
      return L.json(res, 403, { error: "Your institution team role is view-only. Ask an institution administrator for Editor access." });
    }

    if (action === "check") {
      return L.json(res, 200, { allowed: true, premium_allowed: !!entitlement.active, plan: entitlement.plan, team_role: access.role || null });
    }

    if (action === "apply" || action === "save_custom") {
      const settings = cleanSettings(body.settings);
      if (!settings) return L.json(res, 400, { error: "The export preset settings are invalid." });

      if (action === "save_custom") {
        if (!entitlement.active) {
          return L.json(res, 403, { error: "Saving custom export presets requires an active Pro, Business or Institution plan." });
        }
        const name = String(body.name || "").trim();
        if (!name || name.length > 48) return L.json(res, 400, { error: "Custom preset names must contain 1 to 48 characters." });
        return L.json(res, 200, { allowed: true, action, name, settings, plan: entitlement.plan });
      }

      const presetId = String(body.preset_id || "");
      const builtIn = BUILT_INS[presetId];
      if (!builtIn && presetId !== "custom") {
        return L.json(res, 400, { error: "Choose a recognized export preset." });
      }
      if (builtIn && !sameSettings(settings, builtIn)) {
        return L.json(res, 400, { error: "The submitted settings do not match this export preset." });
      }
      const premium = presetId !== "standard-a4-landscape";
      if (premium && !entitlement.active) {
        return L.json(res, 403, { error: "Advanced and custom export presets require an active Pro, Business or Institution plan." });
      }
      return L.json(res, 200, { allowed: true, action, preset_id: presetId, settings, plan: entitlement.plan });
    }

    return L.json(res, 400, { error: "Unknown export preset action." });
  } catch (error) {
    return L.errorResponse(res, error);
  }
};
