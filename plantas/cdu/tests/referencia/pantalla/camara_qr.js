// (CDU) Lo que comparten varias pruebas de la caseta: la cámara simulada —una persona de frente que, cuando se le pide, enseña el QR de su
// carnet— y leerlo con los botones ENTRADA o SALIDA. Quien prueba el lector mismo (su velocidad, el recuadro, otro QR) trae su propia cámara:
// cdu_qr_pantalla_test.js y lector_qr_rapido_pantalla_test.js.
const { execSync } = require('child_process');
const carnet = c => 'AVBA-' + String(+c).padStart(4, '0');                                 // el ID 00287 es el carnet «AVBA-0287»
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');

/** Va en la página (context.addInitScript(camara)): la cámara, vertical como la de un teléfono; window.__qr(url) enseña un QR y __qr(null) lo quita */
function camara() {
  const L = document.createElement('canvas'); L.width = 720; L.height = 1280;
  const g = L.getContext('2d'); let img = null, vivo = null;
  (function pinta() {
    if (vivo && vivo.getVideoTracks()[0].readyState === 'live') {
      g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
      g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
      if (img) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(img, 220, 790, 280, 280); }
    }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { img = null; ok(); return; } const i = new Image(); i.onload = () => { img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => (vivo = L.captureStream(15));
  window.CA_EN_LINEA_MS = 12000;                    // (la máquina de las pruebas puede ser lenta: se espera más la respuesta del servidor)
}

/** Toca ENTRADA ('ent') o SALIDA ('sal'), enseña el QR del carnet de ese ID (o el texto que se le dé) y regresa lo que dice la confirmación */
async function leer(p, codigo, tipo = 'ent') {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.' + tipo);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(/^\d+$/.test(codigo) ? carnet(codigo) : codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  const t = await p.$eval('#hecho', e => e.innerText);
  await p.evaluate(() => window.__qr(null));
  return t.replace(/\s+/g, ' ').trim();
}

/** Va en la página EN LUGAR del lector de QR (js/lector-qr.js) cuando la prueba no es de la cámara, sino de lo que la caseta hace con lo leído:
 *  entrega lo que se le ponga en __lecturas ({codigo}, como si acabara de leer ese QR: sin nombre) o, en la lectura continua, con __emitir.
 *  Anota lo que le pide la página: __opciones (leer), __continuo, __mostrados (el panel del resultado) y __detener. */
function lectorSimulado() {
  window.__ev = {}; window.__lecturas = []; window.__opciones = []; window.__continuo = []; window.__mostrados = []; window.__detener = 0;
  const soloQR = x => Object.assign({ ms: 300 }, x, { qr: true, nombre: '', nombreConId: undefined });
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(ev === 'lectura' ? soloQR(d) : d || {}));
  const L = {
    web: true, qr: true, motor: () => ({ motor: 'simulado', version: '', fallo: '' }),
    disponible: () => Promise.resolve({ continuo: true, qr: true, web: true, base: false, grande: true, observaciones: true, pitido: false, foto: true, cara: true, rayas: false, version: 0, camara: true, recibido: true }),
    leer: o => { window.__opciones.push(o); return new Promise(r => setTimeout(() => { const x = window.__lecturas.shift(); r(x ? soloQR(x) : { cancelado: true }); }, 150)); },
    continuo: o => { window.__continuo.push(o); return Promise.resolve(); },
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve(); },
    detener: () => { window.__detener++; setTimeout(() => window.__emitir('cerrado', {}), 100); return Promise.resolve(); },
    foto: () => Promise.resolve({ cancelado: true }), caraDeLectura: () => '', recibido() {}, anotar() {}, medicion: () => null, base: () => Promise.resolve(),
    addListener: (ev, f) => { (window.__ev[ev] = window.__ev[ev] || []).push(f); return { remove: () => Promise.resolve() }; },
    abrir: () => Promise.resolve(), prepararDocumento: () => Promise.resolve()
  };
  Object.defineProperty(window, 'CA_LECTOR_QR', { configurable: true, get: () => L, set() {} });
}

module.exports = { carnet, svgQR, camara, leer, lectorSimulado };
