// QR MÁS RÁPIDO, entrega 1: lo que encontró la revisión y su corrección (CDU con el lector de QR de la página, js/lector-qr.js; ATC
// con su app no cambia). Además de lo que prueban lector_qr_rapido_pantalla_test.js y qr_rapido_pantalla_test.js:
//  A) El hilo de ZXing: de dos QR entrega el más cercano al RECUADRO (ref) y no al centro de la imagen; con poca luz (lo blanco por
//     debajo de la mitad del gris) el cuadro que pidió FixedThreshold se lee con LocalAverage (con umbral fijo no leería nada).
//  B) El lector solo:
//     · La tableta sola con dos QR a la vista (el de una vetada en el recuadro y el de otra persona fuera de él): sólo cuenta el del
//       recuadro y no se turnan; el de fuera, solo, se sigue leyendo (como antes).
//     · El ROJO se queda su tiempo: el resultado de otra credencial que no es rojo sale al terminar; el «LEÍDA» provisional de otra, no.
//     · Al leer OTRA credencial con un resultado que no es rojo a la vista, ése se quita y se ve el letrero gris «LEÍDO…».
//     · La medición con dos lecturas encimadas: cada resultado contra SU lectura.
//     · leer (los botones): la lectura sale ANTES de dibujar la foto; la cámara se cierra después; volver a abrirla en ese momento sirve.
//     · Una credencial temporal leída con leer (el supervisor): también el clic y la vibración.
//     · caraDeLectura sin o.quiereCara: la cara se recorta a pedido de la foto de esa lectura.
//  C) La caseta (accesos.html):
//     · Tableta sola: la vetada con su QR en el recuadro y otra persona con el suyo a la vista: rojo, sin verde, y la otra no se registra.
//     · Tableta sola con la cámara abierta: si la misma cuenta ya registró a la persona en otra tableta (llega con la copia), «YA
//       REGISTRADA» (antes, con la lista sin dibujar detrás de la cámara, se registraba otra vez).
//     · Tableta sola: el verde de la persona anterior se quita en cuanto la vetada pasa su QR (no espera a su rojo).
//     · Botones: la copia cree que tiene foto pero el servidor dice que se la quitaron: su foto sale de la MISMA lectura; y la consulta al
//       servidor sale antes de dibujar la foto de la credencial.
//     · OBSERVACIÓN no pide la foto de la credencial al lector de la página.
//     · INCIDENCIA: mientras llega la foto, «Guardando…» y sin «Cancelar».
//  D) diagnostico.html: una medición mal armada no tumba la pestaña; en ATC, sin pestañas (como antes).
// Contra las dos plantas (tests/referencia/plantas.sh). La cámara se simula (un lienzo). Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const ATC = 'http://localhost:8796/controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => { try { return execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu', { input: q, stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; } };
const post = async (accion, tok, payload = {}, base = CDU) => (await fetch(base + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const carnet = c => 'AVBA-' + String(+c).padStart(4, '0');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(150); } return false; };
const ahoraCdu = () => execSync("TZ=America/Mexico_City date '+%F %T'").toString().trim();
const REGLAS = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../api/plantas/cdu.json'), 'utf8')).tarjeta;
const OPC = { titulo: 'PRUEBA', digitosId: 5, qr: REGLAS.qr, prefijosTmp: (REGLAS.temporal || {}).prefijos || [] };
const SES = {
  punto1: { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') },
  fijo: { token: 'tok-fijo.entrada', rol: 'ACCESOS', usuario: 'fijo.entrada', nombre: 'EQUIPO FIJO ENTRADA', turno: '', modo: 'E', llave_envio: llave('fijo.entrada') },
  admin: { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION AVBA' }
};

/* La cámara de la tableta, simulada (vertical, 720×1280): una persona y, cuando la enseña, su QR abajo, en el recuadro; y, si se pide,
   OTRO QR en otro lugar de la imagen (la siguiente persona de la fila con su carnet a la vista) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, otro: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(360, 1180, 330, 420, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b'; [314, 406].forEach(x => { g.beginPath(); g.arc(x, 410, 12, 0, Math.PI * 2); g.fill(); });
    const i = window.__cam.img;
    if (i) { const s = 280; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, 930 - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, 930 - s / 2, s, s); }
    const o = window.__cam.otro;
    if (o) { const s = o.s; g.fillStyle = '#fff'; g.fillRect(o.x - s / 2 - 12, o.y - s / 2 - 12, s + 24, s + 24); g.drawImage(o.img, o.x - s / 2, o.y - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  const carga = url => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = url; });
  window.__qr = async url => { window.__cam.img = url ? await carga(url) : null; };
  window.__otro = async (url, x, y, s) => { window.__cam.otro = url ? { img: await carga(url), x, y, s } : null; };
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/* Lo que ve y oye la persona, con su hora: cada lectura del lector, lo que la página le pide mostrar, cada consulta al servidor, cada
   sonido y vibración, el dibujo de la foto de la credencial (drawImage del video completo), y cada cambio del letrero gris, del panel
   de la tableta sola y de la confirmación (#hecho) */
function instrumento() {
  const T = window.__T = [];
  const mark = window.__mark = (k, x) => T.push({ k, t: performance.now(), x });
  const of = window.fetch;
  window.fetch = function (u, i) {
    let a = (String((u && u.url) || u).match(/action=([A-Z_0-9]+)/) || [])[1];
    if (!a && i && typeof i.body === 'string') a = (i.body.match(/"action":"([A-Z_0-9]+)"/) || [])[1];
    if (!a && i && i.body && i.body.get) try { a = i.body.get('action'); } catch (e) {}
    if (a) mark('fetch>' + a);
    return of.apply(this, arguments);
  };
  if (window.OscillatorNode) { const st = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function () { mark('osc', this.frequency.value); return st.apply(this, arguments); }; }
  navigator.vibrate = p => { mark('vib', JSON.stringify(p)); return true; };
  const d0 = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (img) {
    if (arguments.length === 5 && img instanceof HTMLVideoElement) mark('foto');           // (la foto de la credencial: el video completo)
    return d0.apply(this, arguments);
  };
  let lq;
  Object.defineProperty(window, 'CA_LECTOR_QR', { configurable: true, get() { return lq; }, set(v) {
    lq = v;
    if (v && typeof v.addListener === 'function') { const a0 = v.addListener; v.addListener = function (e, f) { if (e === 'lectura') return a0.call(this, e, function (r) { mark('lectura', r && r.codigo); return f.apply(this, arguments); }); return a0.apply(this, arguments); }; }
    if (v && typeof v.mostrar === 'function') { const m0 = v.mostrar; v.mostrar = function (d) { mark('mostrar', ((d && d.color) || '') + ' ' + ((d && d.codigo) || '')); return m0.apply(this, arguments); }; }
    if (v && typeof v.leer === 'function') { const l0 = v.leer; v.leer = function (o) { window.__opcLeer = o; return l0.apply(this, arguments); }; }
  } });
  const estado = {};
  const cambia = (k, v) => { if (estado[k] !== v) { estado[k] = v; mark(k, v); } };
  const revisar = () => {
    const h = document.getElementById('hecho'); if (h) cambia('hecho', h.hidden ? '' : h.className + ' | ' + h.textContent.replace(/\s+/g, ' ').slice(0, 400));
    const l = document.querySelector('#lqr .lqr-leido'); if (l) cambia('leido', l.classList.contains('ver') ? 'ver' : '');
    const p = document.querySelector('#lqr .lqr-panel'); if (p) cambia('panel', p.hidden ? '' : p.className + ' | ' + p.textContent.replace(/\s+/g, ' ').slice(0, 200));
  };
  const empieza = () => new MutationObserver(revisar).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], childList: true, characterData: true });
  if (document.documentElement) empieza(); else document.addEventListener('DOMContentLoaded', empieza);
}
const srv = { modo: '0' };
async function tableta(b, sesion, op = {}) {
  const ctx = await b.newContext({ viewport: op.vertical ? { width: 800, height: 1280 } : { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) Object.assign(j.reglas, op.reglas || { repetirSeg: 2 }); await rt.fulfill({ response: resp, json: j }); } catch (e) {}
  });
  await ctx.route(u => /^(PERSONA_EN_LINEA|CURSOS_PERSONA)$/.test(new URL(u).searchParams.get('action') || ''), async rt => {
    try { if (+srv.modo) await espera(+srv.modo); await rt.continue(); } catch (e) {}
  });
  if (sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [op.clave || 'ca_cdu_sesion', sesion]);
  await ctx.addInitScript(() => { window.CA_QR_MEDICION = { libreMs: 3600000 }; });
  await ctx.addInitScript(camara);
  await ctx.addInitScript(instrumento);
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => { p.dialogos = (p.dialogos || 0) + 1; d.accept(); });
  return { ctx, p };
}
const linea = (T, desde) => { const i = T.findIndex(x => x.k === desde); if (i < 0) return []; const t0 = T[i].t; return T.slice(i).map(x => ({ k: x.k, ms: Math.round(x.t - t0), x: x.x })); };
const esperaZX = p => p.waitForFunction(() => window.CA_LECTOR_QR && CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 20000 }).catch(() => {});
const copiaLista = (p, personas, vetos, fotos) => p.waitForFunction(([n, v, f]) => {
  try {
    const x = JSON.parse(localStorage.getItem('ca_padron') || '{}'), y = JSON.parse(localStorage.getItem('ca_accesos_fichas') || 'null');
    const nf = y && y.fotos ? (Array.isArray(y.fotos) ? y.fotos.length : Object.keys(y.fotos).length) : 0;
    return x.total >= n && y && (y.vetos || []).length >= v && nf >= f;
  } catch (e) { return false; }
}, [personas, vetos, fotos], { timeout: 25000 });
const caraJpg = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(360,480); imagefill($i,0,0,imagecolorallocate($i,214,222,230));
  imagefilledellipse($i,180,210,190,240,imagecolorallocate($i,198,142,100)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
async function subirFoto(codigo, uid) {
  const fd = new FormData(); fd.append('action', 'PERSONA_FOTO'); fd.append('uid', uid || 'fp-rev-' + codigo); fd.append('codigo', codigo);
  fd.append('foto', new Blob([caraJpg], { type: 'image/jpeg' }), 'f.jpg');
  return (await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json()).status;
}

(async () => {
  const b = await chromium.launch();
  try {
    // ════ La base (inventada) ════
    const PERS = [['00701', 'ROSENDO ALVARADO MUÑIZ'], ['00702', 'GRACIELA PONCE ARREDONDO'], ['00703', 'EUSEBIO CASTRO LEDEZMA'],
                  ['00704', 'MIRNA SOLEDAD TAPIA OROZCO'], ['00705', 'FAUSTO IGNACIO REYNA BRIONES'], ['00706', 'DALIA PATRICIA VILLA LUNA'],
                  ['00711', 'VETADA DE PRUEBA SETECIENTOS ONCE'], ['00712', 'VETADA DE PRUEBA SETECIENTOS DOCE']];
    let n = 0;
    for (const [codigo, nombre] of PERS) n += (await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' })).status === 'success';
    let v = 0;
    for (const c of ['00711', '00712']) v += (await post('VETO_AGREGAR', 'tok-admin', { codigo: c, motivo: 'Agresión a un guardia (prueba)' })).status === 'success';
    let f = 0;
    for (const [c] of PERS) f += (await subirFoto(c)) === 'success';
    ok(n === PERS.length && v === 2 && f === PERS.length, 'la base de CDU (inventada): ' + n + ' personas con su foto, 2 vetadas');

    // ════ A) El hilo de ZXing: el más cercano al recuadro y FixedThreshold con poca luz ════
    let { ctx, p } = await tableta(b, SES.punto1);
    await p.goto(CDU + 'accesos.html');
    const wa = await p.evaluate(async ([u1, u2]) => {
      const carga = u => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
      const [a, c] = await Promise.all([carga(u1), carga(u2)]);
      const W = 760, cv = document.createElement('canvas'); cv.width = W; cv.height = W;
      const g = cv.getContext('2d', { willReadFrequently: true });
      const wk = new Worker('js/qr/zxing-worker.js');
      await new Promise((ok, mal) => { wk.onmessage = e => (e.data.listo ? ok() : e.data.fallo ? mal(new Error(e.data.fallo)) : 0); });
      let id = 0;
      const lee = (luz, extra) => new Promise(ok => {
        const img = g.getImageData(0, 0, W, W);
        if (luz !== 1) for (let j = 0; j < img.data.length; j += 4) { img.data[j] *= luz; img.data[j + 1] *= luz * 0.78; img.data[j + 2] *= luz * 0.5; }   // (luz cálida tenue)
        const mi = ++id; wk.onmessage = e => { if (e.data.id === mi) ok(e.data); };
        wk.postMessage(Object.assign({ id: mi, w: W, h: W, buf: img.data.buffer }, extra), [img.data.buffer]);
      });
      // Dos QR: AVBA-0701 al centro y AVBA-0702 abajo (donde está el recuadro)
      g.fillStyle = '#9aa5b1'; g.fillRect(0, 0, W, W); g.fillStyle = '#fff'; g.fillRect(260, 140, 240, 240); g.fillRect(260, 500, 240, 240);
      g.drawImage(a, 280, 160, 200, 200); g.drawImage(c, 280, 520, 200, 200);
      const sinRef = await lee(1, { bin: 'local' }), conRef = await lee(1, { bin: 'local', ref: [380, 620] }), conRefFijo = await lee(1, { bin: 'fijo', ref: [380, 620] });
      // Uno solo, con luz normal y con luz cálida tenue (lo blanco del QR a ~100 de 255)
      g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, W, W); g.fillStyle = '#fff'; g.fillRect(220, 220, 320, 320); g.drawImage(a, 240, 240, 280, 280);
      const normalFijo = await lee(1, { bin: 'fijo' }), tenueFijo = await lee(0.5, { bin: 'fijo' }), tenueLocal = await lee(0.5, { bin: 'local' });
      wk.terminate();
      return { sinRef, conRef, conRefFijo, normalFijo, tenueFijo, tenueLocal };
    }, [svgQR('AVBA-0701'), svgQR('AVBA-0702')]);
    ok(wa.sinRef.texto === 'AVBA-0701' && wa.conRef.texto === 'AVBA-0702' && wa.conRefFijo.texto === 'AVBA-0702',
       'ZXing, con dos QR: sin «ref» el del centro de la imagen (' + wa.sinRef.texto + '); con «ref» (el centro del recuadro) el más cercano a él: ' + wa.conRef.texto + ' / ' + wa.conRefFijo.texto);
    ok(wa.normalFijo.valido && wa.normalFijo.bin === 'fijo', 'con luz normal, el cuadro que pide FixedThreshold se lee con él (bin «' + wa.normalFijo.bin + '»)');
    ok(wa.tenueFijo.valido && wa.tenueFijo.texto === 'AVBA-0701' && wa.tenueFijo.bin === 'local' && wa.tenueLocal.valido,
       'con luz cálida tenue (lo blanco a ~100), el cuadro que pidió FixedThreshold se lee con LocalAverage y lee (bin «' + wa.tenueFijo.bin + '», ' + (wa.tenueFijo.texto || 'nada') + ')');
    await ctx.close();

    // ════ B) El lector solo ════
    ({ ctx, p } = await tableta(b, SES.punto1, { vertical: true }));
    await p.goto(CDU + 'accesos.html');
    await esperaZX(p);
    // B1) Dos QR a la vista: el de quien está en el recuadro y otro al centro de la imagen (otra persona de la fila)
    const b1 = await p.evaluate(async ([o, uRec, uOtro]) => {
      const ev = [], espera = ms => new Promise(ok => setTimeout(ok, ms));
      CA_LECTOR_QR.addListener('lectura', r => { ev.push({ c: r.codigo, t: performance.now() }); CA_LECTOR_QR.recibido(r.codigo); });
      await Promise.all([window.__qr(uRec), window.__otro(uOtro, 360, 640, 170)]);
      await CA_LECTOR_QR.continuo(o);
      await espera(4500);
      const ambos = ev.map(x => x.c);
      await window.__qr(null);                                            // se va quien estaba en el recuadro: queda el otro, solo
      await espera(4000);
      const despues = ev.map(x => x.c).slice(ambos.length);
      await window.__otro(null);
      await CA_LECTOR_QR.detener();
      return { ambos, despues };
    }, [OPC, svgQR('AVBA-0711'), svgQR('AVBA-0701')]);
    ok(b1.ambos.length === 1 && b1.ambos[0] === '00711',
       'tableta sola con dos QR a la vista: sólo cuenta el del recuadro y no se turnan (' + b1.ambos.join(', ') + ' en 4.5 s)');
    ok(b1.despues.length === 1 && b1.despues[0] === '00701', '…y el de fuera, solo, se sigue leyendo (como antes): ' + b1.despues.join(', '));

    // B2) El rojo se queda su tiempo; B3) otra credencial quita el resultado que no es rojo; B4) la medición, cada lectura con la suya
    const b2 = await p.evaluate(async ([o, uA, uB, uC]) => {
      const espera = ms => new Promise(ok => setTimeout(ok, ms));
      const hastaQue = async (f, ms) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < (ms || 6000)) await espera(10); };
      const panel = () => { const x = document.querySelector('#lqr .lqr-panel'); return x.hidden ? '' : (x.className.match(/\b(verde|azul|amarillo|rojo|gris)\b/) || [''])[0] + ':' + x.querySelector('.lqr-p-tit').textContent; };
      const ev = [];
      CA_LECTOR_QR.addListener('lectura', r => { ev.push(r.codigo); });
      await CA_LECTOR_QR.continuo(o);
      const r = {};
      await CA_LECTOR_QR.mostrar({ titulo: 'ACCESO NEGADO', color: 'rojo', segundos: 2, codigo: '00711' });
      await espera(200);
      await CA_LECTOR_QR.mostrar({ titulo: 'ENTRADA REGISTRADA', color: 'verde', segundos: 2, codigo: '00702' });
      r.trasVerde = panel();
      await CA_LECTOR_QR.mostrar({ titulo: 'LEÍDA', color: 'gris', segundos: 2, codigo: '00703', _provisional: true });
      r.trasProvisional = panel();
      await CA_LECTOR_QR.mostrar({ titulo: 'ACCESO NEGADO', color: 'rojo', segundos: 2, codigo: '00711' });   // el mismo rojo otra vez
      r.trasOtroRojo = panel();
      await espera(2300);
      r.alTerminar = panel();
      await espera(2200);
      // B3) Un verde a la vista y se lee OTRA credencial: el verde se quita, se ve el letrero gris
      await CA_LECTOR_QR.mostrar({ titulo: 'ENTRADA REGISTRADA', color: 'verde', segundos: 3, codigo: '00703' });
      r.verde = panel();
      const n0 = ev.length;
      await window.__qr(uA);
      await hastaQue(() => ev.length > n0);
      r.alLeerOtra = panel();
      r.gris = document.querySelector('#lqr .lqr-leido').classList.contains('ver');
      await window.__qr(null);
      // B4) Dos lecturas encimadas (dos personas que no se habían leído: la misma credencial no se vuelve a entregar en 6 s): el
      //     resultado de cada una a los 1.5 s de la suya
      await espera(1000);
      const t = {};
      const n1 = ev.length;
      await window.__qr(uB); await hastaQue(() => ev.length > n1); t.b = performance.now();
      await window.__qr(null); await espera(950);
      await window.__qr(uC); await hastaQue(() => ev.length > n1 + 1); t.a = performance.now();
      await window.__qr(null);
      await espera(Math.max(0, 1500 - (performance.now() - t.b)));
      await CA_LECTOR_QR.mostrar({ titulo: 'ENTRADA REGISTRADA', color: 'verde', segundos: 1, codigo: ev[n1] });
      await espera(Math.max(0, 1500 - (performance.now() - t.a)));
      await CA_LECTOR_QR.mostrar({ titulo: 'ENTRADA REGISTRADA', color: 'verde', segundos: 1, codigo: ev[n1 + 1] });
      r.encimadas = ev.slice(n1);
      r.medicion = CA_LECTOR_QR.medicion().lectura.resultado_ms;
      await CA_LECTOR_QR.detener();
      return r;
    }, [OPC, svgQR('AVBA-0704'), svgQR('AVBA-0705'), svgQR('AVBA-0706')]);
    ok(b2.trasVerde === 'rojo:ACCESO NEGADO' && b2.trasProvisional === 'rojo:ACCESO NEGADO' && b2.trasOtroRojo === 'rojo:ACCESO NEGADO',
       'el ROJO se queda su tiempo: el verde de otra credencial no lo tapa (' + b2.trasVerde + '), ni el «LEÍDA» provisional de otra (' + b2.trasProvisional + ')');
    ok(b2.alTerminar === 'verde:ENTRADA REGISTRADA', '…y el verde de la otra sale en cuanto termina el rojo: ' + b2.alTerminar);
    ok(b2.verde === 'verde:ENTRADA REGISTRADA' && b2.alLeerOtra === '' && b2.gris === true,
       'con un verde a la vista se lee OTRA credencial: el verde se quita al momento y se ve el letrero gris «LEÍDO…» (' + JSON.stringify({ panel: b2.alLeerOtra, gris: b2.gris }) + ')');
    const med = b2.medicion || {};
    ok(b2.encimadas.join() === '00705,00706' && med.n >= 2 && med.p50 >= 1400 && med.max <= 1700,
       'la medición con dos lecturas encimadas mide cada resultado contra SU lectura (' + med.n + ' resultados, p50 ' + med.p50 + ' ms, el mayor ' + med.max + ' ms; los dos a 1.5 s)');

    // B5) leer: la lectura sale antes de dibujar la foto; la cámara se cierra después; volver a abrirla ahí mismo sirve
    const b5 = await p.evaluate(async ([o, u]) => {
      await window.__qr(u);
      window.__T.length = 0;
      const r = await CA_LECTOR_QR.leer(o);
      const fotosAlEntregar = window.__T.filter(x => x.k === 'foto').length, abierta = !document.getElementById('lqr').hidden;
      let otra = '';
      const p2 = CA_LECTOR_QR.leer(o).then(x => x, e => ({ error: String(e && e.message) }));      // (en ese mismo momento)
      await new Promise(ok => setTimeout(ok, 0));
      document.querySelector('#lqr [data-a=cancelar]').click();
      otra = await p2;
      const foto = await r.fotoLista;
      await window.__qr(null);
      return { codigo: r.codigo, fotosAlEntregar, abierta, fotosDespues: window.__T.filter(x => x.k === 'foto').length, foto: foto.slice(0, 4), otra,
               cerrada: document.getElementById('lqr').hidden };
    }, [OPC, svgQR('AVBA-0702')]);
    ok(b5.codigo === '00702' && b5.fotosAlEntregar === 0 && b5.fotosDespues === 1 && b5.foto === '/9j/',
       'leer (los botones): la lectura se entrega ANTES de dibujar la foto de la credencial (al entregar: ' + b5.fotosAlEntregar + ' dibujos; después: ' + b5.fotosDespues + ', su JPEG en r.fotoLista)');
    ok(b5.abierta && b5.otra && b5.otra.cancelado && b5.cerrada,
       '…la cámara se cierra después (en ese momento seguía abierta) y volver a abrirla en ese momento sirve: ' + JSON.stringify(b5.otra));
    // B6) Una credencial temporal con leer (el supervisor no la acepta, pero sí se oye que se leyó)
    const b6 = await p.evaluate(async ([o, u]) => {
      await window.__qr(u); window.__T.length = 0;
      const r = await CA_LECTOR_QR.leer(o);
      await window.__qr(null);
      return { codigo: r.codigo, osc: window.__T.filter(x => x.k === 'osc').map(x => x.x), vib: window.__T.filter(x => x.k === 'vib').map(x => x.x) };
    }, [OPC, svgQR('CDU-0100')]);
    ok(b6.codigo === 'CDU-0100' && b6.osc.join() === '520' && b6.vib.join() === '30',
       'una credencial temporal leída con leer (el supervisor): también el clic suave (' + b6.osc.join() + ' Hz) y la vibración (' + b6.vib.join() + ' ms)');
    // B7) caraDeLectura sin o.quiereCara: a pedido, de la foto de esa lectura
    const b7 = await p.evaluate(async ([o, u]) => {
      await window.__qr(u);
      const r = await CA_LECTOR_QR.leer(o);
      await r.fotoLista;
      const otra = CA_LECTOR_QR.caraDeLectura('00999'), suya = CA_LECTOR_QR.caraDeLectura(r.codigo), otraVez = CA_LECTOR_QR.caraDeLectura(r.codigo);
      await window.__qr(null);
      return { cara: 'caraLista' in r, otra, suya: suya.slice(0, 4), largo: suya.length, otraVez };
    }, [OPC, svgQR('AVBA-0703')]);
    ok(!b7.cara && b7.otra === '' && b7.suya === '/9j/' && b7.largo > 1500 && b7.otraVez === '',
       'sin o.quiereCara, caraDeLectura(su código) recorta a pedido la cara de la foto de esa lectura (' + b7.largo + ' caracteres; de otro código, nada; una sola vez)');
    ok(!p.errores.length, 'sin errores en el lector' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ C) La caseta ════
    // C1) Tableta sola: la vetada con su QR en el recuadro y otra persona con el suyo a la vista (al centro y a la orilla)
    ({ ctx, p } = await tableta(b, SES.fijo, { vertical: true }));
    const abrirTableta = async () => {
      await p.goto(CDU + 'accesos.html');
      await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
      await esperaZX(p);
      await p.waitForTimeout(500);
    };
    await abrirTableta();
    await copiaLista(p, PERS.length, 2, PERS.length);
    for (const [vet, otro, ox, oy] of [['00711', '00703', 360, 640], ['00712', '00704', 130, 700]]) {
      await p.evaluate(() => { window.__T.length = 0; });
      await p.evaluate(([a, c, x, y]) => Promise.all([window.__qr(a), window.__otro(c, x, y, 170)]).then(() => window.__mark('qr')), [svgQR(carnet(vet)), svgQR(carnet(otro)), ox, oy]);
      await p.waitForTimeout(5000);
      const L = linea(await p.evaluate(() => window.__T.slice()), 'qr');
      await p.evaluate(() => Promise.all([window.__qr(null), window.__otro(null)]));
      const lect = L.filter(e => e.k === 'lectura').map(e => e.x), pan = L.filter(e => e.k === 'panel' && e.x).map(e => (e.x.match(/\b(verde|azul|amarillo|rojo|gris)\b/) || [''])[0]);
      ok(lect.join() === vet && pan.length && pan.every(c => c === 'rojo') && sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('${vet}', '${otro}')`) === '0',
         'tableta sola: la vetada (' + vet + ') en el recuadro y otra persona con su QR a la vista (' + ox + ', ' + oy + '): sólo se lee la vetada (' + lect.join(', ') +
         '), sólo rojo (' + pan.join(', ') + ') y la otra no se registra');
      await p.waitForTimeout(8500);                                       // (el rojo dura 8 s)
    }

    // C2) Tableta sola con la cámara abierta: la misma cuenta ya la registró en OTRA tableta (llega con la copia): «YA REGISTRADA»
    await ctx.close();
    ({ ctx, p } = await tableta(b, SES.fijo, { vertical: true, reglas: { repetirSeg: 120, sincSeg: 10 } }));
    await abrirTableta();
    await copiaLista(p, PERS.length, 2, PERS.length);
    const rOtra = await post('ACCESO_REGISTRAR', 'tok-fijo.entrada', { uid: 'otra-tableta-' + Date.now(), tipo: 'entrada', capturado: ahoraCdu(), lugar: 'ACCESO', codigo: '00705', origen: 'tarjeta', modo_equipo: 'E' });
    const enCopia = await hasta(() => p.evaluate(() => { try { const x = JSON.parse(localStorage.getItem('ca_accesos_copia') || '{}'); return (x.filas || []).some(f => String(f[4]).replace(/^0+/, '') === '705'); } catch (e) { return false; } }), 25000);
    const abiertaC2 = await p.evaluate(() => document.documentElement.classList.contains('lqr-abierto'));
    await p.evaluate(() => { window.__T.length = 0; });
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet('00705')));
    await p.waitForFunction(() => window.__T.some(x => x.k === 'panel' && x.x && !/\bgris\b/.test(x.x)), null, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(300);
    const resC2 = (linea(await p.evaluate(() => window.__T.slice()), 'qr').find(e => e.k === 'panel' && e.x && !/\bgris\b/.test(e.x)) || {}).x || '';
    await p.evaluate(() => window.__qr(null));
    await espera(4000);
    ok(rOtra.status === 'success' && enCopia && abiertaC2 && /YA REGISTRADA/.test(resC2) && /\bamarillo\b/.test(resC2) &&
       sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00705'") === '1',
       'tableta sola con la cámara abierta: la misma cuenta ya registró a 00705 en otra tableta (llegó con la copia): «' + resC2.slice(0, 60) + '» y un solo registro');

    // C3) El verde de la persona anterior se quita en cuanto la vetada pasa su QR (no espera a su rojo)
    await p.waitForTimeout(3500);
    await p.evaluate(() => { window.__T.length = 0; });
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qrA')), svgQR(carnet('00706')));
    await p.waitForFunction(() => window.__T.some(x => x.k === 'panel' && /\bverde\b/.test(x.x || '')), null, { timeout: 8000 }).catch(() => {});
    await p.evaluate(() => window.__qr(null));
    await p.waitForTimeout(500);
    srv.modo = '1000';
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qrB')), svgQR(carnet('00711')));
    await p.waitForFunction(() => window.__T.some(x => x.k === 'panel' && /\brojo\b/.test(x.x || '')), null, { timeout: 8000 }).catch(() => {});
    await p.evaluate(() => window.__qr(null));
    srv.modo = '0';
    const L3 = linea(await p.evaluate(() => window.__T.slice()), 'qrA');
    const lecV = L3.find(e => e.k === 'lectura' && /711/.test(e.x || '')), rojo = L3.find(e => e.k === 'panel' && /\brojo\b/.test(e.x || ''));
    let vis = '', verdeMs = 0;
    for (const e of L3) { if (e.k === 'panel') { if (lecV && rojo && e.ms > lecV.ms + 30 && e.ms < rojo.ms && /\bverde\b/.test(vis)) verdeMs = e.ms - lecV.ms; vis = e.x || ''; } if (lecV && e.ms > lecV.ms + 30 && /\bverde\b/.test(vis) && e.k !== 'panel') verdeMs = Math.max(verdeMs, e.ms - lecV.ms); }
    const panelTras = L3.filter(e => lecV && rojo && e.k === 'panel' && e.ms >= lecV.ms && e.ms < rojo.ms).map(e => (e.x || '').slice(0, 20));
    const verdeVisto = L3.some(e => e.k === 'panel' && /\bverde\b/.test(e.x || ''));
    ok(verdeVisto && lecV && rojo && panelTras.length && panelTras.every(x => x === '') && verdeMs === 0,
       'tableta sola: con el verde de 00706 a la vista, la vetada pasa su QR: el verde se quita al leerla (' + JSON.stringify(panelTras) + ') y su rojo sale a los ' + (rojo && lecV ? rojo.ms - lecV.ms : '?') + ' ms');
    ok(!p.errores.length, 'sin errores en la tableta sola' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // C4) Botones: la copia cree que tiene foto y el servidor dice que se la quitaron: su foto sale de la MISMA lectura
    ({ ctx, p } = await tableta(b, SES.punto1));
    await p.goto(CDU + 'accesos.html');
    await esperaZX(p);
    await copiaLista(p, PERS.length, 2, PERS.length);
    await p.waitForTimeout(500);
    const idFoto = sql("SELECT id FROM personal_fotos WHERE clave = '701' AND vigente = 1");
    const q4 = await post('PERSONA_FOTO_QUITAR', 'tok-admin', { id: idFoto });
    await p.evaluate(() => { window.__T.length = 0; });
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet('00701')));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 12000 });
    await p.waitForTimeout(400);
    const hecho4 = (await p.textContent('#hecho')).replace(/\s+/g, ' ');
    const L4 = linea(await p.evaluate(() => window.__T.slice()), 'qr');
    await p.evaluate(() => window.__qr(null));
    ok(q4.status === 'success' && /Primera vez: se tomó su fotografía/.test(hecho4) && await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave = '701' AND vigente = 1") === '1', 8000),
       'botones: la copia creía que 00701 tenía foto y el servidor dice que se la quitaron: «Primera vez: se tomó su fotografía», de la MISMA lectura, y llega al servidor');
    const f4 = L4.find(e => e.k === 'fetch>PERSONA_EN_LINEA'), d4 = L4.find(e => e.k === 'foto');
    ok(f4 && d4 && f4.ms <= d4.ms, 'botones: la consulta al servidor sale antes de dibujar la foto de la credencial (consulta ' + (f4 && f4.ms) + ' ms, foto ' + (d4 && d4.ms) + ' ms del QR)');
    // C5) OBSERVACIÓN: el lector de la página no dibuja la foto de la credencial (no se usa)
    await p.evaluate(() => { window.__T.length = 0; window.__opcLeer = null; });
    await p.click('.cap.obs');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet('00702')));
    await p.waitForSelector('#v-obs:not([hidden])', { timeout: 12000 }).catch(() => {});
    const o5 = await p.evaluate(() => ({ foto: window.__opcLeer && window.__opcLeer.foto, dibujos: window.__T.filter(x => x.k === 'foto').length, ventana: !document.getElementById('v-obs').hidden }));
    await p.evaluate(() => window.__qr(null));
    ok(o5.ventana && o5.foto === false && o5.dibujos === 0, 'OBSERVACIÓN: al lector de la página se le pide sin foto (foto: false) y no la dibuja (' + o5.dibujos + ' dibujos); la ventana se abre');
    await p.evaluate(() => { const c = document.getElementById('obs-cancelar'); if (c) c.click(); });
    // C6) INCIDENCIA: mientras llega la foto de la credencial, «Guardando…» y sin «Cancelar»
    await p.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64; c.getContext('2d').fillRect(0, 0, 10, 10);
      const b64 = c.toDataURL('image/jpeg').split(',')[1];
      CA_LECTOR_QR.leer = () => Promise.resolve({ codigo: '00702', texto: 'AVBA-0702', qr: 'AVBA-0702', leidoEn: performance.now(), fotoLista: new Promise(ok => setTimeout(() => ok(b64), 1500)) });
    });
    const incAntes = +sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00702'") || 0;
    await p.click('.cap.inc');
    await p.waitForSelector('#v-inc:not([hidden])', { timeout: 5000 });
    await p.click('#inc-tipos button >> nth=0');
    p.dialogos = 0;
    await p.click('#inc-guardar');
    await p.waitForTimeout(150);
    const c6 = await p.evaluate(() => ({ cancelar: document.getElementById('inc-cancelar').disabled, guardar: document.getElementById('inc-guardar').textContent }));
    await p.click('#inc-cancelar', { force: true }).catch(() => {});
    const dialogos6 = p.dialogos;
    await p.waitForSelector('#v-inc', { state: 'hidden', timeout: 5000 }).catch(() => {});
    const despues6 = await p.evaluate(() => ({ cancelar: document.getElementById('inc-cancelar').disabled, guardar: document.getElementById('inc-guardar').textContent, ventana: !document.getElementById('v-inc').hidden }));
    ok(c6.cancelar && c6.guardar === 'Guardando…' && dialogos6 === 0,
       'INCIDENCIA: mientras llega la foto de la credencial, «Guardando…» y «Cancelar» desactivado (no pregunta si se descarta: ya se está guardando)');
    ok(!despues6.ventana && !despues6.cancelar && despues6.guardar === 'Guardar incidencia' &&
       await hasta(() => +sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00702'") === incAntes + 1, 8000),
       '…y se guarda una vez, con los botones como antes para la siguiente');
    ok(!p.errores.length, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ D) diagnostico.html ════
    const bien = { formato: 1, pagina: 'accesos.html', desde: '2026-12-09 10:00:00', hasta: '2026-12-09 10:05:00', sesiones: [], imagen: { n: 10, zona: [640, 640] }, lectura: { n: 1 }, consulta: {} };
    const mal = { formato: 1, pagina: 'accesos.html', desde: 1765300000000, sesiones: [{ ajustes: 'x' }], imagen: { n: 3, zona: '640x640', completa: { a: 1 } }, lectura: {}, consulta: { ms: 'mucho' } };
    const rD = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [
      { uid: 'rev-bien-1', tipo: 'medicion', version: '', equipo: 'X', pantalla: 'accesos.html', cuando: '2026-12-09 10:05:00', texto: 'Medición…\n' + JSON.stringify(bien) },
      { uid: 'rev-mal-1', tipo: 'medicion', version: '', equipo: 'X', pantalla: 'accesos.html', cuando: '2026-12-09 10:06:00', texto: 'Medición…\n' + JSON.stringify(mal) },
      { uid: 'rev-roto-1', tipo: 'medicion', version: '', equipo: 'X', pantalla: 'accesos.html', cuando: '2026-12-09 10:07:00', texto: 'Medición…\n{"formato": 1, "imagen": ' }] });
    ({ ctx, p } = await tableta(b, SES.admin));
    await p.goto(CDU + 'diagnostico.html');
    await p.waitForSelector('#pestanas:not([hidden]) button[data-v=medicion]', { timeout: 8000 }).catch(() => {});
    const pestCdu = await p.evaluate(() => !document.getElementById('pestanas').hidden);
    await p.click('#pestanas button[data-v=medicion]').catch(() => {});
    await hasta(async () => (await p.evaluate(() => document.querySelectorAll('#lista .rep').length)) >= 3, 6000);
    const d1 = await p.evaluate(() => ({ err: (e => e && !e.hidden ? e.textContent : '')(document.getElementById('err')), reps: document.querySelectorAll('#lista .rep').length,
                                         lista: document.getElementById('lista').textContent.replace(/\s+/g, ' ') }));
    ok(rD.status === 'success' && pestCdu && d1.reps === 3 && !d1.err && (d1.lista.match(/No se pudo leer el informe/g) || []).length === 1 &&
       (d1.lista.match(/zona 640×640/g) || []).length === 1 && (d1.lista.match(/Lecturas:/g) || []).length === 2,
       'diagnostico.html (CDU): una medición con otro formato (fechas en número, la zona como texto) se resume con lo que se entiende, una que no se puede leer dice «No se pudo leer el informe» y la buena se sigue viendo (' + d1.reps + ' mediciones, sin error)');
    ok(!p.errores.length, 'sin errores en diagnostico.html' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
    ({ ctx, p } = await tableta(b, SES.admin, { clave: 'ca_sesion' }));
    await p.goto(ATC + 'diagnostico.html');
    await p.waitForFunction(() => document.getElementById('resumen').textContent !== 'Buscando…', null, { timeout: 8000 }).catch(() => {});
    const dA = await p.evaluate(() => ({ pestanas: !document.getElementById('pestanas').hidden, med: !document.getElementById('txt-med').hidden, resumen: document.getElementById('resumen').textContent }));
    ok(!dA.pestanas && !dA.med && /Ninguna tableta ha reportado nada|reporte/.test(dA.resumen),
       'diagnostico.html en ATC: como antes, sin pestañas ni el texto de la medición (' + dA.resumen.slice(0, 60) + '…)');
    await ctx.close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
