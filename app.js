/*!
 * form-photo-signature-prep — app.js
 * 100% client-side photo & signature preparation for online application forms.
 * Nothing is uploaded: all cropping, compression and clean-up happen in your
 * browser using the canvas API. No backend, no accounts, no tracking.
 */
'use strict';

(function (global) {

  // ---------------------------------------------------------------------------
  // Presets and limits
  // ---------------------------------------------------------------------------

  const SECTIONS = {
    photo: {
      key: 'photo',
      title: 'Photo',
      width: 300,
      height: 300,
      maxKB: 100,
      floorKB: 5,
      grayCheck: true,
      whiten: false
    },
    signature: {
      key: 'signature',
      title: 'Signature',
      width: 300,
      height: 80,
      maxKB: 60,
      floorKB: 5,
      grayCheck: false,
      whiten: true
    }
  };

  const LIMITS = {
    minDim: 50,
    maxDim: 2000,
    minMaxKB: 10,
    maxMaxKB: 500,
    floorKB: 3,
    minQuality: 0.05,
    maxQuality: 0.95,
    maxZoom: 3
  };

  // ---------------------------------------------------------------------------
  // Pure helpers (unit-tested in scripts/test-app.js)
  // ---------------------------------------------------------------------------

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function sanitizeDim(raw, fallback) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
    const n = Math.round(Number(raw));
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, LIMITS.minDim, LIMITS.maxDim);
  }

  function sanitizeMaxKB(raw, fallback) {
    if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
    const n = Math.round(Number(raw) * 10) / 10;
    if (!Number.isFinite(n)) return fallback;
    return clamp(n, LIMITS.minMaxKB, LIMITS.maxMaxKB);
  }

  function formatKB(bytes) {
    return (bytes / 1024).toFixed(1);
  }

  // Levels mapping used by the signature clean-up: everything at or above
  // whitePoint becomes pure white, everything at or below blackPoint becomes
  // pure black, and values in between are stretched linearly.
  function applyLevels(v, whitePoint, blackPoint) {
    if (v >= whitePoint) return 255;
    if (v <= blackPoint) return 0;
    return Math.round(((v - blackPoint) / (whitePoint - blackPoint)) * 255);
  }

  // Share of opaque pixels whose RGB channels are (almost) equal, i.e. neutral
  // grey. A grayscale photo scores ~1.0, a colour photo scores much lower.
  function grayRatio(rgba) {
    let gray = 0;
    let total = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] < 16) continue;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      total += 1;
      if (spread <= 12) gray += 1;
    }
    return total === 0 ? 1 : gray / total;
  }

  function isLikelyGrayscale(ratio) {
    return ratio >= 0.985;
  }

  // Keep the pan offset so the scaled image always covers the crop viewport.
  function clampPan(ox, oy, scaledW, scaledH, vW, vH) {
    return {
      ox: scaledW > vW ? clamp(ox, vW - scaledW, 0) : (vW - scaledW) / 2,
      oy: scaledH > vH ? clamp(oy, vH - scaledH, 0) : (vH - scaledH) / 2
    };
  }

  // Binary search for the highest JPG quality whose encoded size fits inside
  // the max-KB limit. sizeAt(q) may return a number or a Promise<number>,
  // so the same function works for unit tests and for the real encoder.
  async function fitQuality(sizeAt, maxKB, floorKB) {
    const maxBytes = maxKB * 1024;
    const floorBytes = floorKB * 1024;
    const lo = LIMITS.minQuality;
    const hi = LIMITS.maxQuality;
    const sizeLo = await sizeAt(lo);
    if (sizeLo > maxBytes) {
      return { quality: lo, bytes: sizeLo, status: 'over-max' };
    }
    const sizeHi = await sizeAt(hi);
    if (sizeHi <= maxBytes) {
      return {
        quality: hi,
        bytes: sizeHi,
        status: sizeHi >= floorBytes ? 'ok' : 'below-floor'
      };
    }
    let low = lo;
    let high = hi;
    for (let i = 0; i < 12; i += 1) {
      const mid = (low + high) / 2;
      const size = await sizeAt(mid);
      if (size <= maxBytes) low = mid;
      else high = mid;
    }
    const bytes = await sizeAt(low);
    return {
      quality: low,
      bytes,
      status: bytes >= floorBytes ? 'ok' : 'below-floor'
    };
  }

  function buildFilename(kind, w, h) {
    return kind + '_' + w + 'x' + h + '.jpg';
  }

  // ---------------------------------------------------------------------------
  // Section markup (shared by both editors so behaviour stays in sync)
  // ---------------------------------------------------------------------------

  function sectionTemplate(cfg) {
    const id = cfg.key;
    const whitenControl = cfg.whiten
      ? `<div class="control">
           <label for="${id}-whiten">Whiten paper &amp; darken ink</label>
           <input id="${id}-whiten" class="js-whiten" type="range" min="0" max="100" step="1" value="55">
         </div>`
      : '';
    return `
      <div class="card">
        <div class="card-head">
          <h2>${cfg.title}
            <span class="preset">preset ${cfg.width}\u00d7${cfg.height} px \u00b7 max ${cfg.maxKB} KB (editable below)</span>
          </h2>
          <button type="button" class="btn btn-ghost js-sample"
                  title="Loads a synthetic sample image generated in your browser">Try with a sample</button>
        </div>
        <div class="drop js-drop" tabindex="0" role="button"
             aria-label="Upload ${cfg.title.toLowerCase()}: drag and drop an image here, or press Enter to browse your files">
          <p class="drop-main">Drag &amp; drop an image here, or click to choose a file</p>
          <p class="drop-sub">JPG, PNG or WebP \u00b7 nothing is uploaded</p>
        </div>
        <input type="file" accept="image/*" class="js-file" hidden>
        <div class="editor js-editor" hidden>
          <div class="viewport js-viewport">
            <img class="js-cropimg" alt="Your image — drag inside the frame to reposition it" draggable="false">
          </div>
          <p class="hint">Drag the image to reposition it \u00b7 zoom with the slider \u00b7 the frame shows exactly what will be cropped.</p>
          <div class="controls">
            <div class="control">
              <label for="${id}-zoom">Zoom</label>
              <input id="${id}-zoom" class="js-zoom" type="range" min="1" max="3" step="0.01" value="1">
            </div>
            ${whitenControl}
            <div class="control">
              <label for="${id}-quality">JPG quality</label>
              <input id="${id}-quality" class="js-quality" type="range" min="0.05" max="0.95" step="0.01" value="0.85">
            </div>
            <div class="control">
              <button type="button" class="btn js-autofit">Auto-fit quality</button>
            </div>
          </div>
          <fieldset class="size-fields">
            <legend>Output settings — presets are editable</legend>
            <div class="field">
              <label for="${id}-w">Width (px)</label>
              <input id="${id}-w" class="js-w" type="number" min="50" max="2000" step="1" value="${cfg.width}">
            </div>
            <div class="field">
              <label for="${id}-h">Height (px)</label>
              <input id="${id}-h" class="js-h" type="number" min="50" max="2000" step="1" value="${cfg.height}">
            </div>
            <div class="field">
              <label for="${id}-kb">Max size (KB)</label>
              <input id="${id}-kb" class="js-kb" type="number" min="10" max="500" step="1" value="${cfg.maxKB}">
            </div>
          </fieldset>
          <div class="preview-block">
            <h3>Preview — exact output size</h3>
            <div class="preview-holder js-holder">
              <canvas class="js-preview" width="${cfg.width}" height="${cfg.height}"
                      aria-label="Live preview of the final ${cfg.title.toLowerCase()} image"></canvas>
            </div>
            <p class="readout js-readout" aria-live="polite">Output: ${cfg.width}\u00d7${cfg.height} px</p>
            <p class="status js-status" aria-live="polite"></p>
          </div>
          <div class="actions">
            <button type="button" class="btn btn-primary js-download">Download JPG</button>
          </div>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Editor: one instance per section (photo / signature)
  // ---------------------------------------------------------------------------

  class Editor {
    constructor(root, cfg, onReadyChange) {
      this.cfg = cfg;
      this.root = root;
      this.onReadyChange = onReadyChange || function () {};
      this.img = null;
      this.objUrl = null;
      this.zoom = 1;
      this.ox = 0;
      this.oy = 0;
      this.quality = 0.85;
      this.width = cfg.width;
      this.height = cfg.height;
      this.maxKB = cfg.maxKB;
      this.floorKB = cfg.floorKB;
      this.whitenStrength = cfg.whiten ? 55 : 0;
      this.ready = false;
      this.sampleLoaded = false;
      this.estimateTimer = null;
      this.resizeTimer = null;
      this.renderToken = 0;
      this.drag = null;
      this.buildDOM();
      this.bindEvents();
    }

    buildDOM() {
      this.root.innerHTML = sectionTemplate(this.cfg);
      const q = (sel) => this.root.querySelector(sel);
      this.drop = q('.js-drop');
      this.fileInput = q('.js-file');
      this.editorBox = q('.js-editor');
      this.viewport = q('.js-viewport');
      this.cropImg = q('.js-cropimg');
      this.zoomInput = q('.js-zoom');
      this.whitenInput = q('.js-whiten');
      this.qualityInput = q('.js-quality');
      this.autofitBtn = q('.js-autofit');
      this.wInput = q('.js-w');
      this.hInput = q('.js-h');
      this.kbInput = q('.js-kb');
      this.preview = q('.js-preview');
      this.readout = q('.js-readout');
      this.statusEl = q('.js-status');
      this.downloadBtn = q('.js-download');
      this.sampleBtn = q('.js-sample');
      this.ctx = this.preview.getContext('2d', { willReadFrequently: true });
      this.applyViewportAspect();
    }

    applyViewportAspect() {
      this.viewport.style.aspectRatio = this.width + ' / ' + this.height;
      this.preview.style.width = this.width + 'px';
    }

    bindEvents() {
      this.sampleBtn.addEventListener('click', () => this.loadSample());

      this.drop.addEventListener('click', () => this.fileInput.click());
      this.drop.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
          e.preventDefault();
          this.fileInput.click();
        }
      });
      this.fileInput.addEventListener('change', () => {
        const f = this.fileInput.files && this.fileInput.files[0];
        this.handleFile(f);
        this.fileInput.value = '';
      });
      ['dragenter', 'dragover'].forEach((ev) => {
        this.drop.addEventListener(ev, (e) => {
          e.preventDefault();
          this.drop.classList.add('dragging');
        });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        this.drop.addEventListener(ev, (e) => {
          e.preventDefault();
          this.drop.classList.remove('dragging');
        });
      });
      this.drop.addEventListener('drop', (e) => {
        const dt = e.dataTransfer;
        const f = dt && dt.files && dt.files[0];
        this.handleFile(f);
      });

      this.viewport.addEventListener('pointerdown', (e) => this.onPointerDown(e));
      this.viewport.addEventListener('pointermove', (e) => this.onPointerMove(e));
      this.viewport.addEventListener('pointerup', (e) => this.onPointerUp(e));
      this.viewport.addEventListener('pointercancel', (e) => this.onPointerUp(e));

      this.zoomInput.addEventListener('input', () => {
        this.setZoom(clamp(Number(this.zoomInput.value) || 1, 1, LIMITS.maxZoom));
      });
      if (this.whitenInput) {
        this.whitenInput.addEventListener('input', () => {
          this.whitenStrength = clamp(Number(this.whitenInput.value) || 0, 0, 100);
          this.render();
        });
      }
      this.qualityInput.addEventListener('input', () => {
        this.quality = clamp(
          Number(this.qualityInput.value) || 0.85,
          LIMITS.minQuality,
          LIMITS.maxQuality
        );
        this.scheduleEstimate();
      });
      this.autofitBtn.addEventListener('click', () => this.autoFit());

      this.wInput.addEventListener('change', () => this.applyDim('w'));
      this.hInput.addEventListener('change', () => this.applyDim('h'));
      this.kbInput.addEventListener('change', () => {
        this.maxKB = sanitizeMaxKB(this.kbInput.value, this.maxKB);
        this.kbInput.value = String(this.maxKB);
        this.scheduleEstimate();
      });

      this.downloadBtn.addEventListener('click', () => this.download());

      window.addEventListener('resize', () => {
        clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
          if (this.img) this.clampAndRender();
        }, 120);
      });
    }

    // ---- geometry -----------------------------------------------------------

    viewportSize() {
      const r = this.viewport.getBoundingClientRect();
      return { w: r.width, h: r.height };
    }

    scale() {
      if (!this.img) return 1;
      const v = this.viewportSize();
      const base = Math.max(v.w / this.img.naturalWidth, v.h / this.img.naturalHeight);
      return base * this.zoom;
    }

    applyImgTransform(s) {
      this.cropImg.style.width = (this.img.naturalWidth * s) + 'px';
      this.cropImg.style.height = (this.img.naturalHeight * s) + 'px';
      this.cropImg.style.transform = 'translate(' + this.ox + 'px,' + this.oy + 'px)';
    }

    setZoom(newZoom) {
      if (!this.img) return;
      const v = this.viewportSize();
      if (v.w < 5) return;
      const s0 = this.scale();
      const cx = (v.w / 2 - this.ox) / s0;
      const cy = (v.h / 2 - this.oy) / s0;
      this.zoom = newZoom;
      const s1 = this.scale();
      this.ox = v.w / 2 - cx * s1;
      this.oy = v.h / 2 - cy * s1;
      this.clampAndRender();
    }

    // ---- panning ------------------------------------------------------------

    onPointerDown(e) {
      if (!this.img) return;
      this.viewport.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, ox: this.ox, oy: this.oy };
    }

    onPointerMove(e) {
      if (!this.drag) return;
      this.ox = this.drag.ox + (e.clientX - this.drag.x);
      this.oy = this.drag.oy + (e.clientY - this.drag.y);
      this.clampAndRender();
    }

    onPointerUp(e) {
      this.drag = null;
      if (this.viewport.hasPointerCapture(e.pointerId)) {
        this.viewport.releasePointerCapture(e.pointerId);
      }
    }

    // ---- rendering ----------------------------------------------------------

    clampAndRender() {
      if (!this.img) return;
      const v = this.viewportSize();
      if (v.w < 5 || v.h < 5) return; // panel hidden; re-rendered when shown
      const s = this.scale();
      const c = clampPan(
        this.ox,
        this.oy,
        this.img.naturalWidth * s,
        this.img.naturalHeight * s,
        v.w,
        v.h
      );
      this.ox = c.ox;
      this.oy = c.oy;
      this.applyImgTransform(s);
      this.render();
    }

    render() {
      this.renderToken += 1;
      if (!this.img) return;
      const v = this.viewportSize();
      if (v.w < 5) return;
      const w = this.width;
      const h = this.height;
      const s = this.scale();
      const iw = this.img.naturalWidth;
      const ih = this.img.naturalHeight;
      let sw = v.w / s;
      let sh = v.h / s;
      let sx = clamp(-this.ox / s, 0, Math.max(0, iw - sw));
      let sy = clamp(-this.oy / s, 0, Math.max(0, ih - sh));
      sw = Math.min(sw, iw - sx);
      sh = Math.min(sh, ih - sy);
      const ctx = this.ctx;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.img, sx, sy, sw, sh, 0, 0, w, h);
      if (this.whitenStrength > 0) this.applyWhiten(ctx, w, h);
      this.scheduleEstimate();
    }

    applyWhiten(ctx, w, h) {
      const white = 255 - Math.round(this.whitenStrength * 1.15);
      const black = Math.round(white * 0.3);
      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
        const v = applyLevels(lum, white, black);
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
        d[i + 3] = 255;
      }
      ctx.putImageData(imageData, 0, 0);
    }

    refresh() {
      if (this.img) this.clampAndRender();
    }

    // ---- size estimation and status ----------------------------------------

    scheduleEstimate() {
      clearTimeout(this.estimateTimer);
      this.estimateTimer = setTimeout(() => this.estimate(), 180);
    }

    async estimate() {
      const token = this.renderToken;
      const w = this.width;
      const h = this.height;
      const q = this.quality;
      let blob = null;
      try {
        blob = await new Promise((resolve) => {
          this.preview.toBlob(resolve, 'image/jpeg', q);
        });
      } catch (err) {
        blob = null;
      }
      if (!blob || token !== this.renderToken) return;
      const kb = formatKB(blob.size);
      this.readout.textContent =
        'Output: ' + w + '\u00d7' + h + ' px \u00b7 ' + kb +
        ' KB (JPG, quality ' + Math.round(q * 100) + '%)';
      const messages = [];
      let cls = 'ok';
      if (this.sampleLoaded) {
        messages.push('Synthetic sample — generated in your browser for testing only, not a real document.');
      }
      if (blob.size > this.maxKB * 1024) {
        cls = 'bad';
        messages.push('Over the ' + this.maxKB + ' KB limit. Lower the quality slider or press \u201cAuto-fit quality\u201d.');
      } else if (blob.size < this.floorKB * 1024) {
        cls = 'warn';
        messages.push('Only ' + kb + ' KB — some forms reject files smaller than about ' +
          this.floorKB + ' KB. Raise quality or output size.');
      } else {
        messages.push('Under the ' + this.maxKB + ' KB limit — ready to download.');
      }
      if (this.cfg.grayCheck) {
        const data = this.ctx.getImageData(0, 0, w, h).data;
        if (isLikelyGrayscale(grayRatio(data))) {
          cls = cls === 'ok' ? 'warn' : cls;
          messages.push('This photo looks grayscale. Many application forms require a colour photo.');
        }
      }
      if (this.img && (this.img.naturalWidth < w || this.img.naturalHeight < h)) {
        cls = cls === 'ok' ? 'warn' : cls;
        messages.push('The source image is smaller than the output size, so the result may look soft.');
      }
      this.setStatus(messages.join(' '), cls);
    }

    setStatus(text, cls) {
      this.statusEl.textContent = text;
      this.statusEl.className = 'status js-status ' + cls;
    }

    async autoFit() {
      if (!this.img || this.autofitBtn.disabled) return;
      this.autofitBtn.disabled = true;
      this.setStatus('Searching for the best quality that fits ' + this.maxKB + ' KB\u2026', 'ok');
      const sizeAt = (q) => new Promise((resolve) => {
        this.preview.toBlob(
          (b) => resolve(b ? b.size : Number.POSITIVE_INFINITY),
          'image/jpeg',
          q
        );
      });
      const result = await fitQuality(sizeAt, this.maxKB, this.floorKB);
      this.quality = result.quality;
      this.qualityInput.value = String(result.quality);
      this.autofitBtn.disabled = false;
      this.scheduleEstimate();
      if (result.status === 'over-max') {
        this.setStatus('Even at the lowest quality the file is over ' + this.maxKB +
          ' KB. Reduce the output width or height and try again.', 'bad');
      } else if (result.status === 'below-floor') {
        this.setStatus('Auto-fit set quality to ' + Math.round(result.quality * 100) + '% (' +
          formatKB(result.bytes) + ' KB), but the file is below the ' + this.floorKB +
          ' KB floor some forms require. Consider a larger output size.', 'warn');
      } else {
        this.setStatus('Auto-fit: quality ' + Math.round(result.quality * 100) + '% \u2192 ' +
          formatKB(result.bytes) + ' KB, within the ' + this.maxKB + ' KB limit.', 'ok');
      }
    }

    // ---- input handling -----------------------------------------------------

    applyDim(which) {
      if (which === 'w') this.width = sanitizeDim(this.wInput.value, this.width);
      else this.height = sanitizeDim(this.hInput.value, this.height);
      this.wInput.value = String(this.width);
      this.hInput.value = String(this.height);
      this.preview.width = this.width;
      this.preview.height = this.height;
      this.applyViewportAspect();
      if (this.img) this.clampAndRender();
      else this.scheduleEstimate();
    }

    handleFile(file) {
      if (!file) return;
      if (!file.type || file.type.indexOf('image/') !== 0) {
        this.setStatus('Please choose an image file (JPG, PNG or WebP).', 'bad');
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => this.setImage(img, false);
      img.onerror = () => {
        URL.revokeObjectURL(url);
        this.setStatus('That file could not be read as an image. Try a different file.', 'bad');
      };
      img.src = url;
    }

    setImage(img, isSample) {
      if (this.objUrl && this.objUrl !== img.src) URL.revokeObjectURL(this.objUrl);
      this.objUrl = img.src.indexOf('blob:') === 0 ? img.src : null;
      this.img = img;
      this.sampleLoaded = !!isSample;
      this.cropImg.src = img.src;
      this.drop.hidden = true;
      this.editorBox.hidden = false;
      this.zoom = 1;
      this.zoomInput.value = '1';
      this.ready = true;
      this.onReadyChange();
      this.clampAndRender();
    }

    async loadSample() {
      this.sampleBtn.disabled = true;
      try {
        const img = this.cfg.key === 'photo'
          ? await makeSamplePhoto()
          : await makeSampleSignature();
        this.setImage(img, true);
      } catch (err) {
        this.setStatus('Could not generate the sample in this browser.', 'bad');
      } finally {
        this.sampleBtn.disabled = false;
      }
    }

    async download() {
      if (!this.img) return;
      const blob = await new Promise((resolve) => {
        this.preview.toBlob(resolve, 'image/jpeg', this.quality);
      });
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildFilename(this.cfg.key, this.width, this.height);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    }
  }

  // ---------------------------------------------------------------------------
  // Synthetic samples (clearly labelled, generated in-browser)
  // ---------------------------------------------------------------------------

  function makeNoise(ctx, w, h, amount) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = Math.round((Math.random() - 0.5) * 2 * amount);
      d[i] = clamp(d[i] + n, 0, 255);
      d[i + 1] = clamp(d[i + 1] + n, 0, 255);
      d[i + 2] = clamp(d[i + 2] + n, 0, 255);
    }
    ctx.putImageData(imageData, 0, 0);
  }

  function drawWatermark(ctx, w, h, text) {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 10);
    let fontSize = Math.min(w, h) / 2.5;
    ctx.font = 'bold ' + Math.round(fontSize) + 'px sans-serif';
    const tw = ctx.measureText(text).width;
    const maxW = Math.max(w, h) * 0.9;
    if (tw > maxW) {
      fontSize *= maxW / tw;
      ctx.font = 'bold ' + Math.round(fontSize) + 'px sans-serif';
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(70, 90, 110, 0.30)';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  function canvasToImage(canvas) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('sample decode failed'));
      img.src = canvas.toDataURL('image/jpeg', 0.9);
    });
  }

  function makeSamplePhoto() {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 600;
    const ctx = c.getContext('2d', { willReadFrequently: true });

    const bg = ctx.createLinearGradient(0, 0, 0, 600);
    bg.addColorStop(0, '#d3e2ef');
    bg.addColorStop(1, '#a9c2da');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 600, 600);

    // neck
    ctx.fillStyle = '#e3b189';
    ctx.fillRect(258, 400, 84, 120);

    // shoulders / shirt
    ctx.fillStyle = '#2f4f77';
    ctx.beginPath();
    ctx.ellipse(300, 700, 270, 290, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d6494';
    ctx.beginPath();
    ctx.ellipse(300, 530, 95, 60, 0, 0, Math.PI * 2);
    ctx.fill();

    // ears
    ctx.fillStyle = '#eec095';
    ctx.beginPath();
    ctx.ellipse(152, 315, 26, 38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(448, 315, 26, 38, 0, 0, Math.PI * 2);
    ctx.fill();

    // hair (back)
    ctx.fillStyle = '#3a2d26';
    ctx.beginPath();
    ctx.ellipse(300, 210, 165, 130, 0, 0, Math.PI * 2);
    ctx.fill();

    // face
    ctx.fillStyle = '#f2c49c';
    ctx.beginPath();
    ctx.ellipse(300, 310, 148, 178, 0, 0, Math.PI * 2);
    ctx.fill();

    // hair (fringe)
    ctx.beginPath();
    ctx.ellipse(300, 190, 150, 92, 0, 0, Math.PI * 2);
    ctx.fill();

    // eyes
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(245, 302, 26, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(355, 302, 26, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c3843';
    ctx.beginPath();
    ctx.arc(248, 303, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(352, 303, 9, 0, Math.PI * 2);
    ctx.fill();

    // brows
    ctx.strokeStyle = '#3a2d26';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(218, 270);
    ctx.quadraticCurveTo(245, 258, 272, 268);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(328, 268);
    ctx.quadraticCurveTo(355, 258, 382, 270);
    ctx.stroke();

    // nose
    ctx.strokeStyle = '#d9a276';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(300, 315);
    ctx.quadraticCurveTo(308, 355, 296, 362);
    ctx.stroke();

    // mouth
    ctx.strokeStyle = '#a45a48';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(262, 405);
    ctx.quadraticCurveTo(300, 428, 338, 405);
    ctx.stroke();

    makeNoise(ctx, 600, 600, 9);
    drawWatermark(ctx, 600, 600, 'SAMPLE');
    return canvasToImage(c);
  }

  function makeSampleSignature() {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 240;
    const ctx = c.getContext('2d', { willReadFrequently: true });

    // grey paper with noise, so the whiten slider has something to clean up
    ctx.fillStyle = '#dcdcdc';
    ctx.fillRect(0, 0, 900, 240);

    ctx.strokeStyle = '#1d2a44';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(90, 170);
    ctx.bezierCurveTo(150, 40, 240, 40, 270, 150);
    ctx.bezierCurveTo(290, 210, 340, 190, 360, 120);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(390, 150);
    ctx.bezierCurveTo(430, 60, 500, 60, 520, 150);
    ctx.bezierCurveTo(540, 200, 590, 180, 610, 110);
    ctx.bezierCurveTo(625, 70, 660, 70, 680, 130);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(80, 200);
    ctx.quadraticCurveTo(430, 235, 780, 185);
    ctx.stroke();
    ctx.fillStyle = '#1d2a44';
    ctx.beginPath();
    ctx.arc(810, 175, 8, 0, Math.PI * 2);
    ctx.fill();

    makeNoise(ctx, 900, 240, 12);
    drawWatermark(ctx, 900, 240, 'SAMPLE');
    return canvasToImage(c);
  }

  // ---------------------------------------------------------------------------
  // Tabs and initialisation
  // ---------------------------------------------------------------------------

  function setupTabs(tabButtons, panels, editors) {
    function select(i) {
      tabButtons.forEach((tab, j) => {
        const active = i === j;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
        panels[j].hidden = !active;
        if (active) editors[j].refresh();
      });
    }
    tabButtons.forEach((tab, i) => {
      tab.addEventListener('click', () => select(i));
      tab.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : tabButtons.length - 1;
        const next = (i + dir) % tabButtons.length;
        select(next);
        tabButtons[next].focus();
      });
    });
  }

  function init() {
    const panels = [
      document.getElementById('panel-photo'),
      document.getElementById('panel-signature')
    ];
    const tabs = [
      document.getElementById('tab-photo'),
      document.getElementById('tab-signature')
    ];
    const bothBtn = document.getElementById('download-both');
    const editors = [
      new Editor(panels[0], SECTIONS.photo, markReady),
      new Editor(panels[1], SECTIONS.signature, markReady)
    ];
    function markReady() {
      bothBtn.disabled = !(editors[0].ready && editors[1].ready);
    }
    setupTabs(tabs, panels, editors);
    bothBtn.addEventListener('click', () => {
      editors[0].download();
      setTimeout(() => editors[1].download(), 600);
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // ---------------------------------------------------------------------------
  // Exports: unit tests in Node require the pure helpers; the browser page
  // never uses this global, it is only a debugging convenience.
  // ---------------------------------------------------------------------------

  const api = {
    SECTIONS,
    LIMITS,
    clamp,
    sanitizeDim,
    sanitizeMaxKB,
    formatKB,
    applyLevels,
    grayRatio,
    isLikelyGrayscale,
    clampPan,
    fitQuality,
    buildFilename
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else if (global) {
    global.FPSP = api;
  }

})(typeof window !== 'undefined' ? window : this);
