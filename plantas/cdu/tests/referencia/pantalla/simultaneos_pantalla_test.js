// Un solo acceso, varios equipos a la vez (CDU): dos guardias de día, cada uno en su teléfono, leen el QR de los carnets al mismo
// tiempo; todos ven la MISMA lista (la de todas las tabletas, con el nombre y la empresa de la base y quién registró cada uno), armada
// en cada equipo con su copia; el filtro «Registró» cambia la lista y el conteo, también sin señal. Lo que un equipo registra (y la
// fotografía que le toma a la persona la primera vez) lo tiene el otro: alguien entra con un guardia y sale con el otro.
// API de CDU en local (base de prueba); la cámara se simula; los relojes de los teléfonos y del servidor, a las 10:00 de hoy.
// Personas, IDs y empresas inventados.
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
const AHORA = `${hoy} 10:00:00`, DIF = new Date(`${hoy}T10:00:00-06:00`) - Date.now();     // la hora del servidor y lo que se recorre el reloj de los teléfonos
const post = async (accion, tok, payload = {}) => (await fetch(B + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, t) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: t || '', llave_envio: llave(u) });
// El QR de cada carnet (el ID 00910 es «AVBA-0910»), dibujado antes de empezar
const QR = {};
const svgQR = c => QR[c] || (QR[c] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php AVBA-' + String(+c).padStart(4, '0'))).toString('base64'));

/* El reloj del teléfono: el de verdad recorrido (sigue corriendo) */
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
async function equipo(b, sesion, movil = true) {
  const ctx = await b.newContext(Object.assign({ timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } },
    movil ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }));
  await ctx.addInitScript(reloj, DIF);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(s => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    window.CA_EN_LINEA_MS = 12000;                                                        // (la máquina de las pruebas puede ser lenta: se espera más al servidor)
  }, sesion);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html');
  await hasta(() => p.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_padron') || '{}').total || 0) === 7));     // la base de CDU, ya en el equipo
  return { ctx, p };
}
/** Lee el QR de un carnet con un botón (ENTRADA o SALIDA) y regresa lo que dice la confirmación */
async function leer(p, codigo, tipo) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.' + tipo);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 20000 });
  const t = await p.$eval('#hecho', e => e.innerText);
  await p.evaluate(() => window.__qr(null));
  return t.replace(/\s+/g, ' ');
}

(async () => {
  for (const [codigo, nombre, empresa] of [['00910', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['00911', 'ANA SOFIA RUIZ PAEZ', 'MONTAJES DEL GOLFO'],
                                           ['00912', 'PEDRO VEGA CRUZ', 'MONTAJES DEL GOLFO'], ['00920', 'LUCIA FERNANDA OCHOA MIRELES', 'SERVICIOS DEL BAJIO'],
                                           ['00921', 'JORGE ALBERTO CANTU SALAZAR', 'SERVICIOS DEL BAJIO'], ['00922', 'NORMA ISELA TREVINO GARZA', 'SERVICIOS DEL BAJIO'],
                                           ['00930', 'LUIS MORA DIAZ', 'SERVICIOS DEL BAJIO']]) {
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
    svgQR(codigo);
  }
  const b = await chromium.launch();
  const T1 = await equipo(b, ses('punto1', 'ACCESOS', 'D'));
  const T2 = await equipo(b, ses('punto2', 'ACCESOS', 'D'));
  ok(await T1.p.isHidden('#banda-punto') && await T2.p.isHidden('#banda-punto'), 'los dos teléfonos entran sin bloqueo');
  ok(/^Acceso · Turno de día · PUNTO1$/.test(await T1.p.textContent('#sub-usuario')), 'encabezado: «' + await T1.p.textContent('#sub-usuario') + '»');
  ok(await T1.p.isHidden('#tarjeta-lugar'), 'no hay punto de control que elegir (un solo acceso)');
  await T1.p.screenshot({ path: D + 'sim_telefono1.png' });

  // ── Los dos leen a la vez, varias veces ──
  for (let i = 0; i < 3; i++) await Promise.all([leer(T1.p, '0091' + i, 'ent'), leer(T2.p, '0092' + i, 'ent')]);
  ok(await hasta(() => sql('SELECT COUNT(*) FROM accesos_registros') === '6' && sql('SELECT COUNT(*) FROM personal_fotos WHERE vigente = 1') === '6'),
     'seis entradas leídas de dos en dos, cada una con la fotografía de la primera vez (de la misma lectura)');
  const [s1, s2] = await Promise.all([leer(T1.p, '00920', 'sal'), leer(T2.p, '00910', 'sal')]);   // cada uno sale con el otro guardia
  ok(/SALIDA REGISTRADA/.test(s1) && /Entró a las 10:\d\d/.test(s1) && /Verifica que sea la persona/.test(s1) && /SALIDA REGISTRADA/.test(s2) && /Verifica que sea la persona/.test(s2),
     'quien entró con un guardia sale con el otro: su teléfono ya sabe a qué hora entró y enseña la fotografía que le tomó el primero: «' + s1 + '»');
  ok(await hasta(() => sql('SELECT COUNT(*) FROM accesos_registros') === '8') && sql('SELECT GROUP_CONCAT(DISTINCT lugar) FROM accesos_registros') === 'ACCESO', '8 registros de los dos teléfonos, todos en el acceso');
  ok(sql("SELECT GROUP_CONCAT(CONCAT(usuario,':',n) ORDER BY usuario) FROM (SELECT usuario, COUNT(*) n FROM accesos_registros GROUP BY usuario) t") === 'punto1:4,punto2:4', 'cada uno con su cuenta (4 y 4)');
  const enCopia = p => p.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_accesos_copia') || '{}').filas || []).length);
  const sincroniza = async (p, n) => { await p.evaluate(() => window.dispatchEvent(new Event('online'))); await hasta(async () => (await enCopia(p)) === n); await espera(300); };   // lo que hace cada 30 s
  const lista = p => p.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  const bloque = async p => (await p.$$eval('.bloque-turno', l => l.map(x => x.innerText.replace(/\s+/g, ' '))))[0] || '';
  await sincroniza(T1.p, 8);
  const l1 = await lista(T1.p);
  ok(l1.length === 8 && l1.some(t => /JORGE ALBERTO CANTU SALAZAR · 00921 · SERVICIOS DEL BAJIO Registró: CASETA PUNTO 2/.test(t)) &&
     l1.some(t => /ANA SOFIA RUIZ PAEZ · 00911 · MONTAJES DEL GOLFO Registró: CASETA PUNTO 1/.test(t)) && l1.some(t => /SALIDA \d{3} .*00910 .*Registró: CASETA PUNTO 2/.test(t)),
     'el guardia 1 ve TODO (8: lo suyo y lo del otro teléfono), con quién es, su empresa y quién registró cada uno');
  ok(/6 Entradas 2 Salidas/.test(await bloque(T1.p)), 'los contadores son de todo: 6 entradas, 2 salidas');
  ok(/al día a las 10:\d\d:\d\d · se actualiza cada 30 s/.test(await T1.p.textContent('#sinc-lista')), 'dice cuándo se puso al día: «' + await T1.p.textContent('#sinc-lista') + '»');
  ok((await enCopia(T1.p)) === 8, 'el teléfono guarda la copia de los 8 registros (ca_cdu_accesos_copia)');

  // ── El filtro «Registró»: la lista y el conteo de una sola cuenta, también sin señal (se arma con la copia del teléfono) ──
  const opciones = await T1.p.$$eval('#f-cuenta option', l => l.map(o => o.textContent));
  ok(opciones.length === 3 && opciones.some(t => /^CASETA PUNTO 1 \(tú\) · 3 entradas, 1 salida$/.test(t)) && opciones.some(t => /^CASETA PUNTO 2 · 3 entradas, 1 salida$/.test(t)),
     'el selector «Registró» trae cada cuenta con lo que lleva: ' + opciones.join(' | '));
  await T1.ctx.setOffline(true);
  await T1.p.selectOption('#f-cuenta', 'punto2'); await espera(400);
  const lf = await lista(T1.p);
  ok(lf.length === 4 && lf.every(t => /Registró: CASETA PUNTO 2/.test(t)) && /3 Entradas 1 Salidas/.test(await bloque(T1.p)) && /En total \(todas las cuentas y empresas\): 6 entradas y 2 salidas/.test(await bloque(T1.p)),
     'sin señal, «Registró: CASETA PUNTO 2»: sólo sus 4 registros y su conteo (3 y 1), con el total de todo');
  await T1.p.click('#filtro button[data-v="salida"]'); await espera(300);
  ok((await lista(T1.p)).length === 1, 'y con «Salidas»: sólo su salida');
  await T1.p.click('#filtro button[data-v="todos"]'); await T1.p.selectOption('#f-cuenta', ''); await T1.ctx.setOffline(false);

  // ── La misma cuenta en otro teléfono al mismo tiempo; la otra tableta lo recibe en su siguiente actualización ──
  const T3 = await equipo(b, ses('punto1', 'ACCESOS', 'D'));
  await leer(T3.p, '00930', 'ent');
  ok(await hasta(() => sql("SELECT usuario FROM accesos_registros WHERE codigo='00930'") === 'punto1') && await T3.p.isHidden('#banda-punto'), 'la cuenta del guardia 1 en un tercer teléfono también registra');
  await sincroniza(T2.p, 9);
  const l2 = await lista(T2.p);
  ok(l2.length === 9 && /00930/.test(l2[0]) && /Registró: CASETA PUNTO 1/.test(l2[0]) && /7 Entradas 2 Salidas/.test(await bloque(T2.p)),
     'la tableta del guardia 2 la recibe en su siguiente actualización (arriba, con quién la registró): 7 entradas, 2 salidas');

  // ── Administración: todo, con quién lo capturó; «En planta» por ID aunque haya salido con otro guardia ──
  const A = await equipo(b, ses('admin', 'ADMIN'), false);
  await hasta(async () => (await lista(A.p)).length === 9);
  const la = await lista(A.p);
  ok(la.length === 9 && la.some(t => /Registró: CASETA PUNTO 1 · Acceso/.test(t)) && la.some(t => /Registró: CASETA PUNTO 2 · Acceso/.test(t)), 'Administración ve los 9, con el guardia que capturó cada uno');
  ok(await A.p.isHidden('#tarjeta-lugar') && await A.p.isHidden('#campo-solo-punto') && await A.p.isHidden('#tarjeta-puntos').catch(() => true), 'sin selector de punto ni tarjeta «Puntos de control»');
  await A.p.click('#f-planta'); await hasta(async () => (await A.p.textContent('#planta-n')) === '5', 8000);
  ok((await A.p.textContent('#planta-n')) === '5', 'en planta: 5 personas (entraron 7, salieron 2 con el otro guardia)');
  await A.p.screenshot({ path: D + 'sim_admin.png' });
  for (const [n, x] of [['teléfono 1', T1], ['teléfono 2', T2], ['teléfono 3', T3], ['Administración', A]]) ok(!x.p.errores.length, 'sin errores de JavaScript (' + n + ')' + (x.p.errores.length ? ': ' + x.p.errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
