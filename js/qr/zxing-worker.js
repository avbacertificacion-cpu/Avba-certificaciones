/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — el lector de QR en un hilo aparte (lo usa js/lector-qr.js)

   Pedido del usuario: «Podemos mejorar la lectura de los qr, en las tablets es muy lenta la lectura». Lee con ZXing
   (ZXing-C++ en WebAssembly: zxing-reader.js y zxing_reader-<versión>.wasm de esta carpeta, sin cambios; licencias en
   LICENSE-zxing.txt). Medido con imágenes como las de la cámara frontal de una tableta (el QR del carnet de 3.3 cm, con
   el grano de la cámara, reflejos de la mica, inclinado): unas 7 veces más rápido que jsQR y lee aunque la imagen traiga
   grano, que a jsQR lo detiene (y entonces tarda 10 veces más en cada imagen). Va en un hilo aparte para que la pantalla
   de la cámara no se trabe mientras lee. Todo se queda en el equipo: la imagen no sale de aquí.

   La página manda { id, w, h, buf (los píxeles RGBA, transferidos), inv } y recibe { id, ms, valido, texto, puntos } —
   puntos: las 4 esquinas del QR [arriba-izq, arriba-der, abajo-der, abajo-izq] en píxeles de esa imagen; si ZXing vio un
   QR que no pudo leer (muy borroso), valido es false con sus puntos: si se ve grande, la página dice «aléjalo»—. Al empezar
   manda { listo: true, version } o { fallo: 'motivo' } (la página sigue con jsQR).
   ══════════════════════════════════════════════════════════════ */
'use strict';
var OPCIONES = { formats: ['QRCode'], tryHarder: true, tryRotate: false, tryInvert: false, maxNumberOfSymbols: 1, returnErrors: true };
var OPCIONES_INV = { formats: ['QRCode'], tryHarder: true, tryRotate: false, tryInvert: true, maxNumberOfSymbols: 1, returnErrors: true };
var listo = null;

function motivo(e) { return String((e && e.message) || e || 'error'); }
try {
  self.importScripts('zxing-reader.js');
  var Z = self.ZXingWASM;
  // El .wasm lleva la versión en su nombre (siempre el de este mismo zxing-reader.js) y se baja de esta carpeta, nunca de
  // internet: así funciona en la planta y una versión nueva nunca se junta con el .wasm de otra
  var wasm = new URL('zxing_reader-' + Z.ZXING_WASM_VERSION + '.wasm', self.location.href).href;
  listo = Z.prepareZXingModule({
    overrides: { locateFile: function (ruta, prefijo) { return /\.wasm$/.test(ruta) ? wasm : prefijo + ruta; } },
    fireImmediately: true
  });
  listo.then(function () { self.postMessage({ listo: true, version: Z.ZXING_WASM_VERSION }); },
             function (e) { listo = null; self.postMessage({ fallo: 'No se pudo preparar el lector ZXing: ' + motivo(e) }); });
} catch (e) {
  listo = null;
  self.postMessage({ fallo: 'No se pudo bajar el lector ZXing: ' + motivo(e) });
}

function punto(p) { return p ? [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10] : null; }
self.onmessage = function (ev) {
  var d = ev.data || {};
  if (!d.buf || !d.w || !d.h) return;
  if (!listo) { self.postMessage({ id: d.id, error: 'sin lector' }); return; }
  listo.then(function () {
    var t0 = Date.now();
    var img = { data: new Uint8ClampedArray(d.buf), width: d.w, height: d.h };
    return self.ZXingWASM.readBarcodes(img, d.inv ? OPCIONES_INV : OPCIONES).then(function (r) {
      var x = r && r[0], res = { id: d.id, ms: Date.now() - t0 };
      if (x) {
        res.valido = !!x.isValid;
        res.texto = x.isValid ? String(x.text || '') : '';
        var p = x.position;
        if (p) res.puntos = [punto(p.topLeft), punto(p.topRight), punto(p.bottomRight), punto(p.bottomLeft)];
      }
      self.postMessage(res);
    });
  }).catch(function (e) { self.postMessage({ id: d.id, error: motivo(e) }); });
};
