/* SnapShrink image engine. Runs as a Web Worker (preferred) or, as a fallback,
   as a plain script on the page (exposes self.SnapEngine). Nothing leaves the device. */
(function () {
  'use strict';
  var IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
  var libsLoaded = false;

  function fit(sw, sh, o) {
    var k = 1;
    if (o.mode === 'pct') k = Math.max(1, Math.min(400, +o.pct || 100)) / 100;
    else if (o.mode === 'px') {
      var mw = o.mw > 0 ? o.mw : Infinity, mh = o.mh > 0 ? o.mh : Infinity;
      if (mw !== Infinity || mh !== Infinity) k = Math.min(mw / sw, mh / sh);
      if (!o.up) k = Math.min(1, k);
    }
    return { w: Math.max(1, Math.round(sw * k)), h: Math.max(1, Math.round(sh * k)) };
  }

  function canvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }

  function encode(c, type, q) {
    if (c.convertToBlob) return c.convertToBlob({ type: type, quality: q });
    return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res(b) : rej(new Error('Encoding failed')); }, type, q); });
  }

  function decode(blob) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(blob); });
    }
    return new Promise(function (res, rej) {
      var img = new Image(), u = URL.createObjectURL(blob);
      img.onload = function () { URL.revokeObjectURL(u); res(img); };
      img.onerror = function () { URL.revokeObjectURL(u); rej(new Error('This file could not be decoded as an image')); };
      img.src = u;
    });
  }

  async function loadLibs(libs, loader) {
    if (libsLoaded) return;
    if (IS_WORKER) { self.window = self; importScripts(libs.pako, libs.upng); }
    else { await loader(libs.pako); await loader(libs.upng); }
    libsLoaded = true;
  }

  /* o: {type, q (0-100), colors, mode, mw, mh, pct, up, libs} */
  async function run(blob, o, progress, loader) {
    var bmp;
    try { bmp = await decode(blob); }
    catch (e) { throw new Error('This file could not be decoded as an image'); }
    var sw = bmp.width, sh = bmp.height;
    progress(35);
    var d = fit(sw, sh, o);
    var c = canvas(d.w, d.h), x = c.getContext('2d');
    if (o.type === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, d.w, d.h); }
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    // Step down in halves for large reductions: sharper than one big jump.
    var src = bmp, cw = sw, ch = sh;
    while (cw / 2 > d.w && ch / 2 > d.h) {
      var nw = Math.round(cw / 2), nh = Math.round(ch / 2), t = canvas(nw, nh), tx = t.getContext('2d');
      tx.imageSmoothingQuality = 'high'; tx.drawImage(src, 0, 0, nw, nh); src = t; cw = nw; ch = nh;
    }
    x.drawImage(src, 0, 0, d.w, d.h);
    if (bmp.close) bmp.close();
    progress(65);
    var out;
    if (o.type === 'image/png' && o.colors > 0) {
      await loadLibs(o.libs, loader);
      var px = x.getImageData(0, 0, d.w, d.h).data;
      out = new Blob([self.UPNG.encode([px.buffer], d.w, d.h, o.colors)], { type: 'image/png' });
    } else {
      out = await encode(c, o.type, o.q / 100);
    }
    progress(95);
    return { blob: out, w: d.w, h: d.h, sw: sw, sh: sh };
  }

  if (IS_WORKER) {
    self.onmessage = function (e) {
      var m = e.data;
      run(m.blob, m.o, function (p) { self.postMessage({ id: m.id, progress: p }); })
        .then(function (r) { r.id = m.id; r.ok = true; self.postMessage(r); })
        .catch(function (err) { self.postMessage({ id: m.id, ok: false, error: (err && err.message) || String(err) }); });
    };
  } else {
    self.SnapEngine = { run: run };
  }
})();
