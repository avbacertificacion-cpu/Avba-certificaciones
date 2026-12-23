// Turnos por cuenta en la caseta de CDU: el guardia de día y el de noche comparten el teléfono de la caseta; lo que registra cada uno al
// leer el QR de un carnet va a SU turno, a cualquier hora (con y sin señal; cuidado 4). La lista es la misma para todos (la de todas las
// cuentas): los turnos en curso por la hora, con el cambio de turno. (Una tableta en «Siempre ENTRADA/SALIDA» va con el turno del reloj:
// cdu_modo_equipo_pantalla_test.js.)
// API de CDU en local (base de prueba); la cámara se simula; el reloj del teléfono y el del servidor, a la hora de cada lectura.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const manana = new Date(new Date(hoy + 'T12:00:00Z').getTime() + 86400e3).toISOString().slice(0, 10);
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, t) => ({ token: 'tok-' + u, rol: 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno: t, llave_envio: llave(u) });
const svgQR = c => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php AVBA-' + String(+c).padStart(4, '0'))).toString('base64');   // el ID 00601 es «AVBA-0601»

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
/** La hora de la planta en el teléfono y en el servidor */
async function ponerHora(p, dia, hora) {
  await p.context().setExtraHTTPHeaders({ 'X-Prueba-Ahora': `${dia} ${hora}` });
  await p.clock.setFixedTime(new Date(`${dia}T${hora}-06:00`));
}
/** A esa hora, lee el QR de su carnet con un botón (ENTRADA o SALIDA) y regresa lo que dice la confirmación */
async function leer(p, dia, hora, tipo, codigo) {
  await ponerHora(p, dia, hora);
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.' + tipo);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  const t = await p.$eval('#hecho', e => e.innerText);
  await p.evaluate(() => window.__qr(null));
  return t.replace(/\s+/g, ' ');
}
const bloques = p => p.$$eval('.bloque-turno', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
const turnoBD = cod => sql(`SELECT GROUP_CONCAT(CONCAT(tipo,':',turno_fecha,'-',turno,':',usuario) ORDER BY id) FROM accesos_registros WHERE codigo='${cod}'`);

(async () => {
  for (const [codigo, nombre] of [['00601', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00602', 'ANA SOFIA RUIZ PAEZ'], ['00603', 'PEDRO VEGA CRUZ']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO' });
  const b = await chromium.launch();
  // El teléfono de la caseta (el mismo para los dos guardias)
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(camara);
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses('punto1', 'D'));
  const p = await ctx.newPage();
  const errores = []; p.on('pageerror', e => errores.push(e.message)); p.on('dialog', d => d.accept());
  const abierta = () => hasta(() => p.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_padron') || '{}').total || 0) === 3));     // con la base de CDU en el equipo

  // ── Guardia de DÍA a las 17:56 ──
  await ponerHora(p, hoy, '17:56:00');
  await p.goto(B + 'accesos.html'); await abierta();
  ok(/^Acceso · Turno de día · PUNTO1$/.test(await p.textContent('#sub-usuario')), 'encabezado: «' + await p.textContent('#sub-usuario') + '»');
  let t = await bloques(p);
  ok(t.length === 2 && /Cambio de turno/.test(await p.textContent('#t-nombre')), 'a las 17:56 ve los dos turnos (el cambio de turno, como todos): ' + await p.textContent('#t-nombre'));
  await leer(p, hoy, '17:57:26', 'ent', '00601');
  await leer(p, hoy, '17:58:02', 'sal', '00601');
  ok(await hasta(() => turnoBD('00601') === `entrada:${hoy}-D:punto1,salida:${hoy}-D:punto1`), 'entrada 17:57 y salida 17:58 del guardia de día: las dos en el turno de día');
  await hasta(async () => /1 Entradas 1 Salidas/.test((await bloques(p))[0]));
  t = await bloques(p);
  ok(/1 Entradas 1 Salidas 0 Diferencia/.test(t[0]), 'contadores del turno de día: ' + t[0]);
  await leer(p, hoy, '19:10:00', 'sal', '00602');                     // se quedó tarde: sigue siendo su turno
  ok(await hasta(() => turnoBD('00602') === `salida:${hoy}-D:punto1`), 'el guardia de día registra a las 19:10: turno de día');
  await p.screenshot({ path: D + 'turnos_guardia_dia.png' });

  // ── Cambio de guardia en el MISMO teléfono: entra el de NOCHE a las 17:59 ──
  await p.evaluate(s => localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)), ses('noche1', 'N'));
  await ponerHora(p, hoy, '17:59:00');
  await p.reload(); await abierta();
  ok(/Turno de noche/.test(await p.textContent('#sub-usuario')) && await p.isHidden('#banda-punto'), 'el de noche entra en el mismo teléfono: «' + await p.textContent('#sub-usuario') + '»');
  const lista = () => p.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  await hasta(async () => (await lista()).length === 3);
  const l0 = await lista();
  ok(l0.length === 3 && l0.every(x => /Registró: CASETA PUNTO 1/.test(x)) && l0.some(x => /ANA SOFIA RUIZ PAEZ · 00602/.test(x)), 'su lista es la de todos: ve lo que registró el de día (3), con quién lo registró');
  // Sin señal
  await ctx.setOffline(true);
  await leer(p, hoy, '17:59:30', 'ent', '00603');
  await hasta(async () => /1 Entradas 0 Salidas/.test((await bloques(p))[1]));
  t = await bloques(p);
  const sub = await p.textContent('#t-sub');
  ok(t.length === 2 && /1 Entradas 0 Salidas/.test(t[1]) && /Entrando/.test(t[1]) && /1 Entradas 1 Salidas/.test(t[0]) && /entra el de noche/.test(sub) && turnoBD('00603') === 'NULL',
     'sin señal (en cola): cuenta en su noche (' + sub + '): ' + t[1]);
  await ctx.setOffline(false);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await hasta(() => turnoBD('00603') === `entrada:${hoy}-N:noche1`), 'al volver la señal: turno de noche de hoy');
  await hasta(() => p.isHidden('#chip-cola')); await espera(1500);     // (y ya llegó la lista del servidor)
  t = await bloques(p);
  ok(/1 Entradas 0 Salidas/.test(t[1]) && /1 Entradas 1 Salidas/.test(t[0]), 'y el contador no brinca al enviarse');
  await p.screenshot({ path: D + 'turnos_guardia_noche.png' });

  // ── La madrugada siguiente (06:20) sigue siendo la noche de hoy ──
  await leer(p, manana, '06:20:00', 'sal', '00603');
  ok(await hasta(() => turnoBD('00603') === `entrada:${hoy}-N:noche1,salida:${hoy}-N:noche1`), 'salida a las 06:20 del día siguiente: la misma noche (de hoy)');
  ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
