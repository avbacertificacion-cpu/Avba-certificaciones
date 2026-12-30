// Lo que comparten las pruebas de «la caseta días seguidos» (caseta_avisos, caseta_quien y caseta_sin_internet): la planta, la base, la cámara simulada y la tableta. Todo inventado.
const { execSync } = require('child_process');
const crypto = require('crypto');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CAP = process.env.CA_CAPTURAS || '';
const C = { LAL, fallas: 0 };
C.ok = (c, m) => { if (!c) C.fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); return !!c; };
C.sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
C.post = async (accion, tok, payload = {}, ahora = '') => (await fetch(LAL + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(ahora ? { 'X-Prueba-Ahora': ahora } : {}) }, body: JSON.stringify({ action: accion, payload }) })).json();
C.huella = t => crypto.createHash('sha256').update(t).digest('hex');
C.llave = u => 'L' + C.huella('llave-' + u).slice(0, 48);
C.espera = ms => new Promise(r => setTimeout(r, ms));
C.hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await C.espera(150); } return false; };
C.mx = min => new Date(Date.now() + min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
C.regs = c => C.sql(`SELECT GROUP_CONCAT(tipo ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${c}'`).replace('NULL', '');
const QRS = {};
C.svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
/** Personas de una empresa en «Personal por empresa» (las que entran sin subir documentos): {alias: ID}. Y las cuentas de la caseta como en la planta: de día y de noche, según la hora */
C.personas = async nombres => {
  C.sql("UPDATE usuarios SET turno = NULL WHERE usuario IN ('punto1', 'punto2')");
  const r = await C.post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', correos: 'obra@montajes-demo.com' }), M = r.clave || C.sql("SELECT clave FROM base_empresas WHERE nombre LIKE 'MONTAJES DEMO%' LIMIT 1"), id = {};
  for (const [k, nombre] of Object.entries(nombres)) { await C.post('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: M, nombre, apto: 'SI', nota: '' }); id[k] = C.sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`); }
  return id;
};
let empresaDoc = '';
/** Un contratista (de la misma empresa) a quien sólo se le pide su INE. Con ella aprobada su QR abre: {T: la sesión de su empresa, id, codigo, carnet, doc}. curp17: la CURP sin su último número */
C.contratista = async (nombre, curp17, aprobada = true) => {
  if (!empresaDoc) {
    await C.post('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Identificación oficial (INE)', vigencia: 'N', dias: 0, paginas: 1, actividad: '', aviso_dias: 15, ayuda: '', confirmar: 1 });
    await C.post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios del Golfo', usuario: 'andamios.golfo', password: 'proveedor-456' });
    empresaDoc = (await C.post('LOGIN', '', { usuario: 'andamios.golfo', password: 'proveedor-456' })).token;
  }
  let s = 0; for (let i = 0; i < 17; i++) s += '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ'.indexOf(curp17[i]) * (18 - i);
  const r = await C.post('DOC_PERSONA_GUARDAR', empresaDoc, { nombre, curp: curp17 + ((10 - (s % 10)) % 10), puesto: 'Andamiera', actividades: [] }), per = r.persona || {}, x = { T: empresaDoc, id: per.id, codigo: per.codigo, carnet: per.carnet };
  if (!per.codigo) console.log('  [contratista] ' + (r.message || JSON.stringify(r).slice(0, 200)));
  if (!aprobada) return x;
  const u = 'doc-' + Date.now().toString(36) + '-' + per.id, fd = new FormData();
  await C.post('DOC_SUBIR', empresaDoc, { uid: u, tipo_id: +C.sql("SELECT id FROM doc_tipos WHERE ambito = 'P' ORDER BY id LIMIT 1"), persona_id: per.id, archivos: 1 });
  fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', u); fd.append('n', '1'); fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')], { type: 'application/pdf' }), 'ine.pdf');
  await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + empresaDoc }, body: fd });
  x.doc = +C.sql(`SELECT id FROM doc_documentos WHERE uid = '${u}'`);
  const a = await C.post('DOC_REVISAR', 'tok-admin', { id: x.doc, accion: 'aprobar' }); if (a.status !== 'success') console.log('  [contratista] ' + a.message);
  return x;
};
/** La cámara de la tableta: un lienzo con el QR que «enseña» la persona (window.__qr) */
C.camara = function () {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d'); window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    const i = window.__cam.img; if (i) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(i, 220, 790, 280, 280); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
};
C.sesion = (usuario, rol = 'ACCESOS') => ({ token: 'tok-' + usuario, rol, usuario, nombre: rol === 'ACCESOS' ? 'CASETA' : usuario.toUpperCase(), turno: '', modo: '', llave_envio: C.llave(usuario), expira: '2099-01-01 00:00:00' });
/** La tableta. modo 'A': ENTRADA Y SALIDA, con la cámara abierta. reloj y ahora: la hora de la tableta y la del servidor (X-Prueba-Ahora). mas: lo que se corre antes que la página */
C.tableta = async (b, { sesion = C.sesion('punto1'), modo = 'A', ancho = 800, alto = 1280, reloj, ahora, mas = '', vuelve = 2500, base = LAL, pagina = 'accesos.html' } = {}) => {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 900, hasTouch: ancho < 900, timezoneId: 'America/Mexico_City', extraHTTPHeaders: ahora ? { 'X-Prueba-Ahora': ahora } : {} });
  await ctx.addInitScript(([s, modo, mas, vuelve]) => {
    if (!localStorage.getItem('ca_lal_sesion')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); if (modo) localStorage.setItem('ca_lal_accesos_modo_equipo', JSON.stringify(modo)); }
    window.CA_FIJO_VUELVE_MS = vuelve; if (mas) (0, eval)(mas);
  }, [sesion, modo, mas, vuelve]);
  await ctx.addInitScript(C.camara);
  ctx.setDefaultTimeout(12000);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  if (reloj) await p.clock.install({ time: new Date(reloj) });
  await p.goto(base + pagina);
  if (modo === 'A' && pagina === 'accesos.html') await C.conCamara(p);
  return p;
};
C.conCamara = p => p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
C.camaraAbierta = p => p.evaluate(() => { const l = document.getElementById('lqr'); return !!l && !l.hidden; });
C.txt = async (p, s) => ((await p.textContent(s).catch(() => '')) || '').replace(/\s+/g, ' ').trim();
C.panel = p => p.evaluate(() => {
  const x = document.querySelector('#lqr .lqr-panel'); if (!x || x.hidden) return null;
  return { clase: x.className.replace('lqr-panel', '').trim(), titulo: x.querySelector('.lqr-p-tit').textContent, texto: x.textContent.replace(/\s+/g, ' ').trim(), lineas: [...x.querySelectorAll('.lqr-p-lin li')].map(l => (l.classList.contains('mal') ? '[rojo] ' : '') + l.textContent) };
});
C.sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 14000 });
C.ensenar = (p, qr) => p.evaluate(u => window.__qr(u), qr ? C.svgQR(qr) : null);
/** Pasa un QR y lo retira en cuanto sale su resultado */
C.pasar = async (p, qr, re = 'REGISTRADA|NO AUTORIZADO|NO SE GUARDÓ') => {
  await C.sinPanel(p); await C.ensenar(p, qr);
  try { await p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: 12000 }); } finally { await C.ensenar(p, null); }
  return C.panel(p);
};
/** Lo que dice abajo la cámara */
C.estado = p => p.evaluate(() => { const e = document.querySelector('#lqr .lqr-estado'); return (e.classList.contains('mal') ? '[rojo] ' : '') + e.textContent; });
/** ¿Se ve de verdad? (nada lo tapa en su centro) */
C.seVe = (p, s) => p.evaluate(s => {
  const e = document.querySelector(s); if (!e || e.closest('[hidden]') || !e.offsetParent && getComputedStyle(e).position !== 'fixed') return false;
  const antes = e.style.pointerEvents; e.style.pointerEvents = 'auto'; const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); e.style.pointerEvents = antes;
  return !!x && (x === e || e.contains(x));
}, s);
C.foto = async (p, n, todo = false) => { if (CAP) await p.screenshot({ path: `${CAP}/${n}.png`, fullPage: todo }); };
C.fin = () => { console.log(C.fallas ? '\n' + C.fallas + ' FALLAS' : '\nTODO BIEN'); process.exit(C.fallas ? 1 : 0); };
module.exports = C;
