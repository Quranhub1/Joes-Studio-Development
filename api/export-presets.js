const L = require("./_lib");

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

    const premium = body.premium === true || action === "save_custom";
    if (premium && !entitlement.active) {
      return L.json(res, 403, { error: "Advanced export presets and custom presets require an active Pro, Business or Institution plan." });
    }

    if (action === "check") {
      return L.json(res, 200, { allowed: true, premium_allowed: !!entitlement.active, plan: entitlement.plan, team_role: access.role || null });
    }

    if (action === "apply" || action === "save_custom") {
      const settings = cleanSettings(body.settings);
      if (!settings) return L.json(res, 400, { error: "The export preset settings are invalid." });
      if (action === "save_custom") {
        const name = String(body.name || "").trim();
        if (!name || name.length > 48) return L.json(res, 400, { error: "Custom preset names must contain 1 to 48 characters." });
        return L.json(res, 200, { allowed: true, action, name, settings, plan: entitlement.plan });
      }
      return L.json(res, 200, { allowed: true, action, settings, plan: entitlement.plan });
    }

    return L.json(res, 400, { error: "Unknown export preset action." });
  } catch (error) {
    return L.errorResponse(res, error);
  }
};
