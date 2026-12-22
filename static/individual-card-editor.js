/* Individual-card editor. Every save and edited export is authorized by the server. */
(function () {
  "use strict";

  const PANEL_ID = "jsmIndividualCardEditor";
  const API_BASE = String(window.JOES_STUDIO_API_BASE || "").trim().replace(/\/+$/, "");

  function toast(message, type) {
    if (window.Utils?.toast) window.Utils.toast(message, type || "");
    else if (type === "error") window.alert(message);
  }

  function sessionToken() {
    return window.JoesStudioMonetization?.getAccessToken?.() || "";
  }

  async function authorize(payload) {
    const token = sessionToken();
    if (!token) throw new Error("Sign in to use the individual card editor.");
    const response = await fetch(API_BASE + "/api/card-editor", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token
      },
      body: JSON.stringify(payload),
      cache: "no-store"
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.allowed !== true) {
      throw new Error(data.error || "Your plan does not allow individual card editing.");
    }
    return data;
  }

  function accessSnapshot() {
    const status = window.JoesStudioMonetization?.status?.() || {};
    const subscription = status.subscription || {};
    const expiry = subscription.expires_at ? Date.parse(subscription.expires_at) : Infinity;
    const paid = !!status.is_admin || !!status.entitlements?.active ||
      (subscription.plan && subscription.plan !== "free" &&
        subscription.status === "active" && expiry > Date.now());
    const role = status.team?.role || status.team_role || null;
    const roleAllowed = !status.team || status.team.active !== false
      ? (!role || ["owner", "admin", "editor"].includes(role))
      : false;
    return { paid, roleAllowed, signedIn: !!sessionToken() };
  }

  function attach() {
    const modal = document.getElementById("studentBatchModal");
    const batch = window.JoesStudentBatch;
    if (!modal || !batch || modal.querySelector("#" + PANEL_ID)) return;

    const panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.className = "mx-4 mb-4 rounded-xl border border-indigo-200 bg-white p-4";
    panel.innerHTML =
      '<div class="flex flex-wrap items-start justify-between gap-2"><div><h3 class="text-sm font-semibold text-slate-800">Individual card editor</h3><p class="mt-1 text-xs text-slate-500">Edit one student record without changing the others, then regenerate the PDF.</p></div><span id="jsmCardEditBadge" class="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">Plan check</span></div>' +
      '<div id="jsmCardEditLocked" class="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Sign in with an active Pro, Business or Institution plan to edit individual cards. Institution viewers have read-only access.</div>' +
      '<div id="jsmCardEditControls" class="mt-3 hidden space-y-3"><label class="block text-xs font-medium text-slate-600">Select card / student<select id="jsmCardEditRow" class="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"></select></label><div id="jsmCardEditFields" class="grid grid-cols-1 gap-3 sm:grid-cols-2"></div><div class="flex flex-wrap gap-2"><button id="jsmCardEditSave" type="button" class="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white">Save this card</button><button id="jsmCardEditReset" type="button" class="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">Discard unsaved changes</button><button id="jsmCardEditGenerate" type="button" class="rounded-lg border border-indigo-200 px-4 py-2 text-xs font-semibold text-indigo-700">Save &amp; regenerate PDF</button></div><p class="text-[10px] text-slate-500">Changes apply to this in-memory batch only. The original spreadsheet is not modified. Re-export to update the PDF.</p></div>';

    const anchor = modal.querySelector("#studentBatchWatermarkPanel") || modal.querySelector("#studentBatchFields");
    if (anchor?.parentElement) anchor.parentElement.insertBefore(panel, anchor);
    else modal.appendChild(panel);

    const rowSelect = panel.querySelector("#jsmCardEditRow");
    const fields = panel.querySelector("#jsmCardEditFields");
    const saveButton = panel.querySelector("#jsmCardEditSave");
    const generateButton = panel.querySelector("#jsmCardEditGenerate");

    function renderFields() {
      fields.replaceChildren();
      const rowIndex = Number(rowSelect.value);
      const row = batch.state.rows?.[rowIndex];
      if (!row) {
        const note = document.createElement("p");
        note.className = "text-xs text-slate-500";
        note.textContent = "Load a spreadsheet to edit individual cards.";
        fields.appendChild(note);
        return;
      }

      const headers = (batch.state.headers || Object.keys(row)).filter(key =>
        typeof key === "string" && !key.startsWith("__")
      );
      headers.forEach(key => {
        const label = document.createElement("label");
        label.className = "block text-xs font-medium text-slate-600";
        label.appendChild(document.createTextNode(key));
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 500;
        input.autocomplete = "off";
        input.className = "mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800";
        input.dataset.field = key;
        input.value = String(row[key] ?? "");
        label.appendChild(input);
        fields.appendChild(label);
      });
    }

    function renderRows() {
      const current = Number(rowSelect.value || 0);
      rowSelect.replaceChildren();
      const rows = batch.state.rows || [];
      const headers = batch.state.headers || [];
      const nameKey = headers.find(header => /^(name|full name|student name)$/i.test(header)) || headers[0];
      rows.forEach((row, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        const name = nameKey ? String(row?.[nameKey] || "") : "";
        option.textContent = (index + 1) + ". " + (name || "Card " + (index + 1)).slice(0, 90);
        rowSelect.appendChild(option);
      });
      if (rows.length) rowSelect.value = String(Math.min(current, rows.length - 1));
      renderFields();
    }

    function syncAccess() {
      const access = accessSnapshot();
      const allowed = access.paid && access.roleAllowed && access.signedIn;
      const badge = panel.querySelector("#jsmCardEditBadge");
      const locked = panel.querySelector("#jsmCardEditLocked");
      const controls = panel.querySelector("#jsmCardEditControls");
      badge.textContent = allowed ? "PAID PLAN" : "PAID FEATURE";
      controls.classList.toggle("hidden", !allowed);
      locked.classList.toggle("hidden", allowed);
      if (!access.signedIn) locked.textContent = "Sign in with an active Pro, Business or Institution plan to edit individual cards.";
      else if (!access.roleAllowed) locked.textContent = "Your institution role is read-only. Ask an institution administrator for Editor access.";
      else locked.textContent = "Individual card editing requires an active Pro, Business or Institution plan.";
      if (allowed) renderRows();
    }

    async function saveCard() {
      const rowIndex = Number(rowSelect.value);
      const row = batch.state.rows?.[rowIndex];
      if (!row) {
        toast("Load a spreadsheet and select a card first.", "error");
        return false;
      }
      const changes = {};
      fields.querySelectorAll("input[data-field]").forEach(input => {
        changes[input.dataset.field] = input.value;
      });
      if (!Object.keys(changes).length) {
        toast("There are no editable fields in this record.", "error");
        return false;
      }

      saveButton.disabled = true;
      generateButton.disabled = true;
      try {
        const result = await authorize({ action: "save_card", row_index: rowIndex, changes });
        Object.assign(row, result.changes);
        batch.refresh();
        if (typeof batch.previewBatch === "function") batch.previewBatch();
        renderRows();
        rowSelect.value = String(rowIndex);
        renderFields();
        toast("Card changes authorized and saved to the current batch.");
        return true;
      } catch (error) {
        toast(error.message, "error");
        return false;
      } finally {
        saveButton.disabled = false;
        generateButton.disabled = false;
      }
    }

    rowSelect.addEventListener("change", renderFields);
    saveButton.addEventListener("click", saveCard);
    panel.querySelector("#jsmCardEditReset").addEventListener("click", renderFields);
    generateButton.addEventListener("click", async () => {
      const saved = await saveCard();
      if (!saved) return;
      try {
        await authorize({ action: "regenerate" });
        await batch.generate();
      } catch (error) {
        toast(error.message, "error");
      }
    });

    const originalLoadExcel = batch.loadExcel;
    if (typeof originalLoadExcel === "function" && !batch.__jsmCardEditorWrapped) {
      batch.loadExcel = async function (...args) {
        const result = await originalLoadExcel.apply(this, args);
        renderRows();
        return result;
      };
      batch.__jsmCardEditorWrapped = true;
    }

    syncAccess();
    new MutationObserver(syncAccess).observe(modal, { childList: true, subtree: true });
    window.addEventListener("focus", syncAccess);
  }

  function init() {
    attach();
    new MutationObserver(attach).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
