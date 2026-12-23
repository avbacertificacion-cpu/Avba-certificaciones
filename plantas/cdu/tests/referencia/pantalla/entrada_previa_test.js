// ¿Tiene entrada? (CDU) Al leer el QR de un carnet con SALIDA, la caseta dice a qué hora entró la persona —aunque haya entrado por otra
// tableta— y cuánto lleva dentro, o que no tiene entrada; con ENTRADA, si ya tenía una sin salida. Con internet lo dice el servidor en
// ese momento (regla consultaEnLinea: también lo que otra tableta registró hace un instante y este equipo todavía no baja); sin señal,
// lo último que bajó el equipo. En la lectura continua sale en el resultado a pantalla completa.
// La API es la de CDU en local; la cámara se simula (el QR del carnet «AVBA-0287»); los relojes del teléfono y del servidor, a las 10:00
// de hoy. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 10:00:00`, DIF = new Date(`${hoy}T10:00:00-06:00`) - Date.now();     // la hora del servidor y lo que se recorre el reloj del teléfono
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload }) })).json();
const reg = (uid, tipo, hora, codigo, usuario = 'punto2') =>
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('${uid}','${tipo}','${hoy}','${hoy} ${hora}','${hoy} ${hora}','ACCESO','${usuario}','CASETA PUNTO 2','${hoy}','D','','${codigo}','tarjeta')`);
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const carnet = c => 'AVBA-' + String(+c).padStart(4, '0');                                 // el ID 00287 es el carnet «AVBA-0287»

/* El reloj del teléfono: el de verdad recorrido (sigue corriendo: la lectura continua lo necesita) */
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

(async () => {
  // La base de CDU y lo que ya registró hoy la otra tableta (punto2)
  for (const [codigo, nombre] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'ANA SOFIA RUIZ PAEZ'], ['00733', 'MARIA FERNANDA RIOS LARA'],
                                  ['00316', 'PEDRO VEGA CRUZ'], ['00500', 'LUIS MORA DIAZ'], ['00611', 'IRMA CANO DIAZ']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO' });
  reg('pv-00000001', 'entrada', '07:55:00', '00287');                                     // entró hace 2 h 5 min, por la otra tableta
  reg('pv-00000002', 'entrada', '05:40:00', '00412'); reg('pv-00000003', 'salida', '06:40:00', '00412');   // ya salió
  reg('pv-00000004', 'entrada', '08:15:00', '00611');

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
  await ctx.addInitScript(reloj, DIF);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(s => {
    localStorage.setItem('ca_cdu_sesion', JSON.stringify(s));
    window.CA_EN_LINEA_MS = 12000;                                                        // (la máquina de las pruebas puede ser lenta: se espera más al servidor)
  }, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'PUNTO1', turno: 'D', llave_envio: llave('punto1') });
  const p = await ctx.newPage(); const err = []; p.on('pageerror', e => err.push(e.message)); p.on('dialog', d => d.accept());
  const local = k => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null') || {}, 'ca_cdu_' + k);     // lo que guarda el equipo, con el prefijo de CDU
  const alDia = () => p.evaluate(() => window.dispatchEvent(new Event('online')));        // la consulta de cada minuto, ahora
  await p.goto(B + 'accesos.html');
  await hasta(async () => (await local('padron')).total === 6 && !!((await local('accesos_movs')).m || {})['287']);
  /** Lee el QR de su carnet con un botón (ENTRADA o SALIDA) y regresa lo que dice la confirmación */
  const leer = async (codigo, tipo) => {
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.click('.cap.' + tipo);
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR(carnet(codigo)));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
    const t = await p.$eval('#hecho', e => e.innerText);
    await p.evaluate(() => window.__qr(null));
    return t.replace(/\s+/g, ' ');
  };

  // ── Con los botones ──
  let t = await leer('00287', 'sal');
  ok(/SALIDA REGISTRADA/.test(t) && /RAMIRO ESTEBAN/.test(t) && /Entró a las 07:55 · 2 h ([5-9]|1\d) min dentro/.test(t), 'salida: dice a qué hora entró (por otra tableta) y cuánto lleva: «' + t + '»');
  t = await leer('00412', 'sal');
  ok(/⚠ Sin entrada registrada/.test(t), 'salida de quien ya había salido: «' + t + '»');
  t = await leer('00733', 'ent');
  ok(/ENTRADA REGISTRADA/.test(t) && !/Ya tenía|Sin entrada/.test(t), 'entrada normal: sin aviso');
  t = await leer('00733', 'ent');
  ok(/⚠ Ya tenía entrada a las 10:\d\d sin salida/.test(t), 'otra entrada de quien no ha salido: «' + t + '»');

  // ── Con internet lo dice el servidor: una entrada que este equipo todavía no baja (su consulta de cada minuto y la de la lista no llegan) ──
  const deCopia = u => ['ACCESOS_ALERTAS_16H', 'ACCESOS_COPIA'].includes(u.searchParams.get('action'));
  await p.route(deCopia, r => r.abort());
  const r = await post('ACCESO_REGISTRAR', 'tok-punto2', { uid: 'pv-00000005', tipo: 'entrada', codigo: '00316', capturado: `${hoy} 09:50:00`, origen: 'tarjeta', modo_equipo: '' });
  const antes = ((await local('accesos_movs')).m || {})['316'];
  t = await leer('00316', 'sal');
  ok(r.status === 'success' && !antes && /Entró a las 09:50 · 1\d min dentro/.test(t) && /✓ Consultado en la base de datos/.test(t),
     'con internet, la entrada que otra tableta acaba de registrar (este equipo no la tenía) la dice el servidor: «' + t + '»');
  await p.unroute(deCopia);

  // ── Sin señal: con lo último que bajó el equipo ──
  reg('pv-00000006', 'entrada', '09:30:00', '00500');
  await alDia();
  ok(await hasta(async () => !!((await local('accesos_movs')).m || {})['500']), 'el equipo baja la entrada nueva en su consulta de cada minuto');
  await ctx.setOffline(true);
  t = await leer('00500', 'sal');
  ok(/Entró a las 09:30 · [34]\d min dentro/.test(t) && /Sin internet: datos de la copia de este equipo/.test(t), 'sin señal también sabe a qué hora entró: «' + t + '»');
  await ctx.setOffline(false);

  // ── La lectura continua: lo mismo en el resultado a pantalla completa ──
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('#btn-carril-sal');
  await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 });
  await p.evaluate(u => window.__qr(u), svgQR(carnet('00611')));
  await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /IRMA CANO DIAZ/.test(x.textContent); }, null, { timeout: 20000 });
  t = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
  ok(/SALIDA REGISTRADA/.test(t) && /Entró a las 08:15 · 1 h (4[5-9]|5\d) min dentro/.test(t), 'lectura continua de SALIDA: el resultado también dice a qué hora entró: «' + t + '»');
  await p.evaluate(() => { window.__qr(null); window.CA_LECTOR_QR.detener(); });
  ok(!err.length, 'sin errores de JavaScript' + (err.length ? ': ' + err.join(' | ') : ''));
  await b.close();
  sql('DELETE FROM accesos_registros; DELETE FROM personal');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
