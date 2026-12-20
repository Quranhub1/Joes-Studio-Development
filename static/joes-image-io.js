/* Joes Studio image I/O adapters.
 * Lazy-loads HEIC decoding, EXIF metadata parsing and high-quality resampling.
 * Original files remain local; no image bytes are sent to a processing service.
 */
(function () {
  "use strict";
  let heicPromise = null, exifrPromise = null, picaPromise = null;

  function isHeic(file) {
    return /\.(?:heic|heif)$/i.test(file?.name || "") ||
      /image\/(?:heic|heif)/i.test(file?.type || "");
  }
  function loadHeic() {
    if (!heicPromise) heicPromise = import("https://esm.sh/heic2any@0.0.4")
      .then(m => m.default || m).catch(error => { heicPromise = null; throw error; });
    return heicPromise;
  }
  function loadExif() {
    if (!exifrPromise) exifrPromise = import("https://esm.sh/exifr@7.1.3")
      .then(m => m.default || m).catch(error => { exifrPromise = null; throw error; });
    return exifrPromise;
  }
  function loadPica() {
    if (!picaPromise) picaPromise = import("https://esm.sh/pica@9.0.1")
      .then(m => m.default || m).catch(error => { picaPromise = null; throw error; });
    return picaPromise;
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Image read failed."));
      reader.readAsDataURL(blob);
    });
  }
  async function decode(blob) {
    if (typeof createImageBitmap === "function") {
      try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); }
      catch (_) { try { return await createImageBitmap(blob); } catch (_) {} }
    }
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("This browser could not decode the selected image."));
        image.src = url;
      });
    } finally {
      // Keep the object URL alive until the image has decoded.
      // Image pixels are already resident after onload.
      URL.revokeObjectURL(url);
    }
  }
  async function prepare(file, options = {}) {
    if (!file) throw new Error("No image was selected.");
    let blob = file;
    let converted = false;
    if (isHeic(file)) {
      const heic2any = await loadHeic();
      const result = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.94 });
      blob = Array.isArray(result) ? result[0] : result;
      converted = true;
    }
    let metadata = null;
    try {
      const exifr = await loadExif();
      metadata = await exifr.parse(blob, ["Orientation", "DateTimeOriginal", "Make", "Model"]);
    } catch (error) {
      // Metadata is optional; browsers and some image formats do not expose it.
      console.info("Image metadata unavailable; continuing with browser decoding.", error);
    }
    const image = await decode(blob);
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (!width || !height) throw new Error("The selected image has invalid dimensions.");
    const maxSide = Math.max(800, Math.min(6000, Number(options.maxSide) || 3600));
    const maxPixels = Math.max(1, Number(options.maxPixels) || 24000000);
    const scale = Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
    let output = blob;
    if (scale < 0.999) {
      const target = document.createElement("canvas");
      target.width = Math.max(1, Math.round(width * scale));
      target.height = Math.max(1, Math.round(height * scale));
      try {
        const pica = await loadPica();
        await pica().resize(image, target, { quality: 3, alpha: true, unsharpAmount: 80, unsharpRadius: 0.6, unsharpThreshold: 2 });
      } catch (error) {
        // Older Android browsers or restricted networks can fall back to the
        // native canvas resampler instead of blocking image import.
        console.warn("High-quality resampler unavailable; using native canvas.", error);
        const context = target.getContext("2d");
        if (!context) throw new Error("This browser cannot resize the selected image.");
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.drawImage(image, 0, 0, target.width, target.height);
      }
      const type = /^image\/(?:png|webp)$/i.test(blob.type) ? blob.type : "image/jpeg";
      output = await new Promise((resolve, reject) => target.toBlob(
        value => value ? resolve(value) : reject(new Error("Image resampling failed.")),
        type, type === "image/jpeg" ? 0.94 : undefined
      ));
    } else if (converted) {
      output = blob;
    }
    if (image.close) image.close();
    return {
      blob: output,
      dataUrl: await blobToDataUrl(output),
      width: Math.min(width, Math.round(width * scale)),
      height: Math.min(height, Math.round(height * scale)),
      originalWidth: width,
      originalHeight: height,
      orientation: Number(metadata?.Orientation) || 1,
      convertedFromHeic: converted,
      metadataAvailable: !!metadata
    };
  }

  window.JoesImageIO = {
    prepare,
    async toDataUrl(file, options) {
      const result = await prepare(file, options);
      return result.dataUrl;
    },
    supportsHeic: true
  };
})();
