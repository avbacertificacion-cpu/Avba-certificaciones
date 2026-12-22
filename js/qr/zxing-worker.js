/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — el lector de QR en un hilo aparte (lo usa js/lector-qr.js)

   Pedido del usuario: «Podemos mejorar la lectura de los qr, en las tablets es muy lenta la lectura». Lee con ZXing
   (ZXing-C++ en WebAssembly: zxing-reader.js y zxing_reader-<versión>.wasm de esta carpeta, sin cambios; licencias en
   LICENSE-zxing.txt). Medido con imágenes como las de la cámara frontal de una tableta (el QR del carnet de 3.3 cm, con
   el grano de la cámara, reflejos de la mica, inclinado): unas 7 veces más rápido que jsQR y lee aunque la imagen traiga
   grano, que a jsQR lo detiene (y entonces tarda 10 veces más en cada imagen). Va en un hilo aparte para que la pantalla
   de la cámara no se trabe mientras lee. Todo se queda en el equipo: la imagen no sale de aquí.

   La página manda { id, w, h, buf (los píxeles RGBA, transferidos), bin, ref } — bin: 'local' (LocalAverage, con tryHarder y
   tryDownscale: el de siempre) o 'fijo' (FixedThreshold: unas 3 veces más barato y lee lo que LocalAverage no, el QR más lejos
   o con poco contraste; con la exposición mala falla, por eso la página alterna uno y otro cuadro por cuadro); ref (opcional):
   [x, y], el centro del recuadro de la cámara en esa imagen (de los QR que se leen se entrega el más cercano a ese punto; sin
   ref, al centro de la imagen). También entiende el mensaje de antes, { …, inv } (inv: probar además la imagen invertida), por
   si una página abierta desde antes habla con este hilo. Responde { id, ms, bin, valido, texto, puntos } — ms: lo que tardó aquí
   (pasar a gris y leer); bin: con cuál leyó ('local', 'fijo' o 'inv'); puntos: las 4 esquinas del QR [arriba-izq, arriba-der,
   abajo-der, abajo-izq] en píxeles de esa imagen; si ZXing vio un QR que no pudo leer (muy borroso), valido es false con sus
   puntos: si se ve grande, la página dice «aléjalo»—. Con otros: true (la planta que entra con documentos oficiales, TMZ) lee además
   los códigos de barras de una licencia (PDF417, DataMatrix, Aztec, Code128) y responde formato. Al empezar manda { listo: true, version } o { fallo: 'motivo' } (la página
   sigue con jsQR).

   Qué cambió (medido; ver CLAUDE.md, «Lector de QR en la página»):
   1) Se piden TODOS los QR de la imagen (maxNumberOfSymbols 255; antes 1). Con 1 y returnErrors, un «QR» que no se puede
      leer (un juego de marcas de búsqueda que no decodifica: un reflejo de la mica, la orilla del carnet) ocupaba el único
      lugar y ZXing dejaba de buscar: el QR verdadero de esa misma imagen no se leía. Con imágenes difíciles (reflejo,
      perspectiva, distancia, poca luz) se leen de 6 a 28 % más imágenes, sin costo y sin lecturas falsas. De los que se leen
      se entrega el MÁS CERCANO AL RECUADRO (ref; sin él, al centro de la imagen): la siguiente persona de la fila puede traer
      su carnet a la vista en otro lado; si ninguno se lee, para «Aleja un poco el QR» el que no se pudo leer MÁS GRANDE.
   2) El gris se calcula aquí, con la luminancia ENTERA (los mismos pesos 306/601/117 de zxing-reader.js, de 4 bytes a la
      vez), directo a la memoria del módulo, en un búfer que se reutiliza (sin pedir y soltar memoria en cada imagen). Sólo
      el canal verde costaba 0.2–0.5 ms menos pero, con luz de color y el grano de la cámara (distinto en cada canal), leía
      de 2 a 13 % menos.
   3) Las opciones van ya codificadas (una vez, al arrancar), no en cada imagen.
   4) Con poca luz, FixedThreshold no: su umbral es fijo (la mitad del gris) y, si lo blanco del QR queda por debajo (luz cálida
      tenue: lo blanco a ~100 de 255), no lee nada. Al pasar a gris se cuenta, en 1 de cada 8 píxeles, qué tan claro es lo más
      claro de la imagen (el gris que deja abajo al 98 %); si no llega a CLARO_MIN, el cuadro que pidió 'fijo' se lee con
      LocalAverage (medido en la revisión: con luz cálida tenue y la CPU 4 veces más lenta, del QR a la lectura p50 185 ms y p90
      228, contra 203/311 alternando siempre y 194/241 antes; con luz normal no cambia).
   Si el módulo no trae readBarcodesFromPixmap (otra versión de zxing-wasm), se lee como antes (readBarcodes).
   ══════════════════════════════════════════════════════════════ */
'use strict';
var BASE = { formats: ['QRCode'], tryHarder: true, tryRotate: false, tryInvert: false, maxNumberOfSymbols: 255, returnErrors: true };
// Las tres maneras de leer: la de siempre (LocalAverage), la barata (FixedThreshold) y la de antes con la imagen invertida
var OPCIONES = {
  local: BASE,
  fijo: Object.assign({}, BASE, { binarizer: 'FixedThreshold' }),
  inv: Object.assign({}, BASE, { tryInvert: true })
};
// Los demás códigos de un documento oficial (sólo cuando la página lo pide: revisar todos cuesta más)
OPCIONES.otros = Object.assign({}, BASE, { formats: ['QRCode', 'PDF417', 'DataMatrix', 'Aztec', 'Code128'], tryRotate: true, returnErrors: false });
var Z = null, M = null, listo = null;
var COD = null;                     // las opciones ya codificadas para el módulo (con readBarcodesFromPixmap)
var ptr = 0, cap = 0;               // el búfer del gris en la memoria del módulo (se reutiliza)
var LE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;      // (los equipos son little-endian; si no, byte por byte)
var HIST = new Uint32Array(256);   // cuántos píxeles de cada gris (1 de cada 8), para saber si hay luz para FixedThreshold
var CLARO_MIN = 140;               // lo más claro de la imagen (el gris del 98 %) por debajo de esto: FixedThreshold no puede
var ahora = typeof performance === 'object' && performance.now ? function () { return performance.now(); } : function () { return Date.now(); };

function motivo(e) { return String((e && e.message) || e || 'error'); }
/** Las opciones como las pide el módulo (lo mismo que hace zxing-reader.js en cada lectura) */
function codificar(o) {
  var r = Object.assign({}, Z.defaultReaderOptions, o);
  return Object.assign({}, r, {
    formats: Z.encodeFormats(r.formats), binarizer: Z.BINARIZERS.indexOf(r.binarizer), eanAddOnSymbol: Z.EAN_ADD_ON_SYMBOLS.indexOf(r.eanAddOnSymbol),
    textMode: Z.TEXT_MODES.indexOf(r.textMode), characterSet: Z.CHARACTER_SETS.indexOf(r.characterSet), tryCode39ExtendedMode: r.tryCode39ExtendedMode !== false
  });
}
try {
  self.importScripts('zxing-reader.js');
  Z = self.ZXingWASM;
  // El .wasm lleva la versión en su nombre (siempre el de este mismo zxing-reader.js) y se baja de esta carpeta, nunca de
  // internet: así funciona en la planta y una versión nueva nunca se junta con el .wasm de otra
  var wasm = new URL('zxing_reader-' + Z.ZXING_WASM_VERSION + '.wasm', self.location.href).href;
  listo = Z.prepareZXingModule({
    overrides: { locateFile: function (ruta, prefijo) { return /\.wasm$/.test(ruta) ? wasm : prefijo + ruta; } },
    fireImmediately: true
  });
  listo.then(function (m) {
    M = m || null;
    try {
      if (M && typeof M.readBarcodesFromPixmap === 'function' && typeof M._malloc === 'function' && M.HEAPU8 &&
          Z.defaultReaderOptions && typeof Z.encodeFormats === 'function' && Z.BINARIZERS && Z.BINARIZERS.indexOf('FixedThreshold') >= 0)
        COD = { local: codificar(OPCIONES.local), fijo: codificar(OPCIONES.fijo), inv: codificar(OPCIONES.inv), otros: codificar(OPCIONES.otros) };
    } catch (e) { COD = null; }
    calentar();
    self.postMessage({ listo: true, version: Z.ZXING_WASM_VERSION });
  }, function (e) { listo = null; self.postMessage({ fallo: 'No se pudo preparar el lector ZXing: ' + motivo(e) }); });
} catch (e) {
  listo = null;
  self.postMessage({ fallo: 'No se pudo bajar el lector ZXing: ' + motivo(e) });
}

/** Las primeras lecturas de un lector recién abierto son más lentas (el WebAssembly todavía no está optimizado): unas
    imágenes de prueba (grano sin QR) antes de decir que está listo, cuando todavía nadie lee (se prepara al abrir la página). */
function calentar() {
  if (!COD) return;
  try {
    var L = 480, g = new Uint8Array(L * L), x = 12345;
    for (var i = 0; i < g.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; g[i] = ((i % L) >> 2) + (x >>> 23) & 255; }
    for (var k = 0; k < 4; k++) leerGris(g, L, L, k % 2 ? COD.fijo : COD.local);
  } catch (e) {}
}
/** Pide (una vez, o si la imagen crece) el búfer del gris en la memoria del módulo */
function bufer(n) {
  if (n <= cap && ptr) return true;
  if (ptr) { try { M._free(ptr); } catch (e) {} ptr = 0; cap = 0; }
  ptr = M._malloc(n);
  if (!ptr) return false;
  cap = n;
  return true;
}
/** RGBA → gris con la luminancia entera, directo en la memoria del módulo (HEAPU8 se lee cada vez: la memoria puede crecer).
    De paso cuenta el gris de 1 de cada 8 píxeles (HIST: ver claro()). */
function aGris(buf, n) {
  var d = M.HEAPU8.subarray(ptr, ptr + n), i, x, v;
  HIST.fill(0);
  if (LE) {
    var u = new Uint32Array(buf, 0, n);
    for (i = 0; i < n; i++) { x = u[i]; v = d[i] = (306 * (x & 255) + 601 * ((x >>> 8) & 255) + 117 * ((x >>> 16) & 255) + 512) >> 10; if ((i & 7) === 0) HIST[v]++; }
  } else {
    var b = new Uint8Array(buf, 0, n * 4);
    for (i = 0; i < n; i++) { x = i << 2; v = d[i] = (306 * b[x] + 601 * b[x + 1] + 117 * b[x + 2] + 512) >> 10; if ((i & 7) === 0) HIST[v]++; }
  }
}
/** Lo mismo que cuenta aGris, para la lectura de antes (readBarcodes: zxing-reader.js pasa a gris por su cuenta) */
function contarGris(buf, n) {
  var b = new Uint8Array(buf, 0, n * 4), i, x;
  HIST.fill(0);
  for (i = 0; i < n; i += 8) { x = i << 2; HIST[(306 * b[x] + 601 * b[x + 1] + 117 * b[x + 2] + 512) >> 10]++; }
}
/** Qué tan claro es lo más claro de la imagen: el gris que deja abajo al 98 % de los píxeles contados */
function claro() {
  var tot = 0, k, n = 0;
  for (k = 0; k < 256; k++) tot += HIST[k];
  if (!tot) return 255;
  for (k = 0; k < 256; k++) { n += HIST[k]; if (n >= 0.98 * tot) return k; }
  return 255;
}
/** Con cuál se lee: el que pidió la página, salvo 'fijo' con poca luz (LocalAverage sí lee ahí) */
function conLuz(cual) { return cual === 'fijo' && claro() < CLARO_MIN ? 'local' : cual; }
/** Lee un gris (ya en Uint8Array) — sólo para calentar */
function leerGris(g, w, h, o) {
  if (!bufer(w * h)) return;
  M.HEAPU8.set(g, ptr);
  var v = M.readBarcodesFromPixmap(ptr, w, h, o);
  try { v.size(); } finally { v.delete(); }
}

function punto(p) { return p ? [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10] : null; }
function lado(p) {
  var d = function (a, b) { return a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0; };
  return (d(p.topLeft, p.topRight) + d(p.topLeft, p.bottomLeft)) / 2;
}
/** De todos los QR que vio ZXing: el que se leyó más cerca del recuadro (ref: [x, y] en esta imagen; sin él, el centro de la
    imagen); si ninguno se leyó, el más grande (para «Aleja un poco el QR»). lista(k) da el k-ésimo resultado ({ isValid, text,
    position }). */
function elegir(n, lista, w, h, ref) {
  var bueno = null, dBueno = Infinity, malo = null, lMalo = -1;
  var rx = w / 2, ry = h / 2;
  if (Array.isArray(ref) && isFinite(ref[0]) && isFinite(ref[1])) { rx = +ref[0]; ry = +ref[1]; }
  for (var k = 0; k < n; k++) {
    var y = lista(k), p = y && y.position;
    if (!y) continue;
    if (y.isValid) {
      var d = p && p.topLeft && p.bottomRight ? Math.hypot((p.topLeft.x + p.topRight.x + p.bottomRight.x + p.bottomLeft.x) / 4 - rx,
                                                          (p.topLeft.y + p.topRight.y + p.bottomRight.y + p.bottomLeft.y) / 4 - ry) : 1e9;
      if (d < dBueno) { bueno = { valido: true, texto: String(y.text || ''), p: p, formato: String(y.format || '') }; dBueno = d; }
    } else if (p && p.topLeft) {
      var l = lado(p);
      if (l > lMalo) { malo = { valido: false, texto: '', p: p }; lMalo = l; }
    }
  }
  return bueno || malo;
}
function responder(id, t0, x, cual) {
  var res = { id: id, ms: Math.round((ahora() - t0) * 100) / 100, bin: cual };
  if (x) {
    res.valido = !!x.valido;
    res.texto = x.valido ? x.texto : '';
    if (cual === 'otros') res.formato = x.formato || '';
    var p = x.p;
    if (p) res.puntos = [punto(p.topLeft), punto(p.topRight), punto(p.bottomRight), punto(p.bottomLeft)];
  }
  self.postMessage(res);
}

self.onmessage = function (ev) {
  var d = ev.data || {};
  if (!d.buf || !d.w || !d.h) return;
  if (!listo) { self.postMessage({ id: d.id, error: 'sin lector' }); return; }
  listo.then(function () {
    var t0 = ahora(), n = d.w * d.h, cual = d.otros ? 'otros' : d.inv ? 'inv' : d.bin === 'fijo' ? 'fijo' : 'local';
    if (d.buf.byteLength < n * 4) throw new Error('la imagen no trae sus píxeles');
    // Lo rápido: el gris directo en la memoria del módulo y las opciones ya codificadas
    if (COD && bufer(n)) {
      aGris(d.buf, n);
      cual = conLuz(cual);
      var v = M.readBarcodesFromPixmap(ptr, d.w, d.h, COD[cual]), x = null;
      try { x = elegir(v.size(), function (k) { return v.get(k); }, d.w, d.h, d.ref); } finally { v.delete(); }
      responder(d.id, t0, x, cual);
      return;
    }
    // Como antes (otra versión del módulo): zxing-reader.js convierte y lee
    if (cual === 'fijo') { contarGris(d.buf, n); cual = conLuz(cual); }
    var img = { data: new Uint8ClampedArray(d.buf), width: d.w, height: d.h };
    return Z.readBarcodes(img, OPCIONES[cual]).then(function (r) {
      r = r || [];
      responder(d.id, t0, elegir(r.length, function (k) { return r[k]; }, d.w, d.h, d.ref), cual);
    });
  }).catch(function (e) { self.postMessage({ id: d.id, error: motivo(e) }); });
};
