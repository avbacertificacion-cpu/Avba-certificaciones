/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — LECTURA DEL DOCUMENTO (OCR)

   Tesseract.js (Apache-2.0) corre en el propio navegador, en un hilo aparte,
   con los archivos de esta carpeta (lib/tesseract-7.0.0: el motor en
   WebAssembly y el idioma español): no se manda la imagen a ningún servicio.
   La primera lectura baja ~5 MB (después quedan en el equipo).

   RD.OCR.leer(imagen, { progreso(p, texto), mrz }) → { texto, conf, ms, prep }
   · ms: lo que tardó la lectura; prep: lo que se esperó a que el lector estuviera listo
     (la primera vez baja ~5 MB; después, 0). Quien mide «del toque al veredicto» suma los dos.
   RD.OCR.preparar() → precalienta el lector (la visita guiada y «Subir» lo llaman antes de leer).
   RD.OCR.listo()    → true si ya está preparado en este equipo.
   · imagen: canvas, <img>, archivo (Blob) o dataURL.
   · Antes de leer: gris, contraste y un ancho de 1,100 a 1,800 px.
   · mrz: si no se leyó bien la zona de lectura del reverso de la INE, se
     vuelve a leer sólo la parte de abajo con los caracteres de la MRZ.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const O = RD.OCR = {};
  const yo = document.currentScript ? document.currentScript.src : location.href;
  const BASE = yo.replace(/js\/rd-ocr\.js.*$/, '') + 'lib/tesseract-7.0.0/';
  const SIMD = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  let cargando = null, worker = null, cola = Promise.resolve(), avisar = null;

  O.soportado = function () {
    try { return typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array(SIMD)) && typeof Worker !== 'undefined'; }
    catch (e) { return false; }
  };
  function script(src) {
    return new Promise((ok, mal) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el lector de documentos'));
      document.head.appendChild(s);
    });
  }
  /* Un lector que no contesta (sin conexión a medio bajar, o el servidor no deja correr WebAssembly) no deja la ventana
     colgada: a su tiempo falla, se cierra el hilo y la siguiente lectura empieza de cero. */
  const CARGA_MS = 75000, LECTURA_MS = 40000;
  function conTiempo(promesa, ms, msg) {
    let t;
    return Promise.race([promesa, new Promise((ok, mal) => { t = setTimeout(() => mal(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
  }
  function reiniciar() {
    const w = worker; worker = null; cargando = null; cola = Promise.resolve();
    if (w) try { w.terminate(); } catch (e) { /* ya estaba cerrado */ }
  }
  O.listo = () => !!worker;
  O.preparar = function () {
    if (worker) return Promise.resolve(worker);
    if (!cargando) {
      cargando = (async () => {
        if (!O.soportado()) throw new Error('Este navegador no puede leer documentos (necesita una versión reciente)');
        if (!G.Tesseract) await script(BASE + 'tesseract.min.js');
        let vencido = false;
        const creando = G.Tesseract.createWorker('spa', 1, {
          workerPath: BASE + 'worker.min.js',
          corePath: BASE + 'tesseract-core-simd-lstm.js',
          langPath: BASE.replace(/\/$/, ''),
          workerBlobURL: false,
          cacheMethod: 'write', cachePath: 'rdemo-ocr',
          logger: m => { if (avisar) avisar(m); }
        });
        creando.then(w => { if (vencido) try { w.terminate(); } catch (e) { /* nada */ } }, () => {});
        let w;
        try { w = await conTiempo(creando, CARGA_MS, 'El lector de documentos no terminó de cargar en este equipo'); }
        catch (e) { vencido = true; throw e; }
        await w.setParameters({ preserve_interword_spaces: '1' });
        worker = w;
        return w;
      })().catch(e => { cargando = null; throw e; });
    }
    return cargando;
  };

  /* ── Imagen → canvas ── */
  O.aCanvas = async function (src) {
    if (src instanceof HTMLCanvasElement) return src;
    let img = src;
    if (typeof Blob !== 'undefined' && src instanceof Blob) {
      if (G.createImageBitmap) {
        try { img = await createImageBitmap(src, { imageOrientation: 'from-image' }); } catch (e) { img = await cargarImg(URL.createObjectURL(src)); }
      } else img = await cargarImg(URL.createObjectURL(src));
    } else if (typeof src === 'string') img = await cargarImg(src);
    const c = document.createElement('canvas');
    c.width = img.width || img.naturalWidth; c.height = img.height || img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  };
  function cargarImg(url) {
    return new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => mal(new Error('No se pudo abrir la imagen')); i.src = url; });
  }
  /* Gris, contraste (percentiles 2–98) y tamaño cómodo para el OCR. */
  O.preparaImagen = function (c) {
    const ancho = c.width > 1800 ? 1800 : c.width < 1000 ? 1200 : c.width;
    const k = ancho / c.width;
    const o = document.createElement('canvas');
    o.width = Math.round(c.width * k); o.height = Math.round(c.height * k);
    const x = o.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, o.width, o.height);
    const im = x.getImageData(0, 0, o.width, o.height), d = im.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 306 + d[i + 1] * 601 + d[i + 2] * 117) >> 10; d[i] = g; hist[g]++; }
    const total = d.length / 4;
    let acc = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.02) { lo = v; break; } }
    acc = 0;
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.02) { hi = v; break; } }
    const rango = Math.max(30, hi - lo);
    for (let i = 0; i < d.length; i += 4) { const g = Math.max(0, Math.min(255, Math.round((d[i] - lo) * 255 / rango))); d[i] = d[i + 1] = d[i + 2] = g; d[i + 3] = 255; }
    x.putImageData(im, 0, 0);
    return o;
  };

  /* ── Leer ── */
  O.leer = async function (src, opc) {
    const o = opc || {}, prog = o.progreso || function () {};
    /* El avance sólo sube (cada etapa del lector reporta el suyo de 0 a 1) y dice qué está pasando, sin prometer un tiempo:
       la primera vez el lector se descarga (con poca señal tarda más); después ya está en el equipo. */
    let ya = 0;
    const sube = (v, t) => { ya = Math.max(ya, v); prog(ya, t); };
    sube(0.02, 'Preparando el lector…');
    avisar = m => {
      const st = m.status || '', p = m.progress || 0;
      if (st === 'recognizing text') sube(0.3 + 0.62 * p, 'Leyendo el texto del documento…');
      else if (/tesseract core/.test(st)) sube(0.04 + 0.14 * p, 'Bajando el lector de documentos (sólo la primera vez; con poca señal tarda más)…');
      else if (/traineddata/.test(st)) sube(0.18 + 0.08 * p, 'Bajando el español del lector (sólo la primera vez)…');
      else if (/loading|initializ/.test(st)) sube(0.04 + 0.24 * p, 'Preparando el lector…');
    };
    const tp = performance.now();
    const w = await O.preparar();
    const prep = Math.round(performance.now() - tp);
    const t0 = performance.now();
    const img = O.preparaImagen(await O.aCanvas(src));
    const trabajo = cola.then(async () => {
      const r = await w.recognize(img);
      let texto = r.data.text || '';
      if (o.mrz && RD.V) {
        const m = RD.V.mrzLeer(texto);
        if (!m || !m.ok) {
          prog(0.93, 'Leyendo la zona de lectura del reverso…');
          await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<' });
          try {
            const r2 = await w.recognize(img, { rectangle: { left: 0, top: Math.round(img.height * 0.62), width: img.width, height: Math.round(img.height * 0.38) } });
            texto += '\n' + (r2.data.text || '');
          } finally { await w.setParameters({ tessedit_char_whitelist: '' }); }
        }
      }
      return { texto, conf: Math.round(r.data.confidence || 0) };
    });
    cola = trabajo.catch(() => {});
    let r;
    try { r = await conTiempo(trabajo, LECTURA_MS, 'El lector de documentos no contestó'); }
    catch (e) { reiniciar(); throw e; }
    prog(1, 'Listo');
    return { texto: r.texto, conf: r.conf, ms: Math.round(performance.now() - t0), prep };
  };
})(window);
