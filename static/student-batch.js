/* Joes Studio Student Batch Generator
 * HTML-first template workflow with automatic Excel placeholder matching.
 * Local-first: template, spreadsheet and optional photos are selected by the user.
 */
(function () {
  const Batch = {
    state: {
      templateFile: null,
      templateName: "",
      templateMode: "",
      existingTemplates: [],
      existingTemplatesLoaded: false,
      existingLogos: [],
      existingLogosLoaded: false,
      htmlText: "",
      htmlRoot: null,
      htmlStyles: "",
      templateFields: [],
      matchedFields: [],
      rows: [],
      headers: [],
      mapping: {},
      photoFiles: new Map(),
      photoFilesNormalized: new Map(),
      sheetSize: "A4",
      margin: 5,
      gapX: 3,
      gapY: 3,
      copies: 1,
      columns: 0,
      rowsPerPage: 0,
      cardWidthMm: 130,
      cardHeightMm: 60,
      cardBackground: "#ffffff",
      orientation: "landscape",
      cardsPerPage: 4,
      resolution: 300,
      embeddedPhotos: new Map(),
      badgeFile: null,
      badgeDataUrl: "",
      watermarkEnabled: false,
      watermarkText: "JOES STUDIO",
      watermarkColor: "#334155",
      watermarkOpacity: 0.12,
      watermarkSize: 24,
      watermarkRotation: -25,
      watermarkFontFamily: "Arial",
      photoEnhancement: {
        enabled: true,
        whiteBackground: true,
        backgroundMode: "soft",
        edgeSoftness: 1,
        aiUpscale: false,
        strength: "natural",
        manual: {
          brightness: 0,
          exposure: 0,
          shadows: 0,
          highlights: 0,
          contrast: 0,
          saturation: 0,
          temperature: 0,
          sharpness: 0,
          faceLighting: 0,
          cropScale: 100,
          positionX: 0,
          positionY: 0,
          opacity: 100,
        },
      },
      enhancedPhotoCache: new Map(),
      enhancedPhotoCacheBytes: 0,
      photoQualityReports: [],
      enhancedPhotoCacheBudget: 64 * 1024 * 1024,
    },

    notify(msg, type = "info") {
      if (window.Utils?.toast) {
        window.Utils.toast(msg, type);
      } else {
        console.log("[" + String(type).toUpperCase() + "] " + msg);
      }
    },

    showLoading(msg) {
      if (window.App?.ui?.showLoading) window.App.ui.showLoading(msg);
      else if (window.Utils?.showLoading) window.Utils.showLoading(msg);
    },

    hideLoading() {
      if (window.App?.ui?.hideLoading) window.App.ui.hideLoading();
      else if (window.Utils?.hideLoading) window.Utils.hideLoading();
    },

    normalizeCardColor(value) {
      const raw = String(value || "").trim();
      return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : "#ffffff";
    },

    setCardBackground(value) {
      this.state.cardBackground = this.normalizeCardColor(value);
      const color = this.state.cardBackground;

      const colorInput = document.getElementById("studentBatchCardBackground");
      const hexInput = document.getElementById("studentBatchCardBackgroundHex");
      if (colorInput && colorInput.value !== color) colorInput.value = color;
      if (hexInput && hexInput.value.toLowerCase() !== color) hexInput.value = color;

      this.refresh();
    },

    applyCardBackground(root) {
      if (!root) return;
      const color = this.normalizeCardColor(this.state.cardBackground);
      root.style.setProperty("background-color", color, "important");
      root.setAttribute("data-student-batch-background", color);
    },

    clearPhotoCache() {
      this.state.enhancedPhotoCache.clear();
      this.state.enhancedPhotoCacheBytes = 0;
      this.state.photoQualityReports = [];
      this.renderPhotoQualityReview?.();
    },

    hasManualPhotoAdjustments() {
      const manual = this.state.photoEnhancement.manual || {};
      const defaults = { cropScale: 100, opacity: 100 };
      return Object.entries(manual).some(([key, value]) =>
        Number(value) !== (Object.prototype.hasOwnProperty.call(defaults, key) ? defaults[key] : 0)
      );
    },

    photoCacheKey(dataUrl, maxSide, manualStrokes) {
      let a = 0x811c9dc5;
      let b = 0x9e3779b9;
      for (let i = 0; i < dataUrl.length; i++) {
        const code = dataUrl.charCodeAt(i);
        a = Math.imul(a ^ code, 0x01000193);
        b = Math.imul(b ^ (code + i), 0x85ebca6b);
      }
      return dataUrl.length + ":" + (a >>> 0).toString(36) + ":" +
        (b >>> 0).toString(36) + "|" + maxSide + "|" +
        JSON.stringify(this.state.photoEnhancement) + "|" + JSON.stringify(manualStrokes || []);
    },

    async enhanceStudentPhoto(dataUrl, options = {}) {
      if (!dataUrl) return dataUrl;
      const settings = this.state.photoEnhancement;
      const isPreview = options.quality === "preview";
      const lowMemoryDevice = Number(navigator.deviceMemory || 0) > 0 && Number(navigator.deviceMemory) <= 4;
      const maxSide = isPreview ? 900 : (lowMemoryDevice ? 1800 : 2400);
      if (!(settings.enabled || settings.whiteBackground || this.hasManualPhotoAdjustments())) return dataUrl;

      // URL-based photo fields were previously passed straight through because
      // the pixel processor only accepts data/blob URLs. Resolve remote images
      // to local data first (via the same CORS-friendly proxy used for export).
      if (/^https?:\/\//i.test(String(dataUrl))) {
        try {
          const remote = this.normalizeExternalImageUrl(dataUrl);
          const proxy = /^https?:\/\/images\.weserv\.nl\//i.test(remote)
            ? remote
            : "https://images.weserv.nl/?url=" + encodeURIComponent(remote);
          const response = await fetch(proxy, { mode: "cors", credentials: "omit", cache: "force-cache" });
          if (!response.ok) throw new Error("Photo proxy HTTP " + response.status);
          const blob = await response.blob();
          dataUrl = await this.fileToDataUrl(blob);
        } catch (error) {
          console.warn("Remote photo could not be prepared for enhancement; preserving source.", error);
          return dataUrl;
        }
      }
      if (!/^(?:data:image\/|blob:)/i.test(dataUrl)) return dataUrl;

      const key = this.photoCacheKey(dataUrl, maxSide, options.manualStrokes);
      const cache = this.state.enhancedPhotoCache;
      const cached = cache.get(key);
      if (cached) {
        cache.delete(key);
        cache.set(key, cached);
        if (cached.report && options.row) await this.recordPhotoQualityReport(options.row, options.field || "photo", cached.report, cached.sourcePreview, cached.outputPreview);
        return cached.value;
      }
      try {
        if (window.JoesStudentPhotoEnhancer?.process) {
          const processImage = () => window.JoesStudentPhotoEnhancer.process(dataUrl, {
            auto: settings.enabled,
            strength: settings.strength,
            whiteBackground: settings.whiteBackground,
            backgroundMode: settings.backgroundMode || "soft",
            edgeSoftness: settings.edgeSoftness || 1,
            manual: settings.manual,
            maxSide,
            jpegQuality: isPreview ? 0.76 : 0.9,
            aiUpscale: !isPreview && settings.aiUpscale === true,
            manualStrokes: options.manualStrokes || []
          });
          // Previews and cache hits are free; count each completed full-resolution image once.
          const out = !isPreview && window.JoesStudioImageQuota?.run
            ? await window.JoesStudioImageQuota.run(processImage)
            : await processImage();
          const report = window.JoesStudentPhotoEnhancer?.lastReport || null;
          const sourcePreview = report && options.row ? await this.makePhotoReviewThumbnail(dataUrl) : "";
          const outputPreview = report && options.row ? await this.makePhotoReviewThumbnail(out) : "";
          if (report && options.row) await this.recordPhotoQualityReport(options.row, options.field || "photo", report, sourcePreview, outputPreview);
          const bytes = out.length * 2;
          const budget = this.state.enhancedPhotoCacheBudget;
          if (bytes <= budget) {
            cache.set(key, { value: out, bytes, report, sourcePreview, outputPreview });
            this.state.enhancedPhotoCacheBytes += bytes;
            while (cache.size > 24 || this.state.enhancedPhotoCacheBytes > budget) {
              const oldestKey = cache.keys().next().value;
              const oldest = cache.get(oldestKey);
              cache.delete(oldestKey);
              this.state.enhancedPhotoCacheBytes = Math.max(0, this.state.enhancedPhotoCacheBytes - (oldest?.bytes || 0));
            }
          }
          const reportNode=document.getElementById("studentBatchPhotoQualityReport");
          if(reportNode&&report){reportNode.textContent="Latest portrait: "+(report.sourceWidth||report.width)+" × "+(report.sourceHeight||report.height)+" px · "+(report.warnings.length?report.warnings.length+" quality flag(s)":"no automatic flags")+". See batch review below.";}
          return out;
        }
      } catch (e) {
        console.warn("Photo enhancement failed; using original.", e);
      }
      return dataUrl;
    },

    async makePhotoReviewThumbnail(source) {
      if (!source) return "";
      try {
        const image = new Image();
        image.src = source;
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = reject;
        });
        const scale = Math.min(1, 180 / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
        canvas.height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", 0.72);
      } catch (_) {
        return "";
      }
    },

    async recordPhotoQualityReport(row, field, report, sourcePreview = "", outputPreview = "") {
      if (!row || !report) return;
      const index = this.state.rows.indexOf(row);
      const label = String(row["student name"] || row.student_name || row.full_name || row.name || row["full name"] || ("Record " + (index >= 0 ? index + 1 : "?"))).trim();
      const key = String(index) + "|" + String(field || "photo").toLowerCase();
      const entry = {
        key, index, label: label.slice(0, 90), field: String(field || "photo"),
        width: Number(report.sourceWidth || report.width || 0),
        height: Number(report.sourceHeight || report.height || 0),
        warnings: Array.isArray(report.warnings) ? report.warnings.slice(0, 8) : [],
        sourcePreview, outputPreview,
        faceDetected: !!report.faceDetected,
        edgeWhiteRatio: Number(report.edgeWhiteRatio || 0),
        updatedAt: Date.now()
      };
      const list = this.state.photoQualityReports || (this.state.photoQualityReports = []);
      const at = list.findIndex(item => item.key === key);
      if (at >= 0) list[at] = entry; else list.push(entry);
      this.renderPhotoQualityReview();
    },

    renderPhotoQualityReview() {
      const host = document.getElementById("studentBatchPhotoQualityReview");
      if (!host) return;
      const reports = this.state.photoQualityReports || [];
      const flagged = reports.filter(item => item.warnings.length);
      const clean = reports.length - flagged.length;
      host.replaceChildren();
      const heading = document.createElement("div");
      heading.className = "font-semibold text-slate-800";
      heading.textContent = "Batch photo review · " + reports.length + " portrait(s) checked";
      host.appendChild(heading);
      const summary = document.createElement("p");
      summary.className = "mt-1 text-slate-600";
      summary.textContent = clean + " without automatic flags · " + flagged.length + " need visual review. This check is advisory; inspect the actual card preview before export.";
      host.appendChild(summary);
      if (!reports.length) {
        const empty = document.createElement("p");
        empty.className = "mt-1 text-slate-500";
        empty.textContent = "Quality checks are added as student photos are processed.";
        host.appendChild(empty);
        return;
      }
      const list = document.createElement("ul");
      list.className = "mt-2 space-y-3";
      reports.slice(0, 30).forEach(item => {
        const li = document.createElement("li");
        li.className = item.warnings.length
          ? "rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900"
          : "rounded-md border border-slate-200 bg-white p-3 text-slate-700";
        const title = document.createElement("div");
        title.className = "font-semibold";
        title.textContent = item.label + " · " + item.width + " × " + item.height + " px";
        li.appendChild(title);
        if (item.sourcePreview || item.outputPreview) {
          const previews = document.createElement("div");
          previews.className = "mt-2 grid grid-cols-2 gap-3";
          [["Original", item.sourcePreview], ["Enhanced", item.outputPreview]].forEach(([label, src]) => {
            const figure = document.createElement("figure");
            figure.className = "min-w-0";
            const caption = document.createElement("figcaption");
            caption.className = "mb-1 text-[10px] font-semibold";
            caption.textContent = label;
            figure.appendChild(caption);
            if (src) {
              const image = document.createElement("img");
              image.src = src;
              image.alt = label + " portrait for " + item.label;
              image.loading = "lazy";
              image.className = "h-28 w-full rounded-md border border-slate-200 bg-white object-contain";
              figure.appendChild(image);
            } else {
              const missing = document.createElement("div");
              missing.className = "flex h-28 items-center justify-center rounded-md border border-dashed border-slate-200 text-[10px] text-slate-400";
              missing.textContent = "Preview unavailable";
              figure.appendChild(missing);
            }
            previews.appendChild(figure);
          });
          li.appendChild(previews);
        }
        const detail = document.createElement("div");
        detail.className = "mt-2 text-xs";
        detail.textContent = item.warnings.length ? item.warnings.join(" ") : "No automatic quality flags. Visually confirm the portrait on the card.";
        li.appendChild(detail);
        const replace = document.createElement("button");
        replace.type = "button";
        replace.className = "mt-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700";
        replace.textContent = "Replace photo";
        replace.addEventListener("click", () => this.choosePhotoReplacement(item));
        li.appendChild(replace);
        list.appendChild(li);
      });
      host.appendChild(list);
      if (reports.length > 30) {
        const more = document.createElement("p");
        more.className = "mt-1 text-slate-500";
        more.textContent = "Showing 30 of " + reports.length + " reviewed portraits.";
        host.appendChild(more);
      }
    },

    choosePhotoReplacement(item) {
      const row = this.state.rows[item.index];
      if (!row) {
        this.notify("This student record is no longer available. Reload the spreadsheet and try again.", "error");
        return;
      }
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,.heic,.heif";
      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await this.fileToDataUrl(file);
          if (!/^data:image\\//i.test(String(dataUrl || ""))) throw new Error("The selected file is not a supported image.");
          row.__photoOverrides = row.__photoOverrides || {};
          row.__photoOverrides[item.field] = dataUrl;
          this.state.photoQualityReports = this.state.photoQualityReports.filter(report => report.key !== item.key);
          this.state.enhancedPhotoCache.clear();
          this.state.enhancedPhotoCacheBytes = 0;
          let message = "Portrait replaced for " + item.label + ".";
          try {
            const enhanced = await this.enhanceStudentPhoto(dataUrl, { row, field: item.field, quality: "export" });
            if (enhanced) row.__photoOverrides[item.field] = enhanced;
          } catch (processingError) {
            message += " Automatic enhancement was skipped: " + (processingError.message || "processing unavailable");
          }
          this.renderPhotoQualityReview();
          this.refresh();
          this.notify(message + " Inspect the card preview before export.", "success");
        } catch (error) {
          this.notify("Could not replace portrait: " + (error.message || "Invalid image."), "error");
        }
      }, { once: true });
      input.click();
    },

    setPhotoEnhancement(options={}) {
      if("enabled" in options)this.state.photoEnhancement.enabled=!!options.enabled;
      if("whiteBackground" in options)this.state.photoEnhancement.whiteBackground=!!options.whiteBackground;
      if("aiUpscale" in options)this.state.photoEnhancement.aiUpscale=!!options.aiUpscale;
      if("backgroundMode" in options && ["pure","soft","warm"].includes(options.backgroundMode))this.state.photoEnhancement.backgroundMode=options.backgroundMode;
      if("edgeSoftness" in options)this.state.photoEnhancement.edgeSoftness=Math.max(.35,Math.min(1.6,Number(options.edgeSoftness)||1));
      if(options.strength)this.state.photoEnhancement.strength=String(options.strength);
      this.clearPhotoCache(); this.syncPhotoEnhancementControls(); this.syncPhotoManualControls(); this.refresh();
    },
    syncPhotoEnhancementControls() {
      const a=document.getElementById("studentBatchAutoEnhance"),w=document.getElementById("studentBatchWhiteBackground"),s=document.getElementById("studentBatchEnhancementStrength"),mode=document.getElementById("studentBatchBackgroundMode"),edge=document.getElementById("studentBatchEdgeSoftness"),up=document.getElementById("studentBatchAIUpscale");
      if(a)a.checked=this.state.photoEnhancement.enabled;if(w)w.checked=this.state.photoEnhancement.whiteBackground;if(s)s.value=this.state.photoEnhancement.strength;if(mode)mode.value=this.state.photoEnhancement.backgroundMode||"soft";if(edge)edge.value=String(this.state.photoEnhancement.edgeSoftness||1);if(up)up.checked=this.state.photoEnhancement.aiUpscale===true;
    },
    ensurePhotoEnhancementControls() {
      const modal=document.getElementById("studentBatchModal"); if(!modal||modal.querySelector("#studentBatchPhotoEnhancementPanel"))return;
      const p=document.createElement("section");p.id="studentBatchPhotoEnhancementPanel";p.className="mx-4 mb-4 rounded-xl border border-slate-200 bg-white p-4";
      p.innerHTML='<div class="mb-3"><div class="text-sm font-semibold text-slate-800">Photo Studio · Automatic Enhancement</div><div class="text-[10px] text-slate-500">Portrait segmentation, background replacement and natural subject correction run in your browser.</div></div><div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3"><label class="flex items-center gap-2 text-xs font-medium text-slate-700"><input id="studentBatchAutoEnhance" type="checkbox" class="h-4 w-4">Auto enhance subject</label><label class="flex items-center gap-2 text-xs font-medium text-slate-700"><input id="studentBatchWhiteBackground" type="checkbox" class="h-4 w-4">Replace background</label><label class="text-[10px] font-medium text-slate-600">Enhancement strength<select id="studentBatchEnhancementStrength" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"><option value="natural">Natural</option><option value="strong">Strong</option></select></label><label class="text-[10px] font-medium text-slate-600">Background finish<select id="studentBatchBackgroundMode" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"><option value="pure">Pure white (#FFFFFF)</option><option value="soft">Soft white</option><option value="warm">Warm white</option></select></label><label class="text-[10px] font-medium text-slate-600">Hair / edge refinement <span id="studentBatchEdgeValue" class="float-right">1.0</span><input id="studentBatchEdgeSoftness" type="range" min="0.5" max="1.5" step="0.1" value="1" class="mt-2 w-full"></label><label class="flex items-center gap-2 text-xs font-medium text-slate-700"><input id="studentBatchAIUpscale" type="checkbox" class="h-4 w-4">Optional AI detail recovery (4×)</label></div><div id="studentBatchPhotoQualityReport" class="mt-3 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600" aria-live="polite">Quality inspection appears after processing. Check hair, ears, glasses and clothing edges before export.</div><p class="mt-2 text-[10px] text-slate-500">Lighting, face-aware exposure and portrait segmentation are automatic. AI detail recovery is optional and downloads its model only when enabled. Original photos are never overwritten.</p>';
      const review=document.createElement("div");review.id="studentBatchPhotoQualityReview";review.className="mx-4 mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px]";
      const a=modal.querySelector("#studentBatchWatermarkPanel")||modal.querySelector("#studentBatchFields"); if(a&&a.parentElement)a.parentElement.insertAdjacentElement("beforebegin",p);else modal.appendChild(p);
      p.insertAdjacentElement("afterend",review);
      this.renderPhotoQualityReview();
      document.getElementById("studentBatchAutoEnhance")?.addEventListener("change",e=>this.setPhotoEnhancement({enabled:e.target.checked}));
      document.getElementById("studentBatchWhiteBackground")?.addEventListener("change",e=>this.setPhotoEnhancement({whiteBackground:e.target.checked}));
      document.getElementById("studentBatchEnhancementStrength")?.addEventListener("change",e=>this.setPhotoEnhancement({strength:e.target.value}));
      document.getElementById("studentBatchBackgroundMode")?.addEventListener("change",e=>this.setPhotoEnhancement({backgroundMode:e.target.value}));
      document.getElementById("studentBatchEdgeSoftness")?.addEventListener("input",e=>{const v=Number(e.target.value);const l=document.getElementById("studentBatchEdgeValue");if(l)l.textContent=v.toFixed(1);this.setPhotoEnhancement({edgeSoftness:v});});
      document.getElementById("studentBatchAIUpscale")?.addEventListener("change",e=>{this.state.photoEnhancement.aiUpscale=e.target.checked;this.clearPhotoCache();this.refresh();});
      this.syncPhotoEnhancementControls();
    },

    setPhotoManual(key, value) {
      if (!(key in this.state.photoEnhancement.manual)) return;
      const numeric = Number(value);
      if (!Number.isFinite(numeric)) return;
      const ranges = {
        brightness: [-100, 100],
        exposure: [-100, 100],
        shadows: [-100, 100],
        highlights: [-100, 100],
        contrast: [-100, 100],
        saturation: [-100, 100],
        temperature: [-100, 100],
        sharpness: [0, 100],
        faceLighting: [0, 100],
        cropScale: [100, 180],
        positionX: [-35, 35],
        positionY: [-35, 35],
        opacity: [20, 100],
      };
      const range = ranges[key] || [-100, 100];
      this.state.photoEnhancement.manual[key] = Math.min(range[1], Math.max(range[0], numeric));
      this.clearPhotoCache();
      this.syncPhotoManualControls();
      this.schedulePhotoPreview();
    },
    resetPhotoManual() {
      this.state.photoEnhancement.manual = {
        brightness: 0, exposure: 0, shadows: 0, highlights: 0,
        contrast: 0, saturation: 0, temperature: 0, sharpness: 0,
        faceLighting: 0, cropScale: 100, positionX: 0, positionY: 0, opacity: 100
      };
      this.clearPhotoCache();
      this.syncPhotoManualControls();
      this.schedulePhotoPreview();
    },
    schedulePhotoPreview() {
      if (this._photoPreviewTimer) clearTimeout(this._photoPreviewTimer);
      // Invalidate any preview already rendering while the user drags a slider.
      this._previewGeneration = (this._previewGeneration || 0) + 1;
      this._photoPreviewTimer = setTimeout(() => {
        this._photoPreviewTimer = null;
        this.previewBatch();
      }, 180);
    },
    syncPhotoManualControls() {
      const m = this.state.photoEnhancement.manual;
      const labels = {
        brightness: "Brightness", exposure: "Exposure", shadows: "Shadows",
        highlights: "Highlights", contrast: "Contrast", saturation: "Saturation",
        temperature: "Temperature", sharpness: "Sharpness", faceLighting: "Face lighting",
        cropScale: "Crop / zoom", positionX: "Horizontal position",
        positionY: "Vertical position", opacity: "Photo opacity"
      };
      Object.keys(m).forEach(key => {
        const input = document.getElementById("studentBatchPhotoManual_" + key);
        const value = document.getElementById("studentBatchPhotoManualValue_" + key);
        if (input) input.value = String(m[key]);
        if (value) value.textContent = key === "cropScale" ? m[key] + "%" : key === "opacity" ? m[key] + "%" : m[key];
      });
    },
    ensurePhotoManualControls() {
      const modal = document.getElementById("studentBatchModal");
      if (!modal || modal.querySelector("#studentBatchManualEnhancementPanel")) return;
      const panel = document.createElement("section");
      panel.id = "studentBatchManualEnhancementPanel";
      panel.className = "mx-4 mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4";
      const defs = [
        ["brightness",-100,100,0,"Brightness"],["exposure",-100,100,0,"Exposure"],
        ["shadows",-100,100,0,"Shadows"],["highlights",-100,100,0,"Highlights"],
        ["contrast",-100,100,0,"Contrast"],["saturation",-100,100,0,"Saturation"],
        ["temperature",-100,100,0,"Temperature"],["sharpness",0,100,0,"Sharpness"],
        ["faceLighting",0,100,0,"Face lighting"],["cropScale",100,180,100,"Crop / zoom"],
        ["positionX",-35,35,0,"Horizontal position"],["positionY",-35,35,0,"Vertical position"],
        ["opacity",20,100,100,"Photo opacity"]
      ];
      const grid = defs.map(([key,min,max,val,label]) =>
        '<label class="text-[10px] font-medium text-slate-600">' + label +
        ' <span id="studentBatchPhotoManualValue_' + key + '" class="float-right text-slate-400">' + (key==="cropScale"||key==="opacity"?val+"%":val) + '</span>' +
        '<input id="studentBatchPhotoManual_' + key + '" type="range" min="' + min + '" max="' + max + '" value="' + val + '" step="1" class="mt-2 w-full"></label>'
      ).join("");
      panel.innerHTML =
        '<div class="flex items-center justify-between gap-3 mb-3"><div><div class="text-sm font-semibold text-slate-800">Manual Photo Enhancement</div><div class="text-[10px] text-slate-500">Fine-tune the selected student photo. Changes update the card preview.</div></div>' +
        '<button id="studentBatchPhotoManualReset" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] font-semibold text-slate-700">Reset</button></div>' +
        '<div class="grid grid-cols-1 md:grid-cols-2 gap-x-5 gap-y-3">' + grid + '</div>';
      const autoPanel = modal.querySelector("#studentBatchPhotoEnhancementPanel");
      if (autoPanel) autoPanel.insertAdjacentElement("afterend", panel);
      else modal.appendChild(panel);
      defs.forEach(([key]) => {
        document.getElementById("studentBatchPhotoManual_" + key)?.addEventListener("input", e => this.setPhotoManual(key, e.target.value));
      });
      document.getElementById("studentBatchPhotoManualReset")?.addEventListener("click", () => this.resetPhotoManual());
      this.syncPhotoManualControls();
    },

    setWatermark(options = {}) {
      if (Object.prototype.hasOwnProperty.call(options, "enabled")) {
        this.state.watermarkEnabled = !!options.enabled;
      }
      if (Object.prototype.hasOwnProperty.call(options, "text")) {
        this.state.watermarkText = String(options.text ?? "").trim().slice(0, 80);
      }
      if (Object.prototype.hasOwnProperty.call(options, "color")) {
        const color = String(options.color || "").trim();
        if (/^#[0-9a-f]{6}$/i.test(color)) this.state.watermarkColor = color.toLowerCase();
      }
      if (Object.prototype.hasOwnProperty.call(options, "opacity")) {
        const value = Number(options.opacity);
        if (Number.isFinite(value)) this.state.watermarkOpacity = Math.min(0.5, Math.max(0.02, value));
      }
      if (Object.prototype.hasOwnProperty.call(options, "size")) {
        const value = Number(options.size);
        if (Number.isFinite(value)) this.state.watermarkSize = Math.min(72, Math.max(8, Math.round(value)));
      }
      if (Object.prototype.hasOwnProperty.call(options, "rotation")) {
        const value = Number(options.rotation);
        if (Number.isFinite(value)) this.state.watermarkRotation = Math.min(180, Math.max(-180, Math.round(value)));
      }
      if (Object.prototype.hasOwnProperty.call(options, "fontFamily")) {
        const allowedFonts = ["Arial","Helvetica","Georgia","Times New Roman","Garamond","Palatino Linotype","Cambria","Verdana","Tahoma","Trebuchet MS","Courier New","Impact","Brush Script MT"];
        const family = String(options.fontFamily || "Arial");
        if (allowedFonts.includes(family)) this.state.watermarkFontFamily = family;
      }
      this.syncWatermarkControls();
      this.refresh();
    },

    applyWatermarkToCanvas(canvas) {
      if (!canvas || !this.state.watermarkEnabled || !this.state.watermarkText) return canvas;
      const ctx = canvas.getContext("2d");
      if (!ctx) return canvas;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((Number(this.state.watermarkRotation) || 0) * Math.PI / 180);
      ctx.globalAlpha = Math.min(0.5, Math.max(0.02, Number(this.state.watermarkOpacity) || 0.12));
      ctx.fillStyle = this.state.watermarkColor || "#334155";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "800 " + Math.max(16, Math.round((Number(this.state.watermarkSize) || 24) * 2)) + "px \"" + String(this.state.watermarkFontFamily || "Arial").replace(/[\"\\]/g, "") + "\"";
      ctx.fillText(String(this.state.watermarkText).slice(0, 80), 0, 0, canvas.width * 0.9);
      ctx.restore();
      return canvas;
    },

    applyWatermark(root) {
      if (!root || !this.state.watermarkEnabled || !this.state.watermarkText) return;
      root.querySelectorAll(".joes-custom-watermark").forEach(el => el.remove());

      // Absolutely-positioned watermark must be anchored to the card itself,
      // not the page or the hidden export wrapper.
      const view = root.ownerDocument.defaultView;
      if (!view || view.getComputedStyle(root).position === "static") {
        root.style.setProperty("position", "relative", "important");
      }
      root.style.setProperty("isolation", "isolate");
      root.style.setProperty("overflow", "hidden");

      const watermark = root.ownerDocument.createElement("div");
      watermark.className = "joes-custom-watermark";
      watermark.textContent = this.state.watermarkText;
      watermark.style.cssText = [
        "position:absolute",
        "left:50%",
        "top:50%",
        "transform:translate(-50%,-50%) rotate(" + this.state.watermarkRotation + "deg)",
        "z-index:9999",
        "pointer-events:none",
        "user-select:none",
        "white-space:nowrap",
        "font-family:\"" + String(this.state.watermarkFontFamily || "Arial").replace(/[\"\\]/g, "") + "\" ",
        "font-size:" + this.state.watermarkSize + "px",
        "font-weight:800",
        "letter-spacing:2px",
        "line-height:1",
        "color:" + this.state.watermarkColor,
        "opacity:" + this.state.watermarkOpacity,
        "mix-blend-mode:multiply"
      ].join(";");
      root.appendChild(watermark);
    },

    syncWatermarkControls() {
      const enabled = document.getElementById("studentBatchWatermarkEnabled");
      const text = document.getElementById("studentBatchWatermarkText");
      const color = document.getElementById("studentBatchWatermarkColor");
      const font = document.getElementById("studentBatchWatermarkFont");
      const opacity = document.getElementById("studentBatchWatermarkOpacity");
      const size = document.getElementById("studentBatchWatermarkSize");
      const rotation = document.getElementById("studentBatchWatermarkRotation");
      const opacityValue = document.getElementById("studentBatchWatermarkOpacityValue");
      const sizeValue = document.getElementById("studentBatchWatermarkSizeValue");
      const rotationValue = document.getElementById("studentBatchWatermarkRotationValue");
      if (enabled) enabled.checked = this.state.watermarkEnabled;
      if (text && text.value !== this.state.watermarkText) text.value = this.state.watermarkText;
      if (color && color.value !== this.state.watermarkColor) color.value = this.state.watermarkColor;
      if (font && font.value !== this.state.watermarkFontFamily) font.value = this.state.watermarkFontFamily || "Arial";
      if (font) { const premium = !!window.JoesStudioMonetization?.canUsePremiumWatermarkFonts?.(); font.disabled = !premium; font.title = premium ? "Choose a watermark font" : "Premium watermark fonts require an active paid plan"; }
      if (opacity) opacity.value = String(Math.round(this.state.watermarkOpacity * 100));
      if (size) size.value = String(this.state.watermarkSize);
      if (rotation) rotation.value = String(this.state.watermarkRotation);
      if (opacityValue) opacityValue.textContent = Math.round(this.state.watermarkOpacity * 100) + "%";
      if (sizeValue) sizeValue.textContent = this.state.watermarkSize + "px";
      if (rotationValue) rotationValue.textContent = this.state.watermarkRotation + "°";
    },

    ensurePhotoZipControls() {
      const modal = document.getElementById("studentBatchModal");
      if (!modal || modal.querySelector("#studentBatchPhotoZipPanel")) return;
      const panel = document.createElement("section");
      panel.id = "studentBatchPhotoZipPanel";
      panel.className = "mx-4 mb-4 rounded-xl border border-slate-200 bg-white p-4";
      panel.innerHTML =
        '<div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">' +
          '<div><div class="text-sm font-semibold text-slate-800">Import Photos from ZIP</div>' +
          '<div class="text-[10px] text-slate-500">Select one ZIP containing student photos. Images stay in your browser and are matched by filename.</div></div>' +
          '<div class="flex items-center gap-2"><input id="studentBatchPhotoZipInput" type="file" accept=".zip,application/zip,application/x-zip-compressed" class="hidden">' +
          '<button id="studentBatchPhotoZipButton" type="button" class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100">Choose photo ZIP</button></div>' +
        '</div><p id="studentBatchPhotoZipStatus" class="mt-2 text-[10px] text-slate-500" role="status" aria-live="polite">ZIP import supports JPEG, PNG, WebP, GIF, and BMP photos.</p>';
      const anchor = modal.querySelector("#studentBatchFields") || modal.querySelector("#studentBatchPhotoInput");
      if (anchor && anchor.parentElement) anchor.parentElement.insertAdjacentElement("beforebegin", panel);
      else modal.appendChild(panel);
      const input = panel.querySelector("#studentBatchPhotoZipInput");
      panel.querySelector("#studentBatchPhotoZipButton")?.addEventListener("click", () => input?.click());
      input?.addEventListener("change", async event => {
        const file = event.target.files?.[0];
        if (file) await this.loadPhotoZip(file);
        event.target.value = "";
      });
    },

    async loadPhotoZip(zipFile) {
      const status = document.getElementById("studentBatchPhotoZipStatus");
      const maxArchiveBytes = 100 * 1024 * 1024;
      const maxTotalBytes = 200 * 1024 * 1024;
      const maxFileBytes = 20 * 1024 * 1024;
      const maxImages = 1500;
      if (!window.JSZip?.loadAsync) {
        this.notify("ZIP support is unavailable. Refresh the app and try again.", "error");
        return;
      }
      if (zipFile.size > maxArchiveBytes) {
        this.notify("Photo ZIP is too large. Choose an archive smaller than 100 MB.", "error");
        return;
      }
      try {
        this.showLoading("Reading photo ZIP…");
        if (status) status.textContent = "Reading ZIP and checking image files…";
        const archive = await window.JSZip.loadAsync(zipFile);
        const entries = Object.values(archive.files).filter(entry =>
          !entry.dir && !/(^|\/)__MACOSX\//i.test(entry.name) &&
          !/(^|\/)\./.test(entry.name) &&
          /\.(?:jpe?g|png|webp|gif|bmp)$/i.test(entry.name)
        );
        if (!entries.length) throw new Error("No supported images were found in this ZIP.");
        if (entries.length > maxImages) throw new Error("This ZIP contains more than 1,500 images. Split it into smaller archives.");
        // JSZip exposes the uncompressed size from the archive directory. Use
        // it for a preflight check so ZIP bombs are rejected before extraction.
        const declaredBytes = entries.reduce((sum, entry) => sum + Math.max(0, Number(entry._data?.uncompressedSize) || 0), 0);
        if (declaredBytes > maxTotalBytes) throw new Error("Extracted images exceed 200 MB. Split the ZIP into smaller archives.");
        const safeEntries = entries.filter(entry => {
          const declaredSize = Number(entry._data?.uncompressedSize);
          return !Number.isFinite(declaredSize) || declaredSize <= 0 || declaredSize <= maxFileBytes;
        });
        let totalBytes = 0;
        let loaded = 0;
        const files = [];
        for (const entry of safeEntries) {
          const blob = await entry.async("blob");
          if (blob.size > maxFileBytes) continue;
          totalBytes += blob.size;
          if (totalBytes > maxTotalBytes) throw new Error("Extracted images exceed 200 MB. Split the ZIP into smaller archives.");
          const name = entry.name.split("/").pop();
          if (!name) continue;
          const mime = blob.type || (/\.png$/i.test(name) ? "image/png" : /\.webp$/i.test(name) ? "image/webp" : /\.gif$/i.test(name) ? "image/gif" : /\.bmp$/i.test(name) ? "image/bmp" : "image/jpeg");
          let file;
          try { file = new File([blob], name, { type: mime, lastModified: Date.now() }); }
          catch (_) { file = blob; file.name = name; file.type = mime; }
          files.push(file);
          loaded++;
          if (status && (loaded % 25 === 0 || loaded === entries.length)) status.textContent = "Extracted " + loaded + " of " + entries.length + " images…";
        }
        if (!files.length) throw new Error("No usable images remained after checking file sizes.");
        await this.loadPhotos(files);
        if (status) status.textContent = "Imported " + files.length + " photos from " + zipFile.name + ". Matching uses each image filename.";
        this.notify("Imported " + files.length + " photos from ZIP.", "success");
      } catch (error) {
        console.error("Photo ZIP import failed", error);
        if (status) status.textContent = "ZIP import failed: " + error.message;
        this.notify("Photo ZIP import failed: " + error.message, "error");
      } finally {
        this.hideLoading();
      }
    },

    ensureWatermarkControls() {
      const modal = document.getElementById("studentBatchModal");
      if (!modal || modal.querySelector("#studentBatchWatermarkPanel")) return;

      const panel = document.createElement("section");
      panel.id = "studentBatchWatermarkPanel";
      panel.className = "mx-4 mb-4 rounded-xl border border-slate-200 bg-slate-50 p-4";
      panel.innerHTML =
        '<div class="flex items-center justify-between gap-3 mb-3">' +
          '<div><div class="text-sm font-semibold text-slate-800">Custom Watermark</div>' +
          '<div class="text-[10px] text-slate-500">Optional watermark applied to every generated and printed card.</div></div>' +
          '<label class="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">' +
            '<input id="studentBatchWatermarkEnabled" type="checkbox" class="h-4 w-4">' +
            '<span>Enable</span>' +
          '</label>' +
        '</div>' +
        '<div class="grid grid-cols-1 md:grid-cols-2 gap-3">' +
          '<label class="text-[10px] font-medium text-slate-600">Watermark text' +
            '<input id="studentBatchWatermarkText" type="text" maxlength="80" placeholder="JOES STUDIO" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white">' +
          '</label>' +
          '<label class="text-[10px] font-medium text-slate-600">Watermark colour' +
            '<input id="studentBatchWatermarkColor" type="color" value="#334155" class="mt-1 w-full h-9 border border-slate-200 rounded-lg bg-white">' +
          '</label>' +
          '<label class="text-[10px] font-medium text-slate-600">Watermark font' +
            '<select id="studentBatchWatermarkFont" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white">' +
              '<option>Arial</option><option>Helvetica</option><option>Georgia</option><option>Times New Roman</option><option>Garamond</option><option>Palatino Linotype</option><option>Cambria</option><option>Verdana</option><option>Tahoma</option><option>Trebuchet MS</option><option>Courier New</option><option>Impact</option><option>Brush Script MT</option>' +
            '</select>' +
          '</label>' +
          '<label class="text-[10px] font-medium text-slate-600">Opacity <span id="studentBatchWatermarkOpacityValue" class="float-right text-slate-400">12%</span>' +
            '<input id="studentBatchWatermarkOpacity" type="range" min="2" max="50" value="12" class="mt-2 w-full">' +
          '</label>' +
          '<label class="text-[10px] font-medium text-slate-600">Size <span id="studentBatchWatermarkSizeValue" class="float-right text-slate-400">24px</span>' +
            '<input id="studentBatchWatermarkSize" type="range" min="8" max="72" value="24" class="mt-2 w-full">' +
          '</label>' +
          '<label class="text-[10px] font-medium text-slate-600">Rotation <span id="studentBatchWatermarkRotationValue" class="float-right text-slate-400">-25°</span>' +
            '<input id="studentBatchWatermarkRotation" type="range" min="-180" max="180" value="-25" class="mt-2 w-full">' +
          '</label>' +
        '</div>';

      const anchor = modal.querySelector("#studentBatchPrintPreview") || modal.querySelector("#studentBatchFields");
      if (anchor && anchor.parentElement) anchor.parentElement.insertAdjacentElement("beforebegin", panel);
      else modal.appendChild(panel);

      const bind = (id, handler) => document.getElementById(id)?.addEventListener("input", handler);
      document.getElementById("studentBatchWatermarkEnabled")?.addEventListener("change", e => {
        this.setWatermark({ enabled: e.target.checked });
      });
      bind("studentBatchWatermarkText", e => this.setWatermark({ text: e.target.value }));
      bind("studentBatchWatermarkColor", e => this.setWatermark({ color: e.target.value }));
      bind("studentBatchWatermarkFont", e => this.setWatermark({ fontFamily: e.target.value }));
      bind("studentBatchWatermarkOpacity", e => this.setWatermark({ opacity: Number(e.target.value) / 100 }));
      bind("studentBatchWatermarkSize", e => this.setWatermark({ size: Number(e.target.value) }));
      bind("studentBatchWatermarkRotation", e => this.setWatermark({ rotation: Number(e.target.value) }));
      this.syncWatermarkControls();
    },

    normalize(value) {
      return String(value ?? "")
        .toLowerCase()
        .replace(/&amp;/g, "and")
        .replace(/[\s_\-.()/\\]+/g, "")
        .replace(/[^a-z0-9]/g, "");
    },

    // Always render the exact card element from the selected HTML file.
    // KSHS templates use #exam-card / .card-container, while custom templates
    // may use one of the other supported card selectors.
    findHtmlCardRoot(doc) {
      // Include the registration-card selectors used by uploaded school templates.
      // In particular, KSHS uses #registrationCard.card-surface; without these
      // selectors the parser falls back to <body> and captures the toolbar too.
      return doc.querySelector(
        "#registrationCard, .card-surface, #exam-card, [data-card], .card-container, " +
        ".exam-card, .student-card, #student-card, .id-card, #id-card, .card"
      ) || doc.body;
    },

    open() {
      document.getElementById("studentBatchModal")?.classList.remove("hidden");
      this.loadExistingTemplateOptions();
      this.loadExistingLogoOptions();
      this.refresh();
    },

    close() {
      document.getElementById("studentBatchModal")?.classList.add("hidden");
      this.cleanupPreview();
    },

    async uploadSharedAsset(file, kind) {
      if (!file) return null;
      const token = window.JoesStudioMonetization?.getAccessToken?.();
      if (!token) throw new Error("Sign in before adding items to the shared library.");
      const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [,""])[1].toLowerCase();
      const isLogo = kind === "logo";
      const allowed = isLogo ? ["png","jpg","jpeg","webp","svg"] : ["html","htm","json","paper"];
      if (!allowed.includes(ext)) throw new Error("Unsupported " + kind + " file type.");
      const safeName = String(file.name).normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,140) || (isLogo ? "shared-logo" : "shared-template");
      const { upload } = await import("https://esm.sh/@vercel/blob@2.9.0/client");
      const result = await upload("assets/" + (isLogo ? "logos/" : "templates/") + safeName, file, {
        access: "public", handleUploadUrl: "/api/assets-upload",
        headers: { Authorization: "Bearer " + token },
        clientPayload: JSON.stringify({ category: isLogo ? "Logos & Branding" : "Official Documents" }),
        contentType: file.type || undefined, multipart: file.size > 4 * 1024 * 1024
      });
      window.dispatchEvent(new CustomEvent("joes-studio-shared-assets-updated"));
      return result;
    },

    async loadExistingLogoOptions() {
      const select = document.getElementById("studentBatchExistingLogo");
      const button = document.getElementById("studentBatchLoadExistingLogo");
      if (!select) return;
      if (!this.state.existingLogosLoaded) {
        select.innerHTML = '<option value="">Loading existing logos…</option>';
        try {
          const [catalogResponse, sharedResponse] = await Promise.all([
            fetch("./templates/templates.json", { cache: "no-cache" }),
            fetch("/api/assets", { cache: "no-store" }).catch(() => null)
          ]);
          if (!catalogResponse.ok) throw new Error("Logo library HTTP " + catalogResponse.status);
          const catalog = await catalogResponse.json();
          const shared = sharedResponse?.ok ? (await sharedResponse.json()).items || [] : [];
          this.state.existingLogos = [...shared, ...(Array.isArray(catalog) ? catalog : [])].filter(item =>
            item && item.type === "logo-asset" && (item.src || item.thumbnail)
          );
          this.state.existingLogosLoaded = true;
        } catch (error) {
          console.error("Could not load existing logos", error);
          select.innerHTML = '<option value="">Logo library unavailable — upload a logo instead</option>';
          if (button) button.disabled = true;
          return;
        }
      }
      select.innerHTML = '<option value="">Choose an existing logo…</option>';
      this.state.existingLogos.forEach((item, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = item.name || "Institution logo";
        select.appendChild(option);
      });
      if (!this.state.existingLogos.length) {
        select.innerHTML = '<option value="">No repository logos are listed</option>';
      }
      if (button) button.disabled = !select.value;
    },

    async loadExistingLogo() {
      const select = document.getElementById("studentBatchExistingLogo");
      const button = document.getElementById("studentBatchLoadExistingLogo");
      const item = this.state.existingLogos[Number(select?.value)];
      if (!item) return;
      if (button) { button.disabled = true; button.innerHTML = '<i class="ph ph-spinner animate-spin mr-1"></i> Loading…'; }
      try {
        const source = item.src || item.thumbnail;
        const url = new URL(source, window.location.href);
        if (!/^https?:$/.test(url.protocol)) throw new Error("Unsupported logo image URL.");
        const response = await fetch(url.href, { mode: "cors", cache: "no-cache" });
        if (!response.ok) throw new Error("Logo image HTTP " + response.status);
        const blob = await response.blob();
        if (!/^image\/(?:png|jpeg|webp|svg\+xml)$/i.test(blob.type || "") && !/\.(?:png|jpe?g|webp|svg)$/i.test(url.pathname)) {
          throw new Error("The selected asset is not a supported logo image.");
        }
        if (blob.size > 12 * 1024 * 1024) throw new Error("Logo image exceeds the 12 MB limit.");
        const ext = (url.pathname.match(/\.(png|jpe?g|webp|svg)$/i) || [,"png"])[1].replace("jpeg","jpg");
        const file = new File([blob], (item.id || "institution-logo") + "." + ext, { type: blob.type || ("image/" + ext) });
        await this.loadBadge(file);
        if (this.state.badgeDataUrl) this.notify("Selected logo: " + (item.name || file.name));
      } catch (error) {
        console.error("Existing logo load failed", error);
        this.notify("Could not load selected logo. The source may block cross-origin access; upload the logo file instead. " + error.message, "error");
      } finally {
        if (button) {
          button.innerHTML = '<i class="ph ph-image mr-1"></i> Use Selected Logo';
          button.disabled = !select?.value;
        }
      }
    },

    async loadExistingTemplateOptions() {
      const select = document.getElementById("studentBatchExistingTemplate");
      const loadButton = document.getElementById("studentBatchLoadExistingTemplate");
      if (!select) return;
      if (!this.state.existingTemplatesLoaded) {
        select.innerHTML = '<option value="">Loading existing templates…</option>';
        try {
          const [catalogResponse, sharedResponse] = await Promise.all([
            fetch("./templates/templates.json", { cache: "no-cache" }),
            fetch("/api/assets", { cache: "no-store" }).catch(() => null)
          ]);
          if (!catalogResponse.ok) throw new Error("Template library HTTP " + catalogResponse.status);
          const catalog = await catalogResponse.json();
          const shared = sharedResponse?.ok ? (await sharedResponse.json()).items || [] : [];
          this.state.existingTemplates = [...shared, ...(Array.isArray(catalog) ? catalog : [])].filter(item =>
            item && item.url && /\.(?:html?|json|paper)(?:[?#].*)?$/i.test(item.url) &&
            ["html-template", "template"].includes(item.type)
          );
          this.state.existingTemplatesLoaded = true;
        } catch (error) {
          console.error("Could not load existing HTML templates", error);
          select.innerHTML = '<option value="">Template library unavailable — use Open HTML Template File</option>';
          if (loadButton) loadButton.disabled = true;
          return;
        }
      }
      select.innerHTML = '<option value="">Choose an existing HTML template…</option>';
      this.state.existingTemplates.forEach((item, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = item.name || item.url;
        select.appendChild(option);
      });
      if (!this.state.existingTemplates.length) {
        select.innerHTML = '<option value="">No HTML templates are listed in the template library</option>';
      }
      if (loadButton) loadButton.disabled = !select.value;
    },

    async loadExistingTemplate() {
      const select = document.getElementById("studentBatchExistingTemplate");
      const button = document.getElementById("studentBatchLoadExistingTemplate");
      const item = this.state.existingTemplates[Number(select?.value)];
      if (!item) return;
      if (button) { button.disabled = true; button.innerHTML = '<i class="ph ph-spinner animate-spin mr-1"></i> Loading…'; }
      try {
        const url = new URL(item.url, window.location.href);
        const repositoryTemplate = url.origin === window.location.origin && /^\/templates\/[a-z0-9_ %.-]+\.(?:html?|json|paper)$/i.test(url.pathname);
        const sharedTemplate = /^([a-z0-9-]+\.)*blob\.vercel-storage\.com$/i.test(url.hostname) && /^\/assets\/templates\//i.test(url.pathname);
        if (!repositoryTemplate && !sharedTemplate) throw new Error("This template URL is not an allowed Joes Studio template.");
        if (!/\.(?:html?|json|paper)$/i.test(url.pathname)) throw new Error("Unsupported template file type.");
        const response = await fetch(url.href, { cache: "no-cache" });
        if (!response.ok) throw new Error("Template file HTTP " + response.status);
        const content = await response.text();
        await this.loadTemplate({
          name: (item.name || "Selected template").replace(/\.(?:html?|json|paper)$/i, "") + (url.pathname.match(/\.(?:html?|json|paper)$/i)?.[0] || ".html"),
          text: async () => content
        });
      } catch (error) {
        console.error("Existing template load failed", error);
        this.notify("Could not load selected template: " + error.message, "error");
      } finally {
        if (button) {
          button.innerHTML = '<i class="ph ph-layout mr-1"></i> Load Selected Template';
          button.disabled = !select?.value;
        }
      }
    },

    chooseTemplate() {
      const input = document.getElementById("studentBatchTemplateInput");
      if (input) {
        input.value = "";
        input.click();
      }
    },

    chooseExcel() {
      const input = document.getElementById("studentBatchExcelInput");
      if (input) {
        input.value = "";
        input.click();
      }
    },

    choosePhotos() {
      const input = document.getElementById("studentBatchPhotoInput");
      if (input) {
        input.value = "";
        input.click();
      }
    },

    chooseBadge() {
      const input = document.getElementById("studentBatchBadgeInput");
      if (input) {
        input.value = "";
        input.click();
      }
    },

    async loadTemplate(file) {
      if (!file) return;
      try {
        const text = await file.text();
        const ext = file.name.split(".").pop().toLowerCase();
        this.state.templateFile = file;
        this.state.templateName = file.name;

        if (ext === "html" || ext === "htm") {
          await this.loadHtmlTemplate(text);
        } else {
          const data = JSON.parse(text);
          if (!data || (!data.canvasData && !data.objects && !data.settings)) {
            throw new Error("This is not a valid Joes Studio .paper template.");
          }
          this.state.templateMode = "paper";
          this.state.htmlText = "";
          this.state.htmlRoot = null;
          this.state.templateFields = [];
          if (window.App?.io?.loadProjectData) await window.App.io.loadProjectData(data);
          this.state.cardWidthMm = this.getPaperWidthMm();
          this.state.cardHeightMm = this.getPaperHeightMm();
          this.state.mapping = this.autoMapPaper();
          this.refresh();
          this.notify("Paper template loaded: " + file.name);
        }
      } catch (e) {
        console.error(e);
        this.state.templateFile = null;
        this.notify("Template could not be loaded: " + e.message, "error");
      }
    },

    async loadHtmlTemplate(text) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(text, "text/html");
      doc.querySelectorAll("script, iframe, object, embed").forEach(el => el.remove());

      let styles = Array.from(doc.querySelectorAll("style"))
        .map(s => s.textContent || "")
        .join("\n");

      // Preserve the supplied template as the source of truth while removing
      // only the generic detail-value underline that was causing unwanted
      // horizontal rules in generated cards.
      styles += "\n.detail-value { border-bottom: none !important; }\n";

      const cardRoot = this.findHtmlCardRoot(doc);
      if (!cardRoot || !cardRoot.innerHTML.trim()) throw new Error("The HTML template is empty.");

      const fields = this.detectPlaceholders(text);

      this.state.templateMode = "html";
      this.state.htmlText = text;
      this.state.htmlRoot = cardRoot;
      this.state.htmlStyles = styles;
      this.state.templateFields = fields;

      const size = this.detectHtmlCardSize(doc, cardRoot);
      this.state.cardWidthMm = size.w;
      this.state.cardHeightMm = size.h;

      this.state.mapping = this.autoMapHtml();
      this.refresh();
      this.previewBatch();
      this.notify("HTML template loaded: " + fileNameSafe(this.state.templateName) + " • " + fields.length + " fields detected");
    },
    detectPlaceholders(text) {
      const found = [];
      const seen = new Set();

      const add = value => {
        const field = String(value || "").trim();
        if (!field) return;
        const key = this.normalize(field);

        // These are visual placeholder labels, not data fields.
        if (
          key === "photoplaceholder" ||
          key === "passportphotoplaceholder" ||
          key === "badgeplaceholder"
        ) return;

        if (key && !seen.has(key)) {
          seen.add(key);
          found.push(field);
        }
      };

      const mustache = /{{\s*([^{}]+?)\s*}}/g;
      let m;
      while ((m = mustache.exec(text))) add(m[1]);

      try {
        const doc = new DOMParser().parseFromString(text, "text/html");

        doc.querySelectorAll(
          "[data-bind],[data-field],[data-bind-src],[data-bind-qr],[data-bind-barcode]"
        ).forEach(el => {
          [
            "data-bind",
            "data-field",
            "data-bind-src",
            "data-bind-qr",
            "data-bind-barcode"
          ].forEach(attr => {
            const value = el.getAttribute(attr);
            if (value) add(value.replace(/^{{\s*|\s*}}$/g, ""));
          });
        });

        doc.querySelectorAll("[id]").forEach(el => {
          const id = String(el.id || "").trim();

          const outMatch = id.match(/^out[-_](.+)$/i);
          if (outMatch) {
            const name = outMatch[1].replace(/[-_]+/g, " ");
            if (!/^(photo[-_]?placeholder|badge[-_]?placeholder)$/i.test(name)) {
              add(name);
            }
            return;
          }

          const fieldMatch = id.match(/^(?:field|data)[-_](.+)$/i);
          if (fieldMatch) {
            add(fieldMatch[1].replace(/[-_]+/g, " "));
            return;
          }

          const inMatch = id.match(/^in[-_](.+)$/i);
          if (inMatch) {
            const name = inMatch[1].replace(/[-_]+/g, " ");
            const tag = el.tagName.toLowerCase();
            const type = String(el.getAttribute("type") || "").toLowerCase();
            const isDataInput = ["text","number","date","email","tel","search",""].includes(type);
            const isOutputPaired =
              !!doc.querySelector("#out-" + inMatch[1] + ", #out_" + inMatch[1]);
            const isControl =
              /^(?:badge[-_]?(?:file|url)|file|url|button|submit|reset|search)$/i.test(inMatch[1]);

            if (!isControl && (isDataInput || isOutputPaired || tag === "select" || tag === "textarea")) {
              add(name);
            }
          }
        });
      } catch (_) {}

      return found;
    },
    detectHtmlCardSize(doc, root) {
      const attrW = root.getAttribute("data-card-width-mm") || root.querySelector("[data-card-width-mm]")?.getAttribute("data-card-width-mm");
      const attrH = root.getAttribute("data-card-height-mm") || root.querySelector("[data-card-height-mm]")?.getAttribute("data-card-height-mm");
      if (Number(attrW) > 0 && Number(attrH) > 0) return { w: Number(attrW), h: Number(attrH) };

      const css = Array.from(doc.querySelectorAll("style")).map(s => s.textContent || "").join("\n");
      const classMatch = css.match(/(?:\.exam-card|\.student-card|\.card|\#student-card|\#card)[^{]*\{([^}]*)\}/i);
      const block = classMatch ? classMatch[1] : css;
      const w = this.parseCssLength((block.match(/\bwidth\s*:\s*([^;]+)/i) || [])[1]);
      const h = this.parseCssLength((block.match(/\bheight\s*:\s*([^;]+)/i) || [])[1]);
      if (w > 0 && h > 0) return { w, h };

      const page = css.match(/@page[^\{]*\{[^}]*size\s*:\s*([^;]+);?/i);
      if (page) {
        const nums = page[1].match(/([\d.]+)\s*(mm|cm|in|px|pt)?\s+([\d.]+)\s*(mm|cm|in|px|pt)?/i);
        if (nums) return { w: this.toMm(nums[1], nums[2]), h: this.toMm(nums[3], nums[4]) };
      }

      return { w: 130, h: 60 };
    },

    parseCssLength(value) {
      if (!value) return 0;
      const m = String(value).trim().match(/^([\d.]+)\s*(mm|cm|in|px|pt)?$/i);
      return m ? this.toMm(m[1], m[2]) : 0;
    },

    toMm(value, unit) {
      const n = Number(value);
      if (!Number.isFinite(n)) return 0;
      switch (String(unit || "px").toLowerCase()) {
        case "cm": return n * 10;
        case "in": return n * 25.4;
        case "pt": return n * 25.4 / 72;
        case "mm": return n;
        default: return n * 25.4 / 96;
      }
    },

    fieldAlias(value) {
      const key = this.normalize(value);
      const groups = [
        ["name", "fullname", "student", "studentfullname", "studentname", "nameofstudent", "employeefullname", "employeename"],
        ["studentid", "studentnumber", "admissionnumber", "admissionno", "registrationnumber", "registrationno", "regnumber", "regno", "indexnumber", "indexno", "matricnumber", "matricno"],
        ["course", "coursename", "studycourse", "program", "programme", "studyprogram", "studyprogramme"],
        ["logo", "badge", "schoollogo", "institutionlogo", "schoolbadge", "crest", "emblem", "seal"],
        ["dateofbirth", "birthdate", "dob"],
        ["class", "classname", "grade", "yeargroup", "formclass"],
        ["school", "schoolname", "institution", "institutionname"],
        ["photo", "studentphoto", "studentimage", "picture", "passportphoto", "passportpicture", "avatar", "photofilename", "imagefilename"],
        ["email", "emailaddress", "mail"],
        ["phone", "phonenumber", "mobile", "mobilenumber", "telephone"],
        ["gender", "sex"],
        ["address", "homeaddress", "residentialaddress"]
      ];
      for (const group of groups) if (group.includes(key)) return group[0];
      return key;
    },

    findHeader(field) {
      const headers = this.state.headers || [];
      const key = this.normalize(field);
      if (!key) return null;

      // Prefer exact matches, then use a small, explicit synonym dictionary.
      // Ambiguous aliases are never silently mapped.
      const exact = headers.filter(header => this.normalize(header) === key);
      if (exact.length === 1) return exact[0];
      const alias = this.fieldAlias(field);
      const candidates = headers.filter(header => this.fieldAlias(header) === alias);
      return candidates.length === 1 ? candidates[0] : null;
    },

    getHeaderSuggestion(field) {
      const headers = this.state.headers || [];
      const key = this.normalize(field);
      if (!key || !headers.length) return null;

      const alias = this.fieldAlias(field);
      const aliasMatches = headers.filter(header => this.fieldAlias(header) === alias);
      if (aliasMatches.length === 1) return aliasMatches[0];

      // Suggestions are advisory only; low-confidence guesses are not applied.
      const tokenSet = value =>
        String(value ?? "").toLowerCase().match(/[a-z0-9]+/g) || [];
      const scored = headers.map(header => {
        const value = this.normalize(header);
        if (!value) return { header, score: 0 };
        if (value === key) return { header, score: 100 };
        const left = new Set(tokenSet(field));
        const right = new Set(tokenSet(header));
        const intersection = [...left].filter(token => right.has(token)).length;
        const union = new Set([...left, ...right]).size || 1;
        let score = intersection / union * 100;
        if (value.includes(key) || key.includes(value)) score = Math.max(score, 65);
        const common = [...key].reduce((count, char, index) => count + (char === value[index] ? 1 : 0), 0);
        score = Math.max(score, common / Math.max(key.length, value.length) * 45);
        return { header, score };
      }).sort((a, b) => b.score - a.score);

      return scored[0]?.score >= 65 ? scored[0].header : null;
    },

    autoMapHtml() {
      const map = {};
      this.state.templateFields.forEach(field => {
        const header = this.findHeader(field);
        if (header) map[field] = header;
      });
      this.state.matchedFields = this.state.templateFields.map(field => ({
        field,
        header: map[field] || null
      }));
      return map;
    },

    renderFieldMapping(host) {
      if (!host) return;

      if (!this.state.templateFields.length) {
        host.innerHTML = '<span class="text-slate-400">Load an HTML template to detect its fields.</span>';
        return;
      }

      if (!this.state.headers.length) {
        host.innerHTML =
          '<div class="text-slate-400">Template fields detected. Import the Excel sheet to map them to its real column headers.</div>' +
          '<div class="mt-2 text-[10px] text-slate-400">' +
          escapeHtml(this.state.templateFields.join(", ")) + '</div>';
        return;
      }

      const options = this.state.headers.map(header =>
        '<option value="' + escapeHtml(header) + '">' + escapeHtml(header) + '</option>'
      ).join("");

      host.innerHTML = this.state.templateFields.map(field => {
        const selected = this.state.mapping[field] || "";
        const suggestion = !selected ? this.getHeaderSuggestion(field) : null;
        const suggestionText = suggestion
          ? ' <span class="text-[9px] text-slate-400">suggestion: ' + escapeHtml(suggestion) + '</span>'
          : "";

        if (this.isBadgeField(field)) {
          const fileName = this.state.badgeFile?.name || "Excel logo or template logo";
          const buttonText = this.state.badgeDataUrl ? "Replace Logo" : "Upload Custom Logo";
          const preview = this.state.badgeDataUrl
            ? '<img src="' + this.imageSourceForTemplate(this.state.badgeDataUrl) + '" alt="" class="h-10 w-10 object-contain rounded border border-slate-200 bg-white p-1">'
            : '<div class="h-10 w-10 rounded border border-dashed border-slate-300 bg-white flex items-center justify-center"><i class="ph ph-image text-slate-300"></i></div>';
          const selectedLogoHeader = this.state.mapping[field] || "";
          const logoOptions = '<option value="">Use template logo / upload</option>' + options.replace(
            '<option value="' + escapeHtml(selectedLogoHeader) + '">',
            '<option value="' + escapeHtml(selectedLogoHeader) + '" selected>'
          );

          return '<div class="grid grid-cols-[minmax(130px,1fr)_minmax(160px,1fr)] items-center gap-3 py-2 border-b border-slate-100 last:border-0">' +
            '<div class="min-w-0"><div class="font-mono text-[11px] text-slate-700 truncate">{{' + escapeHtml(field) + '}}</div>' +
            '<div class="text-[9px] text-slate-400">School Logo / Badge (Excel column or optional upload)</div></div>' +
            '<div class="flex flex-col gap-2 min-w-0">' +
            '<select class="student-batch-map-select w-full border rounded-lg p-2 bg-white text-xs" data-template-field="' + escapeHtml(field) + '">' + logoOptions + '</select>' +
            '<div class="flex items-center gap-2 min-w-0">' + preview +
            '<button type="button" class="student-batch-badge-button flex-1 min-w-0 border rounded-lg px-3 py-2 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50" data-template-field="' + escapeHtml(field) + '">' +
            '<i class="ph ph-upload-simple mr-1"></i>' + buttonText + '</button>' +
            '<span class="text-[9px] text-slate-400 truncate max-w-[110px]" title="' + escapeHtml(fileName) + '">' + escapeHtml(fileName) + '</span>' +
            '</div></div>' +
            '</div>';
        }

        const isPhoto = this.isStudentPhotoField(field);
        const helper = isPhoto
          ? ' <span class="text-[9px] text-emerald-600 font-medium">auto-matched to Excel/Photos</span>'
          : suggestionText;

        return '<div class="grid grid-cols-[minmax(130px,1fr)_minmax(160px,1fr)] items-center gap-3 py-2 border-b border-slate-100 last:border-0">' +
          '<div class="min-w-0"><div class="font-mono text-[11px] text-slate-700 truncate">{{' + escapeHtml(field) + '}}</div>' +
          '<div class="text-[9px] text-slate-400">Template field' + helper + '</div></div>' +
          '<select class="student-batch-map-select w-full border rounded-lg p-2 bg-white text-xs" data-template-field="' + escapeHtml(field) + '">' +
          '<option value="">' + (isPhoto ? 'Auto-detect from Excel / Folder' : 'Do not map / leave blank') + '</option>' +
          options.replace(
            '<option value="' + escapeHtml(selected) + '">',
            '<option value="' + escapeHtml(selected) + '" selected>'
          ) +
          '</select>' +
          '</div>';
      }).join("");

      host.querySelectorAll(".student-batch-map-select").forEach(select => {
        select.addEventListener("change", e => {
          const field = e.currentTarget.getAttribute("data-template-field") || "";
          const value = e.currentTarget.value || "";
          if (value) this.state.mapping[field] = value;
          else delete this.state.mapping[field];

          this.state.matchedFields = this.state.templateFields.map(name => ({
            field: name,
            header: this.state.mapping[name] || null
          }));
          this.refresh();
        });
      });

      host.querySelectorAll(".student-batch-badge-button").forEach(button => {
        button.addEventListener("click", () => this.chooseBadge());
      });
    },

    autoMapPaper() {
      const map = {};
      const objects = App.canvas?.getObjects?.() || [];
      objects.forEach(obj => {
        if (!obj.dataBinding || obj.dataBinding.type !== "variable") return;
        const field = String(obj.dataBinding.field || obj.rawContent || obj.text || "").replace(/^\{\{|\}\}$/g, "").trim();
        const header = this.findHeader(field);
        if (header) {
          map[field] = header;
          obj.dataBinding.field = header;
          obj.dataBinding.sheet = "Batch";
        }
      });
      this.state.templateFields = Object.keys(map);
      this.state.matchedFields = this.state.templateFields.map(field => ({ field, header: map[field] || null }));
      return map;
    },

    async extractEmbeddedExcelImages(buffer) {
  const result = new Map();
  if (!window.JSZip) return result;

  try {
    const zip = await window.JSZip.loadAsync(buffer);

    // Resolve worksheet XML paths to their actual workbook sheet names.
    const sheetNameByPath = {};
    const workbookFile = zip.file("xl/workbook.xml");
    const workbookRelFile = zip.file("xl/_rels/workbook.xml.rels");
    if (workbookFile && workbookRelFile) {
      const workbookDoc = new DOMParser().parseFromString(
        await workbookFile.async("text"),
        "application/xml"
      );
      const workbookRelDoc = new DOMParser().parseFromString(
        await workbookRelFile.async("text"),
        "application/xml"
      );
      const workbookRelMap = {};
      Array.from(workbookRelDoc.getElementsByTagName("*")).forEach(rel => {
        if (rel.localName.toLowerCase() !== "relationship") return;
        const id = rel.getAttribute("Id");
        const target = rel.getAttribute("Target");
        if (id && target) {
          workbookRelMap[id] = this.resolveZipPath(
            "xl/_rels/workbook.xml.rels",
            target
          );
        }
      });
      Array.from(workbookDoc.getElementsByTagName("*")).forEach(sheet => {
        if (sheet.localName.toLowerCase() !== "sheet") return;
        const name = sheet.getAttribute("name");
        const relId =
          sheet.getAttribute("r:id") ||
          sheet.getAttribute("id") ||
          Array.from(sheet.attributes).find(a => a.localName === "id")?.value;
        if (name && relId && workbookRelMap[relId]) {
          sheetNameByPath[workbookRelMap[relId]] = name;
        }
      });
    }
    
    // Find all worksheet XML files in the zip
    const sheetFiles = Object.keys(zip.files).filter(path => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path));
    
    for (const sheetPath of sheetFiles) {
      const sheetRelPath = sheetPath.replace("xl/worksheets/", "xl/worksheets/_rels/") + ".rels";
      const sheetFile = zip.file(sheetPath);
      const relFile = zip.file(sheetRelPath);
      if (!sheetFile || !relFile) continue;

      const relXml = await relFile.async("text");
      const relDoc = new DOMParser().parseFromString(relXml, "application/xml");
      const relMap = {};
      
      Array.from(relDoc.getElementsByTagName("*")).forEach(rel => {
        if (rel.localName.toLowerCase() === "relationship") {
          const id = rel.getAttribute("Id");
          const target = rel.getAttribute("Target");
          if (id && target) relMap[id] = this.resolveZipPath(sheetRelPath, target);
        }
      });

      const sheetXml = await sheetFile.async("text");
      const sheetDoc = new DOMParser().parseFromString(sheetXml, "application/xml");
      const drawingNodes = Array.from(sheetDoc.getElementsByTagName("*")).filter(el => el.localName.toLowerCase() === "drawing");
      if (!drawingNodes.length) continue;

      const drawingRelId = drawingNodes[0].getAttribute("r:id") ||
        drawingNodes[0].getAttribute("id") ||
        Array.from(drawingNodes[0].attributes).find(a => a.localName === "id")?.value;
      const drawingPath = relMap[drawingRelId];
      if (!drawingPath) continue;

      const drawingFile = zip.file(drawingPath);
      const drawingRelPath = this.zipSiblingRelsPath(drawingPath);
      const drawingRelFile = zip.file(drawingRelPath);
      if (!drawingFile || !drawingRelFile) continue;

      const drawingRelXml = await drawingRelFile.async("text");
      const drawingRelDoc = new DOMParser().parseFromString(drawingRelXml, "application/xml");
      const imageMap = {};
      Array.from(drawingRelDoc.getElementsByTagName("*")).forEach(rel => {
        if (rel.localName.toLowerCase() === "relationship") {
          const id = rel.getAttribute("Id");
          const target = rel.getAttribute("Target");
          if (id && target) imageMap[id] = this.resolveZipPath(drawingRelPath, target);
        }
      });

      const drawingXml = await drawingFile.async("text");
      const drawingDoc = new DOMParser().parseFromString(drawingXml, "application/xml");
      const anchors = Array.from(drawingDoc.getElementsByTagName("*")).filter(el => 
        ["twocellanchor", "onecellanchor"].includes(el.localName.toLowerCase())
      );

      for (const anchor of anchors) {
        const fromNode = Array.from(anchor.getElementsByTagName("*")).find(el => el.localName.toLowerCase() === "from");
        const blipNode = Array.from(anchor.getElementsByTagName("*")).find(el => el.localName.toLowerCase() === "blip");
        if (!fromNode || !blipNode) continue;

        const rowNode = Array.from(fromNode.getElementsByTagName("*")).find(el => el.localName.toLowerCase() === "row");
        const relId = blipNode.getAttribute("r:embed") ||
          blipNode.getAttribute("embed") ||
          Array.from(blipNode.attributes).find(a => a.localName === "embed")?.value;
        const row = Number(rowNode?.textContent);
        const imagePath = imageMap[relId];
        if (!Number.isFinite(row) || !imagePath) continue;

        const imageFile = zip.file(imagePath.replace(/^\//, ""));
        if (!imageFile) continue;

        const blob = await imageFile.async("blob");
        const dataUrl = await this.fileToDataUrl(blob);
        if (dataUrl) {
          const worksheetName = sheetNameByPath[sheetPath] || sheetPath;
          result.set(worksheetName + "::" + row, dataUrl);
        }
      }
    }
  } catch (error) {
    console.warn("Embedded Excel image extraction failed:", error);
  }

  return result;
},

    resolveZipPath(referencePath, target) {
      const cleanTarget = String(target || "").split("#")[0];
      const base = referencePath.split("/");
      base.pop();

      // In an OOXML .rels file, relationship targets are resolved relative
      // to the owning part's directory, not the _rels directory itself.
      // Example: xl/worksheets/_rels/sheet1.xml.rels + ../drawings/drawing1.xml
      // resolves to xl/drawings/drawing1.xml.
      if (base[base.length - 1] === "_rels") base.pop();

      for (const part of cleanTarget.split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") base.pop();
        else base.push(part);
      }
      return base.join("/");
    },

    zipSiblingRelsPath(path) {
      const parts = path.split("/");
      const file = parts.pop();
      return parts.concat(["_rels", file + ".rels"]).join("/");
    },

    async loadExcel(file) {
      if (!file) return;
      try {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: "array", cellDates: true });
        // SheetJS reads cell values, but Excel-embedded photos live in the
        // workbook ZIP drawing/media parts rather than cell values. Extract
        // those photos separately and associate them with their anchored row.
        this.state.embeddedPhotos = await this.extractEmbeddedExcelImages(buffer);
        const sheetName = workbook.SheetNames[0];
        if (!sheetName) throw new Error("The workbook has no worksheets.");
        const worksheet = workbook.Sheets[sheetName];
        const matrix = XLSX.utils.sheet_to_json(worksheet, {
          header: 1,
          raw: false,
          dateNF: "yyyy-mm-dd",
          defval: "",
          blankrows: true
        });

        // Real-world school workbooks may contain titles, merged headings,
        // logos, blank spacer rows, or instructions before the actual table.
        // Find a row that behaves like a header AND has real records beneath it.
        const nonEmpty = row => row.filter(v => String(v ?? "").trim() !== "");
        const normalizedCells = row => nonEmpty(row).map(v => this.normalize(v)).filter(Boolean);
        const keywordScore = row => {
          const text = normalizedCells(row).join(" ");
          const keys = [
            "name","student","registration","regno","admission","studentno","studentnumber",
            "id","course","programme","program","class","stream","gender","sex","dob",
            "dateofbirth","photo","image","picture","sitting","exam","issuedby","year"
          ];
          return keys.reduce((n, k) => n + (text.includes(k) ? 1 : 0), 0);
        };

        const scan = matrix.slice(0, Math.min(matrix.length, 150));
        let headerIndex = -1;
        let bestScore = -Infinity;
        let bestDataRows = [];

        scan.forEach((candidate, i) => {
          const headerCells = normalizedCells(candidate);
          if (!headerCells.length) return;

          const width = headerCells.length;
          const candidateHeaders = new Set(headerCells);
          let usableRows = 0;
          let populatedCells = 0;

          for (let j = i + 1; j < matrix.length; j++) {
            const row = matrix[j];
            const cells = nonEmpty(row);
            if (!cells.length) continue;

            const filled = row.slice(0, Math.max(width, 1)).filter(v => String(v ?? "").trim() !== "").length;
            // A record should contain actual values, not just another heading.
            if (filled > 0) {
              usableRows++;
              populatedCells += filled;
            }

            if (usableRows >= 50) break;
          }

          const keyword = keywordScore(candidate);
          const unique = candidateHeaders.size;
          const hasEnoughColumns = width >= 2;
          const dataEvidence = Math.min(usableRows, 30);
          const density = usableRows ? populatedCells / Math.max(1, usableRows * width) : 0;

          // Strongly favor rows followed by records. This prevents a workbook
          // title such as "STUDENT EXAMINATION CARDS" from being mistaken for
          // the header simply because it contains the word student.
          let score = dataEvidence * 100 + keyword * 20 + Math.min(width, 50) + unique;
          score += hasEnoughColumns ? 25 : -20;
          score += Math.round(density * 20);

          if (score > bestScore) {
            bestScore = score;
            headerIndex = i;
            bestDataRows = [];
          }
        });

        if (headerIndex < 0) {
          throw new Error("The selected worksheet contains no readable table.");
        }

        const rawHeaders = matrix[headerIndex] || [];
        const headers = [];
        const used = new Set();
        rawHeaders.forEach((value, i) => {
          let header = String(value ?? "").trim();
          if (!header) header = "Column " + columnName(i);
          let base = header;
          let n = 2;
          while (used.has(this.normalize(header))) header = base + " " + n++;
          used.add(this.normalize(header));
          headers.push(header);
        });

        const dataMatrix = matrix
          .slice(headerIndex + 1)
          .map((row, offset) => ({
            values: row,
            worksheetRowIndex: headerIndex + 1 + offset
          }))
          .filter(item => nonEmpty(item.values).length > 0);

        const rows = dataMatrix.map(item => {
          const obj = {};
          headers.forEach((header, i) => {
            obj[header] = item.values[i] ?? "";
          });
          Object.defineProperty(obj, "__worksheetRowIndex", {
            value: item.worksheetRowIndex,
            enumerable: false,
            configurable: true
          });
          return obj;
        });

        if (!rows.length) {
          // Do not reject a workbook merely because the first selected sheet
          // has headers without records. Give a precise message and keep the
          // importer ready for another sheet.
          throw new Error("The selected worksheet has headers but no student records. Choose the sheet containing the student table.");
        }

        // Embedded images are keyed by the source worksheet XML plus the
        // absolute zero-based worksheet row. This keeps images attached to
        // the correct student even when blank rows exist.
        this.state.rows = rows.map(row => {
          const copy = { ...row };
          const excelRowIndex = Number(row.__worksheetRowIndex);
          const embedded = this.state.embeddedPhotos.get(sheetName + "::" + excelRowIndex);
          if (embedded) copy.__embeddedPhoto = embedded;
          return copy;
        }).filter(row =>
          Object.keys(row).some(key => key !== "__worksheetRowIndex" && String(row[key] ?? "").trim() !== "") ||
          !!row.__embeddedPhoto
        );
        this.state.headers = headers;
        if (this.state.templateMode === "html") this.state.mapping = this.autoMapHtml();
        else if (this.state.templateMode === "paper") this.state.mapping = this.autoMapPaper();
        this.refresh();
        this.notify(rows.length + " student records loaded • " + Object.keys(this.state.mapping).length + " fields matched");
      } catch (e) {
        console.error(e);
        Utils.toast("Excel import failed: " + e.message, "error");
      }
    },

    async loadPhotos(files) {
      this.state.photoFiles.clear();
      this.state.photoFilesNormalized.clear();
      let indexed = 0;
      for (const file of Array.from(files || [])) {
        if (!file?.name || !/\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name)) continue;
        this.state.photoFiles.set(file.name.toLowerCase(), file);
        this.state.photoFiles.set(file.name.replace(/\.[^.]+$/, "").toLowerCase(), file);
        const normalizedName = this.normalize(file.name.replace(/\.[^.]+$/, ""));
        if (normalizedName && !this.state.photoFilesNormalized.has(normalizedName)) {
          this.state.photoFilesNormalized.set(normalizedName, file);
        }
        indexed++;
      }
      this.refresh();
      this.notify(indexed + " photo files indexed • Excel photo fields will be matched automatically");
    },

    clearBadge() {
      this.state.badgeFile = null;
      this.state.badgeDataUrl = "";
      const input = document.getElementById("studentBatchBadgeInput");
      if (input) input.value = "";
      this.refresh();
      this.notify("Custom school logo removed. Template or Excel logo values will be used.");
    },

    renderBadgePreview() {
      const image = document.getElementById("studentBatchBadgePreviewImage");
      const empty = document.getElementById("studentBatchBadgePreviewEmpty");
      const name = document.getElementById("studentBatchBadgeFileName");
      const status = document.getElementById("studentBatchBadgeStatus");
      const remove = document.getElementById("studentBatchBadgeRemove");
      const hasBadge = !!this.state.badgeDataUrl;
      if (image) {
        image.hidden = !hasBadge;
        if (hasBadge && image.src !== this.state.badgeDataUrl) image.src = this.state.badgeDataUrl;
        if (!hasBadge) image.removeAttribute("src");
      }
      if (empty) empty.hidden = hasBadge;
      if (name) name.textContent = hasBadge ? (this.state.badgeFile?.name || "Uploaded school logo") : "No school logo uploaded";
      if (status) {
        status.textContent = hasBadge ? "Logo uploaded and ready for all cards" : "Upload a logo to preview it here";
        status.className = hasBadge ? "mt-2 text-xs font-semibold text-green-700" : "mt-2 text-xs text-slate-500";
      }
      if (remove) remove.disabled = !hasBadge;
    },

    async loadBadge(file) {
      if (!file) return;
      const allowedType = /^image\/(?:png|jpeg|webp|svg\+xml|heic|heif)$/i.test(file.type || "");
      const allowedName = /\.(?:png|jpe?g|webp|svg|heic|heif)$/i.test(file.name || "");
      if (!allowedType && !allowedName) {
        Utils.toast("Choose a PNG, JPG, WebP or SVG logo image.", "error");
        return;
      }
      if (file.size > 12 * 1024 * 1024) {
        Utils.toast("Logo is too large. Choose an image under 12 MB.", "error");
        return;
      }

      try {
        let dataUrl, normalizedFile = file;
        if (window.JoesImageIO?.prepare && !/svg\+xml/i.test(file.type || "") && !/\.svg$/i.test(file.name || "")) {
          const prepared = await window.JoesImageIO.prepare(file, { maxSide: 2400, maxPixels: 12000000 });
          dataUrl = prepared.dataUrl;
          if (prepared.blob) {
            const ext = prepared.blob.type === "image/png" ? "png" : prepared.blob.type === "image/webp" ? "webp" : "jpg";
            const base = String(file.name || "school-logo").replace(/\.[^.]+$/, "");
            normalizedFile = new File([prepared.blob], base + "." + ext, { type: prepared.blob.type || "image/jpeg", lastModified: Date.now() });
          }
        } else {
          dataUrl = await this.fileToDataUrl(file);
        }
        if (!/^data:image\//i.test(String(dataUrl || ""))) {
          throw new Error("The selected file did not produce a valid image.");
        }
        // Commit only after decode/normalization succeeds. The normalized copy
        // is also safe to upload to the shared library (including HEIC input).
        this.state.badgeFile = normalizedFile;
        this.state.badgeDataUrl = dataUrl;
        this.refresh();
        Utils.toast("Custom logo loaded: " + file.name);
      } catch (e) {
        console.error(e);
        this.state.badgeFile = null;
        this.state.badgeDataUrl = "";
        this.refresh();
        Utils.toast("Badge image could not be loaded: " + e.message, "error");
      }
    },

    resolveValue(row, field) {
      // A manually uploaded school logo takes priority. Otherwise allow the
      // mapped Excel Logo/Badge column to provide a URL or photo filename.
      const header = this.state.mapping[field];
      if (this.isBadgeField(field)) {
        if (this.state.badgeDataUrl) return this.state.badgeDataUrl;
        if (header && row[header] !== undefined) return row[header];
        if (row[field] !== undefined) return row[field];
        const logoHeader = this.findHeader(field);
        return logoHeader && row[logoHeader] !== undefined ? row[logoHeader] : "";
      }

      if (header && row[header] !== undefined) return row[header];
      if (row[field] !== undefined) return row[field];
      const h = this.findHeader(field);
      return h && row[h] !== undefined ? row[h] : "";
    },

    displayValue(row, field) {
      const value = this.resolveValue(row, field);
      // Excel is the only source for populated values. Empty stays empty.
      return String(value ?? "").trim() === "" ? "" : value;
    },

    async fileToDataUrl(file) {
      if (window.JoesImageIO?.toDataUrl &&
          (/^image\/(?:png|jpeg|webp|gif|bmp|avif|heic|heif)$/i.test(file?.type || "") ||
           /\.(?:png|jpe?g|webp|gif|bmp|avif|heic|heif)$/i.test(file?.name || ""))) {
        return window.JoesImageIO.toDataUrl(file, { maxSide: 3600, maxPixels: 24000000 });
      }
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    },

    isStudentPhotoField(field = "") {
      const key = this.normalize(field);
      return /(photo|studentphoto|studentimage|picture|avatar|passport)/i.test(key) &&
        !/(badge|logo|crest|emblem|seal)/i.test(key);
    },
    isBadgeField(field = "") {
      const key = this.normalize(field);
      return /(badge|logo|crest|emblem|seal)/i.test(key);
    },

    getPhotoOverride(row,field=""){
      const overrides=row?.__photoOverrides||{};
      if(overrides[field])return overrides[field];
      const target=this.normalize(field);
      const match=Object.keys(overrides).find(key=>this.normalize(key)===target);
      if(match)return overrides[match];
      const keys=Object.keys(overrides);
      return keys.length===1&&this.isStudentPhotoField(field)?overrides[keys[0]]:"";
    },

    async resolvePhoto(value, row, field = "") {
      const override=this.getPhotoOverride(row,field);
      if(override)return override;
      if (row?.__embeddedPhoto && (this.isStudentPhotoField(field) || !field)) {
        return row.__embeddedPhoto;
      }

      if (!value) return this.isStudentPhotoField(field) ? (row?.__embeddedPhoto || "") : "";

      const raw = String(value).trim();
      if (/^(data:|blob:|https?:)/i.test(raw)) return raw;

      const clean = raw.split(/[\\/]/).pop().trim().toLowerCase();
      const stem = clean.replace(/\.[^.]+$/, "");
      const candidates = [
        clean,
        stem,
        stem.replace(/\s+/g, ""),
        stem.replace(/[^a-z0-9]/gi, "")
      ];

      let file = null;
      for (const key of candidates) {
        file = this.state.photoFiles.get(key);
        if (file) break;
      }

      if (!file) {
        // Resolve punctuation/spacing variants in O(1), rather than scanning
        // every file in the selected folder for each student row.
        file = this.state.photoFilesNormalized.get(this.normalize(stem)) || null;
      }

      return file ? await this.fileToDataUrl(file) : (row?.__embeddedPhoto || "");
    },
    replacePlaceholders(html, row) {
      return html.replace(/{{\s*([^{}]+?)\s*}}/g, (_m, name) => {
        const field = String(name).trim();
        if (this.isImageField(field)) return "";
        return escapeHtml(this.displayValue(row, field));
      });
    },

    isImageField(field = "") {
      const key = this.normalize(field);
      return /(photo|image|picture|avatar|badge|logo|crest|emblem|seal)/i.test(key);
    },

    isImageUrl(value, field = "") {
      const raw = String(value ?? "").trim();
      if (!raw) return false;
      if (/^(?:data:image\/|blob:)/i.test(raw)) return true;
      if (!/^https?:\/\//i.test(raw)) return false;

      const name = this.normalize(field);
      if (/(badge|logo|crest|emblem|seal|photo|image|picture|avatar)/i.test(name)) return true;

      try {
        const url = new URL(raw);
        return /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)(?:$|[?#])/i.test(url.pathname);
      } catch (_) {
        return /\.(?:png|jpe?g|gif|webp|bmp|svg|avif)(?:$|[?#])/i.test(raw);
      }
    },

    normalizeExternalImageUrl(value) {
      let raw = String(value ?? "").trim();
      if (!raw) return "";
      if (/^(?:data:|blob:)/i.test(raw)) return raw;

      // Unwrap the preview proxy back to its real image URL.
      try {
        const parsed = new URL(raw, document.baseURI);
        if (/^images\.weserv\.nl$/i.test(parsed.hostname)) {
          const nested = parsed.searchParams.get("url");
          if (nested) raw = nested;
        }
      } catch (_) {}

      // Prevent "%2520" / "%25..." double-encoding when a template already
      // contains a percent-encoded image path.
      for (let i = 0; i < 2; i++) {
        try {
          const decoded = decodeURIComponent(raw);
          if (decoded === raw) break;
          raw = decoded;
        } catch (_) {
          break;
        }
      }
      return raw;
    },

    imageSourceForTemplate(value) {
      const raw = this.normalizeExternalImageUrl(value);
      if (!raw) return "";
      if (/^(?:data:|blob:)/i.test(raw)) return raw;
      if (/^https?:\/\//i.test(raw) &&
          !/^https?:\/\/(?:quranhub1\.github\.io|localhost|127\.0\.0\.1)(?::\d+)?\//i.test(raw)) {
        return "https://images.weserv.nl/?url=" + encodeURIComponent(raw);
      }
      return raw;
    },

    sanitizePlaceholderImages(root) {
      if (!root) return;
      root.querySelectorAll("img").forEach(img => {
        const src = String(img.getAttribute("src") || "").trim();
        if (/{{\s*[^{}]+?\s*}}/.test(src)) {
          img.removeAttribute("src");
          img.setAttribute("data-template-image-placeholder", "true");
          img.style.visibility = "hidden";
        }
      });
    },


    async putImageIntoBoundElement(el, value, field, row, options = {}) {
      const isBadge = this.isBadgeField(field);
      const isPhoto = this.isStudentPhotoField(field);
      if (!isBadge && !isPhoto) return false;

      let resolved = "";
      if (isBadge) {
        resolved = this.state.badgeDataUrl ||
          await this.resolvePhoto(value, row, field) ||
          (el.getAttribute("src") || "");
      } else {
        resolved = await this.resolvePhoto(value, row, field);
      }

      if (!resolved) return false;

      const hasOverride = !!this.getPhotoOverride(row,field);
      const processed = isPhoto && !hasOverride ? await this.enhanceStudentPhoto(resolved, { ...options, row, field }) : resolved;
      const src = this.imageSourceForTemplate(processed);
      if (!src) return false;

      if (el.tagName === "IMG") {
        el.setAttribute("src", src);
        el.style.display = "block";
        el.removeAttribute("alt");
        return true;
      }

      const images = el.querySelectorAll("img");
      if (images.length) {
        images.forEach(img => {
          img.setAttribute("src", src);
          img.style.display = "block";
          img.removeAttribute("alt");
        });
        return true;
      }

      if (el.children.length === 0) {
        const img = document.createElement("img");
        img.setAttribute("src", src);
        img.style.maxWidth = "100%";
        img.style.maxHeight = "100%";
        img.style.display = "block";
        el.textContent = "";
        el.appendChild(img);
        return true;
      }

      return false;
    },

    async buildHtmlCard(row, options = {}) {
      // The selected template root is parsed and sanitised at load time. Clone
      // that cached DOM instead of reparsing the full template for every row.
      let doc;
      let body;
      if (this.state.htmlRoot) {
        body = this.state.htmlRoot.cloneNode(true);
        doc = body.ownerDocument || document;
      } else {
        const parser = new DOMParser();
        doc = parser.parseFromString(this.state.htmlText, "text/html");
        doc.querySelectorAll("script, iframe, object, embed").forEach(el => el.remove());
        body = this.findHtmlCardRoot(doc);
      }
      if (!body) throw new Error("The selected HTML template has no card content.");
      this.applyCardBackground(body);

      for (const img of Array.from(body.querySelectorAll("img"))) {
        const srcAttr = String(img.getAttribute("src") || "");
        const bindSrc = img.getAttribute("data-bind-src") || "";
        const idAttr = String(img.id || "");
        const classAttr = String(img.className || "");
        const boundField = img.getAttribute("data-bind") || img.getAttribute("data-field") || bindSrc || "";
        const badgeField = boundField || idAttr || classAttr;
        const photoMatch = srcAttr.match(/{{\s*([^{}]+?)\s*}}/);
        const photoField = photoMatch?.[1]?.trim() || boundField || idAttr || classAttr || "photo";

        // Unlabelled images are not automatically logos. This prevents the
        // uploaded school logo replacing every portrait or decorative image.
        const isBadge = (!!badgeField && this.isBadgeField(badgeField)) ||
          this.isBadgeField(idAttr) ||
          this.isBadgeField(classAttr) ||
          /badge|logo|crest|emblem|seal/i.test(srcAttr);

        const isPhoto = this.isStudentPhotoField(photoField) ||
          this.isStudentPhotoField(idAttr) ||
          this.isStudentPhotoField(classAttr) ||
          /photo|picture/i.test(srcAttr) ||
          srcAttr.includes("{{");

        if (isBadge) {
          // An explicitly uploaded logo is global to the batch and must win
          // over per-row Excel values, regardless of the img's secondary bind.
          const logoValue = this.state.badgeDataUrl || this.resolveValue(row, badgeField);
          const logoData = this.state.badgeDataUrl ||
            await this.resolvePhoto(logoValue, row, badgeField);
          if (logoData) {
            img.setAttribute("src", this.imageSourceForTemplate(logoData));
            img.style.display = "block";
            img.style.visibility = "visible";
            img.removeAttribute("alt");
            img.removeAttribute("data-template-image-placeholder");
          } else if (!srcAttr) {
            img.style.display = "none";
          }
        } else if (isPhoto) {
          const field = photoField;
          const photoData = await this.resolvePhoto(this.resolveValue(row, field), row, field);

          const placeholder = body.querySelector(".photo-placeholder, #photo-placeholder, #out-photo-placeholder");
          if (photoData) {
            // Apply enhancement to the common image-placeholder path as well.
            const processedPhoto = this.getPhotoOverride(row,field) ? photoData : await this.enhanceStudentPhoto(photoData, { ...options, row, field });
            img.setAttribute("src", this.imageSourceForTemplate(processedPhoto));
            img.style.display = "block";
            img.removeAttribute("alt");
            if (placeholder) placeholder.style.display = "none";
          } else {
            img.style.display = "none";
            img.removeAttribute("src");
            if (placeholder) placeholder.style.display = "block";
          }
        }
      }

      const html = this.replacePlaceholders(body.innerHTML, row);
      body.innerHTML = html;

      const all = body.querySelectorAll("*");

      for (const el of all) {
        for (const attr of Array.from(el.attributes)) {
          if (!attr.value.includes("{{")) continue;
          const replaced = this.replacePlaceholders(attr.value, row);
          el.setAttribute(attr.name, replaced);
        }

        const idMatch = String(el.id || "").match(/^(?:out|in|field|data)[-_](.+)$/i);
        if (idMatch) {
          const field = idMatch[1].replace(/[-_]+/g, " ");
          if (this.isBadgeField(field)) {
            if (this.state.badgeDataUrl) {
              await this.putImageIntoBoundElement(el, this.state.badgeDataUrl, field, row, options);
            }
          } else if (this.isStudentPhotoField(field)) {
            const photoVal = await this.resolvePhoto(this.resolveValue(row, field), row, field);
            if (photoVal) {
              await this.putImageIntoBoundElement(el, photoVal, field, row, options);
            }
          } else if (!/^in[-_]/i.test(el.id)) {
            const textVal = this.displayValue(row, field);
            if (textVal) el.textContent = textVal;
          }
        }

        const bind = el.getAttribute("data-bind") || el.getAttribute("data-field");
        if (bind) {
          // File pickers are editor controls, not printable data targets.
          if (el.matches("input[type='file']")) continue;
          const value = this.resolveValue(row, bind);
          const logoTarget = this.isBadgeField(bind) ||
            this.isBadgeField(el.id) ||
            this.isBadgeField(el.className);
          if (logoTarget) {
            const logoField = this.isBadgeField(bind) ? bind : "logo";
            await this.putImageIntoBoundElement(
              el,
              this.state.badgeDataUrl || value,
              logoField,
              row,
              options
            );
          } else if (this.isImageField(bind)) {
            await this.putImageIntoBoundElement(el, value, bind, row, options);
          } else if (el.matches("input, textarea, select")) {
            const inputType = String(el.getAttribute("type") || "").toLowerCase();
            if (inputType === "checkbox" || inputType === "radio") {
              el.checked = /^(?:1|true|yes|y|checked|on)$/i.test(String(value ?? "").trim());
            } else {
              el.value = String(this.displayValue(row, bind) ?? "");
            }
          } else {
            el.textContent = this.displayValue(row, bind);
          }
        }

        const qrBind = el.getAttribute("data-bind-qr");
        const barcodeBind = el.getAttribute("data-bind-barcode");
        if ((qrBind || barcodeBind) && window.bwipjs) {
          const value = String(this.resolveValue(row, qrBind || barcodeBind) ?? "");
          try {
            const canvas = document.createElement("canvas");
            bwipjs.toCanvas(canvas, {
              bcid: qrBind ? "qrcode" : "code128",
              text: value || " ",
              scale: 3,
              includetext: false,
              padding: 0,
            });
            const img = document.createElement("img");
            img.src = canvas.toDataURL("image/png");
            el.replaceWith(img);
          } catch (e) {
            console.warn("Code generation failed", e);
          }
        }
      }

      // Final guard: no unresolved image placeholder may reach the DOM.
      this.sanitizePlaceholderImages(body);
      this.proxyExternalPreviewImages(body);
      // Apply last: assigning body.innerHTML above rebuilds its descendants and
      // would otherwise silently delete a watermark inserted at the start.
      this.applyWatermark(body);
      return { doc, body };
    },

    async prepareExportImages(root) {
      if (!root) return;
      const images = Array.from(root.querySelectorAll("img[src]"));
      await Promise.all(images.map(async img => {
        const raw = String(img.getAttribute("src") || "").trim();
        if (!raw || /^(?:data:|blob:)/i.test(raw)) return;

        let src = raw;
        try {
          src = new URL(raw, document.baseURI).href;
        } catch (_) {}

        // First choice: embed the original image directly as a data URL.
        try {
          const response = await fetch(src, { mode: "cors", credentials: "omit", cache: "force-cache" });
          if (response.ok) {
            const blob = await response.blob();
            if (blob.size) {
              const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              });
              if (dataUrl) {
                img.setAttribute("src", dataUrl);
                img.removeAttribute("crossorigin");
                return;
              }
            }
          }
        } catch (_) {}

        // Second choice: use the same image proxy used by the live preview.
        // This makes remote school logos safe for canvas/PDF rendering when
        // the original host does not expose CORS headers.
        try {
          const proxy = "https://images.weserv.nl/?url=" + encodeURIComponent(src);
          const response = await fetch(proxy, { mode: "cors", credentials: "omit", cache: "force-cache" });
          if (response.ok) {
            const blob = await response.blob();
            if (blob.size) {
              const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              });
              if (dataUrl) {
                img.setAttribute("src", dataUrl);
                img.removeAttribute("crossorigin");
                return;
              }
            }
          }
        } catch (_) {}

        // Leave the original source intact as a final fallback. The image
        // loader below will wait for it and report it rather than inventing
        // a placeholder image.
        img.setAttribute("src", src);
      }));
    },

    async renderHtmlCard(row) {
      const { doc, body } = await this.buildHtmlCard(row);
      await this.prepareExportImages(body);
      const wrapper = document.createElement("div");
      wrapper.style.cssText = [
        "position:fixed", "left:-100000px", "top:0", "visibility:hidden",
        "width:" + this.state.cardWidthMm + "mm",
        "height:" + this.state.cardHeightMm + "mm",
        "overflow:hidden", "background:" + this.normalizeCardColor(this.state.cardBackground)
      ].join(";");
      const styles = document.createElement("style");
      styles.textContent = this.state.htmlStyles;
      wrapper.appendChild(styles);
      // Keep the actual card root. The template stylesheet targets
      // .exam-card (and similar root selectors), so moving only its children
      // strips the selector that controls the badge, fields, borders and
      // internal positioning. That is why only the badge was surviving.
      const cardClone = body.cloneNode(true);
      // Preserve the selected template's own geometry and styles.
      wrapper.appendChild(cardClone);
      document.body.appendChild(wrapper);

      const canvas = await this.domToCanvas(wrapper, this.state.cardWidthMm, this.state.cardHeightMm);
      wrapper.remove();
      return canvas;
    },

    async inlineExportImages(root) {
      const images = Array.from(root.querySelectorAll("img"));
      await Promise.all(images.map(async img => {
        const raw = String(img.getAttribute("src") || "").trim();
        const src = this.normalizeExternalImageUrl(raw);
        if (!src || /^(?:data:|blob:)/i.test(src)) {
          if (src && src !== raw) img.setAttribute("src", src);
          return;
        }

        img.setAttribute("crossorigin", "anonymous");
        try {
          // Always proxy the ORIGINAL URL, never a URL that has already been
          // proxied. The previous implementation re-proxied an already
          // encoded weserv URL and turned "%20" into "%2520", causing the
          // KSHS logo request to return HTTP 404.
          const proxyUrl = "https://images.weserv.nl/?url=" + encodeURIComponent(src);
          const response = await fetch(proxyUrl, {
            mode: "cors",
            credentials: "omit",
            cache: "no-store"
          });

          if (!response.ok) throw new Error("Image proxy HTTP " + response.status);
          const blob = await response.blob();
          const dataUrl = await this.fileToDataUrl(blob);
          if (!dataUrl) throw new Error("Image proxy returned no usable image data");
          img.setAttribute("src", dataUrl);
          img.removeAttribute("crossorigin");
        } catch (error) {
          // Keep the normalized real source as a final browser-rendering path.
          // Never replace a real logo with a fake placeholder.
          img.setAttribute("src", src);
          console.warn("Could not inline card image for PDF export:", src, error);
        }
      }));
    },

    async domToCanvas(element, wMm, hMm) {
      const width = Math.max(1, Math.round(wMm * 96 / 25.4));
      const height = Math.max(1, Math.round(hMm * 96 / 25.4));
      const clone = element.cloneNode(true);
      clone.style.visibility = "visible";
      clone.style.position = "static";
      clone.style.left = "0";
      clone.style.top = "0";
      clone.style.width = width + "px";
      clone.style.height = height + "px";
      await this.inlineExportImages(clone);
      clone.style.position = "static";
      clone.style.left = "0";
      clone.style.top = "0";
      clone.style.width = width + "px";
      clone.style.height = height + "px";

      const css = this.state.htmlStyles.replace(/url\((?!['"]?(?:data:|https?:|blob:))/gi, "url(");
      const svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">',
        "<style><![CDATA[" + css.replace(/]]>/g, "]]&gt;") + "]]></style>",
        '<foreignObject x="0" y="0" width="100%" height="100%">',
        new XMLSerializer().serializeToString(clone),
        "</foreignObject></svg>"
      ].join("");

      const img = new Image();
      img.decoding = "async";
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("The HTML card could not be rendered by the browser."));
      });

      const canvas = document.createElement("canvas");
      const scale = Math.max(1, Number(this.state.resolution) || 300) / 96;
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    },

    getPaperWidthMm() {
      const paper = window.App?.state?.currentPaper || {};
      return Number(paper.w || 320) / 3.7795275591;
    },

    getPaperHeightMm() {
      const paper = window.App?.state?.currentPaper || {};
      return Number(paper.h || 226) / 3.7795275591;
    },

    getSheetSize() {
      const sizes = {
        A4: [210, 297], A3: [297, 420], A5: [148, 210],
        B4: [250, 353], B5: [176, 250], Letter: [215.9, 279.4], Legal: [215.9, 355.6],
      };
      let [w, h] = sizes[this.state.sheetSize] || sizes.A4;
      if (this.state.orientation === "landscape") [w, h] = [h, w];
      return { w, h };
    },

    layout() {
      const baseCard = { w: Number(this.state.cardWidthMm) || 130, h: Number(this.state.cardHeightMm) || 60 };
      const sheet = this.getSheetSize();
      const margin = Number(this.state.margin) || 0;
      const gx = Number(this.state.gapX) || 0;
      const gy = Number(this.state.gapY) || 0;
      const requested = Math.max(1, Number(this.state.cardsPerPage) || 1);

      // Keep the real card aspect ratio. Cards are enlarged uniformly until
      // they fill the available grid as much as physically possible. This
      // avoids the previous two bad extremes: cards stranded in one corner
      // and cards stretched independently in X/Y.
      let best = null;
      for (let cols = 1; cols <= requested; cols++) {
        const rows = Math.ceil(requested / cols);
        const availableW = sheet.w - margin * 2 - Math.max(0, cols - 1) * gx;
        const availableH = sheet.h - margin * 2 - Math.max(0, rows - 1) * gy;
        if (availableW <= 0 || availableH <= 0) continue;

        const cellW = availableW / cols;
        const cellH = availableH / rows;
        const scale = Math.min(cellW / baseCard.w, cellH / baseCard.h);
        const usedW = baseCard.w * scale;
        const usedH = baseCard.h * scale;
        const fill = (usedW * usedH) / (cellW * cellH);
        const shapePenalty = Math.abs(Math.log(cols / rows));
        const score = fill - shapePenalty * 0.03;

        if (!best || score > best.score) {
          best = { cols, rows, cellW, cellH, scale, usedW, usedH, score };
        }
      }

      if (!best) best = { cols: 1, rows: 1, cellW: sheet.w - margin * 2, cellH: sheet.h - margin * 2, scale: 1, usedW: baseCard.w, usedH: baseCard.h, score: 0 };

      const card = { w: best.usedW, h: best.usedH };
      this.state.columns = best.cols;
      this.state.rowsPerPage = best.rows;
      return {
        card,
        sheet,
        cols: best.cols,
        rows: best.rows,
        perPage: requested,
        scale: best.scale,
        cellW: best.cellW,
        cellH: best.cellH
      };
    },

    async previewBatch() {
      // Every refresh supersedes earlier work, including renders already awaiting
      // image enhancement. This prevents older slider states overwriting newer previews.
      const generation = (this._previewGeneration = (this._previewGeneration || 0) + 1);
      const host = document.getElementById("studentBatchPrintPreview");
      if (!host || this.state.templateMode !== "html" || !this.state.htmlText) {
        if (this._previewTimer) clearTimeout(this._previewTimer);
        if (host) {
          host.innerHTML = this.state.templateMode === "paper"
            ? '<div class="p-4 text-sm text-amber-700 text-center">This is an editable canvas template, not a batch-print HTML template. Select an HTML card template to populate it from Excel.</div>'
            : "";
        }
        const status = document.getElementById("studentBatchPreviewStatus");
        if (status && this.state.templateMode === "paper") status.textContent = "Canvas template selected • batch printing requires an HTML card template";
        return;
      }

      if (this._previewTimer) clearTimeout(this._previewTimer);
      this._previewTimer = setTimeout(async () => {
        if (generation !== this._previewGeneration) return;
        try {
          host.innerHTML = '<div class="flex items-center justify-center min-h-[220px] text-sm text-slate-400">Generating live print preview…</div>';

          const layout = this.layout();
          const previewCount = Math.max(1, Math.min(layout.perPage, this.previewCardCount()));
          if (!this.state.rows.length) {
            if (generation !== this._previewGeneration) return;
            this.renderTemplatePreview();
            const status = document.getElementById("studentBatchPreviewStatus");
            if (status) status.textContent = "Template preview • import Excel data to populate cards";
            return;
          }

          const copies = Math.max(1, Number(this.state.copies) || 1);
          const previewRows = [];
          for (const rowData of this.state.rows) {
            for (let copy = 0; copy < copies && previewRows.length < previewCount; copy++) {
              previewRows.push(rowData);
            }
            if (previewRows.length >= previewCount) break;
          }

          const builtCards = [];
          for (const rowData of previewRows) {
            const result = await this.buildHtmlCard(rowData, { quality: "preview" });
            if (generation !== this._previewGeneration) return;
            builtCards.push(result.body);
          }
          if (generation !== this._previewGeneration) return;

          const maxPageWidth = Math.min(900, Math.max(420, host.clientWidth - 24));
          const pageScale = maxPageWidth / layout.sheet.w;
          const pageWidth = Math.round(layout.sheet.w * pageScale);
          const pageHeight = Math.round(layout.sheet.h * pageScale);
          const nativeCardWidth = Math.max(1, Math.round((Number(this.state.cardWidthMm) || 130) * 96 / 25.4));
          const nativeCardHeight = Math.max(1, Math.round((Number(this.state.cardHeightMm) || 60) * 96 / 25.4));

          const page = document.createElement("div");
          page.className = "student-batch-preview-page";
          page.style.cssText = [
            "position:relative","box-sizing:border-box","flex:none",
            "width:" + pageWidth + "px","height:" + pageHeight + "px",
            "margin:0 auto","background:#fff",
            "border:1px solid #cbd5e1","box-shadow:0 3px 12px rgba(15,23,42,.12)","overflow:hidden"
          ].join(";");

          for (let i = 0; i < builtCards.length; i++) {
            const slot = i;
            const col = slot % layout.cols;
            const row = Math.floor(slot / layout.cols);
            const cellXmm = Number(this.state.margin) + col * (layout.cellW + Number(this.state.gapX));
            const cellYmm = Number(this.state.margin) + row * (layout.cellH + Number(this.state.gapY));
            const xMm = cellXmm + (layout.cellW - layout.card.w) / 2;
            const yMm = cellYmm + (layout.cellH - layout.card.h) / 2;
            const xPx = xMm * pageScale;
            const yPx = yMm * pageScale;
            const cardWidthPx = layout.card.w * pageScale;
            const cardHeightPx = layout.card.h * pageScale;

            const frame = document.createElement("div");
            frame.className = "student-batch-preview-card";
            frame.style.backgroundColor = this.normalizeCardColor(this.state.cardBackground);
            frame.style.cssText = [
              "position:absolute","left:" + xPx + "px","top:" + yPx + "px",
              "width:" + cardWidthPx + "px","height:" + cardHeightPx + "px",
              "overflow:hidden","box-sizing:border-box","background:#fff"
            ].join(";");

            const cardStage = document.createElement("div");
            cardStage.style.cssText = [
              "position:absolute","left:0","top:0",
              "width:" + nativeCardWidth + "px","height:" + nativeCardHeight + "px",
              "transform-origin:top left",
              "transform:scaleX(" + (cardWidthPx / nativeCardWidth) + ") scaleY(" + (cardHeightPx / nativeCardHeight) + ")",
              "overflow:hidden",
              "background:" + this.normalizeCardColor(this.state.cardBackground)
            ].join(";");

            const style = document.createElement("style");
            style.textContent = this.state.htmlStyles;
            cardStage.appendChild(style);

            const clone = builtCards[i].cloneNode(true);
            this.sanitizePlaceholderImages(clone);
            this.proxyExternalPreviewImages(clone);
            cardStage.appendChild(clone);

            frame.appendChild(cardStage);
            const editPhotoButton=document.createElement("button");
            editPhotoButton.type="button";
            editPhotoButton.textContent="Edit photo";
            editPhotoButton.className="absolute right-1 top-1 z-20 rounded-md bg-slate-900/85 px-2 py-1 text-[10px] font-semibold text-white shadow";
            editPhotoButton.addEventListener("click",event=>{event.stopPropagation();this.openRowPhotoStudio(previewRows[i]);});
            frame.appendChild(editPhotoButton);
            page.appendChild(frame);
          }

          host.innerHTML = "";
          host.style.display = "flex";
          host.style.flexDirection = "column";
          host.style.alignItems = "stretch";
          host.style.justifyContent = "flex-start";
          host.appendChild(page);

          const info = document.createElement("div");
          info.className = "text-xs text-slate-500 text-center mt-2";
          info.textContent = "Live print preview • " + previewRows.length + " card" +
            (previewRows.length === 1 ? "" : "s") + " • Excel data integrated • " +
            this.state.orientation + " • " + this.state.sheetSize +
            " • " + layout.cols + " × " + layout.rows + " layout";
          host.appendChild(info);

          const status = document.getElementById("studentBatchPreviewStatus");
          if (status) status.textContent = "Live print preview • " + previewRows.length +
            " Excel record" + (previewRows.length === 1 ? "" : "s") + " • " +
            layout.cols + " × " + layout.rows + " • " + this.state.orientation;
        } catch (e) {
          if (generation !== this._previewGeneration) return;
          console.error("Student batch preview failed", e);
          host.innerHTML =
            '<div class="flex flex-col items-center justify-center min-h-[220px] text-sm text-red-500 text-center p-4">' +
            "<strong>Preview failed</strong><span class=\"mt-1\">" +
            escapeHtml(e.message || "Unable to render the template.") + "</span></div>";
        }
      }, 0);
    },

    async openRowPhotoStudio(row){
      if(!row)return;
      const field=(this.state.templateFields||[]).find(name=>this.isStudentPhotoField(name))||Object.keys(row).find(name=>this.isStudentPhotoField(name))||"photo";
      const source=await this.resolvePhoto(this.resolveValue(row,field),row,field);
      if(!source){this.notify("No student photo is mapped to this card. Check the Excel photo field or uploaded photo folder.","warning");return;}
      document.getElementById("joesIndividualPhotoStudio")?.remove();
      const overlay=document.createElement("div");overlay.id="joesIndividualPhotoStudio";overlay.className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 p-3";
      const panel=document.createElement("section");panel.className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white p-4 shadow-2xl";overlay.appendChild(panel);
      const heading=document.createElement("h2");heading.textContent="Individual Photo Studio";heading.className="text-base font-bold";panel.appendChild(heading);
      const subtitle=document.createElement("p");subtitle.textContent="AI face lighting and background correction. Manual brush edits affect this student only.";subtitle.className="mb-3 text-xs text-slate-500";panel.appendChild(subtitle);
      const layout=document.createElement("div");layout.className="grid min-h-0 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_240px]";panel.appendChild(layout);
      const stage=document.createElement("div");stage.className="relative flex min-h-[260px] items-center justify-center rounded-xl bg-slate-100 p-3";layout.appendChild(stage);
      const preview=document.createElement("img");preview.alt="Processed portrait";preview.className="block max-h-[65vh] max-w-full rounded-lg object-contain";stage.appendChild(preview);
      const canvas=document.createElement("canvas");canvas.className="absolute touch-none";canvas.style.pointerEvents="auto";stage.appendChild(canvas);
      const controls=document.createElement("aside");controls.className="space-y-3";layout.appendChild(controls);
      const status=document.createElement("p");status.dataset.photoStatus="true";status.className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600";status.textContent="Loading AI portrait models…";controls.appendChild(status);
      const background=document.createElement("select");background.className="w-full rounded-lg border p-2 text-xs";background.innerHTML="<option value=\"pure\">Pure white</option><option value=\"soft\" selected>Soft white</option><option value=\"warm\">Warm white</option>";controls.appendChild(background);
      const mode=document.createElement("select");mode.className="w-full rounded-lg border p-2 text-xs";mode.innerHTML="<option value=\"restore\">Restore person / hair</option><option value=\"remove\">Remove background</option>";controls.appendChild(mode);
      const radius=document.createElement("input");radius.type="range";radius.min="1";radius.max="10";radius.step=".5";radius.value="3.5";radius.className="w-full";controls.appendChild(radius);
      const radiusLabel=document.createElement("span");radiusLabel.className="text-xs text-slate-500";radiusLabel.textContent="Brush size 3.5%";controls.appendChild(radiusLabel);
      const actions=document.createElement("div");actions.className="grid grid-cols-2 gap-2";controls.appendChild(actions);
      const button=(label,fn,primary)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.className="rounded-lg border px-3 py-2 text-xs "+(primary?"bg-slate-900 text-white":"bg-white text-slate-700");b.addEventListener("click",fn);actions.appendChild(b);return b;};
      const strokes=[];let processed="",busy=false,drawing=false;
      const drawBrush=()=>{const rect=preview.getBoundingClientRect();if(!rect.width||!rect.height)return;const dpr=window.devicePixelRatio||1;canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);canvas.style.left=(preview.offsetLeft)+"px";canvas.style.top=(preview.offsetTop)+"px";canvas.style.width=rect.width+"px";canvas.style.height=rect.height+"px";const c=canvas.getContext("2d");c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,rect.width,rect.height);const r=Number(radius.value)/100*Math.min(rect.width,rect.height);for(const st of strokes){c.beginPath();c.arc(st.x*rect.width,st.y*rect.height,(st.radius||Number(radius.value)/100)*Math.min(rect.width,rect.height),0,Math.PI*2);c.fillStyle=st.mode==="remove"?"rgba(239,68,68,.35)":"rgba(16,185,129,.38)";c.fill();}};
      const render=async()=>{if(busy)return;busy=true;canvas.style.pointerEvents="none";status.textContent="AI is correcting lighting and background…";let completed=false;try{processed=await this.enhanceStudentPhoto(source,{quality:"preview",manualStrokes:strokes});preview.onload=drawBrush;preview.src=processed;completed=true;}catch(error){status.textContent="Processing failed; the original photo is unchanged.";console.warn(error);}finally{busy=false;canvas.style.pointerEvents="auto";if(completed)status.textContent="Automatic processing complete. Paint over any hair or background edges that need correction.";}};
      const getPoint=event=>{const r=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(event.clientY-r.top)/r.height))};};
      canvas.addEventListener("pointerdown",event=>{drawing=true;canvas.setPointerCapture(event.pointerId);const q=getPoint(event);strokes.push({...q,mode:mode.value,radius:Number(radius.value)/100});drawBrush();});
      canvas.addEventListener("pointermove",event=>{if(!drawing)return;const q=getPoint(event),last=strokes[strokes.length-1];if(!last||Math.hypot(q.x-last.x,q.y-last.y)>.004){strokes.push({...q,mode:mode.value,radius:Number(radius.value)/100});drawBrush();}});
      const finish=()=>{if(drawing){drawing=false;render();}};canvas.addEventListener("pointerup",finish);canvas.addEventListener("pointercancel",finish);
      radius.addEventListener("input",()=>{radiusLabel.textContent="Brush size "+radius.value+"%";drawBrush();});
      button("Undo stroke",()=>{strokes.pop();drawBrush();render();});
      button("Clear strokes",()=>{strokes.length=0;drawBrush();render();});
      background.addEventListener("change",()=>{this.state.photoEnhancement.backgroundMode=background.value;render();});
      const applyButton=document.createElement("button");applyButton.type="button";applyButton.textContent="Apply to card";applyButton.className="rounded-lg border px-3 py-2 text-xs bg-slate-900 text-white";applyButton.dataset.photoApply="true";actions.appendChild(applyButton);applyButton.onclick=async()=>{if(!processed)return;row.__photoOverrides=row.__photoOverrides||{};row.__photoOverrides[field]=processed;busy=true;status.textContent="Rendering full-resolution photo for printing…";try{const finalPhoto=await this.enhanceStudentPhoto(source,{quality:"export",manualStrokes:strokes});row.__photoOverrides[field]=finalPhoto;this.clearPhotoCache();overlay.remove();this.previewBatch();this.notify("Full-resolution photo correction applied to this student card.");}catch(error){status.textContent="Could not render the print-resolution photo. The original remains unchanged.";console.warn(error);}finally{busy=false;}};
      button("Use original",()=>{if(row.__photoOverrides)delete row.__photoOverrides[field];this.clearPhotoCache();overlay.remove();this.previewBatch();});
      const close=document.createElement("button");close.type="button";close.textContent="Close";close.className="mt-3 rounded-lg border px-3 py-2 text-xs";close.addEventListener("click",()=>overlay.remove());panel.appendChild(close);
      document.body.appendChild(overlay);await render();
    },
    previewCardCount() {
      const mode = String(document.querySelector('input[name="studentBatchMode"]:checked')?.value || document.getElementById("studentBatchMode")?.value || "cards").toLowerCase();
      if (mode === "single") return 1;
      if (mode === "filled") {
        const copies = Math.max(1, Number(this.state.copies) || 1);
        return Math.max(1, (this.state.rows.length || 1) * copies);
      }
      return Math.max(1, Number(this.state.cardsPerPage) || 1);
    },

    proxyExternalPreviewImages(root) {
      if (!root) return;

      root.querySelectorAll("img[src]").forEach(img => {
        const src = String(img.getAttribute("src") || "").trim();
        if (!/^https?:\/\//i.test(src)) return;
        if (/^https?:\/\/(?:quranhub1\.github\.io|localhost|127\.0\.0\.1|images\.weserv\.nl)(?::\d+)?\//i.test(src)) return;

        // The KSHS image server does not send CORS headers. The browser can
        // display the image in some contexts, but the preview/export pipeline
        // cannot reliably use it from GitHub Pages. Route external template
        // images through the same public image proxy used by PDF export.
        img.setAttribute(
          "src",
          "https://images.weserv.nl/?url=" + encodeURIComponent(src)
        );
        img.removeAttribute("crossorigin");
      });
    },

    renderTemplatePreview() {
      const host = document.getElementById("studentBatchPrintPreview");
      if (!host || this.state.templateMode !== "html") return;
      host.innerHTML = "";
      const parser = new DOMParser();
      const doc = parser.parseFromString(this.state.htmlText, "text/html");
      doc.querySelectorAll("script, iframe, object, embed").forEach(el => el.remove());
      const source = this.findHtmlCardRoot(doc);
      const wrapper = document.createElement("div");
      wrapper.className = "student-batch-preview-card";
      wrapper.style.backgroundColor = this.normalizeCardColor(this.state.cardBackground);
      wrapper.style.width = Math.min(260, Math.max(160, this.state.cardWidthMm * 2.4)) + "px";
      wrapper.style.height = (Math.min(260, Math.max(160, this.state.cardWidthMm * 2.4)) * this.state.cardHeightMm / this.state.cardWidthMm) + "px";
      const style = document.createElement("style");
      style.textContent = this.state.htmlStyles;
      wrapper.appendChild(style);
      // Preserve the selected template's actual root element. Moving only its
      // children loses root-level classes, inline sizing, borders and layout.
      const body = source.cloneNode(true);
      // Never allow literal template placeholders such as {{photo}} to become
      // browser requests like /{{photo}}. They are intentionally blank until
      // Excel/photo data is available.
      this.sanitizePlaceholderImages(body);
      this.proxyExternalPreviewImages(body);
      this.applyWatermark(body);
      body.style.margin = "0";
      body.style.boxSizing = "border-box";
      wrapper.appendChild(body);
      host.appendChild(wrapper);
    },


    batchValidationSummary() {
      const fields = this.state.templateFields || [];
      const rows = this.state.rows || [];
      const unmapped = fields.filter(field =>
        !this.isBadgeField(field) && !this.isStudentPhotoField(field) && !this.state.mapping[field]
      );
      const mappedTextFields = fields.filter(field =>
        !this.isBadgeField(field) && !this.isStudentPhotoField(field) && !!this.state.mapping[field]
      );
      const rowsWithMissingValues = new Set();
      let missingCells = 0;
      rows.forEach((row, rowIndex) => {
        mappedTextFields.forEach(field => {
          if (String(this.displayValue(row, field) ?? "").trim() === "") {
            missingCells++;
            rowsWithMissingValues.add(rowIndex + 1);
          }
        });
      });

      const photoFields = fields.filter(field => this.isStudentPhotoField(field));
      let rowsWithMissingPhotos = 0;
      if (photoFields.length && rows.length) {
        rows.forEach(row => {
          const embedded = !!row?.__embeddedPhoto;
          const hasPhoto = photoFields.some(field => {
            const header = this.state.mapping[field];
            const raw = header ? String(row?.[header] ?? "").trim() : "";
            if (!raw) return embedded;
            if (/^(data:|blob:|https?:\\/\\/)/i.test(raw)) return true;
            const clean = raw.split(/[\\\\/]/).pop().trim().toLowerCase();
            const stem = clean.replace(/\\.[^.]+$/, "");
            return embedded ||
              this.state.photoFiles.has(clean) ||
              this.state.photoFiles.has(stem) ||
              this.state.photoFilesNormalized.has(this.normalize(stem));
          });
          if (!hasPhoto) rowsWithMissingPhotos++;
        });
      }

      return {
        rowCount: rows.length,
        fieldCount: fields.length,
        unmapped,
        missingCells,
        rowsWithMissingValues: [...rowsWithMissingValues].slice(0, 5),
        missingValueRowCount: rowsWithMissingValues.size,
        photoFieldCount: photoFields.length,
        rowsWithMissingPhotos
      };
    },

    ensureBatchValidationPanel() {
      const modal = document.getElementById("studentBatchModal");
      if (!modal) return null;
      let panel = modal.querySelector("#studentBatchValidationPanel");
      if (!panel) {
        panel = document.createElement("section");
        panel.id = "studentBatchValidationPanel";
        panel.className = "mx-4 mb-4 rounded-xl border border-slate-200 bg-white p-4";
        panel.setAttribute("aria-live", "polite");
        panel.innerHTML = '<div class="flex items-center justify-between gap-3"><div class="text-sm font-semibold text-slate-800">Pre-generation check</div><span id="studentBatchValidationStatus" class="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">Waiting for data</span></div><div id="studentBatchValidationDetails" class="mt-2 text-xs text-slate-600">Load a template and spreadsheet to check the batch.</div>';
        const anchor = modal.querySelector("#studentBatchFields") || modal.querySelector("#studentBatchPrintPreview");
        if (anchor?.parentElement) anchor.parentElement.insertBefore(panel, anchor);
        else modal.appendChild(panel);
      }
      return panel;
    },

    renderBatchValidation() {
      const panel = this.ensureBatchValidationPanel();
      if (!panel) return;
      const summary = this.batchValidationSummary();
      const status = panel.querySelector("#studentBatchValidationStatus");
      const details = panel.querySelector("#studentBatchValidationDetails");
      if (!details || !status) return;

      const warnings = [];
      if (!summary.rowCount) warnings.push("Import a spreadsheet with student records.");
      if (!this.state.templateFile) warnings.push("Select a template before generating.");
      if (summary.unmapped.length) {
        warnings.push(summary.unmapped.length + " template field(s) are not mapped: " + summary.unmapped.slice(0, 4).join(", ") + (summary.unmapped.length > 4 ? "…" : ""));
      }
      if (summary.missingCells) {
        const rows = summary.rowsWithMissingValues.length
          ? " Example row(s): " + summary.rowsWithMissingValues.join(", ") + (summary.missingValueRowCount > summary.rowsWithMissingValues.length ? "…" : "") + "."
          : "";
        warnings.push(summary.missingCells + " mapped text value(s) are blank across " + summary.missingValueRowCount + " row(s)." + rows);
      }
      if (summary.photoFieldCount && summary.rowsWithMissingPhotos) {
        warnings.push(summary.rowsWithMissingPhotos + " row(s) may be missing a student photo. Confirm filenames or import a photo ZIP/folder.");
      }

      if (warnings.length) {
        status.textContent = summary.rowCount && this.state.templateFile ? "Review warnings" : "Needs setup";
        status.className = "rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-800";
        details.innerHTML = '<div class="mb-2 text-slate-500">' + summary.rowCount + " record(s) • " + summary.fieldCount + " detected template field(s)</div><ul class=\\"list-disc pl-5 space-y-1\\">" + warnings.map(warning => "<li>" + escapeHtml(warning) + "</li>").join("") + "</ul><p class=\\"mt-2 text-[10px] text-slate-400\\">This check identifies likely missing data; it does not guarantee that every template will render correctly.</p>";
      } else {
        status.textContent = "Ready to review";
        status.className = "rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-semibold text-emerald-800";
        details.innerHTML = '<div class="text-slate-600">' + summary.rowCount + " record(s) checked. No unmapped text fields or obvious missing values were detected.</div><p class=\\"mt-2 text-[10px] text-slate-400\\">Preview a few records before exporting. Photo matching is filename-based and should be visually confirmed.</p>";
      }
    },

    refresh() {
      const fileEl = document.getElementById("studentBatchTemplateName");
      const excelEl = document.getElementById("studentBatchExcelName");
      const countEl = document.getElementById("studentBatchCount");
      const layoutEl = document.getElementById("studentBatchLayout");
      const fieldsEl = document.getElementById("studentBatchFields");
      const sizeEl = document.getElementById("studentBatchCardSize");
      const photoEl = document.getElementById("studentBatchPhotoName");
      this.ensurePhotoZipControls();
      this.renderBatchValidation();
      this.ensureWatermarkControls();
      this.ensurePhotoEnhancementControls();
      this.ensurePhotoManualControls();

      const bgInput = document.getElementById("studentBatchCardBackground");
      const bgHexInput = document.getElementById("studentBatchCardBackgroundHex");
      const bgValue = this.normalizeCardColor(this.state.cardBackground);
      if (bgInput && bgInput.value !== bgValue) bgInput.value = bgValue;
      if (bgHexInput && bgHexInput.value.toLowerCase() !== bgValue) bgHexInput.value = bgValue;

      if (fileEl) fileEl.textContent = this.state.templateName || "No template selected";
      if (excelEl) excelEl.textContent = this.state.rows.length ? "Excel data loaded" : "No Excel file selected";
      if (countEl) countEl.textContent = String(this.state.rows.length);
      if (photoEl) photoEl.textContent = this.state.photoFiles.size ? "Photo folder indexed" : "No photo folder (optional)";
      this.renderBadgePreview();
      if (sizeEl) sizeEl.textContent = (Number(this.state.cardWidthMm).toFixed(1) + " × " + Number(this.state.cardHeightMm).toFixed(1) + " mm");

      const l = this.layout();
      if (layoutEl) layoutEl.textContent = l.cols + " × " + l.rows + " = " + l.perPage + " cards/page • " + this.state.orientation + " • " + this.state.resolution + " DPI";

      if (fieldsEl) this.renderFieldMapping(fieldsEl);

      const optionalUnmappedFields = this.state.templateFields.filter(field =>
        !this.isBadgeField(field) && !this.isStudentPhotoField(field) && !this.state.mapping[field]
      );
      const batchReady =
        !!this.state.rows.length &&
        !!this.state.templateFile;



      const generate = document.getElementById("studentBatchGenerate");
      if (generate) {
        // Badge/logo upload is optional. A selected template may already contain
        // its own logo, or the badge field may intentionally remain empty.
        generate.disabled = !batchReady;
        generate.title = optionalUnmappedFields.length
          ? "Unmapped template fields will be left blank."
          : "";
      }

      const print = document.getElementById("studentBatchPrint");
      if (print) {
        print.disabled = !batchReady;
        print.title = optionalUnmappedFields.length
          ? "Unmapped template fields will be left blank."
          : "";
      }

      if (this.state.templateMode === "html") this.previewBatch();
    },

    async print() {
      if (!this.state.rows.length || !this.state.templateFile || !this.state.templateFields.length) {
        Utils.toast("Select an HTML template and Excel data first.", "error");
        return;
      }

      const button = document.getElementById("studentBatchPrint");
      const oldHtml = button ? button.innerHTML : "";
      if (button) {
        button.disabled = true;
        button.innerHTML = '<i class="ph ph-spinner animate-spin mr-1"></i> Preparing...';
      }

      const layout = this.layout();
      const copies = Math.max(1, Number(this.state.copies) || 1);
      const totalCards = this.state.rows.length * copies;
      const totalPages = Math.max(1, Math.ceil(totalCards / layout.perPage));
      const sheet = layout.sheet;
      const nativeW = Math.max(1, Math.round((Number(this.state.cardWidthMm) || 130) * 96 / 25.4));
      const nativeH = Math.max(1, Math.round((Number(this.state.cardHeightMm) || 60) * 96 / 25.4));

      let iframe = null;

      try {
        App.ui.showLoading("Preparing batch print...");

        // Create the print frame while still inside the user click event. This
        // avoids popup/print-dialog blocking after the asynchronous card build.
        iframe = document.createElement("iframe");
        iframe.id = "student-batch-print-iframe";
        iframe.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none;";
        document.body.appendChild(iframe);

        const printDoc = iframe.contentWindow.document;
        printDoc.open();
        printDoc.write(
          "<!doctype html><html><head><meta charset=\"utf-8\"><title>Student Batch Print</title></head><body></body></html>"
        );
        printDoc.close();

        const style = printDoc.createElement("style");
        style.textContent = [
          "@page{size:" + sheet.w + "mm " + sheet.h + "mm;margin:0;}",
          "html,body{margin:0!important;padding:0!important;width:" + sheet.w + "mm;background:#fff;}",
          "body{display:block!important;}",
          ".student-batch-print-page{position:relative;box-sizing:border-box;width:" + sheet.w + "mm;height:" + sheet.h + "mm;overflow:hidden;background:#fff;break-after:page;page-break-after:always;}",
          ".student-batch-print-page:last-child{break-after:auto;page-break-after:auto;}",
          ".student-batch-print-frame{position:absolute;overflow:hidden;box-sizing:border-box;background:" + this.normalizeCardColor(this.state.cardBackground) + ";}",
          ".student-batch-print-stage{position:absolute;left:0;top:0;transform-origin:top left;overflow:hidden;}",
          "@media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}",
          this.state.htmlStyles || ""
        ].join("\n");
        printDoc.head.appendChild(style);

        const waitForImages = async root => {
          const images = Array.from(root.querySelectorAll("img"));
          await Promise.all(images.map(img => new Promise(resolve => {
            if (img.complete) {
              resolve();
              return;
            }
            const done = () => {
              img.removeEventListener("load", done);
              img.removeEventListener("error", done);
              resolve();
            };
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 5000);
          })));
        };

        // Copies of the same student are adjacent. Build/export their source
        // image once and clone the prepared DOM for subsequent copies.
        let cachedBuiltRowIndex = -1;
        let cachedBuilt = null;
        for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
          const page = printDoc.createElement("div");
          page.className = "student-batch-print-page";

          const startCard = pageIndex * layout.perPage;
          const endCard = Math.min(totalCards, startCard + layout.perPage);

          for (let cardNumber = startCard; cardNumber < endCard; cardNumber++) {
            const sourceRowIndex = Math.floor(cardNumber / copies);
            if (sourceRowIndex !== cachedBuiltRowIndex) {
              cachedBuilt = await this.buildHtmlCard(this.state.rows[sourceRowIndex]);
              await this.prepareExportImages(cachedBuilt.body);
              cachedBuiltRowIndex = sourceRowIndex;
            }
            const built = cachedBuilt;

            const slot = cardNumber % layout.perPage;
            const col = slot % layout.cols;
            const row = Math.floor(slot / layout.cols);
            const cellX = Number(this.state.margin) + col * (layout.cellW + Number(this.state.gapX));
            const cellY = Number(this.state.margin) + row * (layout.cellH + Number(this.state.gapY));
            const xMm = cellX + (layout.cellW - layout.card.w) / 2;
            const yMm = cellY + (layout.cellH - layout.card.h) / 2;

            const frame = printDoc.createElement("div");
            frame.className = "student-batch-print-frame";
            frame.style.left = xMm + "mm";
            frame.style.top = yMm + "mm";
            frame.style.width = layout.card.w + "mm";
            frame.style.height = layout.card.h + "mm";

            const stage = printDoc.createElement("div");
            stage.className = "student-batch-print-stage";
            stage.style.backgroundColor = this.normalizeCardColor(this.state.cardBackground);
            stage.style.width = nativeW + "px";
            stage.style.height = nativeH + "px";
            stage.style.transform =
              "scaleX(" + ((layout.card.w * 96 / 25.4) / nativeW) + ") " +
              "scaleY(" + ((layout.card.h * 96 / 25.4) / nativeH) + ")";

            const cardClone = built.body.cloneNode(true);
            this.sanitizePlaceholderImages(cardClone);
            stage.appendChild(printDoc.importNode(cardClone, true));
            frame.appendChild(stage);
            page.appendChild(frame);

            if ((cardNumber + 1) % Math.max(1, Math.floor(totalCards / 10)) === 0 || cardNumber + 1 === totalCards) {
              App.ui.showLoading("Preparing print card " + (cardNumber + 1) + " of " + totalCards + "...");
            }
          }

          printDoc.body.appendChild(page);
        }

        await waitForImages(printDoc.body);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

        // Print the fully rendered batch, not the editor canvas.
        iframe.contentWindow.focus();
        iframe.contentWindow.print();

        Utils.toast("Print prepared: " + totalCards + " cards on " + totalPages + " pages.");
        return true;
      } catch (e) {
        console.error("Student batch print failed", e);
        Utils.toast("Batch print failed: " + (e.message || "Unable to prepare print."), "error");
        return false;
      } finally {
        App.ui.hideLoading();
        if (iframe) {
          setTimeout(() => {
            try { iframe.remove(); } catch (_) {}
          }, 1500);
        }
        if (button) {
          button.disabled = false;
          button.innerHTML = oldHtml;
        }
      }
    },

    async generate() {
      if (!this.state.rows.length || !this.state.templateFile) {
        Utils.toast("Select an HTML template and Excel data first.", "error");
        return;
      }
      const qualityReports = this.state.photoQualityReports || [];
      const flaggedPhotos = qualityReports.filter(item => item.warnings.length);
      if (qualityReports.length) {
        this.notify("Photo quality review: " + qualityReports.length + " checked, " + flaggedPhotos.length + " flagged. Review the batch photo panel and card previews before printing.", flaggedPhotos.length ? "warning" : "success");
      }

      // Badge upload is optional. Keep the template's existing badge/logo when
      // no custom PNG has been selected, or leave the badge slot empty when the
      // template uses an empty placeholder.
      const layout = this.layout();
      const copies = Math.max(1, Number(this.state.copies) || 1);
      const totalCards = this.state.rows.length * copies;
      const totalPages = Math.ceil(totalCards / layout.perPage);
      const pdf = new window.jspdf.jsPDF({
        orientation: layout.sheet.w > layout.sheet.h ? "l" : "p",
        unit: "mm",
        format: [layout.sheet.w, layout.sheet.h],
        compress: true,
      });

      const originalIndex = App.state.currentDataIndex || 0;
      const originalSheet = App.state.dataSource.currentSheet;
      const originalOnly = App.state.printCurrentOnly;
      const oldData = App.state.dataSource.data;
      const oldHeaders = App.state.dataSource.headers;
      const oldActive = App.state.dataSource.isActive;

      try {
        App.ui.showLoading("Preparing HTML batch...");
        let cardNumber = 0;

        for (let rowIndex = 0; rowIndex < this.state.rows.length; rowIndex++) {
          // Render each student's card once regardless of the number of copies.
          const canvas = this.state.templateMode === "html"
            ? await this.renderHtmlCard(this.state.rows[rowIndex])
            : await this.renderPaperCard(rowIndex);
          const image = canvas.toDataURL("image/png", 1);
          const imageAlias = "joes-student-row-" + rowIndex;

          for (let copy = 0; copy < copies; copy++) {
            if (cardNumber > 0 && cardNumber % layout.perPage === 0) {
              pdf.addPage([layout.sheet.w, layout.sheet.h], layout.sheet.w > layout.sheet.h ? "l" : "p");
            }

            const slot = cardNumber % layout.perPage;
            const col = slot % layout.cols;
            const row = Math.floor(slot / layout.cols);
            const cellX = Number(this.state.margin) + col * (layout.cellW + Number(this.state.gapX));
            const cellY = Number(this.state.margin) + row * (layout.cellH + Number(this.state.gapY));
            const x = cellX + (layout.cellW - layout.card.w) / 2;
            const y = cellY + (layout.cellH - layout.card.h) / 2;
            pdf.addImage(image, "PNG", x, y, layout.card.w, layout.card.h, imageAlias, "FAST");
            cardNumber++;
            if (cardNumber === 1 || cardNumber % Math.max(1, Math.floor(totalCards / 20)) === 0 || cardNumber === totalCards) {
              App.ui.showLoading("Generating card " + cardNumber + " of " + totalCards + "...");
            }
          }

          // Release the working canvas after jsPDF has copied the pixel data.
          canvas.width = 0;
          canvas.height = 0;
        }

        const safeName = (this.state.templateName || "student_cards")
          .replace(/\.(html?|paper)$/i, "")
          .replace(/[^a-z0-9_-]+/gi, "_");
        pdf.save(safeName + "_batch_" + new Date().toISOString().slice(0, 10) + ".pdf");
        Utils.toast("Batch complete: " + totalCards + " cards on " + totalPages + " pages.");
        return true;
      } catch (e) {
        console.error(e);
        Utils.toast("Batch generation failed: " + e.message, "error");
        return false;
      } finally {
        App.state.dataSource.data = oldData;
        App.state.dataSource.headers = oldHeaders;
        App.state.dataSource.isActive = oldActive;
        App.state.printCurrentOnly = originalOnly;
        if (this.state.templateMode === "paper") await App.dataSource.renderPage(originalIndex);
        App.ui.hideLoading();
      }
    },

    async renderPaperCard(studentIndex) {
      const oldData = App.state.dataSource.data;
      const oldHeaders = App.state.dataSource.headers;
      const oldActive = App.state.dataSource.isActive;
      App.state.dataSource.data = this.state.rows;
      App.state.dataSource.headers = this.state.headers;
      App.state.dataSource.isActive = true;
      App.state.dataSource.currentSheet = "Batch";
      await App.dataSource.renderPage(studentIndex);
      const exportCanvas = await App.io._getExportCanvas();
      exportCanvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
      const image = document.createElement("canvas");
      image.width = exportCanvas.getWidth() * 2;
      image.height = exportCanvas.getHeight() * 2;
      image.getContext("2d").drawImage(exportCanvas.lowerCanvasEl, 0, 0, image.width, image.height);
      this.applyWatermarkToCanvas(image);
      exportCanvas.dispose();
      App.state.dataSource.data = oldData;
      App.state.dataSource.headers = oldHeaders;
      App.state.dataSource.isActive = oldActive;
      return image;
    },

    cleanupPreview() {
      const host = document.getElementById("studentBatchPrintPreview");
      if (host) host.innerHTML = "";
    },
  };

  function columnName(index) {
    let n = Number(index) + 1;
    let out = "";
    while (n > 0) {
      const r = (n - 1) % 26;
      out = String.fromCharCode(65 + r) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function fileNameSafe(name) {
    return String(name || "").replace(/[^a-z0-9_.-]+/gi, "_");
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.addEventListener("joes-studio-shared-assets-updated", () => {
    Batch.state.existingLogosLoaded = false;
    Batch.state.existingTemplatesLoaded = false;
    if (!document.getElementById("studentBatchModal")?.classList.contains("hidden")) {
      Batch.loadExistingLogoOptions();
      Batch.loadExistingTemplateOptions();
    }
  });

  window.addEventListener("message", async (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data || {};
    if (data.type !== "JOES_STUDIO_LOAD_BATCH_TEMPLATE") return;
    const url = String(data.url || "");
    const name = String(data.name || "Selected template");
    let parsedUrl;
    try { parsedUrl = new URL(url, window.location.href); } catch (_) {}
    const repositoryTemplate = parsedUrl && parsedUrl.origin === window.location.origin && /^\/templates\/[a-z0-9_ %.-]+\.(?:html?|json|paper)$/i.test(parsedUrl.pathname);
    const sharedTemplate = parsedUrl && /^([a-z0-9-]+\.)*blob\.vercel-storage\.com$/i.test(parsedUrl.hostname) && /^\/assets\/templates\//i.test(parsedUrl.pathname) && /\.(?:html?|json|paper)$/i.test(parsedUrl.pathname);
    if (!repositoryTemplate && !sharedTemplate) {
      Batch.notify("That template path is not allowed.", "error");
      return;
    }
    try {
      Batch.open();
      Batch.showLoading("Loading " + name + "...");
      const response = await fetch(url, { cache: "no-cache" });
      if (!response.ok) throw new Error("Template file HTTP " + response.status);
      const content = await response.text();
      await Batch.loadTemplate({ name: name + (url.match(/\.(html?|json|paper)$/i)?.[0] || ""), text: async () => content });
      Batch.hideLoading();
    } catch (error) {
      Batch.hideLoading();
      console.error("Template handoff failed", error);
      Batch.notify("Could not load " + name + ": " + (error.message || ""), "error");
    }
  });
  window.JoesStudentBatch = Batch;
  window.addEventListener("load", () => {
    document.getElementById("studentBatchGenerate")?.addEventListener("click", event => {
      event.preventDefault();
      Batch.generate();
    });
    document.getElementById("studentBatchPrint")?.addEventListener("click", event => {
      event.preventDefault();
      Batch.print();
    });
    document.getElementById("studentBatchExistingLogo")?.addEventListener("change", e => {
      const button = document.getElementById("studentBatchLoadExistingLogo");
      if (button) button.disabled = !e.target.value;
    });
    document.getElementById("studentBatchLoadExistingLogo")?.addEventListener("click", () => Batch.loadExistingLogo());
    document.getElementById("studentBatchExistingTemplate")?.addEventListener("change", e => {
      const button = document.getElementById("studentBatchLoadExistingTemplate");
      if (button) button.disabled = !e.target.value;
    });
    document.getElementById("studentBatchLoadExistingTemplate")?.addEventListener("click", () => Batch.loadExistingTemplate());
    document.getElementById("studentBatchTemplateInput")?.addEventListener("change", async e => {
      const file = e.target.files?.[0]; if (!file) return;
      await Batch.loadTemplate(file);
      if (Batch.state.templateFile === file) {
        try { await Batch.uploadSharedAsset(file, "template"); Batch.notify("Template saved to the shared Joes Studio library."); }
        catch (error) { Batch.notify("Template loaded, but shared saving failed: " + error.message, "error"); }
      }
    });
    document.getElementById("studentBatchExcelInput")?.addEventListener("change", e => Batch.loadExcel(e.target.files[0]));
    document.getElementById("studentBatchPhotoInput")?.addEventListener("change", e => Batch.loadPhotos(e.target.files));
    document.getElementById("studentBatchBadgeInput")?.addEventListener("change", async e => {
      const file = e.target.files?.[0]; if (!file) return;
      await Batch.loadBadge(file);
      if (Batch.state.badgeFile && Batch.state.badgeDataUrl) {
        try { await Batch.uploadSharedAsset(Batch.state.badgeFile || file, "logo"); Batch.notify("Logo saved to the shared Joes Studio library."); }
        catch (error) { Batch.notify("Logo loaded for this batch, but shared saving failed: " + error.message, "error"); }
      }
    });
    document.getElementById("studentBatchOrientation")?.addEventListener("change", e => { Batch.state.orientation = e.target.value; Batch.refresh(); });
    document.getElementById("studentBatchCardsPerPage")?.addEventListener("input", e => { Batch.state.cardsPerPage = Math.max(1, Number(e.target.value) || 1); Batch.refresh(); });
    document.getElementById("studentBatchResolution")?.addEventListener("change", e => { Batch.state.resolution = Number(e.target.value) || 300; Batch.refresh(); });
    Batch.syncPhotoManualControls();
    document.getElementById("studentBatchCardBackground")?.addEventListener("input", e => {
      Batch.setCardBackground(e.target.value);
    });
    document.getElementById("studentBatchCardBackgroundHex")?.addEventListener("change", e => {
      Batch.setCardBackground(e.target.value);
    });
    ["studentBatchSheetSize", "studentBatchMargin", "studentBatchGapX", "studentBatchGapY", "studentBatchCopies"].forEach(id => {
      document.getElementById(id)?.addEventListener("input", () => {
        const keyMap = {
          studentBatchMargin: "margin",
          studentBatchGapX: "gapX",
          studentBatchGapY: "gapY",
          studentBatchCopies: "copies"
        };
        if (id === "studentBatchSheetSize") Batch.state.sheetSize = document.getElementById(id).value;
        else if (keyMap[id]) Batch.state[keyMap[id]] = Number(document.getElementById(id).value);
        Batch.refresh();
      });
    });
    Batch.refresh();
    Batch.previewBatch();
  });
})();