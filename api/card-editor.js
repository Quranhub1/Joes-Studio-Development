const L = require("./_lib");

const MAX_FIELDS = 80;
const MAX_VALUE_LENGTH = 500;

module.exports = async function (req, res) {
  if (L.handleCors(req, res)) return;
  if (req.method !== "POST") return L.json(res, 405, { error: "Method not allowed." });
  if (!L.configured()) return L.json(res, 503, { error: "Card editing authorization is not configured." });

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
    if (!entitlement.active) {
      return L.json(res, 403, { error: "Individual card editing requires an active Pro, Business or Institution plan." });
    }

    if (action === "check" || action === "regenerate") {
      return L.json(res, 200, {
        allowed: true,
        action,
        plan: entitlement.plan,
        team_role: access.role || null
      });
    }

    if (action === "save_card") {
      const rowIndex = Number(body.row_index);
      const changes = body.changes;
      if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex > 10000) {
        return L.json(res, 400, { error: "Choose a valid card before saving." });
      }
      if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
        return L.json(res, 400, { error: "No valid card changes were supplied." });
      }
      const entries = Object.entries(changes);
      if (!entries.length || entries.length > MAX_FIELDS) {
        return L.json(res, 400, { error: "A card save must contain between 1 and " + MAX_FIELDS + " fields." });
      }

      const approvedChanges = {};
      for (const [field, value] of entries) {
        if (!field || field.length > 120 || field.startsWith("__") || !/^[\p{L}\p{N} _.-]+$/u.test(field)) {
          return L.json(res, 400, { error: "A card field name is invalid." });
        }
        if (typeof value !== "string" || value.length > MAX_VALUE_LENGTH) {
          return L.json(res, 400, { error: "Card text values must be text no longer than " + MAX_VALUE_LENGTH + " characters." });
        }
        approvedChanges[field] = value;
      }

      return L.json(res, 200, {
        allowed: true,
        action,
        row_index: rowIndex,
        changes: approvedChanges,
        plan: entitlement.plan,
        team_role: access.role || null
      });
    }

    return L.json(res, 400, { error: "Unknown card editor action." });
  } catch (error) {
    return L.errorResponse(res, error);
  }
};
