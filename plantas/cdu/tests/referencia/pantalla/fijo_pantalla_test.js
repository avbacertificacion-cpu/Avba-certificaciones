// La LECTURA CONTINUA en CDU (cuidado 9): la tableta se queda en el acceso con la cámara abierta y el QR de cada carnet se registra solo.
//  1) El guardia, con la tableta en «Normal», elige dónde está («Este equipo está en la ENTRADA / SALIDA»): registra con SU cuenta y SU
//     turno; el equipo lo recuerda si la página se vuelve a abrir y lo olvida al salir de la cámara a propósito (se vuelve a elegir).
//  2) Cada lectura: la salida en azul; la misma persona otra vez en menos de 2 minutos no se registra dos veces; un permiso vencido o
//     alguien que no está en la base, en amarillo; varias personas seguidas; un QR que no es de una credencial no se registra y, sin
//     cerrar la cámara, el guardia escribe el número del carnet (la nota del registro dice qué veía la cámara).
//  3) Sin internet: el resultado sale al momento con la copia del equipo y el registro se manda al volver la señal.
//  4) La tableta en «Siempre ENTRADA»: si alguien sale de la cámara, el botón la vuelve a abrir enseguida.
// (Elegir y quitar «Siempre…», su turno del reloj y Cuentas: cdu_modo_equipo_pantalla_test.js. La pantalla verde y roja, la fotografía de
// la primera vez y que la tableta vuelva a leer sola: tableta_sola_pantalla_test.js. Lo del servidor con internet: en_linea_pantalla_test.js.)
// API de CDU en local (base de prueba); la cámara se simula; los relojes de la tableta y del servidor, a las 10:00 de hoy.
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
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const ayer = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const AHORA = `${hoy} 10:00:00`, DIF = new Date(`${hoy}T10:00:00-06:00`) - Date.now();     // la hora del servidor y lo que se recorre el reloj de la tableta
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const QR = {};
const svgQR = t => QR[t] || (QR[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const cuenta = (cod, tipo) => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo='${cod}' AND tipo='${tipo}'`);
const PERSONAS = [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'ANA SOFIA RUIZ PAEZ'], ['00316', 'PEDRO VEGA CRUZ'], ['00230', 'LUCIA FERNANDA OCHOA MIRELES'],
                  ['00501', 'LUIS MORA DIAZ'], ['00502', 'MARIA JOSE TREVINO SALAS'], ['00503', 'JORGE ALBERTO CANTU SALAZAR'], ['00504', 'KARLA SOTO VEGA']];

/* El reloj de la tableta: el de verdad recorrido (sigue corriendo: la lectura continua lo necesita) */
function reloj(dif) {
  const D = Date;
  window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + dif])); } static now() { return D.now() + dif; } };
}
/* La cámara, simulada (vertical, como la tableta): una persona frente a ella y, cuando lo enseña, el QR de su carnet a la altura del
   pecho (su cara queda arriba: de esa misma lectura sale su fotografía de la primera vez) */
function camara() {
  const L = document.createElement('canvas'); L.width = 720; L.height = 1280;
  const g = L.getContext('2d'); let img = null, vivo = null;
  window.__abiertas = 0;                                                                   // cuántas veces se abrió la cámara
  (function pinta() {
    if (vivo && vivo.getVideoTracks()[0].readyState === 'live') {
      g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
      g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
      if (img) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(img, 220, 790, 280, 280); }
    }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { img = null; ok(); return; } const i = new Image(); i.onload = () => { img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__abiertas++; return (vivo = L.captureStream(15)); };
}
/** Una tableta de CDU con la sesión de esa cuenta. modo: cómo la dejó el guardia ('E', «Siempre ENTRADA»); sin él, Normal */
async function tableta(b, u, turno, modo) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
  await ctx.addInitScript(reloj, DIF);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(([s, modo]) => {
    if (!sessionStorage.getItem('ya')) {
      localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); if (modo) localStorage.setItem('ca_cdu_accesos_modo_equipo', JSON.stringify(modo));
      sessionStorage.setItem('ya', '1');
    }
    window.CA_EN_LINEA_MS = 12000;                                                         // (la máquina de las pruebas puede ser lenta: se espera más al servidor)
  }, [{ token: 'tok-' + u, rol: 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno, llave_envio: llave(u) }, modo || '']);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html'); await abierta(p);
  return { ctx, p };
}
/** La caseta ya abrió, con la base de CDU en el equipo */
const abierta = p => hasta(() => p.evaluate(n => window.CA_ARRANQUE_OK && (JSON.parse(localStorage.getItem('ca_cdu_padron') || '{}').total || 0) === n, PERSONAS.length));
const camaraDe = async (p, tipo) => { await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 }); return (await p.textContent('#lqr .lqr-tit')).trim() === tipo; };
/** El resultado de una lectura, a pantalla completa: su color y lo que dice */
async function resultado(p, re) {
  await p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: 20000 });
  return p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel');
    return { color: (x.className.match(/\b(verde|azul|amarillo|rojo|morado|gris)\b/) || [''])[0], texto: x.innerText.replace(/\s+/g, ' '), vencido: !!x.querySelector('.lqr-p-pm.venc') }; });
}
/** Alguien acerca un QR a la cámara abierta: regresa su resultado (el que dice re: su nombre) */
async function pasar(p, qr, re) {
  await p.evaluate(u => window.__qr(u), svgQR(qr));
  const r = await resultado(p, re);
  await p.evaluate(() => window.__qr(null));
  return r;
}
/** Alguien sale de la cámara a propósito: mantiene «Mantén para salir» */
async function salir(p) {
  await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 15000 });
  const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await p.mouse.down(); await p.waitForSelector('#lqr', { state: 'hidden', timeout: 10000 }); await p.mouse.up();
}

(async () => {
  for (const [codigo, nombre] of PERSONAS) { await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO' }); svgQR('AVBA-' + codigo.slice(1)); }
  await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '287', tipos: ['CELULAR'], detalle: 'Celular Samsung A54' });
  await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '412', tipos: ['HERRAMIENTA'], detalle: 'Taladro', vigencia: '2020-01-31' });
  const b = await chromium.launch();

  // ══ 1) El guardia (tableta en Normal) elige dónde está. Es el de noche y son las 10:00: así se ve que cuenta en SU turno, no en el del reloj ══
  let { ctx, p } = await tableta(b, 'noche1', 'N');
  ok(await p.isVisible('.cap.ent') && await p.isVisible('.cap.sal') && await p.isVisible('.cap.inc') && await p.isVisible('#fijo-elegir') && /elige dónde está/.test(await p.textContent('#fijo-estado')) &&
     (await p.evaluate(() => window.__abiertas)) === 0, 'el guardia conserva sus botones y puede dejar la tableta leyendo sola: no abre la cámara hasta que elige dónde está');
  await p.screenshot({ path: D + 'fijo_elegir.png', fullPage: true });
  await p.click('#btn-carril-sal');
  ok(await camaraDe(p, 'SALIDA') && await hasta(async () => (await p.textContent('#fijo-tit')) === 'Leyendo SALIDAS') && await p.isHidden('#fijo-elegir'), 'elige SALIDA: se abre la cámara de SALIDA y la caseta dice «Leyendo SALIDAS»');
  let r = await pasar(p, 'AVBA-0316', 'PEDRO VEGA CRUZ');
  ok(/SALIDA REGISTRADA/.test(r.texto) && /ID 00316 · 10:\d\d/.test(r.texto) && r.color === 'azul', 'cada carnet se registra como salida, con toda la pantalla en azul: «' + r.texto + '»');
  const regDe = (cod, tipo) => sql(`SELECT CONCAT_WS('|', usuario, CONCAT(turno_fecha, '-', turno), origen) FROM accesos_registros WHERE codigo='${cod}' AND tipo='${tipo}'`);
  ok(await hasta(() => regDe('00316', 'salida') === `noche1|${ayer}-N|tarjeta`), 'con la cuenta del guardia y su turno (la noche que empezó ayer), no el del reloj: ' + regDe('00316', 'salida'));
  r = await pasar(p, '00316', 'YA REGISTRADA');                        // (la etiqueta que sólo trae el número: es la misma persona)
  ok(/SALIDA YA REGISTRADA/.test(r.texto) && /registrada a las 10:\d\d/.test(r.texto) && r.color === 'amarillo', 'la misma persona otra vez: «SALIDA YA REGISTRADA» en amarillo');
  // La página se vuelve a abrir (se apagó la tableta, se cerró el navegador): el equipo sigue en SALIDA y vuelve a leer solo
  await p.reload();
  ok(await camaraDe(p, 'SALIDA') && cuenta('00316', 'salida') === '1', 'al volver a abrir la página, el equipo sigue en SALIDA y vuelve a leer solo (y la salida se registró una vez)');
  // Sale de la cámara a propósito: se vuelve a elegir, y al abrir la página otra vez ya no empieza solo
  await salir(p);
  ok(await p.isVisible('#fijo-elegir') && (await p.evaluate(() => localStorage.getItem('ca_cdu_accesos_carril'))) === '""', 'al salir de la cámara, el equipo vuelve a preguntar dónde está');
  await p.reload(); await abierta(p); await espera(3500);              // (la cámara que se abre sola lo hace antes de un segundo)
  ok((await p.evaluate(() => window.__abiertas)) === 0 && await p.isHidden('#lqr') && await p.isVisible('#fijo-elegir'), 'y al abrir la página otra vez ya no empieza solo');
  await p.click('#btn-carril-ent');
  ok(await camaraDe(p, 'ENTRADA'), 'puede ponerlo en la ENTRADA');
  r = await pasar(p, 'AVBA-0316', 'PEDRO VEGA CRUZ');
  ok(/ENTRADA REGISTRADA/.test(r.texto) && r.color === 'verde' && await hasta(() => cuenta('00316', 'entrada') === '1'), 'quien acaba de salir sí registra su entrada (es otro tipo), en verde');

  // ══ 2) Qué se ve en cada lectura ══
  r = await pasar(p, 'AVBA-0412', 'ANA SOFIA RUIZ PAEZ');
  ok(/ENTRADA REGISTRADA/.test(r.texto) && r.color === 'amarillo' && r.vencido && /HERRAMIENTA VENCIDO/.test(r.texto) && !/TALADRO/i.test(r.texto), 'con un permiso vencido se registra y avisa en amarillo, con el icono de herramienta y «VENCIDO»: «' + r.texto + '»');
  r = await pasar(p, 'AVBA-0999', 'No está en la base');
  ok(/ENTRADA REGISTRADA/.test(r.texto) && r.color === 'amarillo' && /ID 00999/.test(r.texto) && /pasa con el guardia/.test(r.texto) && !/Primera vez/.test(r.texto) && await hasta(() => cuenta('00999', 'entrada') === '1'),
     'un carnet que no está en la base: se registra, en amarillo, «No está en la base… pasa con el guardia» (y no se le toma fotografía): «' + r.texto + '»');
  // Una tras otra: cada quien acerca su carnet en cuanto ve el resultado del anterior
  for (const [codigo, nombre] of PERSONAS.slice(4)) await pasar(p, 'AVBA-' + codigo.slice(1), nombre);
  ok(await hasta(() => ['00501', '00502', '00503', '00504'].every(c => cuenta(c, 'entrada') === '1') && sql("SELECT COUNT(*) FROM personal_fotos WHERE clave IN ('501','502','503','504') AND vigente=1") === '4'),
     'cuatro personas seguidas: las cuatro registradas, cada una con su fotografía de la primera vez');
  // Un QR que no es de una credencial; el guardia escribe el número del carnet, sin salir de la cámara
  await p.evaluate(u => window.__qr(u), svgQR('https://ejemplo.mx/promocion'));
  await p.waitForFunction(() => /no es de una credencial/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 20000 });
  await p.evaluate(() => window.__qr(null));
  await p.click('#lqr [data-a=escribir]'); await p.fill('#lqr .lqr-escribir input', '0230'); await p.click('#lqr .lqr-escribir button[type=submit]');
  r = await resultado(p, 'LUCIA FERNANDA OCHOA MIRELES');
  ok(/ENTRADA REGISTRADA/.test(r.texto) && await p.isVisible('#lqr') && await p.isHidden('#lqr .lqr-escribir'), 'un carnet que no se lee: el guardia escribe su número en la misma cámara (0230) y se registra con el nombre de la base');
  ok(await hasta(() => cuenta('00230', 'entrada') === '1') && sql("SELECT CONCAT_WS('|', origen, nota) FROM accesos_registros WHERE codigo='00230'") === 'manual|ID escrito a mano · la cámara leía «https://ejemplo.mx/promocion»',
     '…queda como escrito a mano y con lo que veía la cámara: ' + sql("SELECT nota FROM accesos_registros WHERE codigo='00230'"));

  // ══ 3) Sin internet ══
  await ctx.setOffline(true);
  r = await pasar(p, 'AVBA-0287', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  ok(/ENTRADA REGISTRADA/.test(r.texto) && r.color === 'verde' && /CELULAR/.test(r.texto) && /Sin internet: datos de la copia de este equipo/.test(r.texto) && cuenta('00287', 'entrada') === '0',
     'sin internet el resultado sale igual, con la copia del equipo (su nombre y su permiso), y todavía no llega al servidor: «' + r.texto + '»');
  await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await hasta(() => cuenta('00287', 'entrada') === '1'), 'al volver la señal se envía, con la cámara abierta');
  await p.screenshot({ path: D + 'fijo_entrada.png' });
  ok(!p.errores.length, 'sin errores de JavaScript (el guardia que elige)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ══ 4) La tableta que el guardia dejó en «Siempre ENTRADA»: el botón la vuelve a abrir (sola, al minuto) ══
  ({ ctx, p } = await tableta(b, 'punto1', 'D', 'E'));
  const sola = await camaraDe(p, 'ENTRADA');
  await salir(p);
  const estado = await p.textContent('#fijo-estado'), boton = await p.isVisible('#btn-fijo');
  await p.click('#btn-fijo');
  ok(sola && boton && /La lectura continua está detenida\. Vuelve a leer sola en \d+ s, o toca el botón/.test(estado) && await camaraDe(p, 'ENTRADA'),
     '«Siempre ENTRADA»: abre sola la cámara y, si alguien sale de ella, el botón la vuelve a abrir enseguida: «' + estado + '»');
  ok(!p.errores.length, 'sin errores de JavaScript («Siempre ENTRADA»)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
