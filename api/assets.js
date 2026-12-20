const L = require("./_lib");

module.exports = async function (req, res) {
  if (L.handleCors(req, res)) return;
  if (req.method !== "GET") return L.json(res, 405, { error: "Method not allowed." });
  try {
    const { list } = await import("@vercel/blob");
    const items = [];
    let cursor;
    do {
      const page = await list({ prefix: "assets/", limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const blob of page.blobs || []) {
        const parts = String(blob.pathname || "").split("/");
        if (parts.length < 3 || !["logos", "templates"].includes(parts[1])) continue;
        const kind = parts[1] === "logos" ? "logo" : "template";
        const filename = parts.slice(2).join("/");
        const ext = (filename.match(/\.([a-z0-9]+)$/i) || [,""])[1].toLowerCase();
        const isLogo = kind === "logo";
        items.push({
          id: "shared-" + encodeURIComponent(blob.pathname),
          name: filename.replace(/-[A-Za-z0-9_-]{6,}(?=\.[^.]+$)/, "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "),
          desc: isLogo ? "Community logo uploaded to the shared Joes Studio library." : "Community template uploaded to the shared Joes Studio library.",
          category: isLogo ? "Logos & Branding" : (ext === "html" || ext === "htm" ? "Examination Cards" : "Official Documents"),
          type: isLogo ? "logo-asset" : ((ext === "html" || ext === "htm") ? "html-template" : "template"),
          src: isLogo ? blob.url : undefined,
          thumbnail: isLogo ? blob.url : "./templates/previews/clearance-card.svg",
          url: blob.url,
          uploadedAt: blob.uploadedAt || null,
          size: blob.size || 0,
          contentType: blob.contentType || "",
          sharedUpload: true,
          tags: ["community upload", isLogo ? "logo" : "template"]
        });
      }
      cursor = page.cursor;
    } while (cursor);
    items.sort((a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime());
    return L.json(res, 200, { items });
  } catch (error) {
    return L.errorResponse(res, error);
  }
};
