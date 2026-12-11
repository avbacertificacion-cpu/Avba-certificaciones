// El guardia cambia la fotografía de una persona desde «Buscar persona» (CDU: la ficha de la persona; accesos.html +
// PERSONA_FOTO_QUITAR). Pedido del usuario: «El perfil de guardia deberá también poder agregar permisos, incidencias y realizar la
// eliminación de la fotografía para cambiarla por una nueva» (los permisos: cdu_permisos_pantalla_test.js).
//   · El servidor le deja al guardia quitar una fotografía (queda en el historial con quién la quitó); el cliente y el servicio
//     médico, no.
//   · «Buscar persona» → «📷 Cambiar la fotografía»: abre la cámara («NUEVA FOTOGRAFÍA»); «Ahora no» no quita nada; «Tomar foto» →
//     «Guardar» quita la anterior y la nueva queda como la suya (a nombre del guardia), y la ficha la enseña.
//   · «Quitar la fotografía»: el guardia también; la siguiente lectura la pide desde cero («Primera vez…»), al momento.
//   · La lista del turno (pedido del usuario: «que el personal pueda consultar la lista de ingresos como se hace actualmente, y al
//     seleccionar algún ingreso pueda eliminar la fotografía para que al volver a escanear el QR pida nuevamente la fotografía»): tocar
//     un registro abre «Este registro» con su fotografía registrada y la de esa lectura; «🗑 Quitar su fotografía» la quita y la
//     siguiente lectura la pide desde cero.
//   · El guardia no veta (sigue siendo de Administración y la planta); ATC: «Buscar persona» y la lista sin la ficha, como siempre.
// Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const BASE = 'http://localhost:8796/';
const CDU = BASE + 'controlaccesos-cdu/';
const ATC = BASE + 'controlaccesos/';
const A = CDU + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ROL = { admin: 'ADMIN', planta: 'PLANTA' };
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: ROL[u] || 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const post = async (url, accion, tok, payload = {}) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                          body: JSON.stringify({ action: accion, payload }) })).json();
const jpg = execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString();
const fotoDe = async (url, codigo, uid) => {
  const fd = new FormData();
  for (const [c, v] of Object.entries({ action: 'PERSONA_FOTO', uid, codigo, capturado: `${hoy} 00:01:00` })) fd.append(c, v);
  fd.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'f.jpg');
  return (await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json();
};
const vigente = clave => sql(`SELECT IFNULL(MAX(id),0) FROM personal_fotos WHERE clave='${clave}' AND vigente=1`);

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#e8c2a0'; g.beginPath(); g.ellipse(640, 330, 150, 200, 0, 0, Math.PI * 2); g.fill();     // «una cara»
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function equipo(b, s, clave) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave || 'ca_cdu_sesion', s]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogo = d.message(); d.accept(); });
  return p;
}
/** «Buscar persona» por su ID; espera a que el servidor conteste (la consulta en línea) */
async function buscar(p, id) {
  await p.evaluate(() => { const v = document.getElementById('v-persona'); if (!v.hidden) document.getElementById('per-cerrar').click(); });
  await p.fill('#buscar-q', id);
  await p.press('#buscar-q', 'Enter');
  await p.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
  await p.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
  await espera(400);
}
async function leerEntrada(p, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.ent');
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return (await p.textContent('#hecho')).replace(/\s+/g, ' ');
}

(async () => {
  const b = await chromium.launch();
  try {
    // La base de CDU (inventada) y sus fotografías (las tomó otra tableta)
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES DEL BAJIO' });
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00555', nombre: 'PEDRO VEGA CRUZ', empresa: 'MONTAJES DEL BAJIO' });
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00777', nombre: 'MARIA JOSE TREVIÑO SALAS', empresa: 'SERVICIOS DEL NORTE' });
    for (const [c, u] of [['00287', 'fp-0000000001'], ['00412', 'fp-0000000002'], ['00555', 'fp-0000000003'], ['00777', 'fp-0000000004']]) {
      const r = await fotoDe(A, c, u);
      ok(r.status === 'success', c + ' ya tiene su fotografía (la tomó otra tableta)');
    }

    // ── 1) El servidor: el guardia quita una fotografía; el cliente y el servicio médico, no ──
    const id555 = +vigente('555');
    let r = await post(A, 'PERSONA_FOTO_QUITAR', 'tok-cliente', { id: id555 });
    ok(r.status === 'error' && vigente('555') === String(id555), 'el cliente NO quita una fotografía');
    r = await post(A, 'PERSONA_FOTO_QUITAR', 'tok-medico', { id: id555 });
    ok(r.status === 'error' && vigente('555') === String(id555), 'el servicio médico tampoco');
    r = await post(A, 'PERSONA_FOTO_QUITAR', 'tok-punto1', { id: id555 });
    ok(r.status === 'success' && vigente('555') === '0' && /PUNTO 1|PUNTO1|punto1/i.test(sql(`SELECT quitada_por FROM personal_fotos WHERE id=${id555}`)),
       'el guardia SÍ la quita (queda en el historial con quién: «' + sql(`SELECT quitada_por FROM personal_fotos WHERE id=${id555}`) + '»)');

    // ── 2) «Buscar persona» → «📷 Cambiar la fotografía» ──
    const g = await equipo(b, ses('punto1', { turno: 'D' }));
    await g.goto(CDU + 'accesos.html');
    await g.waitForFunction(() => !!window.CA_LECTOR_QR, null, { timeout: 10000 });
    await g.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 4; } catch (e) { return false; } }, null, { timeout: 10000 });
    await buscar(g, '00287');
    ok(await g.isVisible('#per-ficha [data-per-cambiar-foto]') && await g.isVisible('#per-ficha [data-per-quitar-foto]') && await g.isHidden('#per-ficha [data-per-vetar]'),
       'el guardia ve su fotografía con «📷 Cambiar la fotografía» y «Quitar la fotografía» (vetar, no: es de Administración y la planta)');
    await g.screenshot({ path: 'tests/referencia/pantalla/guardia_foto_buscar.png' });
    const antes287 = vigente('287');
    await g.click('#per-ficha [data-per-cambiar-foto]');
    await g.waitForSelector('#lqr.modo-foto:not([hidden])');
    ok(/NUEVA FOTOGRAFÍA/.test(await g.textContent('#lqr .lqr-tit')) && /RAMIRO/.test(await g.textContent('#lqr .lqr-sub')), 'se abre la cámara: «NUEVA FOTOGRAFÍA» con su nombre');
    await g.click('#lqr [data-a=foto-no]');
    await g.waitForSelector('#lqr', { state: 'hidden' });
    await espera(800);
    ok(vigente('287') === antes287, '«Ahora no»: se queda la que tenía (no se quitó nada)');
    await g.click('#per-ficha [data-per-cambiar-foto]');
    await g.waitForSelector('#lqr.modo-foto:not([hidden])');
    await espera(400);
    await g.click('#lqr [data-a=foto-tomar]'); await g.waitForSelector('#lqr.congelada');
    await g.click('#lqr [data-a=foto-guardar]');
    await g.waitForSelector('#lqr', { state: 'hidden' });
    ok(await hasta(() => { const v = vigente('287'); return v !== '0' && v !== antes287; }, 10000), 'al guardarla, la nueva queda como su fotografía');
    ok(sql(`SELECT vigente IS NULL FROM personal_fotos WHERE id=${antes287}`) === '1' && sql(`SELECT usuario FROM personal_fotos WHERE id=${vigente('287')}`) === 'punto1',
       '…la anterior queda en el historial y la nueva va a nombre del guardia');
    ok(sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287'") === '2', '…2 en total (una sola vigente)');
    ok(await hasta(async () => /Fotografía de RAMIRO ESTEBAN VILLARREAL DUARTE guardada/.test(await g.textContent('#toast')), 5000), 'aviso: «Fotografía de … guardada»');
    await buscar(g, '00287');
    ok(await g.isVisible('#per-ficha img.foto') && await g.isVisible('#per-ficha [data-per-cambiar-foto]'), '«Buscar persona» ya enseña la nueva (y se puede volver a cambiar)');
    await g.screenshot({ path: 'tests/referencia/pantalla/guardia_foto_cambiada.png' });
    ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'cambiar la fotografía no registra ninguna entrada ni salida');

    // ── 3) «Quitar la fotografía» (el guardia también): la siguiente lectura la pide desde cero, al momento ──
    await buscar(g, '00412');
    await g.click('#per-ficha [data-per-quitar-foto]');
    ok(/¿Quitar su fotografía\?/.test(g.__dialogo || ''), 'pregunta antes de quitarla');
    ok(await hasta(() => vigente('412') === '0'), 'el guardia la quita: ya no tiene fotografía vigente');
    ok(await hasta(() => g.isVisible('#per-ficha [data-per-tomar]')), '«Buscar persona» ya ofrece «📷 Tomar su fotografía»');
    await g.click('#per-cerrar');
    const h = await leerEntrada(g, '00412');
    ok(/Primera vez/.test(h) && !/Verifica que sea la persona/.test(h), 'la siguiente lectura empieza desde cero: «Primera vez…»');

    // ── 4) La lista del turno: tocar un registro → «Este registro» → «🗑 Quitar su fotografía» ──
    let h7 = await leerEntrada(g, '00777');
    ok(/ENTRADA REGISTRADA/.test(h7) && /Verifica que sea la persona/.test(h7), 'MARIA JOSE entra y la caseta enseña su fotografía');
    await g.evaluate(() => { const x = document.getElementById('hecho'); if (!x.hidden) x.click(); });
    ok(await g.isVisible('#nota-ingreso-foto'), 'arriba de la lista: «Toca un registro para ver la fotografía de la persona y quitarla si está mal»');
    const fila = g.locator('#lista li[data-ingreso]', { hasText: '00777' }).first();
    ok(await hasta(async () => await fila.count() > 0, 8000), 'su registro en la lista se puede tocar');
    const antes777 = vigente('777');
    await fila.locator('.l2').click();
    await g.waitForSelector('#v-ingreso:not([hidden])', { timeout: 5000 });
    ok(/ENTRADA/.test(await g.textContent('#ing-tit')) && /MARIA JOSE TREVIÑO SALAS/.test(await g.textContent('#ing-quien')) && /00777/.test(await g.textContent('#ing-quien')),
       '«Este registro»: ENTRADA, su nombre y su ID');
    ok(await hasta(() => g.isVisible('#ing-reg img.registrada')) && await g.isVisible('#ing-quitar'), '…su fotografía registrada y «🗑 Quitar su fotografía»');
    console.log('     (foto de esta lectura en el equipo: ' + (await g.$('#ing-lect img') ? 'sí' : 'no') + ')');
    await g.screenshot({ path: 'tests/referencia/pantalla/guardia_foto_registro.png' });
    ok(vigente('777') === antes777, 'abrirla no quita nada');
    await g.click('#ing-quitar');
    ok(await hasta(() => vigente('777') === '0'), 'al tocar «Quitar su fotografía» ya no tiene fotografía vigente');
    ok(await hasta(async () => /Fotografía quitada/.test(await g.textContent('#ing-estado'))) && await g.isHidden('#ing-quitar') && await g.isVisible('#ing-reg .sin'),
       'la ventana lo dice («✔ Fotografía quitada…») y ya no tiene foto ni el botón');
    ok(/PUNTO 1/.test(sql(`SELECT quitada_por FROM personal_fotos WHERE id=${antes777}`)), '…queda en el historial con quién la quitó');
    await g.click('#ing-cerrar');
    await espera(1600);
    h7 = await leerEntrada(g, '00777');
    ok(/Primera vez/.test(h7) && !/Verifica que sea la persona/.test(h7), 'al volver a escanear su QR la pide desde cero: «Primera vez…»');
    await g.evaluate(() => { const x = document.getElementById('hecho'); if (!x.hidden) x.click(); });
    // Quien no tiene fotografía: la ventana lo dice y no hay botón
    const fila412 = g.locator('#lista li[data-ingreso]', { hasText: '00412' }).first();
    if (await fila412.count() && vigente('412') === '0') {
      await fila412.locator('.l2').click();
      await g.waitForSelector('#v-ingreso:not([hidden])');
      await espera(600);
      ok(await g.isHidden('#ing-quitar') || /se está enviando/.test(await g.textContent('#ing-estado')), 'sin fotografía registrada: no hay «Quitar» (' + (await g.textContent('#ing-estado')).trim() + ')');
      await g.click('#ing-cerrar');
    }
    await g.context().close();

    // ── 4) ATC: «Buscar persona» sin la ficha (allá no hay fotografía de la persona), como siempre ──
    await post(ATC + 'api/index.php', 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    const ahora = execSync("php -r 'date_default_timezone_set(\"America/Mexico_City\"); echo date(\"Y-m-d H:i:s\");'").toString().trim();
    const ra = await post(ATC + 'api/index.php', 'ACCESO_REGISTRAR', 'tok-punto1', { uid: 'rg-' + crypto.randomBytes(6).toString('hex'), tipo: 'entrada', codigo: '00287', capturado: ahora, lugar: 'ACCESO', origen: 'manual' });
    ok(ra.status === 'success', 'ATC: una entrada en la lista');
    const ga = await equipo(b, ses('punto1', { turno: 'D' }), 'ca_sesion');
    await ga.goto(ATC + 'accesos.html');
    await ga.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total >= 1; } catch (e) { return false; } }, null, { timeout: 10000 });
    await hasta(async () => /00287/.test(await ga.textContent('#lista')), 10000);
    ok(/00287/.test(await ga.textContent('#lista')) && (await ga.$$('#lista li[data-ingreso]')).length === 0 && await ga.isHidden('#nota-ingreso-foto'),
       'ATC: la lista como siempre (sus registros no abren «Este registro»)');
    await buscar(ga, '00287');
    ok(await ga.isHidden('#per-ficha') && (await ga.$$('[data-per-cambiar-foto]')).length === 0, 'ATC: «Buscar persona» sin la ficha ni «Cambiar la fotografía» (como siempre)');
    await ga.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
