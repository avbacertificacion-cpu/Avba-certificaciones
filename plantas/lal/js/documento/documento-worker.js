/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — lee los renglones de una INE o de un pasaporte en un hilo aparte (lo usa js/lector-qr.js)

   La página manda { id, w, h, buf } — buf: los píxeles RGBA (transferidos) de la parte de la imagen donde está el recuadro—. Aquí:
   1) se BUSCAN los renglones (dos o tres franjas largas, juntas, parejas y del mismo alto: buscar); casi ninguna imagen los trae y
      esto cuesta unos milisegundos, así la cámara puede preguntar todo el tiempo;
   2) sólo si los hay, se recortan derechos, se amplían, se les quita el fondo y los LEE Tesseract (WebAssembly) con un modelo hecho
      para esta letra (OCR-B: mrz.traineddata);
   3) CA_DOCUMENTO.leer (js/documento/mrz.js) revisa sus números de control.
   Responde { id, ms, banda: false } si no hay renglones, o { id, ms, banda: true, caja, doc } — caja: dónde están en esa imagen, en
   píxeles ({x, y, w, h}); doc: lo leído (null si no se entendió)—. Al empezar, { listo: true } o { fallo: 'motivo' }.
   La imagen y lo leído se quedan en el equipo: nada de esto se manda a ningún lado. Cuidado 53.
   ══════════════════════════════════════════════════════════════ */
'use strict';
var T = null, api = null, listo = false;
var ahora = typeof performance === 'object' && performance.now ? function () { return performance.now(); } : function () { return Date.now(); };
function motivo(e) { return String((e && e.message) || e || 'error'); }

var ALTO = 34;                 // a este alto de letra se lee mejor (medido: de 30 a 40)
var MIN_LETRA = 7;             // menos píxeles de alto en la cámara: no se alcanza a leer

/** RGBA → gris */
function gris(buf, n) {
  var g = new Uint8Array(n), u = new Uint8Array(buf), i, j;
  for (i = 0, j = 0; i < n; i++, j += 4) g[i] = (306 * u[j] + 601 * u[j + 1] + 117 * u[j + 2] + 512) >> 10;
  return g;
}
/** Una copia reducida k veces (el promedio de cada cuadro) */
function reducir(g, w, h, k) {
  if (k <= 1) return { g: g, w: w, h: h };
  var W = Math.floor(w / k), H = Math.floor(h / k), o = new Uint8Array(W * H), x, y, i, j, s, q = k * k;
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
    s = 0;
    for (j = 0; j < k; j++) { var b = (y * k + j) * w + x * k; for (i = 0; i < k; i++) s += g[b + i]; }
    o[y * W + x] = s / q;
  }
  return { g: o, w: W, h: H };
}
/**
 * Busca los renglones: donde las letras van seguidas hay muchos cambios de claro a oscuro a lo ancho. Se marcan, se unen los huecos
 * entre letras y quedan franjas; las del documento son dos o tres, largas, del mismo largo, una abajo de la otra y con el mismo paso.
 * Responde [{x0, y0, x1, y1 (el eje de cada una, de izquierda a derecha), alto}] en píxeles de la imagen, o null.
 */
function buscar(g0, w0, h0) {
  var k = Math.max(1, Math.round(w0 / 420)), r = reducir(g0, w0, h0, k), g = r.g, w = r.w, h = r.h, n = w * h, x, y, i;
  var d = new Uint8Array(n), hist = new Uint32Array(256), v;
  for (y = 0; y < h; y++) for (x = 1; x < w - 1; x++) { i = y * w + x; v = Math.abs(g[i + 1] - g[i - 1]); d[i] = v; hist[v]++; }
  var tot = 0, corte = 255;
  for (i = 255; i > 0; i--) { tot += hist[i]; if (tot > n * 0.13) { corte = i; break; } }
  corte = Math.max(14, Math.min(60, corte));
  // Se unen los huecos de hasta «hueco» píxeles en cada fila (los espacios entre letras) y se quita lo suelto
  var hueco = Math.max(4, Math.round(w * 0.022)), m = new Uint8Array(n), ult, a;
  for (y = 0; y < h; y++) {
    ult = -1; a = y * w;
    for (x = 0; x < w; x++) if (d[a + x] >= corte) {
      if (ult >= 0 && x - ult <= hueco) for (i = ult + 1; i < x; i++) m[a + i] = 1;
      m[a + x] = 1; ult = x;
    }
  }
  // Las filas cortas (menos de 12 % del ancho) no son renglones: fuera, para que no peguen un renglón con otro
  var minT = Math.round(w * 0.12), ini;
  for (y = 0; y < h; y++) {
    a = y * w; ini = -1;
    for (x = 0; x <= w; x++) {
      if (x < w && m[a + x]) { if (ini < 0) ini = x; }
      else if (ini >= 0) { if (x - ini < minT) for (i = ini; i < x; i++) m[a + i] = 0; ini = -1; }
    }
  }
  // Las manchas (4-conexas)
  var et = new Int32Array(n), pila = new Int32Array(n), sp, L = [], num = 0, p, q;
  for (i = 0; i < n; i++) {
    if (!m[i] || et[i]) continue;
    num++; sp = 0; pila[sp++] = i; et[i] = num;
    var x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    while (sp) {
      p = pila[--sp]; x = p % w; y = (p - x) / w; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      sx += x; sy += y; sxx += x * x; sxy += x * y;
      if (x > 0 && m[q = p - 1] && !et[q]) { et[q] = num; pila[sp++] = q; }
      if (x < w - 1 && m[q = p + 1] && !et[q]) { et[q] = num; pila[sp++] = q; }
      if (y > 0 && m[q = p - w] && !et[q]) { et[q] = num; pila[sp++] = q; }
      if (y < h - 1 && m[q = p + w] && !et[q]) { et[q] = num; pila[sp++] = q; }
    }
    var an = x1 - x0 + 1;
    if (an < w * 0.28 || area < an * 2) continue;
    var var_ = sxx - sx * sx / area, pend = var_ > 0 ? (sxy - sx * sy / area) / var_ : 0, my = sy / area, mx = sx / area, al = area / an;
    if (Math.abs(pend) > 0.27 || an / al < 11 || an / al > 60) continue;
    L.push({ x0: x0, x1: x1, y0: my + pend * (x0 - mx), y1: my + pend * (x1 - mx), al: al, an: an, my: my, pend: pend });
  }
  if (L.length < 2) return null;
  L.sort(function (a, b) { return a.my - b.my; });
  // El mejor grupo de 3 (o de 2) seguidos: del mismo largo y alto, con el mismo inicio y el mismo paso
  var junto = function (a, b) {
    var medio = (Math.max(a.x0, b.x0) + Math.min(a.x1, b.x1)) / 2, ya = a.y0 + a.pend * (medio - a.x0), yb = b.y0 + b.pend * (medio - b.x0), paso = yb - ya, al = (a.al + b.al) / 2;
    if (Math.min(a.an, b.an) / Math.max(a.an, b.an) < 0.7 || Math.min(a.al, b.al) / Math.max(a.al, b.al) < 0.55) return 0;
    if (Math.abs(a.x0 - b.x0) > Math.max(a.an, b.an) * 0.09 || Math.abs(a.pend - b.pend) > 0.05) return 0;
    return paso > al * 1.15 && paso < al * 4 ? paso : 0;
  };
  var mejor = null, s1, s2, t, z;
  for (i = 0; i < L.length; i++) for (t = i + 1; t < L.length && t < i + 6; t++) {
    s1 = junto(L[i], L[t]);
    if (!s1) continue;
    var gr = [L[i], L[t]];
    for (z = t + 1; z < L.length && z < t + 6; z++) { s2 = junto(L[t], L[z]); if (s2 && Math.abs(s1 - s2) < Math.max(s1, s2) * 0.3) { gr.push(L[z]); break; } }
    var pts = (gr.length === 3 ? 1.35 : 1) * (gr[0].an + gr[1].an);
    if (!mejor || pts > mejor.pts) mejor = { pts: pts, l: gr };
  }
  if (!mejor) return null;
  var an = Math.max.apply(null, mejor.l.map(function (l) { return l.an; })) * k;
  // El alto de la letra, por el largo del renglón: 30 letras (INE) o 44 (pasaporte) a 10 por pulgada, de 2.4 mm de alto
  var alto = an / (mejor.l.length === 3 ? 30 : 44) * 0.96;
  if (alto < MIN_LETRA) return { chico: true };
  return { l: mejor.l.map(function (l) { return { x0: l.x0 * k, x1: (l.x1 + 1) * k, y0: (l.y0 + 0.5) * k, y1: (l.y1 + 0.5) * k }; }), alto: alto, ancho: an };
}
/** Un renglón derecho, ampliado, con el fondo parejo y un margen blanco: listo para leer */
function recortar(g, w, h, l, alto) {
  var e = ALTO / alto, mg = 1.1 * alto, X0 = l.x0 - mg, X1 = l.x1 + mg, dx = l.x1 - l.x0, pend = (l.y1 - l.y0) / dx, c = 1 / Math.sqrt(1 + pend * pend), s = pend * c;
  var W = Math.round((X1 - X0) * e), H = Math.round(alto * 1.9 * e), o = new Float32Array(W * H), x, y, u, v, fx, fy, ix, iy, a;
  var oy = l.y0 - pend * (l.x0 - X0), med = H / 2;
  for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
    u = X0 + (x * c - (y - med) * s) / e; v = oy + (x * s + (y - med) * c) / e;
    if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) { o[y * W + x] = -1; continue; }
    ix = u | 0; iy = v | 0; fx = u - ix; fy = v - iy; a = iy * w + ix;
    o[y * W + x] = (g[a] * (1 - fx) + g[a + 1] * fx) * (1 - fy) + (g[a + w] * (1 - fx) + g[a + w + 1] * fx) * fy;
  }
  // Fondo y tinta de cada tramo (por columnas de ~1.5 letras, suavizados): una sombra o un reflejo a lo ancho no cambia la letra
  var P = Math.max(8, Math.round(ALTO * 1.4)), n = Math.ceil(W / P), claro = [], oscuro = [], j, b = [];
  for (j = 0; j < n; j++) {
    b.length = 0;
    for (y = 0; y < H; y += 2) for (x = j * P; x < Math.min(W, (j + 1) * P); x += 2) if (o[y * W + x] >= 0) b.push(o[y * W + x]);
    b.sort(function (p, q) { return p - q; });
    claro[j] = b.length ? b[Math.floor(b.length * 0.86)] : 255; oscuro[j] = b.length ? b[Math.floor(b.length * 0.04)] : 0;
  }
  var glob = claro.map(function (c2, q) { return c2 - oscuro[q]; }).sort(function (p, q) { return p - q; })[Math.floor(n * 0.6)] || 60;
  var sua = function (v2) { return v2.map(function (_, q) { var t = 0, c3 = 0; for (var z = Math.max(0, q - 1); z <= Math.min(n - 1, q + 1); z++) { t += v2[z]; c3++; } return t / c3; }); };
  claro = sua(claro); oscuro = sua(oscuro);
  var out = new Uint8Array(W * H), f, f0, f1, cl, osc;
  for (x = 0; x < W; x++) {
    f = Math.max(0, Math.min(n - 1, (x + 0.5) / P - 0.5)); f0 = Math.floor(f); f1 = Math.min(n - 1, f0 + 1); f -= f0;
    cl = claro[f0] * (1 - f) + claro[f1] * f; osc = Math.min(oscuro[f0] * (1 - f) + oscuro[f1] * f, cl - glob * 0.75);
    for (y = 0; y < H; y++) { a = o[y * W + x]; out[y * W + x] = a < 0 ? 255 : Math.max(0, Math.min(255, 255 * (a - osc) / Math.max(12, cl - osc))); }
  }
  return { g: out, w: W, h: H };
}
/** Los renglones en una sola imagen (PGM), uno abajo de otro con espacio */
function juntar(rs) {
  var W = Math.max.apply(null, rs.map(function (r) { return r.w; })) + 20, sep = 10, H = sep, y, i;
  rs.forEach(function (r) { H += r.h + sep; });
  var cab = 'P5\n' + W + ' ' + H + '\n255\n', o = new Uint8Array(cab.length + W * H);
  for (i = 0; i < cab.length; i++) o[i] = cab.charCodeAt(i);
  o.fill(255, cab.length);
  var yy = sep;
  rs.forEach(function (r) { for (y = 0; y < r.h; y++) o.set(r.g.subarray(y * r.w, (y + 1) * r.w), cab.length + (yy + y) * W + 10); yy += r.h + sep; });
  return o;
}
function ocr(pgm) {
  T.FS.writeFile('/input', pgm);
  if (api.SetImageFile(0, false) === 1) throw new Error('No se pudo abrir la imagen.');
  api.Recognize(null);
  return api.GetUTF8Text();
}
/** De un renglón recortado, dónde empiezan y terminan sus letras (la orilla de la credencial y lo que hay afuera se pegan al buscarlo):
    el tramo más largo de letras seguidas, sin un hueco de más de una letra. En partes del ancho (0 a 1), o null */
function letrasDe(r) {
  var x, y, y0 = Math.round(r.h * 0.26), y1 = Math.round(r.h * 0.74), hueco = ALTO * 0.95, ini = -1, ult = -1, mej = null, n;
  var cierra = function () { if (ini >= 0 && (!mej || ult - ini > mej[1] - mej[0])) mej = [ini, ult + 1]; };
  for (x = 0; x < r.w; x++) {
    n = 0;
    for (y = y0; y < y1; y++) if (r.g[y * r.w + x] < 120) n++;
    if (n < 2) continue;
    if (n > (y1 - y0) * 0.97 && x > 2 && x < r.w - 3 && r.g[(r.h >> 3) * r.w + x] < 120 && r.g[(r.h - 1 - (r.h >> 3)) * r.w + x] < 120) { cierra(); ini = -1; continue; }   // (una raya de arriba abajo: la orilla)
    if (ini >= 0 && x - ult > hueco) { cierra(); ini = -1; }
    if (ini < 0) ini = x;
    ult = x;
  }
  cierra();
  return mej && mej[1] - mej[0] > r.w * 0.4 ? [mej[0] / r.w, mej[1] / r.w] : null;
}
function procesar(buf, w, h) {
  var g = gris(buf, w * h), b = buscar(g, w, h);
  if (!b) return { banda: false };
  if (b.chico) return { banda: false, chico: true };
  var min = function (v) { return Math.min.apply(null, v); }, max = function (v) { return Math.max.apply(null, v); };
  var x0 = min(b.l.map(function (l) { return l.x0; })), x1 = max(b.l.map(function (l) { return l.x1; })), alto = b.alto;
  var con = function (a, z) { return b.l.map(function (l) { var p = (l.y1 - l.y0) / (l.x1 - l.x0); return { x0: a, x1: z, y0: l.y0 + p * (a - l.x0), y1: l.y0 + p * (z - l.x0) }; }); };
  // Los renglones pueden no empezar igual (al nombre le faltan letras): todos con el mismo inicio y fin, el de sus letras
  var ls = con(x0, x1), rs = ls.map(function (l) { return recortar(g, w, h, l, alto); }), le = rs.map(letrasDe).filter(Boolean);
  if (le.length) {
    var an = x1 - x0 + 2.2 * alto, a0 = x0 - 1.1 * alto, n0 = a0 + an * min(le.map(function (q) { return q[0]; })), n1 = a0 + an * max(le.map(function (q) { return q[1]; }));
    if (n1 - n0 < (x1 - x0) * 0.985 || n1 - n0 > (x1 - x0) * 1.015) {
      x0 = n0; x1 = n1; alto = (x1 - x0) / (b.l.length === 3 ? 30 : 44) * 0.96;
      if (alto < MIN_LETRA) return { banda: false, chico: true };
      ls = con(x0, x1); rs = ls.map(function (l) { return recortar(g, w, h, l, alto); });
    }
  }
  var ys = ls.reduce(function (a, l) { return a.concat([l.y0, l.y1]); }, []), y0 = min(ys) - alto / 2, y1 = max(ys) + alto / 2;
  var r = { banda: true, caja: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, alto: alto, n: ls.length, doc: null };
  if (!listo) return r;
  var t = ocr(juntar(rs.map(function (q) {                    // (lo de afuera de las letras, en blanco)
    var m = Math.round(1.1 * ALTO * 0.45), y;
    for (y = 0; y < q.h; y++) { q.g.fill(255, y * q.w, y * q.w + m); q.g.fill(255, (y + 1) * q.w - m, (y + 1) * q.w); }
    return q;
  })));
  r.doc = self.CA_DOCUMENTO.leer(t);
  if (self.CA_PRUEBA_TEXTO) r.texto = t;
  return r;
}

self.onmessage = function (ev) {
  var m = ev.data || {}, t0 = ahora(), r;
  if (!m.buf) return;
  try { r = procesar(m.buf, m.w, m.h); } catch (e) { r = { banda: false, error: motivo(e) }; }
  r.id = m.id; r.ms = Math.round((ahora() - t0) * 10) / 10;
  self.postMessage(r);
};
function bajar(u) {
  return fetch(u).then(function (r) { if (!r.ok) throw new Error('No se pudo bajar ' + u.replace(/^.*\//, '') + ' (' + r.status + ').'); return r.arrayBuffer(); });
}
/** El modelo viene comprimido (.gz): lo abre el navegador (o ya viene abierto si el servidor lo mandó con Content-Encoding) */
function abrirGz(b) {
  var u = new Uint8Array(b);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return Promise.resolve(u);
  if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('Este navegador no puede abrir el modelo.'));
  return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(function (x) { return new Uint8Array(x); });
}
function preparar(modulo, modelo) {
  return modulo.then(function (m) {
    T = m;
    T.FS.writeFile('/mrz.traineddata', modelo);
    api = new T.TessBaseAPI();
    if (api.Init('/', 'mrz', 1) !== 0) throw new Error('No se pudo preparar el lector de renglones.');
    api.SetPageSegMode(6);                                  // un bloque de renglones
    api.SetVariable('tessedit_char_whitelist', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<');
    api.SetVariable('load_system_dawg', '0'); api.SetVariable('load_freq_dawg', '0');
    listo = true;
  });
}
if (typeof importScripts === 'function') {
  try {
    self.importScripts('mrz.js', 'tesseract-core-7.0.0.js');
    Promise.all([bajar('mrz-2.0.6.traineddata.gz').then(abrirGz), bajar('tesseract-core-7.0.0.wasm')]).then(function (x) {
      return preparar(self.TesseractCore({ wasmBinary: new Uint8Array(x[1]), print: function () {}, printErr: function () {}, TesseractProgress: function () {} }), x[0]);
    }).then(function () { self.postMessage({ listo: true }); }, function (e) { self.postMessage({ fallo: motivo(e) }); });
  } catch (e) { self.postMessage({ fallo: motivo(e) }); }
} else if (typeof module === 'object') module.exports = { buscar: buscar, procesar: procesar, preparar: preparar, gris: gris };
