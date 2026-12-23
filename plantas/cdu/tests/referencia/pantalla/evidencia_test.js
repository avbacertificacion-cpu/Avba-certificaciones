// La foto de la credencial en CDU (cuidado 7): al leer el QR de un carnet, la imagen de esa lectura se queda SÓLO en el equipo —en la
// lista del turno, en grande al tocarla, también sin señal, y a los 7 días se borra sola—; al servidor sube la información y nunca esa
// foto: Administración, desde otro equipo, ve el registro sin ella. Lo único que viaja con foto es la fotografía de la PERSONA, la
// primera vez (cuidado 20). Las fotos de credenciales de antes que sigan en el servidor: Administración las ve, salen en el PDF de
// fotos del turno y las puede borrar.
// (Que el servidor no guarde una foto aunque le llegue: api_fotos_test.mjs. Que la foto se le pegue a su registro sin detener la
// confirmación: qr_rapido_pantalla_test.js.)
// API de CDU en local (base de prueba); la cámara se simula; los relojes de los equipos y del servidor, a las 10:00 de hoy.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const D = __dirname + '/';
const U = D + '../../../uploads/accesos/';                             // lo que guarda el servidor (en la copia de las pruebas)
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 10:00:00`, DIF = new Date(`${hoy}T10:00:00-06:00`) - Date.now();     // la hora del servidor y lo que se recorre el reloj de los equipos
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const svgQR = c => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php AVBA-' + String(+c).padStart(4, '0'))).toString('base64');   // el ID 00287 es «AVBA-0287»
const archivos = sub => execSync(`find "${U}${sub}" -type f 2>/dev/null | wc -l`).toString().trim();
const fila = cod => sql(`SELECT CONCAT_WS('|', origen, tipo, nombre, foto, foto_mini) FROM accesos_registros WHERE codigo='${cod}' ORDER BY id DESC LIMIT 1`);

/* El reloj del equipo: el de verdad recorrido (sigue corriendo) */
function reloj(dif) {
  const D = Date;
  window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + dif])); } static now() { return D.now() + dif; } };
}
/* La cámara, simulada (vertical, como un teléfono): una persona frente a ella y, cuando lo enseña, el QR de su carnet a la altura del pecho */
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
}
/* Lo que el equipo manda al servidor: qué acción, si lleva una foto y cuánto pesa lo demás */
function envios() {
  const F = window.fetch;
  window.fetch = function (u, o) {
    const b = o && o.body;
    if (b instanceof FormData) {
      let bytes = 0, fotos = 0;
      b.forEach(v => { if (typeof v === 'string') bytes += v.length; else fotos++; });
      window.__envio({ accion: b.get('action'), codigo: b.get('codigo') || '', fotos, bytes });
    }
    return F.apply(this, arguments);
  };
}
async function equipo(b, sesion) {
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  p.envios = []; await p.exposeFunction('__envio', e => { p.envios.push(e); });
  await p.addInitScript(reloj, DIF);
  await p.addInitScript(camara);
  await p.addInitScript(envios);
  await p.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  await p.goto(B + 'accesos.html');
  await hasta(() => p.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_padron') || '{}').total || 0) === 4));     // la base de CDU, ya en el equipo
  return { ctx, p };
}
/** Abre la cámara con un botón (ENTRADA o SALIDA) y enseña el QR del carnet; espera la confirmación */
async function leer(p, codigo, tipo = 'ent') {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.' + tipo);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  await p.evaluate(() => window.__qr(null));
}
/** Las fotos de credenciales que guarda el equipo (IndexedDB «ca_cdu_accesos», almacén «fotos») */
const enEquipo = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_cdu_accesos', 2); r.onsuccess = () => {
  const q = r.result.transaction('fotos').objectStore('fotos').getAll(); q.onsuccess = () => ok(q.result.map(x => x.codigo || x.uid)); }; }));
const lista = (p, codigo) => p.$$eval('#lista li.reg', (l, c) => l.filter(x => x.innerText.includes(c)).map(x => ({
  t: x.innerText.replace(/\s+/g, ' '), cola: /En cola/.test(x.innerText), local: !!x.querySelector('img[data-local]'), img: !!x.querySelector('img'), tarjeta: !!x.querySelector('.tarj') })), codigo);

(async () => {
  execSync(`rm -rf "${U}fotos" "${U}pdf"`);
  for (const [codigo, nombre] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'ANA SOFIA RUIZ PAEZ'], ['00500', 'LUIS MORA DIAZ'], ['00316', 'PEDRO VEGA CRUZ']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO' });
  const b = await chromium.launch();

  // ── La caseta (punto1): la foto se queda en el equipo ──
  const K = await equipo(b, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') });
  // 1) Una lectura
  await leer(K.p, '00287');
  await hasta(() => K.p.isVisible('#hecho img.foto'), 5000);
  await K.p.screenshot({ path: D + 'evid_hecho.png' });
  ok(await hasta(() => fila('00287') === 'tarjeta|entrada|RAMIRO ESTEBAN VILLARREAL DUARTE||') && archivos('fotos') === '0', 'en el servidor, la entrada con el nombre de la base y sin foto: ningún archivo (' + fila('00287') + ')');
  ok(await hasta(async () => { const l = await lista(K.p, '00287'); return l.length === 1 && l[0].local && /ENTRADA 001/.test(l[0].t); }), 'en su lista se ve la foto guardada en el equipo');
  await K.p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await K.p.click('#lista img[data-local]');
  await hasta(() => K.p.evaluate(() => { const i = document.getElementById('foto-grande'); return !document.getElementById('v-foto').hidden && i.complete && i.naturalWidth > 0; }));
  const vl = await K.p.evaluate(async () => {
    const i = document.getElementById('foto-grande'), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    const q = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    return { vis: !document.getElementById('v-foto').hidden, vertical: i.naturalHeight > i.naturalWidth, qr: q && q.data, pie: document.getElementById('foto-pie').textContent, registro: !document.getElementById('v-ingreso').hidden };
  });
  ok(vl.vis && vl.vertical && !vl.registro && /ENTRADA 001 · 10:\d\d:\d\d/.test(vl.pie) && /sólo en este equipo/.test(vl.pie), 'al tocarla se ve completa (de pie): «' + vl.pie + '»');
  ok(vl.qr === 'AVBA-0287', '…y es la de esa lectura: en ella se lee su QR (' + vl.qr + ')');
  await K.p.click('#foto-cerrar');

  // 2) El número del carnet escrito a mano: no hay lectura, no hay foto
  await K.p.click('.cap.sal'); await K.p.waitForSelector('#lqr:not([hidden])');
  await K.p.click('#lqr [data-a=escribir]'); await K.p.fill('#lqr .lqr-escribir input', '0412'); await K.p.click('#lqr .lqr-escribir button[type=submit]');
  await K.p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  ok(await hasta(() => fila('00412') === 'manual|salida|ANA SOFIA RUIZ PAEZ||') && await hasta(async () => { const l = await lista(K.p, '00412'); return l.length === 1 && l[0].tarjeta && !l[0].img; }),
     'con el número del carnet escrito a mano se guarda igual, sin foto: en la lista lleva el ícono de tarjeta');

  // 3) Sin señal: en cola con su foto; al volver la señal sube sólo la información
  await K.ctx.setOffline(true);
  await leer(K.p, '00500');
  ok(await hasta(async () => { const l = await lista(K.p, '00500'); return l.length === 1 && l[0].cola && l[0].img; }), 'sin señal: «En cola» con su foto');
  ok(fila('00500') === '', 'todavía no está en el servidor');
  await K.ctx.setOffline(false);
  await K.p.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await hasta(() => fila('00500') === 'tarjeta|entrada|LUIS MORA DIAZ||') && archivos('fotos') === '0', 'al volver la señal se envía la información, sin la foto');
  await hasta(async () => (await lista(K.p, '00500')).some(x => x.local && !x.cola));

  // 4) Las fotos del equipo duran diasFotosLocales días (7): una más vieja se borra al abrir
  await K.p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_cdu_accesos', 2); r.onsuccess = () => { const t = r.result.transaction('fotos', 'readwrite'); t.objectStore('fotos').put({ uid: 'vieja', creado: Date.now() - 8 * 86400000, mini: '' }); t.oncomplete = () => ok(); }; }));
  await K.p.reload();
  await hasta(async () => !(await enEquipo(K.p)).includes('vieja'));
  const quedan = await enEquipo(K.p);
  ok(quedan.sort().join() === '00287,00500', 'en el equipo quedan las 2 fotos de esta semana; la de hace 8 días se borró (' + quedan.join(', ') + ')');

  // 5) Lo que mandó el equipo: los registros, nunca con la foto de la credencial; con foto, sólo la fotografía de cada persona (una vez)
  await hasta(() => sql('SELECT COUNT(*) FROM personal_fotos WHERE vigente=1') === '2');
  const regs = K.p.envios.filter(e => e.accion === 'ACCESO_REGISTRAR'), conFoto = K.p.envios.filter(e => e.fotos);
  ok(['00287', '00412', '00500'].every(c => regs.some(e => e.codigo === c)) && regs.every(e => !e.fotos && e.bytes < 6000),
     'los 3 registros se mandaron sin la foto de la credencial, también en los intentos sin señal (' + regs.length + ' envíos; el más grande, ' + Math.max(0, ...regs.map(e => e.bytes)) + ' letras)');
  ok(conFoto.length >= 2 && conFoto.every(e => e.accion === 'PERSONA_FOTO') && [...new Set(conFoto.map(e => e.codigo))].sort().join() === '00287,00500',
     'lo único que viajó con foto: la fotografía de las dos personas que pasaron su carnet por primera vez');
  ok(!K.p.errores.length, 'sin errores de JavaScript (caseta)' + (K.p.errores.length ? ': ' + K.p.errores.join(' | ') : ''));

  // ── Administración (otro equipo): ve la información, no las fotos ──
  const A = await equipo(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
  const abrirDePlanta = async codigo => { await A.p.click('#f-planta'); await A.p.click(`#lista li[data-persona="${codigo}"]`, { timeout: 15000 });
    await hasta(async () => /^Últimos \d+ días: 1 entrada/.test(await A.p.textContent('#per-resumen'))); };          // (ya con lo que respondió el servidor: ahí vendrían sus fotos)
  await abrirDePlanta('00287');
  ok((await A.p.$$('#per-movs .mov-fotos img')).length === 0 && /00287/.test(await A.p.textContent('#per-id')), 'en sus entradas y salidas está el registro, sin foto');
  await A.p.click('#per-cerrar');

  // ── Fotos de ANTES (de cuando se subían): Administración las ve y puede borrarlas del servidor ──
  fs.mkdirSync(U + 'fotos/2026/01', { recursive: true });
  const jpg = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(360,640); imagefill($i,0,0,imagecolorallocate($i,29,95,168)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
  fs.writeFileSync(U + 'fotos/2026/01/vieja316.jpg', jpg); fs.writeFileSync(U + 'fotos/2026/01/vieja316_m.jpg', jpg);
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,foto,foto_mini,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('evid-vieja-000001','entrada','${hoy}','${hoy} 08:00:00','${hoy} 08:00:02','ACCESO','fotos/2026/01/vieja316.jpg','fotos/2026/01/vieja316_m.jpg','punto2','CASETA PUNTO 2','${hoy}','D','PEDRO VEGA CRUZ','00316','tarjeta')`);
  await A.p.reload(); await abrirDePlanta('00316');
  const cargada = await hasta(() => A.p.$$eval('#per-movs .mov-fotos img', l => l.length === 1 && l[0].complete && l[0].naturalWidth > 0));
  ok(cargada, 'Administración ve la foto que se subió antes');
  await A.p.click('#per-movs .mov-fotos img');
  await hasta(() => A.p.evaluate(() => { const i = document.getElementById('foto-grande'); return i.complete && i.naturalWidth > 0; }));
  const visor = await A.p.evaluate(() => {
    const v = document.getElementById('v-foto'), img = document.getElementById('foto-grande');
    const r = img.getBoundingClientRect(), enc = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { vis: !v.hidden, encima: enc === img, cargada: img.complete && img.naturalWidth > 0, pie: document.getElementById('foto-pie').textContent };
  });
  ok(visor.vis && visor.encima && visor.cargada && /ID 00316 · ENTRADA/.test(visor.pie), 'al tocarla se agranda por encima: «' + visor.pie + '»');
  await A.p.screenshot({ path: D + 'evid_grande.png' });

  // El PDF con fotos del turno (sólo sirve para las fotos de antes): la foto lleva su ID y su nombre
  const pdf = await post('ACCESOS_PDF', 'tok-admin', { turno: hoy + '-D', incluir: 'ambos' });
  const rutaPdf = U + 'pdf/' + (pdf.archivo || '');
  const texto = pdf.archivo && fs.existsSync(rutaPdf) ? execSync(`pdftotext -layout "${rutaPdf}" -`).toString() : '';
  ok(pdf.status === 'success' && /ID 00316/.test(texto) && /PEDRO VEGA CRUZ/.test(texto), 'el PDF con fotos del turno: la foto lleva el ID y el nombre' + (pdf.message ? ' (' + pdf.message + ')' : ''));

  // Borrarlas del servidor (sólo Administración AVBA; quién más no puede: api_fotos_test.mjs)
  await A.p.reload(); await hasta(() => A.p.isVisible('#pdf-fotos'));
  const aviso = (await A.p.textContent('#fotos-servidor-txt')).replace(/\s+/g, ' ');
  ok(await A.p.isVisible('#pdf-fotos') && /sólo se guardan en los teléfonos/.test(aviso) && /1 registro/.test(aviso) && /1 PDF de fotos/.test(aviso) && await A.p.isVisible('#btn-borrar-fotos'),
     'Administración ve cuántas fotos de antes quedan en el servidor y el botón para borrarlas: «' + aviso + '»');
  await A.p.screenshot({ path: D + 'evid_borrar.png' });
  await A.p.click('#btn-borrar-fotos');                               // (el diálogo de confirmación se acepta solo)
  ok(await hasta(() => archivos('fotos') === '0' && !fs.existsSync(rutaPdf)), 'al borrarlas, las fotos y el PDF de fotos desaparecen del servidor');
  ok(sql("SELECT CONCAT_WS('|', codigo, nombre, capturado, foto, foto_mini) FROM accesos_registros WHERE uid='evid-vieja-000001'") === `00316|PEDRO VEGA CRUZ|${hoy} 08:00:00||`, 'el registro se queda (ID, nombre y hora), ya sin foto');
  ok(await hasta(() => A.p.isHidden('#pdf-fotos')), 'y la sección de fotos de antes ya no aparece');
  ok(!A.p.errores.length, 'sin errores de JavaScript (Administración)' + (A.p.errores.length ? ': ' + A.p.errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
