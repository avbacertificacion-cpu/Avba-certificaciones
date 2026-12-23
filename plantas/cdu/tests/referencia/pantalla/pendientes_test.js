// Lo guardado sin señal en un equipo de CDU se sube solo, esté quien esté (cuidado 11: la llave de subida). La caseta (accesos.html), la
// pantalla de inicio de sesión (js/pendientes.js) y la API de CDU en local (base de prueba):
//  1) lo pendiente de una cuenta —la entrada leída del QR y la fotografía que se le tomó a la persona la primera vez— se sube aunque
//     entre otra cuenta en el mismo teléfono, a nombre de quien lo capturó y con su turno
//  2) dos teléfonos sin señal a la vez, con cuentas distintas: cada uno manda lo suyo al volver
//  3) el guardia cierra sesión con registros pendientes y nadie entra: se suben desde la pantalla de inicio de sesión en cuanto hay
//     internet (también las fotografías, las tomas del servicio médico y lo que leyó la tableta en «Siempre ENTRADA», con el turno del
//     reloj)
//  4) lo de antes de la llave de subida (sin «llave») de otra cuenta sigue esperando a esa cuenta
//  5) una sesión abierta desde antes de la llave la pide sola
// La cámara se simula; los relojes de los teléfonos y del servidor, a las 10:00 de hoy. Personas e IDs inventados.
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
const ayer = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const AHORA = `${hoy} 10:00:00`, DIF = new Date(`${hoy}T10:00:00-06:00`) - Date.now();     // la hora del servidor y lo que se recorre el reloj de los teléfonos
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = u => ({ token: 'tok-' + u, rol: 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno: u.startsWith('noche') ? 'N' : 'D', llave_envio: llave(u) });
const PERSONAS = [['05501', 'MARIO LOPEZ RUIZ'], ['05502', 'LAURA SOTO RIOS'], ['05503', 'PEDRO VEGA CRUZ'], ['05504', 'ANA SOFIA RUIZ PAEZ'], ['05505', 'LUIS MORA DIAZ'],
                  ['05506', 'IRMA CANO DIAZ'], ['05507', 'JORGE PENA LIRA'], ['05508', 'KARLA SOTO VEGA'], ['05509', 'LUIS MENA ROJO'], ['05510', 'NORMA ISELA TREVINO GARZA']];
const QR = {};                                                                            // el QR de cada carnet (el ID 05501 es «AVBA-5501»), dibujado antes de empezar
const svgQR = c => QR[c] || (QR[c] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php AVBA-' + String(+c).padStart(4, '0'))).toString('base64'));

/* El reloj del teléfono: el de verdad recorrido (sigue corriendo) */
function reloj(dif) {
  const D = Date;
  window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [D.now() + dif])); } static now() { return D.now() + dif; } };
}
/* La cámara, simulada (vertical, como un teléfono): una persona frente a ella y, cuando lo enseña, el QR de su carnet a la altura del
   pecho (su cara queda arriba: de esa misma lectura sale su fotografía de la primera vez) */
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
async function equipo(b, sesion) {
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
  await ctx.addInitScript(reloj, DIF);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message));
  p.dialogos = []; p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(); });
  await p.goto(B + 'accesos.html');
  await hasta(() => p.evaluate(n => (JSON.parse(localStorage.getItem('ca_cdu_padron') || '{}').total || 0) === n, PERSONAS.length));     // la base de CDU, ya en el equipo
  return { ctx, p };
}
/** Lee el QR de un carnet con un botón (ENTRADA o SALIDA) y espera a que quede guardado en el equipo (con su fotografía de la primera vez) */
async function leer(p, codigo, tipo = 'ent') {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.' + tipo);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  await p.evaluate(() => window.__qr(null));
  await hasta(async () => (await enCola(p)).filter(x => x.codigo === codigo).length === 2, 8000);
}
/** Lo que espera en el equipo: la cola de CDU (IndexedDB «ca_cdu_accesos») */
const enCola = p => p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_cdu_accesos', 2); r.onsuccess = () => {
  const q = r.result.transaction('cola').objectStore('cola').getAll(); q.onsuccess = () => ok(q.result.map(x => ({ codigo: x.codigo, clase: x.clase || 'registro' }))); }; }));
const ponerEnCola = (p, it) => p.evaluate(it => new Promise(ok => { const r = indexedDB.open('ca_cdu_accesos', 2); r.onsuccess = () => {
  const t = r.result.transaction('cola', 'readwrite'); t.objectStore('cola').put(it); t.oncomplete = () => ok(); }; }), it);
const enServidor = cod => sql(`SELECT CONCAT(usuario,'|',lugar) FROM accesos_registros WHERE codigo='${cod}'`);
const fotoDe = cod => sql(`SELECT GROUP_CONCAT(usuario) FROM personal_fotos WHERE clave='${+cod}' AND vigente=1`);
const lista = p => p.$$eval('#lista li', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
const alVolver = p => p.evaluate(() => window.dispatchEvent(new Event('online')));          // volvió la señal
const cortar = ctx => ctx.route('**/api/index.php**', r => r.abort('internetdisconnected'));   // sin llegar al servidor (las páginas sí abren)

(async () => {
  for (const [codigo, nombre] of PERSONAS) { await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO' }); svgQR(codigo); }
  const b = await chromium.launch();

  // ── 1) Pendiente de punto4 y entra punto1 en el mismo teléfono ──
  const P = await equipo(b, ses('punto4'));
  ok(/^Acceso · /.test(await P.p.textContent('#sub-usuario')) && /PUNTO4/.test(await P.p.textContent('#sub-usuario')), 'el teléfono P entra con la cuenta punto4');
  await P.ctx.setOffline(true);
  await leer(P.p, '05501');
  ok((await lista(P.p)).some(t => /MARIO LOPEZ RUIZ · 05501/.test(t) && /En cola/.test(t)), 'sin señal: queda «En cola» en el teléfono, con el nombre de la copia de la base');
  ok((await enCola(P.p)).map(x => x.clase).sort().join() === 'fotopersona,registro', '…y también su fotografía de la primera vez (de la misma lectura)');
  // Cierra sesión (el servidor ya no tiene su sesión) y entra la cuenta punto1 antes de que vuelva la señal
  sql("DELETE FROM sesiones_usuario WHERE token='tok-punto4'");
  await P.p.evaluate(s => localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)), ses('punto1'));
  await cortar(P.ctx);
  await P.ctx.setOffline(false);
  await P.p.reload(); await hasta(() => P.p.isVisible('#chip-cola'));
  ok(/PUNTO1/.test(await P.p.textContent('#sub-usuario')) && /2 de otra cuenta/.test(await P.p.textContent('#chip-cola')),
     'ahora está punto1 y ve que hay pendientes de otra cuenta: «' + await P.p.textContent('#chip-cola') + '»');
  await P.ctx.unroute('**/api/index.php**');
  await alVolver(P.p);
  ok(await hasta(() => enServidor('05501') === 'punto4|ACCESO'), 'en cuanto hay señal se sube, a nombre de punto4 (aunque su sesión se cerró): ' + (enServidor('05501') || 'no está en el servidor'));
  ok(await hasta(() => fotoDe('05501') === 'punto4'), 'y la fotografía de la persona, a nombre de quien la tomó: ' + fotoDe('05501'));
  ok(sql("SELECT CONCAT(turno_fecha,'-',turno) FROM accesos_registros WHERE codigo='05501'") === hoy + '-D', 'con el turno de punto4 (día)');
  // La lista es la de todas las cuentas: sale como registro de punto4 (ya no «En cola») y ya no hay nada por enviar
  ok(await hasta(async () => (await lista(P.p)).some(t => /05501/.test(t) && /Registró: CASETA PUNTO 4/.test(t) && !/En cola/.test(t)) && await P.p.isHidden('#chip-cola')),
     'en la lista de punto1 sale como registro de CASETA PUNTO 4 (la lista es de todas las cuentas) y ya no hay nada por enviar');

  // ── 2) Dos teléfonos sin señal a la vez, con cuentas distintas ──
  const Q = await equipo(b, ses('punto2'));
  const R = await equipo(b, ses('punto3'));
  await Q.ctx.setOffline(true); await R.ctx.setOffline(true);
  await Promise.all([leer(Q.p, '05502'), leer(R.p, '05503')]);
  await Promise.all([leer(Q.p, '05504'), leer(R.p, '05505')]);
  ok(enServidor('05502') === '' && enServidor('05503') === '' && enServidor('05504') === '' && enServidor('05505') === '', 'sin señal: los dos guardan en su teléfono');
  await Q.ctx.setOffline(false); await R.ctx.setOffline(false);
  await Promise.all([alVolver(Q.p), alVolver(R.p)]);
  ok(await hasta(() => enServidor('05502') === 'punto2|ACCESO' && enServidor('05504') === 'punto2|ACCESO' && enServidor('05503') === 'punto3|ACCESO' && enServidor('05505') === 'punto3|ACCESO'),
     'al volver la señal, cada teléfono manda lo suyo a nombre de su cuenta');
  ok(await hasta(async () => await Q.p.isHidden('#chip-cola') && await R.p.isHidden('#chip-cola')) && !(await Q.p.isDisabled('.cap.ent')) && !(await R.p.isDisabled('.cap.ent')), 'nada por enviar y ningún botón bloqueado');
  ok(await Q.p.isHidden('#banda-punto') && await R.p.isHidden('#banda-punto'), 'sin avisos en los teléfonos');

  // ── 3) Cierra sesión con pendientes y nadie entra: se suben desde la pantalla de inicio de sesión ──
  const S = await equipo(b, ses('punto3'));
  await cortar(S.ctx);
  // Lo que leyó de madrugada esa misma tableta en «Siempre ENTRADA» (la tableta sola): cuenta en el turno del reloj, no en el del guardia
  await ponerEnCola(S.p, { uid: 'cdu-fija-0000001', tipo: 'entrada', capturado: `${hoy} 04:50:00`, lugar: 'ACCESO', nota: '', codigo: '05510', persona: 'NORMA ISELA TREVINO GARZA',
                           nombre_leido: '', origen: 'tarjeta', modo_equipo: 'E', cuenta: 'PUNTO3', llave: llave('punto3'), creado: Date.now() });
  await leer(S.p, '05506');
  await leer(S.p, '05507', 'sal');
  // Una toma del servicio médico que quedó en este teléfono (otra cuenta, sin enviar)
  await S.p.evaluate(([l, cap]) => localStorage.setItem('ca_cdu_medico_cola', JSON.stringify([{ uid: 'med-pend-000001', codigo: '05508', nombre: 'KARLA SOTO VEGA',
    empresa: '', sistolica: 120, diastolica: 80, frecuencia: 72, resultado: 'A', observaciones: '', capturado: cap, origen: 'manual', llave: l }])), [llave('medico'), `${hoy} 09:50:00`]);
  await hasta(async () => /5 por enviar/.test(await S.p.textContent('#chip-cola')));
  S.p.dialogos.length = 0;
  await S.p.click('#atras'); await S.p.waitForURL(/controlaccesos-cdu\/login\.html/, { timeout: 15000 });
  ok(/Hay 5 registro\(s\) por enviar: se subirán solos/.test(S.p.dialogos.join(' ')), 'al salir avisa que se subirán solos (3 entradas y salidas y 2 fotografías): «' + S.p.dialogos.join(' ') + '»');
  await espera(2500);                                                 // (la pantalla de inicio de sesión ya lo intentó: el servidor no contesta)
  ok(enServidor('05506') === '' && enServidor('05510') === '' && sql("SELECT COUNT(*) FROM medico_tomas WHERE uid='med-pend-000001'") === '0', 'sin señal todavía no llegan');
  await S.ctx.unroute('**/api/index.php**');
  await alVolver(S.p);
  ok(await hasta(() => enServidor('05506') === 'punto3|ACCESO' && enServidor('05507') === 'punto3|ACCESO' && enServidor('05510') === 'punto3|ACCESO'),
     'con señal, desde la pantalla de inicio de sesión (sin nadie dentro) se suben a nombre de punto3');
  ok(await hasta(() => fotoDe('05506') === 'punto3' && fotoDe('05507') === 'punto3'), '…con las fotografías que les tomó');
  ok(sql("SELECT CONCAT(turno_fecha,'-',turno) FROM accesos_registros WHERE codigo='05510'") === ayer + '-N' && sql("SELECT CONCAT(turno_fecha,'-',turno) FROM accesos_registros WHERE codigo='05506'") === hoy + '-D',
     'lo que leyó la tableta en «Siempre ENTRADA» a las 04:50 cuenta en la noche (el turno del reloj); lo de los botones, en el turno del guardia (día)');
  ok(await hasta(() => sql("SELECT usuario FROM medico_tomas WHERE uid='med-pend-000001'") === 'medico'), 'y la toma del servicio médico, a nombre de quien la tomó');
  ok(await hasta(async () => (await enCola(S.p)).length === 0 && await S.p.evaluate(() => JSON.parse(localStorage.getItem('ca_cdu_medico_cola') || '[]').length) === 0), 'el teléfono ya no tiene nada pendiente');

  // ── 4) Lo de antes de la llave (sin «llave») de otra cuenta espera a esa cuenta ──
  const V = await equipo(b, ses('punto2'));
  await ponerEnCola(V.p, { uid: 'viejo-0000000001', tipo: 'entrada', capturado: `${hoy} 09:55:00`, lugar: 'ACCESO', codigo: '05509', persona: 'LUIS MENA ROJO', origen: 'tarjeta', cuenta: 'PUNTO1' });
  await V.p.reload(); await hasta(async () => /1 de otra cuenta/.test(await V.p.textContent('#chip-cola')));
  await alVolver(V.p); await espera(3000);                            // (ya vio que lo tiene y ya mandó lo que podía mandar)
  ok(enServidor('05509') === '', 'un registro de antes, de otra cuenta y sin llave, no se sube a nombre de punto2');
  await V.p.evaluate(s => localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)), ses('punto1'));
  await V.p.reload();
  ok(await hasta(() => enServidor('05509') === 'punto1|ACCESO'), 'cuando entra su cuenta, se sube: ' + enServidor('05509'));

  // ── 5) Un teléfono con la sesión abierta desde antes de la llave la pide solo ──
  const sinLlave = ses('noche1'); delete sinLlave.llave_envio;
  const W = await equipo(b, sinLlave);
  ok(await hasta(async () => /^L[0-9a-f]{48}$/.test(await W.p.evaluate(() => JSON.parse(localStorage.getItem('ca_cdu_sesion')).llave_envio || ''))), 'una sesión de antes recibe su llave sin volver a entrar');

  const errs = [P, Q, R, S, V, W].flatMap(x => x.p.errores);
  ok(!errs.length, 'sin errores de JavaScript' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
