const L = require("./_lib");

module.exports = async function (req, res) {
  if (L.handleCors(req, res)) return;
  if (req.method !== "POST") return L.json(res, 405, { error: "Method not allowed." });
  try {
    const { handleUpload } = await import("@vercel/blob/client");
    const body = L.bodyOf(req);
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { user, isAdmin } = await L.requireUser(req);
        let meta = {};
        try { meta = JSON.parse(clientPayload || "{}"); } catch (_) {}
        const cleanPath = String(pathname || "");
        const isLogo = cleanPath.startsWith("assets/logos/");
        const isTemplate = cleanPath.startsWith("assets/templates/");
        if (!isLogo && !isTemplate) throw new Error("Upload path is not allowed.");
        const ext = (cleanPath.match(/\.([a-z0-9]+)$/i) || [,""])[1].toLowerCase();
        const validLogo = ["png", "jpg", "jpeg", "webp", "svg"].includes(ext);
        const validTemplate = ["html", "htm", "json", "paper"].includes(ext);
        if ((isLogo && !validLogo) || (isTemplate && !validTemplate)) throw new Error("Unsupported file type.");
        if (isTemplate) {
          const access = await L.effectiveAccessFor(user.id, user.email);
          const subscription = access.subscription;
          const entitlement = L.entitlementFor(subscription, isAdmin);
          const enabled = entitlement.custom_templates && (isAdmin || subscription.custom_templates_enabled !== false);
          if (!enabled) {
            const error = new Error("Uploading shared templates requires an active paid plan with Custom Templates enabled.");
            error.status = 403;
            throw error;
          }
        }
        const safeName = cleanPath.split("/").pop();
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,150}$/.test(safeName)) throw new Error("Invalid upload filename.");
        return {
          allowedContentTypes: isLogo
            ? ["image/png", "image/jpeg", "image/webp", "image/svg+xml"]
            : ["text/html", "application/json", "text/plain", "application/octet-stream"],
          maximumSizeInBytes: isLogo ? 12 * 1024 * 1024 : 20 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ uploaderId: user.id, category: meta.category || (isLogo ? "Logos & Branding" : "Official Documents") })
        };
      }
    });
    return L.json(res, 200, result);
  } catch (error) {
    return L.errorResponse(res, error);
  }
};
