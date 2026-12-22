/* Joes Studio export presets. Premium actions are re-authorized by the API. */
(function () {
  "use strict";
  const STORAGE_KEY = "joesStudioExportPresetsV2";
  const API_BASE = String(window.JOES_STUDIO_API_BASE || "").trim().replace(/\/+$/, "");
  const BUILT_INS = [
    { id: "standard-a4-landscape", name: "Standard A4 · Landscape · 4/page", premium: false, settings: { sheetSize: "A4", orientation: "landscape", cardsPerPage: 4, resolution: 300 } },
    { id: "dense-a4-landscape", name: "High-density A4 · Landscape · 8/page", premium: true, settings: { sheetSize: "A4", orientation: "landscape", cardsPerPage: 8, resolution: 300 } },
    { id: "photo-a4-landscape", name: "Photo-quality A4 · Landscape · 4/page · 600 DPI", premium: true, settings: { sheetSize: "A4", orientation: "landscape", cardsPerPage: 4, resolution: 600 } },
    { id: "letter-landscape", name: "US Letter · Landscape · 4/page", premium: true, settings: { sheetSize: "Letter", orientation: "landscape", cardsPerPage: 4, resolution: 300 } },
    { id: "a4-portrait", name: "A4 · Portrait · 4/page", premium: true, settings: { sheetSize: "A4", orientation: "portrait", cardsPerPage: 4, resolution: 300 } }
  ];
  const batch = () => window.JoesStudentBatch;
  const token = () => window.JoesStudioMonetization?.getAccessToken?.() || "";

  function notify(message, type) {
    if (window.Utils?.toast) window.Utils.toast(message, type || "info");
    else if (type === "error") window.alert(message);
  }

  async function authorize(payload) {
    const accessToken = token();
    if (!accessToken) throw new Error("Sign in before using export presets.");
    const response = await fetch(API_BASE + "/api/export-presets", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.allowed !== true) throw new Error(data.error || "Your plan does not allow this export preset.");
    return data;
  }

  function saved() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(value)) return [];
      return value.filter(item => item && typeof item.name === "string" && item.name.length <= 48 && validSettings(item.settings)).slice(0, 8);
    } catch (_) { return []; }
  }

  function validSettings(settings) {
    return !!settings && ["A4", "A3", "A5", "B4", "B5", "Letter", "Legal"].includes(settings.sheetSize) &&
      ["portrait", "landscape"].includes(settings.orientation) &&
      Number.isInteger(Number(settings.cardsPerPage)) && Number(settings.cardsPerPage) >= 1 && Number(settings.cardsPerPage) <= 40 &&
      [150, 200, 300, 600].includes(Number(settings.resolution));
  }

  function currentSettings() {
    const b = batch();
    if (!b) throw new Error("Open Student Batch before saving a preset.");
    return {
      sheetSize: String(b.state.sheetSize || "A4"),
      orientation: b.state.orientation === "landscape" ? "landscape" : "portrait",
      cardsPerPage: Math.min(40, Math.max(1, Number(b.state.cardsPerPage) || 4)),
      resolution: [150, 200, 300, 600].includes(Number(b.state.resolution)) ? Number(b.state.resolution) : 300
    };
  }

  function applySettings(settings) {
    const b = batch();
    if (!b) throw new Error("Open Student Batch first, then apply the export preset.");
    if (!validSettings(settings)) throw new Error("This preset contains invalid print settings.");
    b.state.sheetSize = settings.sheetSize;
    b.state.orientation = settings.orientation;
    b.state.cardsPerPage = Number(settings.cardsPerPage);
    b.state.resolution = Number(settings.resolution);
    const controls = {
      studentBatchSheetSize: settings.sheetSize,
      studentBatchOrientation: settings.orientation,
      studentBatchCardsPerPage: settings.cardsPerPage,
      studentBatchResolution: settings.resolution
    };
    Object.entries(controls).forEach(([id, value]) => {
      const control = document.getElementById(id);
      if (control) control.value = String(value);
    });
    b.refresh?.();
    b.previewBatch?.();
    notify("Export preset applied. Check the print preview before generating the PDF.");
  }

  function markup() {
    return '<section id="jsmExportPresets" class="mx-4 mb-4 rounded-xl border border-slate-200 bg-white p-4">' +
      '<div class="flex flex-wrap items-start justify-between gap-3"><div><h3 class="text-sm font-semibold text-slate-800">Export presets</h3>' +
      '<p class="mt-1 text-xs text-slate-500">Apply a print profile, then review card fit and page layout in the preview.</p></div>' +
      '<span id="jsmExportPresetTier" class="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">Checking plan…</span></div>' +
      '<div class="mt-3 flex flex-col gap-2 sm:flex-row"><select id="jsmExportPresetSelect" class="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"></select>' +
      '<button id="jsmExportPresetApply" type="button" class="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">Apply preset</button></div>' +
      '<div id="jsmExportPresetPremiumNote" class="mt-2 hidden text-xs text-amber-700">This preset requires an active Pro, Business or Institution plan. Authorization is checked by the server.</div>' +
      '<div class="mt-3 flex flex-col gap-2 sm:flex-row"><input id="jsmExportPresetName" maxlength="48" class="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs" placeholder="Name current settings (paid plans)" />' +
      '<button id="jsmExportPresetSave" type="button" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700">Save custom preset</button></div>' +
      '<p class="mt-2 text-[10px] text-slate-500">Up to 8 custom presets are saved in this browser only; they do not sync across devices.</p></section>';
  }

  async function attach() {
    const modal = document.getElementById("studentBatchModal");
    if (!modal || !batch() || modal.querySelector("#jsmExportPresets")) return;
    const wrapper = document.createElement("div");
    wrapper.innerHTML = markup();
    const panel = wrapper.firstElementChild;
    const anchor = modal.querySelector("#studentBatchManualEnhancementPanel") ||
      modal.querySelector("#studentBatchPhotoEnhancementPanel") ||
      modal.querySelector("#studentBatchWatermarkPanel") ||
      modal.querySelector("#studentBatchFields");
    if (anchor) anchor.insertAdjacentElement("beforebegin", panel);
    else modal.appendChild(panel);

    const select = panel.querySelector("#jsmExportPresetSelect");
    const note = panel.querySelector("#jsmExportPresetPremiumNote");
    const saveButton = panel.querySelector("#jsmExportPresetSave");
    let premiumAllowed = false;

    function options() {
      return [...BUILT_INS, ...saved().map((preset, index) => ({ id: "saved-" + index, name: preset.name, premium: true, savedPreset: true, settings: preset.settings }))];
    }
    function renderOptions() {
      const previous = select.value;
      select.replaceChildren();
      options().forEach(preset => {
        const option = document.createElement("option");
        option.value = preset.id;
        option.textContent = preset.premium && !premiumAllowed ? "🔒 " + preset.name : preset.name;
        select.appendChild(option);
      });
      if (options().some(preset => preset.id === previous)) select.value = previous;
      const selected = options().find(preset => preset.id === select.value);
      note.classList.toggle("hidden", !selected?.premium || premiumAllowed);
      saveButton.disabled = !premiumAllowed;
      panel.querySelector("#jsmExportPresetName").disabled = !premiumAllowed;
    }

    async function refreshAccess() {
      try {
        const result = await authorize({ action: "check" });
        premiumAllowed = result.premium_allowed === true;
        panel.querySelector("#jsmExportPresetTier").textContent = premiumAllowed ? String(result.plan || "PAID").toUpperCase() + " PLAN" : "FREE PLAN";
      } catch (_) {
        premiumAllowed = false;
        panel.querySelector("#jsmExportPresetTier").textContent = token() ? "PLAN CHECK REQUIRED" : "SIGN IN REQUIRED";
      }
      renderOptions();
    }

    select.addEventListener("change", renderOptions);
    panel.querySelector("#jsmExportPresetApply").addEventListener("click", async () => {
      const preset = options().find(item => item.id === select.value);
      if (!preset) return;
      try {
        const result = await authorize({ action: "apply", preset_id: preset.savedPreset ? "custom" : preset.id, settings: preset.settings });
        applySettings(result.settings);
      } catch (error) {
        note.classList.remove("hidden");
        notify(error.message, "error");
        if (/plan|sign in|institution/i.test(error.message)) window.JoesStudioMonetization?.open?.();
      }
    });
    saveButton.addEventListener("click", async () => {
      const name = panel.querySelector("#jsmExportPresetName").value.trim().slice(0, 48);
      if (!name) return notify("Enter a name for this preset.", "error");
      const presets = saved();
      if (presets.length >= 8) return notify("You can save up to 8 custom presets in this browser.", "error");
      try {
        const result = await authorize({ action: "save_custom", name, settings: currentSettings() });
        presets.push({ name: result.name, settings: result.settings });
        localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
        panel.querySelector("#jsmExportPresetName").value = "";
        renderOptions();
        select.value = "saved-" + (presets.length - 1);
        renderOptions();
        notify("Custom export preset saved on this device.");
      } catch (error) {
        notify(error.message, "error");
        if (/plan|sign in|institution/i.test(error.message)) window.JoesStudioMonetization?.open?.();
      }
    });

    await refreshAccess();
    window.addEventListener("focus", refreshAccess);
  }

  function init() {
    attach();
    const observer = new MutationObserver(() => attach());
    observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
