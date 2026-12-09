// QR MÁS RÁPIDO, entrega 1 (sólo las páginas; CDU con el lector de QR de la página, js/lector-qr.js): lo que debe cumplir la caseta
// con el lector nuevo, además de lo que ya prueba lector_qr_rapido_pantalla_test.js (el lector solo).
//  a) El lector: con dos «QR» que no se pueden leer, el aviso «Aleja un poco el QR» toma el MÁS GRANDE; la primera imagen se revisa
//     antes de los 300 ms fijos de antes.
//  b) La caseta (accesos.html):
//     · Con los botones: al leer, la vibración y el clic suave (no el pitido) y, al momento, «Leído: AVBA-0287 · consultando…».
//     · La SEGURIDAD: una persona vetada y una sin IMSS o SUA (la ruta crítica) NUNCA ven verde ni oyen el tono de «OK» antes del
//       rojo, con el servidor a 0, 300, 1000 y 2500 ms, colgado, con la red rota y sin internet; con los botones y en la tableta sola
//       (también con la CPU 4 veces más lenta); y su entrada no se registra.
//     · En la tableta sola: sin sonido al leer, sólo el letrero gris «LEÍDO · consultando…»; sin el «LEÍDA» provisional (la página
//       acusa recibo); la consulta al servidor sale a lo más 5 ms después de que ZXing contestó.
//     · La foto de la credencial queda en el equipo con su registro (también sin internet) y nunca va al servidor; la foto de la
//       primera vez de la persona sale de la MISMA lectura.
//  c) La medición en la planta: al cerrar la cámara (o en un momento libre de la tableta sola) llega UN APP_DIAGNOSTICO tipo
//     «medicion», sin IDs ni nombres, nunca durante una lectura, y a lo más uno cada 2 horas; el supervisor con su enlace (sin
//     sesión) no la manda; diagnostico.html la enseña aparte de las fallas de la app.
//  d) ATC sin cambios: con su app (el lector nativo, simulado) la caseta sigue como siempre: la foto (r.foto) al momento, sin el
//     clic, sin «Leído…», sin consulta en línea ni medición.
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
const sqlDe = base => q => { try { return execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q, stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; } };
const sql = sqlDe('ca_prueba_cdu'), sqlA = sqlDe('ca_prueba');
const post = async (accion, tok, payload = {}, base = CDU) => (await fetch(base + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const carnet = c => 'AVBA-' + String(+c).padStart(4, '0');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(150); } return false; };
const REGLAS = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../api/plantas/cdu.json'), 'utf8')).tarjeta;
const OPC = { titulo: 'PRUEBA', digitosId: 5, qr: REGLAS.qr, prefijosTmp: (REGLAS.temporal || {}).prefijos || [] };
const mediana = a => { const b = a.filter(x => typeof x === 'number').sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) / 2)] : null; };
const SES = {
  punto1: { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') },
  fijo: { token: 'tok-fijo.entrada', rol: 'ACCESOS', usuario: 'fijo.entrada', nombre: 'EQUIPO FIJO ENTRADA', turno: '', modo: 'E', llave_envio: llave('fijo.entrada') },
  admin: { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION AVBA' }
};

/* La cámara de la tableta, simulada (vertical, 720×1280): una persona frente a ella y, cuando la enseña, su QR abajo, a la altura
   del pecho (en el recuadro: así queda su cara arriba para la foto de la primera vez) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, abiertas: 0 };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(360, 1180, 330, 420, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b'; [314, 406].forEach(x => { g.beginPath(); g.arc(x, 410, 12, 0, Math.PI * 2); g.fill(); });
    const i = window.__cam.img;
    if (i) { const s = 280; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, 930 - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, 930 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__cam.abiertas++; return lienzo.captureStream(15); };
}
/* Lo que ve y oye la persona, con su hora (performance.now): lo que contesta ZXing, cada consulta al servidor, cada sonido (su
   frecuencia: 520 el clic de «leído», 1650 el tono de «OK», 1100/740 los dos tonos de «hay algo que ver») y vibración, y cada cambio
   de la confirmación (#hecho), del aviso «Consultando…», del letrero gris «LEÍDO» y del panel de la tableta sola */
function instrumento() {
  const T = window.__T = [];
  const mark = window.__mark = (k, x) => T.push({ k, t: performance.now(), x });
  const OW = window.Worker;
  if (OW) {
    window.Worker = function (u, o) {
      const w = new OW(u, o);
      w.addEventListener('message', ev => { const d = ev.data || {}; if (d && d.id != null && d.valido && d.texto) mark('zx<', d.texto); });
      return w;
    };
    window.Worker.prototype = OW.prototype;
  }
  const of = window.fetch;
  window.fetch = function (u, i) {
    let a = (String((u && u.url) || u).match(/action=([A-Z_0-9]+)/) || [])[1];
    if (!a && i && typeof i.body === 'string') a = (i.body.match(/"action":"([A-Z_0-9]+)"/) || [])[1];
    if (!a && i && i.body && i.body.get) try { a = i.body.get('action'); } catch (e) {}
    if (a) mark('fetch>' + a, i && typeof i.body === 'string' ? i.body.slice(0, 120000) : '');
    return of.apply(this, arguments);
  };
  if (window.OscillatorNode) { const st = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function () { mark('osc', this.frequency.value); return st.apply(this, arguments); }; }
  navigator.vibrate = p => { mark('vib', JSON.stringify(p)); return true; };
  // El lector de la página: cuándo le pide la página el resultado (mostrar, con su color) y cuándo le acusa recibo de una lectura
  let lq;
  Object.defineProperty(window, 'CA_LECTOR_QR', { configurable: true, get() { return lq; }, set(v) {
    lq = v;
    if (v && typeof v.mostrar === 'function') { const m0 = v.mostrar; v.mostrar = function (d) { mark('mostrar', (d && d.color) || ''); return m0.apply(this, arguments); }; }
    if (v && typeof v.recibido === 'function') { const r0 = v.recibido; v.recibido = function (c) { mark('recibido', c); return r0.apply(this, arguments); }; }
  } });
  const estado = {};
  const cambia = (k, v) => { if (estado[k] !== v) { estado[k] = v; mark(k, v); } };
  const revisar = () => {
    const h = document.getElementById('hecho'); if (h) cambia('hecho', h.hidden ? '' : h.className + ' | ' + h.textContent.replace(/\s+/g, ' ').slice(0, 600));
    const c = document.getElementById('consultando'); if (c) cambia('consultando', c.hidden ? '' : c.textContent.replace(/\s+/g, ' '));
    const l = document.querySelector('#lqr .lqr-leido'); if (l) cambia('leido', l.classList.contains('ver') ? 'ver' : '');
    const p = document.querySelector('#lqr .lqr-panel'); if (p) cambia('panel', p.hidden ? '' : p.className + ' | ' + p.textContent.replace(/\s+/g, ' ').slice(0, 600));
    const r = document.getElementById('lqr'); if (r) cambia('lqr', r.hidden ? '' : r.className || 'abierto');
  };
  const empieza = () => new MutationObserver(revisar).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['class', 'hidden'], childList: true, characterData: true });
  if (document.documentElement) empieza(); else document.addEventListener('DOMContentLoaded', empieza);
}
async function tableta(b, sesion, op = {}) {
  const ctx = await b.newContext({ viewport: op.vertical ? { width: 800, height: 1280 } : { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {          // que la misma persona pueda volver a pasar a los 2 s
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.repetirSeg = 2; await rt.fulfill({ response: resp, json: j }); } catch (e) {}
  });
  if (sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [op.clave || 'ca_cdu_sesion', sesion]);
  // (la medición no se manda durante la prueba salvo en la parte c, que pone sus propios tiempos)
  await ctx.addInitScript(m => { window.CA_QR_MEDICION = m; }, op.medicion || { libreMs: 3600000 });
  if (op.app) await ctx.addInitScript(op.app[0], op.app[1]);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(instrumento);
  const p = await ctx.newPage();
  p.errores = []; p.diags = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => d.accept());
  p.on('request', rq => { const d = rq.postData() || ''; if (rq.method() === 'POST' && /"action":"APP_DIAGNOSTICO"/.test(d)) p.diags.push({ cuando: Date.now(), d }); });
  return { ctx, p };
}
/* El servidor contesta PERSONA_EN_LINEA (y CURSOS_PERSONA) según «srv.modo»: '0', '300', '1000', '2500' (ms), 'cuelga' (nunca
   contesta), 'aborta' (la red falla al momento); 'sinred' es el equipo sin internet (setOffline) */
const srv = { modo: '0', colgadas: [] };
async function servidor(ctx) {
  await ctx.route(u => /^(PERSONA_EN_LINEA|CURSOS_PERSONA)$/.test(new URL(u).searchParams.get('action') || ''), async rt => {
    const m = srv.modo;
    try {
      if (m === 'aborta') return await rt.abort('connectionfailed');
      if (m === 'cuelga') { await new Promise(r => srv.colgadas.push(r)); return await rt.abort(); }
      if (+m) await espera(+m);
      await rt.continue();
    } catch (e) {}
  });
}
const soltarColgadas = () => { srv.colgadas.splice(0).forEach(r => r()); };
/** La línea de tiempo desde la marca «desde» (ms relativos) */
const linea = (T, desde) => { const i = T.findIndex(x => x.k === desde); if (i < 0) return []; const t0 = T[i].t; return T.slice(i).map(x => ({ k: x.k, ms: Math.round((x.t - t0) * 10) / 10, x: x.x })); };
const esperaZX = p => p.waitForFunction(() => window.CA_LECTOR_QR && CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 20000 }).catch(() => {});
/** La copia de la base en el equipo (personas, vetos y quién tiene foto) */
const copiaLista = (p, personas, vetos, fotos) => p.waitForFunction(([n, v, f]) => {
  try {
    const x = JSON.parse(localStorage.getItem('ca_padron') || '{}'), y = JSON.parse(localStorage.getItem('ca_accesos_fichas') || 'null');
    const nf = y && y.fotos ? (Array.isArray(y.fotos) ? y.fotos.length : Object.keys(y.fotos).length) : 0;
    return x.total >= n && y && (y.vetos || []).length >= v && nf >= f;
  } catch (e) { return false; }
}, [personas, vetos, fotos], { timeout: 20000 });
/** Lo que hay en la IndexedDB de la caseta (cola y fotos de credenciales: sólo en este equipo) */
const idb = (p, almacen) => p.evaluate(a => new Promise(ok => {
  const rq = indexedDB.open('ca_accesos');
  rq.onsuccess = () => { try { const d = rq.result, g = d.transaction(a, 'readonly').objectStore(a).getAll(); g.onsuccess = () => ok(g.result.map(x => ({ uid: x.uid, codigo: x.codigo, bytes: x.datos ? x.datos.byteLength : 0, mini: !!x.mini, tipo: x.tipo }))); g.onerror = () => ok([]); } catch (e) { ok([]); } };
  rq.onerror = () => ok([]);
}), almacen);

// Una foto de cara (como la que tomó otra tableta), en JPEG
const caraJpg = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(360,480); imagefill($i,0,0,imagecolorallocate($i,214,222,230));
  imagefilledellipse($i,180,210,190,240,imagecolorallocate($i,198,142,100)); imagefilledellipse($i,145,200,18,18,0); imagefilledellipse($i,215,200,18,18,0);
  ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
async function subirFoto(codigo) {
  const fd = new FormData(); fd.append('action', 'PERSONA_FOTO'); fd.append('uid', 'fp-qrr-' + codigo); fd.append('codigo', codigo);
  fd.append('foto', new Blob([caraJpg], { type: 'image/jpeg' }), 'f.jpg');
  return (await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json()).status;
}

(async () => {
  const b = await chromium.launch();
  try {
    // ════ La base de CDU (inventada) ════
    const NORMALES = [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', true], ['00288', 'LUCIA FERNANDA OCHOA MIRELES', false], ['00289', 'NORMA ISELA TREVIÑO GARZA', true],
                      ['00290', 'JORGE ALBERTO CANTU SALAZAR', true], ['00291', 'ANA PAULINA ESCOBEDO RIVAS', false], ['00292', 'PEDRO VEGA CRUZ', true],
                      ['00293', 'TEODORO SAUCEDO IBARRA', true], ['00294', 'MARTA ELENA QUIROZ SALAS', true]];
    const CONDICIONES = ['0', '300', '1000', '2500', 'cuelga', 'aborta', 'sinred'];
    // La tableta sola: 9 vetadas (00611…) y 9 sin IMSS ni SUA (00621…); los botones: 7 y 7 (00631…, 00641…). La primera de cada
    // grupo, sin foto (la cara de esa lectura se le guarda después del rojo, sin retrasarlo)
    const grupo = (desde, n) => Array.from({ length: n }, (_, i) => String(desde + i).padStart(5, '0'));
    const VT = grupo(611, 9), RT = grupo(621, 9), VB = grupo(631, 7), RB = grupo(641, 7);
    let n = 0;
    for (const [codigo, nombre] of NORMALES) n += (await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' })).status === 'success';
    for (const c of [...VT, ...VB]) n += (await post('PADRON_GUARDAR', 'tok-admin', { codigo: c, nombre: 'VETADA DE PRUEBA NUMERO ' + c, empresa: 'CONTRATISTA DE PRUEBA' })).status === 'success';
    for (const c of [...RT, ...RB]) n += (await post('PADRON_GUARDAR', 'tok-admin', { codigo: c, nombre: 'SIN SEGURO DE PRUEBA NUMERO ' + c, empresa: 'CONTRATISTA DE PRUEBA' })).status === 'success';
    let v = 0;
    for (const c of [...VT, ...VB]) v += (await post('VETO_AGREGAR', 'tok-admin', { codigo: c, motivo: 'Agresión a un guardia (prueba)' })).status === 'success';
    // Sin IMSS ni SUA (la ruta crítica, como la deja «Cargar Excel» de la base de ingreso: nunca el número del IMSS)
    sql(`CREATE TABLE IF NOT EXISTS personal_requisitos (clave VARCHAR(40) NOT NULL PRIMARY KEY, codigo VARCHAR(40) NOT NULL DEFAULT '', datos MEDIUMTEXT NOT NULL,
           huella CHAR(40) NOT NULL DEFAULT '', actualizado DATETIME NOT NULL, actualizado_por VARCHAR(150) NOT NULL DEFAULT '') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
         ${[...RT, ...RB].map(c => `INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ('${+c}', '${c}', '{"k":["im","su"],"im":{"e":"no"},"su":{"e":"falta","t":"FALTA ALTA"}}', 'prueba-${c}', NOW());`).join('\n')}
         UPDATE ca_ajustes SET valor = CONCAT(valor, 'r') WHERE clave = 'padron_version';`);
    let f = 0;
    const conFoto = [...NORMALES.filter(x => x[2]).map(x => x[0]), ...VT.slice(1), ...RT.slice(1), ...VB.slice(1), ...RB.slice(1)];
    for (const c of conFoto) f += (await subirFoto(c)) === 'success';
    ok(n === 8 + 32 && v === 16 && f === conFoto.length && sql("SELECT COUNT(*) FROM personal_requisitos") === '16',
       'la base de CDU: 8 personas normales, 16 vetadas, 16 sin IMSS ni SUA y ' + f + ' fotografías');

    // ════ a) El lector: «Aleja…» con el «QR» que no se puede leer MÁS GRANDE; la primera imagen sin los 300 ms fijos ════
    let { ctx, p } = await tableta(b, SES.punto1);
    await p.goto(CDU + 'accesos.html');
    await esperaZX(p);
    const a1 = await p.evaluate(async uF => {
      const carga = u => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
      const fq = await carga(uF);
      const W = 760, c = document.createElement('canvas'); c.width = W; c.height = W;
      const g = c.getContext('2d', { willReadFrequently: true });
      // Un «QR» que no se puede leer: sus tres esquinas y lo demás al azar (21 cuadritos + 4 de margen)
      const falso = (x0, y0, L, s) => {
        const m = L / 29; g.drawImage(fq, x0, y0, L, L);
        for (let r = 0; r < 21; r++) for (let q = 0; q < 21; q++) {
          if ((r < 9 && q < 9) || (r < 9 && q >= 13) || (r >= 13 && q < 9)) continue;
          s = (s * 1103515245 + 12345) & 0x7fffffff;
          g.fillStyle = s & 0x10000 ? '#000' : '#fff'; g.fillRect(x0 + (q + 4) * m, y0 + (r + 4) * m, Math.ceil(m), Math.ceil(m));
        }
      };
      const wk = new Worker('js/qr/zxing-worker.js');
      await new Promise((ok, mal) => { wk.onmessage = e => (e.data.listo ? ok() : e.data.fallo ? mal(new Error(e.data.fallo)) : 0); });
      let id = 0;
      const lee = bin => { const img = g.getImageData(0, 0, W, W); return new Promise(ok => { const mi = ++id; wk.onmessage = e => { if (e.data.id === mi) ok(e.data); }; wk.postMessage({ id: mi, w: W, h: W, buf: img.data.buffer, bin }, [img.data.buffer]); }); };
      const ladoDe = pt => pt ? (Math.hypot(pt[1][0] - pt[0][0], pt[1][1] - pt[0][1]) + Math.hypot(pt[3][0] - pt[0][0], pt[3][1] - pt[0][1])) / 2 : 0;
      const out = {};
      for (const [k, chico, grande] of [['chicoPrimero', [30, 30, 170, 7], [300, 300, 420, 11]], ['grandePrimero', [30, 30, 420, 11], [520, 520, 170, 7]]]) {
        g.fillStyle = '#9aa5b1'; g.fillRect(0, 0, W, W); falso(...chico); falso(...grande);
        const rl = await lee('local'), rf = await lee('fijo');
        out[k] = [rl, rf].map(r => ({ valido: !!r.valido, lado: Math.round(ladoDe(r.puntos)) }));
      }
      wk.terminate();
      return out;
    }, svgQR('AVBA-9999'));
    const lados = [...a1.chicoPrimero, ...a1.grandePrimero];
    ok(lados.every(x => !x.valido) && lados.filter(x => x.lado).every(x => x.lado > 200) && lados.some(x => x.lado > 200),
       'con dos «QR» que no se pueden leer (uno chico y uno grande, en cualquier orden), el aviso «Aleja…» toma el MÁS GRANDE (su lado, en píxeles): ' + JSON.stringify(a1));
    // La primera imagen: de que la cámara da imagen (getUserMedia) a que el lector revisa la primera (antes, 300 ms fijos)
    await p.evaluate(() => { window.__T.length = 0; window.__gid = []; const g = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function () { if (document.documentElement.classList.contains('lqr-abierto')) window.__gid.push(performance.now()); return g.apply(this, arguments); }; });
    const primeras = [];
    for (let i = 0; i < 4; i++) {
      const x = await p.evaluate(async o => {
        const t0 = performance.now(); window.__gid.length = 0;
        const md = navigator.mediaDevices, g0 = md.getUserMedia; let tg = 0;
        md.getUserMedia = async c => { const s = await g0.call(md, c); tg = performance.now(); return s; };
        CA_LECTOR_QR.leer(o);
        await new Promise(ok => { const v = () => (window.__gid.length ? ok() : setTimeout(v, 5)); v(); });
        const r = { gum: tg - t0, primera: window.__gid[0] - tg };
        md.getUserMedia = g0;
        await CA_LECTOR_QR.detener();
        const b2 = document.querySelector('#lqr button[data-a=cancelar]'); if (b2 && !document.getElementById('lqr').hidden) b2.click();
        return r;
      }, OPC);
      primeras.push(Math.round(x.primera));
      await espera(300);
    }
    ok(mediana(primeras) < 250, 'la primera imagen se revisa en cuanto la cámara la tiene, no a los 300 ms fijos de antes (del getUserMedia a la 1.ª imagen: ' + primeras.join(', ') + ' ms)');
    await ctx.close();

    // ════ b1) La caseta con los botones (guardia, CDU) ════
    ({ ctx, p } = await tableta(b, SES.punto1));
    await servidor(ctx);
    await p.goto(CDU + 'accesos.html');
    await copiaLista(p, 40, 16, f);
    await esperaZX(p);
    await p.waitForTimeout(1200);
    const leerBoton = async (codigo, boton = 'ent', recargar = true) => {
      if (recargar) { await p.reload(); await p.waitForSelector('.cap.' + boton); await esperaZX(p); await p.waitForTimeout(400); }
      await p.evaluate(() => { const h = document.getElementById('hecho'); if (h && !h.hidden) h.click(); });
      await p.click('.cap.' + boton);
      await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
      await p.evaluate(() => { window.__T.length = 0; });
      await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet(codigo)));
      await p.waitForSelector('#hecho:not([hidden])', { timeout: 12000 });
      await p.waitForTimeout(600);
      await p.evaluate(() => window.__qr(null));
      return linea(await p.evaluate(() => window.__T.slice()), 'qr');
    };
    /** Con los botones: ¿la primera confirmación es el rojo? ¿hubo verde o el tono de «OK» antes? */
    const veredictoBoton = L => {
      const hechos = L.filter(e => e.k === 'hecho' && e.x), rojo = hechos.find(e => /\bvetado\b/.test(e.x));
      const antes = rojo ? L.filter(e => e.ms < rojo.ms) : L;
      return { rojo: rojo ? rojo.ms : null, primero: hechos[0] ? hechos[0].x.split(' | ')[0] : '', verdeAntes: antes.some(e => e.k === 'hecho' && e.x && !/\bvetado\b/.test(e.x)),
               okAntes: antes.some(e => e.k === 'osc' && +e.x === 1650), clic: (L.find(e => e.k === 'osc' && +e.x === 520) || {}).ms,
               leido: (L.find(e => e.k === 'consultando' && /^Leído: /.test(e.x || '')) || {}), texto: rojo ? rojo.x : (hechos[0] || {}).x || '' };
    };
    // Una persona normal: la vibración y el clic al leer, «Leído: AVBA-0287 · consultando…» al momento y la foto de la credencial
    srv.modo = '300';
    let L = await leerBoton('00287', 'ent', false);
    const clic = L.find(e => e.k === 'osc' && +e.x === 520), vib = L.find(e => e.k === 'vib' && e.x === '30'), aviso = L.find(e => e.k === 'consultando' && e.x);
    const hecho = L.find(e => e.k === 'hecho' && e.x), tonoOk = L.find(e => e.k === 'osc' && +e.x === 1650);
    ok(clic && vib && Math.abs(clic.ms - vib.ms) < 20, 'al leer el QR con ENTRADA: un clic suave (520 Hz, no el pitido de 1650) y una vibración de 30 ms, a la vez (' + (clic && clic.ms) + ' ms del QR)');
    ok(aviso && /Leído: AVBA-0287 · consultando la base de datos/.test(aviso.x) && clic && aviso.ms - clic.ms < 100,
       'al momento (' + (aviso && clic ? Math.round(aviso.ms - clic.ms) : '?') + ' ms después del clic): «' + (aviso && aviso.x) + '» (antes, a los 250 ms y sin el número)');
    ok(hecho && /ENTRADA REGISTRADA/.test(hecho.x) && tonoOk && clic && aviso && tonoOk.ms > clic.ms && hecho.ms > aviso.ms,
       'después, el resultado: «ENTRADA REGISTRADA» con su tono de «OK» (' + (hecho && hecho.ms) + ' ms; el servidor tardó 300)');
    ok(await hasta(async () => /Foto de la credencial · guardada sólo en este equipo/.test(await p.textContent('#hecho')), 4000),
       'la foto de la credencial llega aparte (r.fotoLista) y se le pone a la confirmación');
    ok(await hasta(async () => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00287' AND tipo = 'entrada'") === '1', 8000), 'la entrada llega al servidor');
    const uid287 = sql("SELECT uid FROM accesos_registros WHERE codigo = '00287'");
    let fotos = await idb(p, 'fotos');
    ok(fotos.some(x => x.uid === uid287 && x.codigo === '00287' && x.bytes > 3000 && x.mini),
       'la foto de la credencial queda en ESTE equipo con el uid de su registro (la evidencia, cuidado 7): ' + JSON.stringify(fotos.filter(x => x.codigo === '00287')));
    ok(sql("SELECT CONCAT(foto, foto_mini) FROM accesos_registros WHERE codigo = '00287'") === '', '…y no va al servidor');
    // La primera vez: su foto sale de la misma lectura
    L = await leerBoton('00288', 'ent', true);
    ok(/ENTRADA REGISTRADA/.test((L.find(e => e.k === 'hecho' && e.x) || {}).x || '') && await hasta(async () => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave = '288' AND vigente = 1") === '1', 8000),
       'la primera vez (00288 no tenía foto): su fotografía sale de la MISMA lectura del QR y llega al servidor');
    ok(!L.some(e => e.k === 'lqr' && /modo-foto/.test(e.x || '')), '…sin pedirla aparte (sin el óvalo ni la cuenta regresiva)');
    // Sin internet: el registro y su foto se quedan en el equipo; al volver la señal el registro sube (y la foto no)
    await ctx.setOffline(true);
    L = await leerBoton('00289', 'ent', false);
    ok(/ENTRADA REGISTRADA/.test((L.find(e => e.k === 'hecho' && e.x) || {}).x || '') && !L.some(e => e.k === 'consultando' && /^Leído/.test(e.x || '')),
       'sin internet: «ENTRADA REGISTRADA» con la copia del equipo (sin «Leído… consultando»: la consulta no sale)');
    await hasta(async () => (await idb(p, 'fotos')).some(x => x.codigo === '00289'), 4000);
    const cola = await idb(p, 'cola'); fotos = await idb(p, 'fotos');
    const enCola = cola.find(x => x.codigo === '00289'), suFoto = enCola && fotos.find(x => x.uid === enCola.uid);
    ok(enCola && suFoto && suFoto.bytes > 3000, 'sin internet, el registro espera en la cola y su foto de la credencial está en el equipo con el mismo uid');
    await ctx.setOffline(false);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await hasta(async () => sql(`SELECT COUNT(*) FROM accesos_registros WHERE uid = '${enCola ? enCola.uid : '-'}'`) === '1', 12000) &&
       sql("SELECT CONCAT(foto, foto_mini) FROM accesos_registros WHERE codigo = '00289'") === '',
       '…al volver la señal el registro llega al servidor con ese uid (y la foto no)');

    // La SEGURIDAD con los botones: vetada y sin IMSS/SUA, con el servidor a 0, 300, 1000, 2500 ms, colgado, la red rota y sin internet
    const malosBotones = [];
    for (const [i, cond] of CONDICIONES.entries()) {
      for (const [quien, codigo] of [['vetada', VB[i]], ['sin IMSS/SUA', RB[i]]]) {
        srv.modo = cond;
        if (cond === 'sinred') { await p.reload(); await esperaZX(p); await ctx.setOffline(true); }
        L = await leerBoton(codigo, 'ent', cond !== 'sinred');
        if (cond === 'sinred') await ctx.setOffline(false);
        soltarColgadas();
        const x = veredictoBoton(L);
        const bien = x.rojo !== null && /ACCESO NEGADO/.test(x.texto) && !x.verdeAntes && !x.okAntes && x.clic !== undefined && x.clic < x.rojo;
        if (!bien) malosBotones.push(cond + ' ' + quien + ': ' + JSON.stringify(x));
        ok(bien, 'botones, servidor ' + cond + ', ' + quien + ' (' + codigo + '): ROJO «ACCESO NEGADO» a los ' + x.rojo + ' ms del QR; antes, sólo el clic (' +
           Math.round(x.clic) + ' ms)' + (x.leido.x ? ' y «Leído…» (' + Math.round(x.leido.ms) + ' ms)' : '') + '; ni verde ni el tono de «OK»');
      }
    }
    ok(await hasta(async () => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN (${[...VB, ...RB].map(c => `'${c}'`).join(',')})`) === '0' &&
                              sql(`SELECT COUNT(DISTINCT codigo) FROM accesos_incidencias WHERE codigo IN (${[...VB, ...RB].map(c => `'${c}'`).join(',')})`) === '14', 12000),
       'botones: ninguna de las 14 entradas se registró y cada intento quedó en las incidencias (VETADO o RUTA_CRITICA)');
    ok(await hasta(async () => sql(`SELECT COUNT(*) FROM personal_fotos WHERE clave = '${+VB[0]}' AND vigente = 1`) === '1', 8000),
       'la vetada sin foto (' + VB[0] + '): su cara de esa lectura se guardó después del rojo');
    ok(!p.errores.length, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ b2) La tableta sola (lectura continua, «Siempre ENTRADA») ════
    ({ ctx, p } = await tableta(b, SES.fijo, { vertical: true }));
    await servidor(ctx);
    const abrirTableta = async () => {
      await p.goto(CDU + 'accesos.html');
      await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
      await esperaZX(p);
      await p.waitForTimeout(500);
    };
    await abrirTableta();
    await copiaLista(p, 40, 16, f);
    const pasaQR = async (codigo, ms = 6000) => {
      await p.evaluate(() => { window.__T.length = 0; });
      await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet(codigo)));
      await p.waitForFunction(() => window.__T.some(x => x.k === 'panel' && x.x && !/\bgris\b/.test(x.x)), null, { timeout: ms }).catch(() => {});
      await p.waitForTimeout(400);
      const T = await p.evaluate(() => window.__T.slice());
      await p.evaluate(() => window.__qr(null));
      return linea(T, 'qr');
    };
    /** Tableta sola: lo que pasó entre el QR y el resultado */
    const veredictoTableta = L => {
      const zx = L.find(e => e.k === 'zx<'), fetch = L.find(e => e.k === 'fetch>PERSONA_EN_LINEA');
      const paneles = L.filter(e => e.k === 'panel' && e.x), res = paneles.find(e => !/\bgris\b/.test(e.x));
      // Cuándo empieza el resultado: la página le pide al lector el panel (mostrar) y, justo antes y en la misma tarea, su vibración y
      // sus tonos (el rojo: los dos tonos de «hay algo que ver»; el verde, el de «OK» del panel). Lo que suene ANTES de eso, desde la
      // lectura, sonó «al leer»
      const iM = L.findIndex(e => e.k === 'mostrar' && e.x !== 'gris');
      let iV = iM;
      while (iV > 0 && /^(osc|vib)$/.test(L[iV - 1].k) && L[iV].ms - L[iV - 1].ms < 15) iV--;
      const tV = iM >= 0 ? L[iV].ms : (res ? res.ms : Infinity);
      const antes = L.filter(e => e.ms < (res ? res.ms : Infinity));
      return { res: res ? res.ms : null, color: res ? (res.x.match(/\b(verde|azul|amarillo|rojo)\b/) || [''])[0] : '', texto: res ? res.x : '',
               zxFetch: zx && fetch ? Math.round((fetch.ms - zx.ms) * 10) / 10 : null, zx: zx ? zx.ms : null,
               recibido: (L.find(e => e.k === 'recibido') || {}).ms,
               gris: (L.find(e => e.k === 'leido' && e.x === 'ver') || {}).ms, provisional: paneles.some(e => /LEÍDA/.test(e.x)),
               sonidoAlLeer: zx ? L.filter(e => e.k === 'osc' && e.ms >= zx.ms && e.ms < tV).map(e => e.ms + ':' + e.x) : ['(sin lectura)'],
               tonosResultado: L.filter(e => e.k === 'osc' && e.ms >= tV && e.ms <= (res ? res.ms : 0) + 5).map(e => e.x),
               verdeAntes: antes.some(e => (e.k === 'panel' && /\bverde\b/.test(e.x || '')) || (e.k === 'mostrar' && e.x === 'verde')),
               okAntes: antes.some(e => e.k === 'osc' && +e.x === 1650), hecho: L.some(e => e.k === 'hecho' && e.x) };
    };
    // Una persona normal (con internet): sin sonido al leer, el letrero gris, el verde después; su foto en el equipo
    srv.modo = '300';
    L = await pasaQR('00290');
    let x = veredictoTableta(L);
    ok(x.color === 'verde' && x.gris !== undefined && x.gris < x.res && !x.sonidoAlLeer.length && x.tonosResultado.join() === '1650',
       'tableta sola: al leer el QR, SIN sonido y sólo el letrero gris «LEÍDO · consultando…» (' + x.gris + ' ms); el verde a los ' + x.res + ' ms (el servidor tardó 300)');
    ok(!x.provisional && !x.hecho, '…sin el «LEÍDA» provisional (la página acusa recibo) y sin armar la confirmación de atrás (no se ve)');
    const zxFetch = [x.zxFetch];
    ok(await hasta(async () => (await idb(p, 'fotos')).some(y => y.codigo === '00290' && y.bytes > 3000), 6000) &&
       await hasta(async () => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00290'") === '1', 8000),
       'la entrada de 00290 se registró y su foto de la credencial quedó en el equipo');
    // La primera vez: su foto de la misma lectura, sin pedirla aparte
    await espera(2500);
    L = await pasaQR('00291');
    x = veredictoTableta(L); zxFetch.push(x.zxFetch);
    ok(x.color === 'verde' && /Primera vez: se tomó tu foto/.test(x.texto) && !L.some(e => e.k === 'lqr' && /modo-foto/.test(e.x || '')),
       'tableta sola, la primera vez (00291): verde, «Primera vez: se tomó tu foto», de la MISMA lectura (sin el óvalo ni la cuenta regresiva)');
    ok(await hasta(async () => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave = '291' AND vigente = 1") === '1', 8000), '…y su fotografía llega al servidor');
    // Sin internet: su registro y la foto de la credencial en el equipo
    await ctx.setOffline(true);
    await espera(2500);
    L = await pasaQR('00293');
    x = veredictoTableta(L);
    ok(x.color === 'verde' && /Sin internet/.test(x.texto) && await hasta(async () => {
         const c = (await idb(p, 'cola')).find(y => y.codigo === '00293'); return c && (await idb(p, 'fotos')).some(y => y.uid === c.uid && y.bytes > 3000);
       }, 6000), 'tableta sola sin internet: verde con la copia y el registro espera en la cola con su foto de la credencial en el equipo');
    await ctx.setOffline(false);

    // La SEGURIDAD en la tableta sola (se vuelve a abrir antes de cada una: lo de una no cambia la siguiente)
    const malosTableta = [];
    const seguridad = async (cond, quien, codigo, cpu) => {
      srv.modo = cond;
      await abrirTableta();
      let cdp = null;
      if (cpu) { cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu }); }
      if (cond === 'sinred') await ctx.setOffline(true);
      const L = await pasaQR(codigo, 9000);
      if (cond === 'sinred') await ctx.setOffline(false);
      if (cdp) { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await cdp.detach(); }
      soltarColgadas();
      const x = veredictoTableta(L);
      const bien = x.color === 'rojo' && /ACCESO NEGADO/.test(x.texto) && !x.verdeAntes && !x.okAntes && !x.provisional && !x.sonidoAlLeer.length && x.gris !== undefined && x.gris < x.res &&
                   x.tonosResultado.length && x.tonosResultado.every(t => +t === 1100 || +t === 740);
      if (!bien) malosTableta.push(cond + (cpu ? ' ×' + cpu : '') + ' ' + quien + ': ' + JSON.stringify(x));
      ok(bien, 'tableta sola, servidor ' + cond + (cpu ? ', CPU ×' + cpu : '') + ', ' + quien + ' (' + codigo + '): ROJO «ACCESO NEGADO» a los ' + x.res +
         ' ms del QR; antes, sólo el letrero gris (' + x.gris + ' ms), sin sonido, sin verde ni el «LEÍDA» provisional');
      if (x.zxFetch !== null && !cpu) zxFetch.push(x.zxFetch);
      return x;
    };
    for (const [i, cond] of CONDICIONES.entries()) { await seguridad(cond, 'vetada', VT[i]); await seguridad(cond, 'sin IMSS/SUA', RT[i]); }
    // Con la CPU 4 veces más lenta (una tableta más lenta): el servidor a 300 ms y colgado
    await seguridad('300', 'vetada', VT[7], 4); await seguridad('cuelga', 'sin IMSS/SUA', RT[7], 4);
    await seguridad('cuelga', 'vetada', VT[8], 4); await seguridad('300', 'sin IMSS/SUA', RT[8], 4);
    ok(await hasta(async () => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN (${[...VT, ...RT].map(c => `'${c}'`).join(',')})`) === '0' &&
                              sql(`SELECT COUNT(DISTINCT codigo) FROM accesos_incidencias WHERE codigo IN (${[...VT, ...RT].map(c => `'${c}'`).join(',')})`) === '18', 15000),
       'tableta sola: ninguna de las 18 entradas se registró y cada intento quedó en las incidencias');
    ok(await hasta(async () => sql(`SELECT COUNT(*) FROM personal_fotos WHERE clave = '${+VT[0]}' AND vigente = 1`) === '1', 8000),
       'la vetada sin foto (' + VT[0] + '): su cara de esa lectura se guardó después del rojo (sin retrasarlo)');
    const zf = zxFetch.filter(z => typeof z === 'number');
    ok(zf.length >= 10 && mediana(zf) <= 5 && Math.max(...zf) <= 20,
       'tableta sola: la consulta al servidor (PERSONA_EN_LINEA) sale ≤ 5 ms después de que ZXing contestó (mediana ' + mediana(zf) + ' ms; ' + zf.join(', ') + ')');
    ok(!p.errores.length, 'sin errores en la tableta sola' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
    if (malosBotones.length || malosTableta.length) console.log('  Detalle de lo que no se cumplió:\n  ' + [...malosBotones, ...malosTableta].join('\n  '));

    // ════ c) La medición en la planta ════
    // Con los botones: al cerrar la cámara, en un momento libre, UNA medición; nunca durante la lectura; a lo más una cada 2 horas
    srv.modo = '0';
    ({ ctx, p } = await tableta(b, SES.punto1, { medicion: { cadaMs: 0, libreMs: 400 } }));
    await servidor(ctx);
    await p.goto(CDU + 'accesos.html');
    await copiaLista(p, 40, 16, f);
    await esperaZX(p);
    await p.waitForTimeout(800);
    L = await leerBoton('00292', 'ent', false);
    await p.waitForTimeout(1500);
    let T = await p.evaluate(() => window.__T.slice());
    const envios = T.filter(e => e.k === 'fetch>APP_DIAGNOSTICO').map(e => { try { return JSON.parse(e.x); } catch (er) { return {}; } });
    const rep = ((envios[0] || {}).payload || {}).reportes ? envios[0].payload.reportes[0] : {};
    const inf = (() => { try { return JSON.parse(String(rep.texto || '').slice(String(rep.texto || '').indexOf('{'))); } catch (e) { return {}; } })();
    const tEnvio = (T.find(e => e.k === 'fetch>APP_DIAGNOSTICO') || {}).t, tCerro = (T.find(e => e.k === 'lqr' && e.x === '') || {}).t, tHecho = (T.find(e => e.k === 'hecho' && e.x) || {}).t;
    ok(envios.length === 1 && rep.tipo === 'medicion' && rep.pantalla === 'accesos.html', 'caseta: al cerrar la cámara llega UNA medición a APP_DIAGNOSTICO con el tipo «medicion» (' + envios.length + ' envío)');
    ok(tEnvio > tCerro && tEnvio > tHecho, '…después de cerrar la cámara y de enseñar el resultado (nunca durante la lectura): ' + Math.round(tEnvio - tHecho) + ' ms después del resultado');
    ok(inf.consulta && inf.consulta.a_tiempo === 1 && inf.lectura && inf.lectura.resultado_botones_ms && inf.lectura.resultado_botones_ms.n === 1 && inf.imagen && inf.imagen.n > 0 &&
       (inf.sesiones || []).length === 1 && typeof inf.sesiones[0].gum_ms === 'number',
       '…con lo de la cámara, cada imagen, la consulta (a tiempo: ' + (inf.consulta && inf.consulta.a_tiempo) + ') y de la lectura al resultado (' + JSON.stringify(inf.lectura && inf.lectura.resultado_botones_ms) + ')');
    ok(!/00292|AVBA-0292|PEDRO|VEGA CRUZ/.test(JSON.stringify(envios)), '…sin el ID ni el nombre de la persona leída');
    ok(await hasta(async () => sql("SELECT COUNT(*) FROM app_diagnosticos WHERE tipo = 'medicion'") === '1', 4000), '…y queda en el «Diagnóstico de la app» como «medicion»');
    await p.evaluate(() => { window.CA_QR_MEDICION.cadaMs = 2 * 3600 * 1000; });
    await espera(2500);
    L = await leerBoton('00287', 'sal', false);
    await p.waitForTimeout(1500);
    T = await p.evaluate(() => window.__T.slice());
    ok(!T.some(e => e.k === 'fetch>APP_DIAGNOSTICO') && sql("SELECT COUNT(*) FROM app_diagnosticos WHERE tipo = 'medicion'") === '1', 'otra lectura al rato no manda otra (a lo más una cada 2 horas por equipo)');
    await ctx.close();
    // La tableta sola: en un momento libre (sin nadie pasando, sin el resultado a la vista), nunca mientras se enseña una lectura
    sql("DELETE FROM app_diagnosticos WHERE tipo = 'medicion'");
    ({ ctx, p } = await tableta(b, SES.fijo, { vertical: true, medicion: { cadaMs: 0, libreMs: 1500 } }));
    await servidor(ctx);
    await p.goto(CDU + 'accesos.html');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
    await copiaLista(p, 40, 16, f); await esperaZX(p);
    await p.evaluate(() => { window.__T.length = 0; });
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR(carnet('00294')));
    await p.waitForFunction(() => window.__T.some(x => x.k === 'panel' && x.x && /\bverde\b/.test(x.x)), null, { timeout: 8000 }).catch(() => {});
    await p.evaluate(() => window.__qr(null));
    await p.waitForFunction(() => window.__T.some(x => x.k === 'fetch>APP_DIAGNOSTICO'), null, { timeout: 12000 }).catch(() => {});
    T = await p.evaluate(() => window.__T.slice());
    const tE = (T.find(e => e.k === 'fetch>APP_DIAGNOSTICO') || {}).t, tPanel = T.filter(e => e.k === 'panel' && e.x === '').map(e => e.t).pop(), tLect = (T.find(e => e.k === 'zx<') || {}).t;
    ok(tE && tPanel && tE > tPanel && tE - tLect >= 1500, 'tableta sola: la medición sale en un momento libre (' + Math.round((tE || 0) - (tPanel || 0)) + ' ms después de quitar el resultado, ' +
       Math.round((tE || 0) - (tLect || 0)) + ' ms después de la lectura), con la cámara abierta');
    ok(!p.errores.length, 'sin errores (medición)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
    // El supervisor con su enlace (sin sesión): lo suyo no se manda
    const K = String((await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: CDU })).url || '').split('#k=')[1] || '';
    ({ ctx, p } = await tableta(b, null, { medicion: { cadaMs: 0, libreMs: 300 } }));
    await servidor(ctx);
    await p.goto(CDU + 'supervisor.html#k=' + K);
    await p.waitForFunction(() => { try { return (JSON.parse(localStorage.getItem('ca_cursos') || '{}').total || 0) >= 40; } catch (e) { return false; } }, null, { timeout: 15000 });
    await esperaZX(p);
    await p.evaluate(() => { window.__T.length = 0; });
    await p.click('#b-escanear'); await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u).then(() => window.__mark('qr')), svgQR('AVBA-0287'));
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 8000 });
    await p.evaluate(() => window.__qr(null));
    await p.waitForSelector('#res:not([hidden])', { timeout: 6000 });
    await p.waitForTimeout(2000);
    T = await p.evaluate(() => window.__T.slice());
    const avisoSup = T.find(e => e.k === 'consultando' && e.x), clicSup = T.find(e => e.k === 'osc' && +e.x === 520), vibSup = T.filter(e => e.k === 'vib');
    ok(/RAMIRO ESTEBAN/.test(await p.textContent('#res')) && clicSup && vibSup.length === 1 && vibSup[0].x === '30' && avisoSup && /Leído: AVBA-0287 · consultando/.test(avisoSup.x),
       'supervisor con su enlace: el clic y UNA vibración (la del lector, ya no dos), «' + (avisoSup && avisoSup.x) + '» y sus cursos');
    ok(!p.diags.length && !T.some(e => e.k === 'fetch>APP_DIAGNOSTICO'), '…y sin sesión, la medición no se manda');
    await ctx.close();
    // diagnostico.html: la medición en su propia pestaña, aparte de las fallas de la app
    await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [{ uid: 'falla-qrr-1', tipo: 'watchdog', version: 130, equipo: 'Tableta de prueba', pantalla: 'camara', cuando: '2026-12-09 08:00:00', texto: 'main: at mx.com.avba.caseta.Prueba' }] });
    ({ ctx, p } = await tableta(b, SES.admin));
    await p.goto(CDU + 'diagnostico.html');
    await p.waitForSelector('#lista .rep', { timeout: 10000 });
    const fallasTx = await p.textContent('#lista');
    ok(/Pantalla trabada/.test(fallasTx) && !/Medición del lector de QR/.test(fallasTx), 'diagnostico.html: «Fallas de la app» sin las mediciones');
    await p.click('#pestanas button[data-v=medicion]');
    ok(await hasta(async () => /Medición del lector de QR/.test(await p.textContent('#lista')) && /Consulta a la base de datos/.test(await p.textContent('#lista')), 6000) &&
       !/Pantalla trabada/.test(await p.textContent('#lista')),
       '«Medición del lector de QR»: sólo las mediciones, cada una resumida en renglones (la cámara, cada imagen, la consulta)');
    const anchos = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    ok(anchos[0] <= anchos[1], 'en el teléfono, sin scroll de lado (' + anchos.join(' ≤ ') + ')');
    await ctx.close();

    // ════ d) ATC sin cambios: su app (el lector nativo, simulado) ════
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' }, ATC);
    const fotoApp = caraJpg.toString('base64');
    const app = [f => {
      window.__opciones = [];
      window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
        leer: o => { window.__opciones.push(Object.keys(o)); return new Promise(r => setTimeout(() => r({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', nombreConId: true, foto: f }), 150)); },
        abrir: () => Promise.resolve({})
      } } };
    }, fotoApp];
    ({ ctx, p } = await tableta(b, SES.punto1, { clave: 'ca_sesion', app, medicion: { cadaMs: 0, libreMs: 300 } }));
    await p.goto(ATC + 'accesos.html');
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || '{}').total === 1; } catch (e) { return false; } }, null, { timeout: 15000 });
    await p.waitForTimeout(800);
    await p.evaluate(() => { window.__T.length = 0; window.__mark('toque'); });
    await p.click('.cap.ent');
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    await p.waitForTimeout(1500);
    T = await p.evaluate(() => window.__T.slice());
    const opc = await p.evaluate(() => window.__opciones[0] || []);
    const primerHecho = (T.find(e => e.k === 'hecho' && e.x) || {}).x || '';
    ok(/ENTRADA REGISTRADA/.test(primerHecho) && /Foto de la credencial/.test(primerHecho), 'ATC con su app: la confirmación sale ya con la foto de la credencial (r.foto, como siempre)');
    ok(!opc.includes('quiereCara') && !T.some(e => e.k === 'osc' && +e.x === 520) && !T.some(e => e.k === 'consultando' && e.x) && !T.some(e => e.k === 'fetch>PERSONA_EN_LINEA'),
       '…sin la opción quiereCara (' + opc.join(',') + '), sin el clic, sin «Consultando…/Leído…» y sin consulta en línea');
    ok(await hasta(async () => sqlA("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00287' AND tipo = 'entrada'") === '1', 8000) &&
       (await idb(p, 'fotos')).some(y => y.codigo === '00287' && y.bytes > 3000), '…su entrada llega a la base de ATC y la foto se queda en el equipo');
    ok(!T.some(e => e.k === 'fetch>APP_DIAGNOSTICO') && !p.diags.length, '…y ATC no manda ninguna medición del lector de QR');
    ok(!p.errores.length, 'sin errores en ATC' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    soltarColgadas();
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
