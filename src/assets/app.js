/* SnapShrink UI — vanilla JS, no framework. Images never leave the browser. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var $ = function (id) { return d.getElementById(id); };
  var RM = matchMedia('(prefers-reduced-motion: reduce)');
  var calm = function () { return RM.matches; };

  /* ---------- Site-wide motion ---------- */
  if ('IntersectionObserver' in window && !calm()) {
    root.classList.add('rv');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    d.querySelectorAll('.reveal').forEach(function (el) {
      el.querySelectorAll('.grid > *').forEach(function (c, i) { c.style.setProperty('--i', i % 8); });
      io.observe(el);
    });
  }
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    d.addEventListener('pointermove', function (e) {
      if (calm()) return;
      var el = e.target.closest && e.target.closest('.btn, .tcard');
      if (!el) return;
      var r = el.getBoundingClientRect(), k = el.classList.contains('btn') ? 0.18 : 0.04;
      el.style.setProperty('--tx', ((e.clientX - r.left - r.width / 2) * k).toFixed(1) + 'px');
      el.style.setProperty('--ty', ((e.clientY - r.top - r.height / 2) * k).toFixed(1) + 'px');
      el.style.setProperty('--x', (e.clientX - r.left) + 'px');
      el.style.setProperty('--y', (e.clientY - r.top) + 'px');
    }, { passive: true });
    d.addEventListener('pointerout', function (e) {
      var el = e.target.closest && e.target.closest('.btn, .tcard');
      if (el && !el.contains(e.relatedTarget)) { el.style.setProperty('--tx', '0px'); el.style.setProperty('--ty', '0px'); }
    });
  }
  var menu = d.querySelector('.menu');
  if (menu) {
    d.addEventListener('click', function (e) { if (menu.open && !menu.contains(e.target)) menu.open = false; });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
  }

  /* ---------- Tool ---------- */
  var tool = $('tool');
  if (!tool) return;
  var P = JSON.parse(tool.dataset.preset || '{}');
  var CDN = {
    pako: 'https://cdn.jsdelivr.net/npm/pako@1.0.11/dist/pako.min.js',
    upng: 'https://cdn.jsdelivr.net/npm/upng-js@2.1.0/UPNG.js',
    heic: 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
    zip: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js'
  };
  var els = {
    drop: $('drop'), file: $('file'), fmt: $('fmt'), q: $('q'), qv: $('qv'), qw: $('q-wrap'), cw: $('col-wrap'),
    colors: $('colors'), mw: $('mw'), mh: $('mh'), up: $('up'), pct: $('pct'), keep: $('keep'), px: $('rs-px'), pc: $('rs-pct'),
    list: $('files'), sum: $('sum'), sumPct: $('sum-pct'), sumLabel: $('sum-label'), sumD: $('sum-d'), zip: $('zip'),
    clear: $('clear'), live: $('live'), cmp: $('cmp'), cmpBox: $('cmp-box'), cmpA: $('cmp-a'), cmpB: $('cmp-b'),
    cmpR: $('cmp-r'), cmpName: $('cmp-name')
  };
  var items = [], seq = 0, gen = 0, shown = 0, celebrated = false, avifOK = false, cmpItem = null;

  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise(function (res, rej) {
      var s = d.createElement('script'); s.src = src; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = res;
      s.onerror = function () { delete scripts[src]; s.remove(); rej(new Error('Could not load a helper library from the CDN. Check your connection and try again.')); };
      d.head.appendChild(s);
    });
    return scripts[src];
  }

  /* Engine: Web Worker + OffscreenCanvas when available, main thread otherwise. */
  var worker = null, jobs = {};
  try {
    if (typeof OffscreenCanvas !== 'undefined' && window.Worker) {
      worker = new Worker('/assets/worker.js');
      worker.onmessage = function (e) {
        var m = e.data, j = jobs[m.id];
        if (!j) return;
        if (m.progress) return j.progress(m.progress);
        delete jobs[m.id];
        m.ok ? j.res(m) : j.rej(new Error(m.error));
      };
      worker.onerror = function () { worker = null; };
    }
  } catch (e) { worker = null; }
  function engine(blob, o, progress) {
    if (worker) return new Promise(function (res, rej) { var id = ++seq; jobs[id] = { res: res, rej: rej, progress: progress }; worker.postMessage({ id: id, blob: blob, o: o }); });
    return loadScript('/assets/worker.js').then(function () { return self.SnapEngine.run(blob, o, progress, loadScript); });
  }

  /* AVIF output only where the browser can actually encode it. */
  (function () {
    var opt = els.fmt.querySelector('option[value="avif"]');
    try {
      var c = d.createElement('canvas'); c.width = c.height = 2;
      c.toBlob(function (b) { avifOK = !!b && b.type === 'image/avif'; if (!avifOK) opt.remove(); }, 'image/avif', 0.5);
    } catch (e) { opt.remove(); }
  })();

  /* ---------- helpers ---------- */
  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isHeic(f) { return /image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || ''); }
  function extOf(t) { return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }[t] || 'img'; }
  function outType(it) {
    var v = els.fmt.value;
    if (v === 'same') {
      var t = it.srcType;
      v = it.heic ? 'jpeg' : t === 'image/jpeg' ? 'jpeg' : t === 'image/webp' ? 'webp' : t === 'image/avif' ? (avifOK ? 'avif' : 'webp') : t === 'image/png' ? 'png' : 'png';
    }
    if (v === 'avif' && !avifOK) v = 'webp';
    return 'image/' + v;
  }
  function opts(it) {
    var rs = (tool.querySelector('input[name="rs"]:checked') || {}).value || 'none';
    return { type: outType(it), q: +els.q.value, colors: +els.colors.value, mode: rs, mw: +els.mw.value || 0, mh: +els.mh.value || 0,
      pct: +els.pct.value || 100, up: els.up.checked, libs: { pako: CDN.pako, upng: CDN.upng } };
  }

  /* ---------- EXIF (JPEG APP1) reader / keeper ---------- */
  function readExif(buf) {
    var v = new DataView(buf), o = 2;
    if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
    while (o + 4 < v.byteLength) {
      var mk = v.getUint16(o), len = v.getUint16(o + 2);
      if ((mk & 0xFF00) !== 0xFF00 || mk === 0xFFDA) break;
      if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o, len);
      o += 2 + len;
    }
    return null;
  }
  function parseTiff(v, seg, len) {
    var t = seg + 10, le = v.getUint16(t) === 0x4949, tags = {}, orientAt = -1;
    var u16 = function (p) { return v.getUint16(p, le); }, u32 = function (p) { return v.getUint32(p, le); };
    var str = function (e) { var n = u32(e + 4), p = n > 4 ? t + u32(e + 8) : e + 8, s = ''; for (var i = 0; i < n - 1 && p + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(p + i)); return s.trim(); };
    function ifd(p, sub) {
      if (p + 2 > v.byteLength) return;
      var n = u16(p);
      for (var i = 0; i < n; i++) {
        var e = p + 2 + i * 12; if (e + 12 > v.byteLength) return;
        var tag = u16(e);
        if (tag === 0x010F) tags.Camera = str(e);
        else if (tag === 0x0110) tags.Model = str(e);
        else if (tag === 0x0131) tags.Software = str(e);
        else if (tag === 0x9003 || (tag === 0x0132 && !tags.Date)) tags.Date = str(e);
        else if (tag === 0x0112 && !sub) { orientAt = e + 8; tags.Orientation = u16(e + 8); }
        else if (tag === 0x8825) tags.GPS = 'location present';
        else if (tag === 0x8769) ifd(t + u32(e + 8), true);
      }
    }
    try { ifd(t + u32(t + 4), false); } catch (e) { /* malformed EXIF: show what we have */ }
    return { start: seg, len: len + 2, tags: tags, orientAt: orientAt };
  }
  async function withExif(outBlob, it) {
    var ex = it.exif; if (!ex) return outBlob;
    var src = new Uint8Array(await it.file.slice(ex.start, ex.start + ex.len).arrayBuffer());
    if (ex.orientAt > 0) { var p = ex.orientAt - ex.start, le = src[10] === 0x49; src[p] = le ? 1 : 0; src[p + 1] = le ? 0 : 1; }
    var out = new Uint8Array(await outBlob.arrayBuffer());
    return new Blob([out.subarray(0, 2), src, out.subarray(2)], { type: 'image/jpeg' });
  }

  /* ---------- file intake ---------- */
  function addFiles(list) {
    var arr = Array.prototype.filter.call(list || [], function (f) { return /^image\//.test(f.type) || isHeic(f) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name || ''); });
    if (!arr.length) { say('No image files found. Try JPG, PNG, WebP or HEIC.'); return; }
    arr.forEach(function (f) {
      var it = { id: ++seq, file: f, name: f.name || ('pasted-' + seq + '.png'), size: f.size, srcType: f.type, heic: isHeic(f) };
      it.el = card(it); els.list.appendChild(it.el);
      items.push(it);
      prep(it).then(function () { process(it, gen); }, function (e) { fail(it, e); });
    });
    celebrated = false;
    els.sum.hidden = false;
    updateSummary();
  }

  async function prep(it) {
    if (it.heic) {
      setProg(it, 10, 'Loading HEIC decoder…');
      await loadScript(CDN.heic);
      setProg(it, 20, 'Decoding HEIC…');
      try {
        var r = await window.heic2any({ blob: it.file, toType: 'image/png' });
        it.src = Array.isArray(r) ? r[0] : r;
      } catch (e) {
        throw new Error('This HEIC file could not be decoded. It may be damaged or use an unsupported HEIF variant.');
      }
    } else {
      it.src = it.file;
      if (it.srcType === 'image/jpeg' || /\.jpe?g$/i.test(it.name)) {
        it.srcType = 'image/jpeg';
        try { it.exif = readExif(await it.file.slice(0, 262144).arrayBuffer()); } catch (e) { it.exif = null; }
      }
    }
    it.origUrl = URL.createObjectURL(it.src);
    var th = it.el.querySelector('.fc-th img');
    th.src = it.origUrl;
    if (P.exif || it.exif) showMeta(it);
  }

  function showMeta(it) {
    if (!P.exif) return;
    var box = it.el.querySelector('.fc-x'), t = it.exif && it.exif.tags, keys = t ? Object.keys(t).filter(function (k) { return k !== 'Orientation'; }) : [];
    if (it.srcType !== 'image/jpeg') box.innerHTML = '<span class="chip ok">Re-encoded: any embedded metadata is dropped</span>';
    else if (!keys.length) box.innerHTML = '<span class="chip ok">No EXIF tags found in the original</span>';
    else box.innerHTML = '<span class="chip warn">Found in original:</span>' + keys.map(function (k) { return '<span class="chip">' + esc(k) + ': ' + esc(t[k]).slice(0, 40) + '</span>'; }).join('');
  }

  function card(it) {
    var li = d.createElement('li');
    li.className = 'fc busy';
    li.innerHTML = '<div class="fc-th sk"><img alt="" width="64" height="64"></div>' +
      '<div class="fc-main"><p class="fc-n" title="' + esc(it.name) + '">' + esc(it.name) + '</p>' +
      '<p class="fc-m"><span>' + fmtBytes(it.size) + '</span><span class="arr" aria-hidden="true">→</span><span class="fc-new"><i class="skl"></i></span><span class="fc-dim"></span></p>' +
      '<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Progress for ' + esc(it.name) + '"><i></i></div><p class="fc-x"></p></div>' +
      '<div class="fc-r"><span class="fc-pct"></span><button type="button" class="btn ghost sm fc-cmp" disabled>Compare</button><a class="btn sm fc-dl" aria-disabled="true">Download</a></div>';
    li.querySelector('.fc-cmp').addEventListener('click', function () { openCompare(it, true); });
    return li;
  }
  function setProg(it, p, label) {
    var b = it.el.querySelector('.prog');
    b.firstChild.style.transform = 'scaleX(' + p / 100 + ')';
    b.setAttribute('aria-valuenow', Math.round(p));
    if (label) it.el.querySelector('.fc-dim').textContent = label;
  }

  async function process(it, g) {
    if (!it.src) return;
    it.el.classList.add('busy'); it.el.classList.remove('done', 'err');
    setProg(it, 15, 'Processing…');
    var o = opts(it);
    try {
      var r = await engine(it.src, o, function (p) { if (g === gen) setProg(it, p); });
      if (g !== gen || items.indexOf(it) < 0) return;
      var blob = r.blob;
      if (els.keep.checked && o.type === 'image/jpeg' && it.srcType === 'image/jpeg' && it.exif) blob = await withExif(blob, it);
      if (it.res && it.res.url) URL.revokeObjectURL(it.res.url);
      it.res = { blob: blob, w: r.w, h: r.h, sw: r.sw, sh: r.sh, type: o.type, url: URL.createObjectURL(blob) };
      finish(it);
    } catch (e) {
      if (g === gen) fail(it, e);
    }
  }

  function fileName(it) {
    var base = it.name.replace(/\.[^.]+$/, '') || 'image', ext = extOf(it.res.type);
    var same = it.res.type === it.srcType;
    return base + (same ? (P.suffix || '-min') : '') + '.' + ext;
  }

  function finish(it) {
    var r = it.res, el = it.el, diff = 1 - r.blob.size / it.size, pct = Math.round(diff * 100);
    setProg(it, 100);
    el.classList.remove('busy'); el.classList.add('done');
    el.querySelector('.fc-new').textContent = fmtBytes(r.blob.size);
    el.querySelector('.fc-dim').textContent = (r.sw !== r.w || r.sh !== r.h ? r.sw + '×' + r.sh + ' → ' : '') + r.w + '×' + r.h + ' · ' + extOf(r.type).toUpperCase();
    var pe = el.querySelector('.fc-pct');
    pe.textContent = pct >= 0 ? '−' + pct + '%' : '+' + (-pct) + '%';
    pe.className = 'fc-pct ' + (pct >= 0 ? 'good' : 'bad');
    var a = el.querySelector('.fc-dl');
    a.href = r.url; a.download = fileName(it); a.removeAttribute('aria-disabled');
    el.querySelector('.fc-cmp').disabled = false;
    var x = el.querySelector('.fc-x');
    if (!P.exif) x.innerHTML = pct < 0 && r.type === it.srcType ? '<span class="chip warn">Larger than the original — this file is already well compressed. Lower the quality or keep the original.</span>' : '';
    if (!cmpItem || cmpItem === it) openCompare(it, false);
    updateSummary();
  }

  function fail(it, e) {
    it.el.classList.remove('busy'); it.el.classList.add('err');
    setProg(it, 100, 'Failed');
    it.el.querySelector('.fc-new').textContent = '—';
    it.el.querySelector('.fc-x').innerHTML = '<span class="chip bad" role="alert">' + esc((e && e.message) || 'Something went wrong') + '</span>';
    updateSummary();
  }

  /* ---------- summary, counter, celebration ---------- */
  function updateSummary() {
    var done = items.filter(function (i) { return i.res && !i.el.classList.contains('err'); });
    var pending = items.some(function (i) { return i.el.classList.contains('busy'); });
    els.zip.hidden = done.length < 2;
    if (!items.length) { els.sum.hidden = true; return; }
    var a = 0, b = 0;
    done.forEach(function (i) { a += i.size; b += i.res.blob.size; });
    var pct = a ? Math.round((1 - b / a) * 100) : 0;
    els.sum.classList.toggle('wait', !done.length);
    els.sumLabel.textContent = !done.length ? 'Processing your images…' : pct >= 0 ? 'Saved' : 'Larger by';
    countTo(Math.abs(pct));
    els.sumD.textContent = done.length ? fmtBytes(a) + ' → ' + fmtBytes(b) + ' · ' + done.length + ' of ' + items.length + ' file' + (items.length > 1 ? 's' : '') : '';
    if (!pending && done.length) {
      els.sum.classList.add('on');
      say(done.length + ' image' + (done.length > 1 ? 's' : '') + ' ready. ' + (pct >= 0 ? 'Saved ' + pct + '%' : 'Output is ' + -pct + '% larger') + '.');
      if (!celebrated) { celebrated = true; confetti(); }
    } else els.sum.classList.remove('on');
  }
  var raf = 0;
  function countTo(v) {
    cancelAnimationFrame(raf);
    if (calm()) { shown = v; els.sumPct.textContent = v; return; }
    var from = shown, t0 = performance.now(), dur = 900;
    (function step(t) {
      var k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      shown = Math.round(from + (v - from) * e); els.sumPct.textContent = shown;
      if (k < 1) raf = requestAnimationFrame(step);
    })(t0);
  }
  function confetti() {
    if (calm()) return;
    var box = d.createElement('div'), cols = ['#7c3aed', '#ec4899', '#f97316', '#22c55e', '#0ea5e9'];
    box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 22; i++) {
      var s = d.createElement('i'), ang = Math.random() * Math.PI * 2, dist = 50 + Math.random() * 90;
      s.style.cssText = '--dx:' + Math.cos(ang) * dist + 'px;--dy:' + (Math.sin(ang) * dist - 40) + 'px;--r:' + (Math.random() * 720 - 360) + 'deg;background:' + cols[i % 5] + ';animation-delay:' + (Math.random() * 80) + 'ms';
      box.appendChild(s);
    }
    els.sum.appendChild(box);
    setTimeout(function () { box.remove(); }, 1400);
  }
  function say(t) { els.live.textContent = t; }

  /* ---------- before/after ---------- */
  function openCompare(it, scroll) {
    if (!it.res) return;
    cmpItem = it;
    els.cmp.hidden = false;
    els.cmpBox.style.aspectRatio = it.res.w + ' / ' + it.res.h;
    els.cmpA.src = it.origUrl; els.cmpB.src = it.res.url;
    els.cmpName.textContent = it.name + ' · ' + fmtBytes(it.size) + ' → ' + fmtBytes(it.res.blob.size);
    if (scroll) els.cmp.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
  }
  function setCmp() { els.cmpBox.style.setProperty('--p', els.cmpR.value); }
  els.cmpR.addEventListener('input', setCmp);
  els.cmpR.addEventListener('pointerdown', function () { els.cmpBox.classList.add('drag'); });
  els.cmpR.addEventListener('pointerup', function () { els.cmpBox.classList.remove('drag'); });
  setCmp();

  /* ---------- controls ---------- */
  var tmr = 0;
  function rerun(delay) {
    clearTimeout(tmr);
    tmr = setTimeout(function () {
      gen++;
      var g = gen;
      items.forEach(function (it) { if (it.src) process(it, g); });
      celebrated = true; updateSummary();
    }, delay);
  }
  function syncUi() {
    var f = els.fmt.value;
    els.qw.classList.toggle('off', f === 'png');
    els.q.disabled = f === 'png';
    els.cw.hidden = !(f === 'png' || f === 'same');
    var rs = (tool.querySelector('input[name="rs"]:checked') || {}).value;
    els.px.hidden = rs !== 'px'; els.pc.hidden = rs !== 'pct';
    els.keep.disabled = f !== 'jpeg' && f !== 'same';
  }
  els.q.addEventListener('input', function () { els.qv.textContent = els.q.value; rerun(350); });
  [els.fmt, els.colors, els.keep, els.up].forEach(function (el) { el.addEventListener('change', function () { syncUi(); rerun(0); }); });
  [els.mw, els.mh, els.pct].forEach(function (el) { el.addEventListener('input', function () { rerun(450); }); });
  tool.querySelectorAll('input[name="rs"]').forEach(function (el) { el.addEventListener('change', function () { syncUi(); rerun(0); }); });
  if (P.exif) els.keep.closest('label').hidden = true;
  syncUi();

  els.drop.addEventListener('click', function () { els.file.click(); });
  els.drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.file.click(); } });
  els.file.addEventListener('change', function () { addFiles(els.file.files); els.file.value = ''; });
  var depth = 0;
  d.addEventListener('dragenter', function (e) { if (hasFiles(e)) { depth++; els.drop.classList.add('over'); } });
  d.addEventListener('dragleave', function () { if (--depth <= 0) { depth = 0; els.drop.classList.remove('over'); } });
  d.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
  d.addEventListener('drop', function (e) {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; els.drop.classList.remove('over');
    addFiles(e.dataTransfer.files);
  });
  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
  d.addEventListener('paste', function (e) {
    var t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    var fs = e.clipboardData && e.clipboardData.files;
    if (fs && fs.length) addFiles(fs);
  });

  els.clear.addEventListener('click', function () {
    gen++;
    items.forEach(function (it) { if (it.origUrl) URL.revokeObjectURL(it.origUrl); if (it.res) URL.revokeObjectURL(it.res.url); });
    items = []; cmpItem = null; els.list.innerHTML = ''; els.cmp.hidden = true; shown = 0; els.sumPct.textContent = '0';
    updateSummary(); say('Cleared.'); els.drop.focus();
  });

  els.zip.addEventListener('click', async function () {
    var btn = els.zip, label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Zipping…';
    try {
      await loadScript(CDN.zip);
      var z = new window.JSZip(), used = {};
      items.forEach(function (it) {
        if (!it.res || it.el.classList.contains('err')) return;
        var n = fileName(it), b = n.replace(/(\.[^.]+)$/, ''), e = n.slice(b.length), k = 1;
        while (used[n.toLowerCase()]) n = b + '-' + (++k) + e;
        used[n.toLowerCase()] = 1;
        z.file(n, it.res.blob);
      });
      var blob = await z.generateAsync({ type: 'blob' });
      var a = d.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = 'snapshrink-images.zip'; d.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
      say('ZIP file downloaded.');
    } catch (e) {
      say(e.message); els.sumD.textContent = e.message;
    } finally { btn.disabled = false; btn.textContent = label; }
  });
})();
