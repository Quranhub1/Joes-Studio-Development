/* Joes Studio advanced image editor controls for Fabric.js images. */
(function () {
  "use strict";
  const clamp = (v, min, max) => Math.max(min, Math.min(max, Number(v) || 0));
  const states = new WeakMap();
  function activeImage() {
    const app = window.App;
    const obj = app?.canvas?.getActiveObject?.();
    if (!obj || obj.type !== "image") {
      window.Utils?.toast?.("Select an image on the canvas first.", "error");
      return null;
    }
    return obj;
  }
  function stateFor(img) {
    let state = states.get(img);
    if (!state) {
      state = { filters: (img.filters || []).slice(), original: { angle: Number(img.angle) || 0, flipX: !!img.flipX, flipY: !!img.flipY, opacity: Number.isFinite(img.opacity) ? img.opacity : 1, cropX: Number(img.cropX) || 0, cropY: Number(img.cropY) || 0, width: img.width, height: img.height, left: img.left, top: img.top, originX: img.originX, originY: img.originY }, brightness: 0, contrast: 0, saturation: 0, blur: 0, grayscale: false, sepia: false };
      states.set(img, state);
    }
    return state;
  }
  function refresh(img) {
    img.applyFilters();
    const canvas = window.App?.canvas;
    canvas?.requestRenderAll?.();
    canvas?.fire?.("object:modified", { target: img });
    if (window.App?.history?.saveState) window.App.history.saveState();
  }
  function buildFilters(img, state) {
    const F = window.fabric?.Image?.filters;
    if (!F) throw new Error("The image filter engine is unavailable.");
    const filters = state.filters.slice();
    if (state.brightness && F.Brightness) filters.push(new F.Brightness({ brightness: state.brightness }));
    if (state.contrast && F.Contrast) filters.push(new F.Contrast({ contrast: state.contrast }));
    if (state.saturation && F.Saturation) filters.push(new F.Saturation({ saturation: state.saturation }));
    if (state.blur && F.Blur) filters.push(new F.Blur({ blur: state.blur }));
    if (state.grayscale && F.Grayscale) filters.push(new F.Grayscale());
    if (state.sepia && F.Sepia) filters.push(new F.Sepia());
    img.filters = filters;
  }
  const editor = {
    set(name, value) {
      const img = activeImage(); if (!img) return;
      const state = stateFor(img);
      if (!(name in state)) return;
      const ranges = { brightness: [-1, 1], contrast: [-1, 1], saturation: [-1, 1], blur: [0, 1] };
      state[name] = clamp(value, ...ranges[name]);
      try { buildFilters(img, state); refresh(img); }
      catch (error) { console.error(error); window.Utils?.toast?.(error.message, "error"); }
      const output = document.getElementById("imageEditor_" + name + "Value");
      if (output) output.textContent = Number(state[name]).toFixed(2);
    },
    toggle(name) {
      const img = activeImage(); if (!img) return;
      const state = stateFor(img);
      if (name !== "grayscale" && name !== "sepia") return;
      state[name] = !state[name];
      buildFilters(img, state); refresh(img);
      const button = document.getElementById("imageEditor_" + name);
      if (button) {
        button.classList.toggle("bg-red-100", state[name]);
        button.classList.toggle("text-red-700", state[name]);
        button.setAttribute("aria-pressed", String(state[name]));
      }
    },
    crop(ratio) {
      const img = activeImage(); if (!img) return;
      const targetRatio = Number(ratio);
      if (!Number.isFinite(targetRatio) || targetRatio <= 0) return;
      const center = img.getCenterPoint();
      const currentW = Number(img.width), currentH = Number(img.height);
      if (!currentW || !currentH) return;
      let nextW = currentW, nextH = currentH;
      if (currentW / currentH > targetRatio) nextW = currentH * targetRatio;
      else nextH = currentW / targetRatio;
      const state = stateFor(img);
      img.set({
        cropX: (Number(img.cropX) || 0) + (currentW - nextW) / 2,
        cropY: (Number(img.cropY) || 0) + (currentH - nextH) / 2,
        width: nextW, height: nextH,
        originX: "center", originY: "center",
        left: center.x, top: center.y
      });
      img.setCoords(); refresh(img);
    },
    rotate(degrees) {
      const img = activeImage(); if (!img) return;
      img.rotate(((Number(img.angle) || 0) + Number(degrees) + 360) % 360);
      img.setCoords(); refresh(img);
    },
    flip() {
      const img = activeImage(); if (!img) return;
      img.set("flipX", !img.flipX); img.setCoords(); refresh(img);
    },
    setOpacity(value) {
      const img = activeImage(); if (!img) return;
      img.set("opacity", clamp(value, 0.05, 1)); refresh(img);
      const output = document.getElementById("imageEditor_opacityValue");
      if (output) output.textContent = Math.round(img.opacity * 100) + "%";
    },
    reset() {
      const img = activeImage(); if (!img) return;
      const state = stateFor(img);
      img.filters = state.filters.slice();
      img.set(state.original);
      img.applyFilters(); img.setCoords(); refresh(img);
      states.delete(img);
      ["brightness","contrast","saturation","blur"].forEach(name => {
        const input = document.getElementById("imageEditor_" + name);
        const output = document.getElementById("imageEditor_" + name + "Value");
        if (input) input.value = name === "blur" ? "0" : "0";
        if (output) output.textContent = "0.00";
      });
      const opacity = document.getElementById("imageEditor_opacity");
      const opacityValue = document.getElementById("imageEditor_opacityValue");
      if (opacity) opacity.value = "1";
      if (opacityValue) opacityValue.textContent = "100%";
      ["grayscale","sepia"].forEach(name => {
        const button = document.getElementById("imageEditor_" + name);
        if (button) { button.classList.remove("bg-red-100","text-red-700"); button.setAttribute("aria-pressed","false"); }
      });
    },
    async download() {
      const img = activeImage(); if (!img) return;
      const element = img.getElement?.();
      if (!element) return;
      const canvas = document.createElement("canvas");
      canvas.width = element.naturalWidth || element.width;
      canvas.height = element.naturalHeight || element.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      try {
        const filterString = [];
        const state = states.get(img);
        if (state) {
          if (state.grayscale) filterString.push("grayscale(1)");
          if (state.sepia) filterString.push("sepia(1)");
          if (state.brightness) filterString.push("brightness(" + (1 + state.brightness) + ")");
          if (state.contrast) filterString.push("contrast(" + (1 + state.contrast) + ")");
          if (state.saturation) filterString.push("saturate(" + (1 + state.saturation) + ")");
          if (state.blur) filterString.push("blur(" + (state.blur * 12) + "px)");
        }
        ctx.filter = filterString.join(" ") || "none";
        ctx.globalAlpha = Number.isFinite(img.opacity) ? img.opacity : 1;
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((Number(img.angle) || 0) * Math.PI / 180);
        ctx.scale(img.flipX ? -1 : 1, img.flipY ? -1 : 1);
        ctx.drawImage(element, Number(img.cropX) || 0, Number(img.cropY) || 0, img.width, img.height, -canvas.width / 2, -canvas.height / 2, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("Could not export this image.");
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "joes-studio-edited-image.png";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch (error) { window.Utils?.toast?.(error.message || "Image export failed.", "error"); }
    }
  };
  window.JoesImageEditor = editor;
})();
