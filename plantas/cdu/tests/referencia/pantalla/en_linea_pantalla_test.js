// La CONSULTA EN LÍNEA (cuidado 25; regla tarjeta.consultaEnLinea de api/plantas/cdu.json). Pedido del usuario: «Si el equipo está
// conectado al internet, las consultas deben de ser a la base de datos. Si el equipo no tiene internet, las consultas deben de ser
// locales». La tableta tiene su copia (la base local) y la consulta de cada minuto se BLOQUEA para que la copia se quede atrás;
// mientras, en el servidor cambian cosas (un permiso, un veto, una persona nueva, una observación). Con internet, al leer el QR la
// caseta enseña lo del servidor; sin internet, lo de la copia; si el servidor tarda, la copia (y lo que llega tarde, en «Última
// credencial leída»). También la tableta sola, «Buscar persona» (por ID y por nombre), el supervisor (con su enlace) y el servicio
// médico. Al final, que ATC no la tiene. Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/controlaccesos-cdu/';
const BA = 'http://localhost:8796/controlaccesos/';
const A = B + 'api/index.php', AT = BA + 'api/index.php';
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu`, { input: q }).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const post = async (accion, tok, payload = {}, api = A) => (await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                               body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { for (let t = 0; t < ms; t += 200) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const accion = u => new URL(u).searchParams.get('action');

/* La cámara del equipo, simulada: un lienzo con el QR que «enseña» la persona (el lector de QR de la página de CDU) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 1280, 720);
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
async function equipo(b, sesion, vertical) {
  const ctx = await b.newContext({ viewport: vertical ? { width: 800, height: 1280 } : { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(camara);
  // (la medición del lector no se manda durante la prueba: así lo que anotó se puede revisar al final con CA_LECTOR_QR.medicion())
  await ctx.addInitScript(() => { window.CA_QR_MEDICION = { libreMs: 3600000 }; });
  if (sesion) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(s.clave, JSON.stringify(s.ses)); sessionStorage.setItem('ya', '1'); } }, sesion);
  const p = await ctx.newPage();
  p.errores = []; p.enLinea = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => d.accept());
  p.on('request', q => { const a = accion(q.url()); if (a === 'PERSONA_EN_LINEA' || a === 'CURSOS_PERSONA') p.enLinea.push(a); });
  return { ctx, p };
}
/** La copia del equipo se queda atrás: la consulta de cada minuto y la de la base no llegan */
const sinSincronizar = p => p.route(u => ['ACCESOS_ALERTAS_16H', 'PADRON_CAJA', 'CURSOS_CAJA'].includes(u.searchParams.get('action')), r => r.abort());
/** Lee el QR de una credencial con un botón (ENTRADA o SALIDA) y regresa la confirmación grande (y cuánto tardó en salir) */
async function leer(p, codigo, boton) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (h && !h.hidden) h.click(); });
  await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
  await p.click('.cap.' + boton);
  await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
  const t0 = Date.now();
  await p.evaluate(u => window.__qr(u), svgQR(codigo));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 9000 });
  const ms = Date.now() - t0;
  await p.evaluate(() => window.__qr(null));
  const r = await p.evaluate(() => { const h = document.getElementById('hecho'); return { texto: h.innerText.replace(/\s+/g, ' '), clase: h.className, celular: !!h.querySelector('.pmv[data-permiso=CELULAR]'), radio: !!h.querySelector('.pmv[data-permiso=RADIO]') }; });
  r.ms = ms;
  return r;
}
const cerrarHecho = p => p.evaluate(() => { const x = document.getElementById('hecho'); if (x && !x.hidden) x.click(); });

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de CDU (inventada); el equipo la baja al iniciar sesión ──
    for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['00412', 'LUCIA FERNANDA OCHOA MIRELES', 'SERVICIOS DEL BAJIO'],
                                             ['00555', 'PEDRO VEGA CRUZ', 'MONTAJES DEL GOLFO'], ['00600', 'NORMA ISELA TREVINO GARZA', 'SERVICIOS DEL BAJIO']])
      ok((await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa })).status === 'success', 'en la base de CDU: ' + nombre);

    // ════ 1) La caseta con los botones ════
    let { ctx, p } = await equipo(b);
    await p.goto(B + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'punto1'); await p.fill('#password', 'prueba-local'); await p.click('#b-login');
    await p.waitForURL(/accesos\.html$/, { timeout: 20000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || '{}').total === 4; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForTimeout(1500);
    await sinSincronizar(p);
    ok(true, 'el guardia entra y su equipo tiene la copia de la base (4 personas); desde aquí la copia ya no se pone al día');

    // En el servidor cambia todo esto, y la copia del equipo no lo sabe
    let r = await post('PERMISO_AGREGAR', 'tok-planta', { codigo: '287', tipos: ['CELULAR'], detalle: 'Celular Samsung A54' });
    ok(r.status === 'success', 'servidor: la planta le da a 00287 permiso de celular');
    r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00412', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', 'servidor: la planta veta a 00412');
    r = await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00777', nombre: 'NUEVO INGRESO DE PRUEBA', empresa: 'CONTRATISTA NUEVA' });
    ok(r.status === 'success', 'servidor: una persona nueva en la base (00777)');
    r = await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), capturado: `${hoy} 06:00:00`, origen: 'tarjeta', codigo: '00555', articulos: ['CADENA'], comentario: 'Cadena de oro' });
    ok(r.status === 'success', 'servidor: otra tableta le anota una observación a 00555');
    const local = await p.evaluate(() => { const x = JSON.parse(localStorage.getItem('ca_padron') || '{}'); return { perm287: !!(x.permisos || {})['287'], p777: !!(x.personas || {})['777'] }; });
    ok(!local.perm287 && !local.p777, 'la copia del equipo no tiene el permiso ni a la persona nueva');

    // Con internet: lo del servidor
    let h = await leer(p, '00287', 'ent');
    ok(h.celular && /RAMIRO ESTEBAN/.test(h.texto), 'con internet, al leer el QR de 00287 sale su permiso de CELULAR (del servidor; la copia no lo tiene)');
    ok(/✓ Consultado en la base de datos/.test(h.texto), '…y la confirmación dice de dónde salió: «' + (h.texto.match(/✓ Consultado[^·]*/) || [''])[0].trim() + '»');
    ok(p.enLinea.filter(a => a === 'PERSONA_EN_LINEA').length === 1, 'una consulta al servidor por la persona leída (PERSONA_EN_LINEA)');
    await cerrarHecho(p);
    h = await leer(p, '00412', 'ent');
    ok(/ACCESO NEGADO/.test(h.texto) && /Agresión a un guardia/.test(h.texto) && /vetado/.test(h.clase), 'con internet, 00412 vetada en el servidor: ACCESO NEGADO (la copia no tenía el veto)');
    await cerrarHecho(p);
    h = await leer(p, '00777', 'ent');
    ok(/NUEVO INGRESO DE PRUEBA/.test(h.texto) && !/no está en la base/i.test(h.texto), 'con internet, la persona nueva sale con su nombre (no «no está en la base»)');
    await cerrarHecho(p);
    h = await leer(p, '00555', 'ent');
    ok(/OBSERVACIÓN/.test(h.texto) && /Cadena de oro/.test(h.texto), 'con internet, la observación que anotó otra tableta hace un momento');
    await cerrarHecho(p);
    ok(await hasta(async () => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00287','00777','00555')") === '3', 8000),
       'se registraron las tres entradas (00287, 00777, 00555)');
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00412'") === '0' && await hasta(async () => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00412' AND tipo = 'VETADO'") === '1', 8000),
       'la de 00412 no se registró: quedó el intento como incidencia (VETADO)');
    // «Última credencial leída» también
    ok(/✓ Consultado en la base de datos/.test(await p.textContent('#ultima')), '«Última credencial leída» dice de dónde salió');

    // «Buscar persona»: por el nombre y por el ID, en la base de datos del servidor
    await p.fill('#buscar-q', 'nuevo ingreso'); await p.click('#buscar-form button[type=submit]');
    ok(await hasta(async () => !(await p.isHidden('#v-persona')) && (await p.textContent('#per-nombre')) === 'NUEVO INGRESO DE PRUEBA', 6000),
       '«Buscar persona» por el nombre encuentra a la persona nueva (la copia no la tiene) y la abre');
    ok(/CONTRATISTA NUEVA/.test(await p.textContent('#per-sub')) && /✓ Consultado en la base de datos/.test(await p.textContent('#per-sub')),
       '…con su empresa y de dónde salió: «' + (await p.textContent('#per-sub')) + '»');
    await p.click('#per-cerrar');
    await p.fill('#buscar-q', '287'); await p.click('#buscar-form button[type=submit]');
    ok(await hasta(async () => (await p.textContent('#per-nombre')) === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && /Permiso de celular/i.test(await p.textContent('#per-permisos')), 6000),
       '«Buscar persona» por el ID: sus permisos del servidor (celular)');
    await p.screenshot({ path: D + 'en_linea_buscar.png' });
    await p.click('#per-cerrar');

    // En el servidor, un permiso de radio para 00600 (la copia no lo tiene): sin internet no se puede saber
    r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '600', tipos: ['RADIO'], detalle: 'Radio Motorola' });
    ok(r.status === 'success', 'servidor: 00600 recibe permiso de radio');
    await ctx.setOffline(true);
    const antes = p.enLinea.length;
    h = await leer(p, '00600', 'ent');
    ok(/NORMA ISELA/.test(h.texto) && !h.radio, 'sin internet: lo de la copia del equipo (su nombre; el radio nuevo todavía no)');
    ok(/Sin internet: datos de la copia de este equipo/.test(h.texto), '…y lo dice: «' + (h.texto.match(/📦[^·]*/) || [''])[0].trim() + '»');
    ok(p.enLinea.length === antes, 'sin internet no se le pregunta al servidor');
    await p.screenshot({ path: D + 'en_linea_sin_internet.png' });
    await cerrarHecho(p);
    await ctx.setOffline(false);

    // El servidor tarda: la copia (sin esperar de más) y lo que llega tarde, en «Última credencial leída»
    await p.route(u => u.searchParams.get('action') === 'PERSONA_EN_LINEA', async rt => { await espera(4000); try { await rt.continue(); } catch (e) {} });
    await p.waitForTimeout(300);
    const ant2 = p.enLinea.length;
    // «Leído: AVBA-0600 · consultando…» en el instante en que se lee el QR (antes, a los 250 ms y sin el número): se mide desde que
    // el lector avisó la lectura (r.leidoEn) hasta que el letrero está a la vista
    await p.evaluate(() => {
      window.__aviso = null;
      const el = document.getElementById('consultando');
      new MutationObserver(() => { if (!el.hidden && !window.__aviso) window.__aviso = { t: performance.now(), tx: el.textContent }; }).observe(el, { attributes: true });
    });
    const visto = p.waitForSelector('#consultando:not([hidden])', { timeout: 3000 }).then(() => true, () => false);
    h = await leer(p, '00600', 'sal');
    const aviso = await p.evaluate(() => window.__aviso);
    ok(await visto && aviso && /Leído: AVBA-0600 · consultando la base de datos/.test(aviso.tx),
       'mientras el servidor contesta, al momento y con el número: «' + (aviso && aviso.tx) + '»');
    ok(h.ms >= 1300 && h.ms < 4000 && !h.radio && /El servidor no contestó/.test(h.texto),
       'el servidor tarda: a los ~1.5 s sigue con la copia del equipo y lo dice (' + h.ms + ' ms)');
    await cerrarHecho(p);
    ok(await hasta(async () => !!(await p.$('#ultima .pmv[data-permiso=RADIO]')), 8000), 'lo que llegó tarde del servidor se ve en «Última credencial leída» (el radio)');
    const ant3 = p.enLinea.length;
    h = await leer(p, '00287', 'sal');
    ok(p.enLinea.length === ant3 && h.ms < 1300, 'después de que el servidor tardó, por un rato ya no se le espera (' + h.ms + ' ms, sin otra consulta)');
    ok(ant2 + 1 === ant3, '(una sola consulta mientras el servidor tardaba)');
    await cerrarHecho(p);
    // La medición del lector de QR (para la planta): la página anotó cada consulta y el resultado de los botones, sólo números
    const med = await p.evaluate(() => CA_LECTOR_QR.medicion());
    const mc = med.consulta || {}, ml = med.lectura || {};
    ok(mc.a_tiempo >= 4 && mc.tarde === 1 && mc.sin_red >= 2 && mc.ms && mc.ms.n >= 5 && mc.php_ms && mc.php_ms.n >= 5 && ml.resultado_botones_ms && ml.resultado_botones_ms.n >= 7,
       'la medición del lector anota cada consulta (a tiempo ' + mc.a_tiempo + ', tarde ' + mc.tarde + ', sin red ' + mc.sin_red + '; total p50 ' + (mc.ms && mc.ms.p50) +
       ' ms, el PHP p50 ' + (mc.php_ms && mc.php_ms.p50) + ' ms) y de la lectura al resultado con los botones (p50 ' + (ml.resultado_botones_ms && ml.resultado_botones_ms.p50) + ' ms)');
    ok(!/00287|00600|AVBA-0|RAMIRO|NORMA|LUCIA/.test(JSON.stringify(med)), '…sin IDs ni nombres');
    ok(!p.errores.length, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ 2) La tableta sola (lectura continua, «Siempre ENTRADA») ════
    ({ ctx, p } = await equipo(b, { clave: 'ca_cdu_sesion', ses: { token: 'tok-fijo.entrada', rol: 'ACCESOS', usuario: 'fijo.entrada', nombre: 'EQUIPO FIJO ENTRADA', turno: '', modo: 'E', llave_envio: llave('fijo.entrada') } }, true));
    await p.goto(B + 'accesos.html');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || '{}').total >= 5; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForTimeout(1200);
    await sinSincronizar(p);
    const regs600 = sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00600'");     // (los de la parte 1)
    r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00600', motivo: 'Suspendido por seguridad' });
    ok(r.status === 'success', 'servidor: 00600 vetada (la copia de la tableta no lo sabe)');
    r = await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00902', nombre: 'PERSONA NUEVA DE LA TABLETA', empresa: 'CONTRATISTA NUEVA' });
    const panel = () => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden ? { clase: x.className, texto: x.textContent.replace(/\s+/g, ' ') } : null; });
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0600'));
    ok(await hasta(async () => { const x = await panel(); return x && /rojo/.test(x.clase) && /ACCESO NEGADO/.test(x.texto); }, 9000), 'tableta sola, con internet: el veto del servidor pinta la pantalla en ROJO');
    await p.evaluate(() => window.__qr(null));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0902'));               // el carnet AVBA-0902 = ID 00902
    ok(await hasta(async () => { const x = await panel(); return x && /PERSONA NUEVA DE LA TABLETA/.test(x.texto) && !/No está en la base/.test(x.texto); }, 9000),
       'tableta sola, con internet: la persona nueva sale con su nombre');
    await p.evaluate(() => window.__qr(null));
    ok(await hasta(async () => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00902'") === '1', 8000) && sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00600'") === regs600,
       '…su entrada se registró; la de la vetada no (' + regs600 + ' de antes)');
    // La página le acusa recibo al lector (sin el «LEÍDA» provisional) y anota la consulta; la lista del turno no se arma detrás
    // de la cámara (no se ve): se dibuja al cerrarla
    const medT = await p.evaluate(() => CA_LECTOR_QR.medicion());
    ok(medT.lectura.recibido_ms && medT.lectura.recibido_ms.n >= 2 && medT.lectura.recibido_ms.p50 < 50 && medT.consulta.a_tiempo >= 2,
       'tableta sola: la página acusa recibo de cada lectura al momento (p50 ' + (medT.lectura.recibido_ms && medT.lectura.recibido_ms.p50) + ' ms) y anota la consulta');
    ok(!/00902/.test(await p.textContent('#lista')), 'con la cámara a pantalla completa, la lista del turno de atrás no se vuelve a armar');
    await p.evaluate(() => CA_LECTOR_QR.detener());
    ok(await hasta(async () => /00902/.test(await p.textContent('#lista')), 6000), '…y al cerrar la cámara se dibuja, con la entrada de 00902');
    ok(!p.errores.length, 'sin errores en la tableta sola' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ 3) El supervisor, con su enlace (sin cuenta) ════
    r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: B });
    const K = String(r.url || '').split('#k=')[1] || '';
    ({ ctx, p } = await equipo(b));
    await p.goto(B + 'supervisor.html#k=' + K);
    await p.waitForFunction(() => { try { return (JSON.parse(localStorage.getItem('ca_cursos') || '{}').total || 0) >= 6; } catch (e) { return false; } }, null, { timeout: 10000 });
    await sinSincronizar(p);
    // En el servidor, un curso para 00287 (la copia del supervisor no lo tiene)
    sql(`INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ('287', '00287', '${JSON.stringify({ cu: [['TRABAJOS EN ALTURAS', 'ALTURAS', hoy, ''] ] })}', '', NOW())
         ON DUPLICATE KEY UPDATE datos = VALUES(datos);`);
    const escanear = async texto => {
      await p.click('#b-escanear');
      await p.waitForSelector('#lqr:not([hidden])');
      await p.evaluate(u => window.__qr(u), svgQR(texto));
      await p.waitForSelector('#lqr', { state: 'hidden', timeout: 8000 });
      await p.evaluate(() => window.__qr(null));
      await hasta(async () => !(await p.isHidden('#res')) && !!(await p.$('#res-origen')), 5000);
      return (await p.textContent('#res')).replace(/\s+/g, ' ');
    };
    let t = await escanear('AVBA-0287');
    ok(/RAMIRO ESTEBAN/.test(t) && /1 curso DC-3 vigente/.test(t) && /TRABAJOS EN ALTURAS/.test(t), 'supervisor con internet: el curso del servidor (su copia no lo tiene)');
    ok(/✓ Consultado en la base de datos/.test(t) && p.enLinea.includes('CURSOS_PERSONA'), '…consultado en la base de datos (CURSOS_PERSONA, con el enlace)');
    await p.screenshot({ path: D + 'en_linea_supervisor.png' });
    await ctx.setOffline(true);
    t = await escanear('AVBA-0412');
    ok(/LUCIA FERNANDA/.test(t) && /Sin internet: con la copia de este equipo/.test(t), 'supervisor sin internet: la copia del equipo, y lo dice');
    await ctx.setOffline(false);
    ok(!p.errores.length, 'sin errores en la pantalla del supervisor' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ 4) El servicio médico ════
    ({ ctx, p } = await equipo(b, { clave: 'ca_cdu_sesion', ses: { token: 'tok-medico', rol: 'MEDICO', usuario: 'medico', nombre: 'ENF. LAURA MEDINA' } }));
    await p.goto(B + 'medico.html');
    await p.waitForFunction(() => { try { return (JSON.parse(localStorage.getItem('ca_padron') || '{}').total || 0) >= 6; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForTimeout(800);
    await sinSincronizar(p);
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00888', nombre: 'PERSONA DEL SERVICIO MEDICO', empresa: 'CONTRATISTA NUEVA' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00889', nombre: 'OTRA PERSONA NUEVA', empresa: 'CONTRATISTA NUEVA' });
    await p.fill('#id', '888'); await p.press('#id', 'Enter');
    ok(await hasta(async () => /PERSONA DEL SERVICIO MEDICO/.test(await p.textContent('#per')) && /✓ Consultado en la base de datos/.test(await p.textContent('#per')), 6000),
       'servicio médico con internet: el nombre de la base de datos del servidor (la copia no lo tiene)');
    await p.click('#b-cambiar');
    await ctx.setOffline(true);
    await p.fill('#id', '889'); await p.press('#id', 'Enter');
    ok(await hasta(async () => /no está en la base/i.test(await p.textContent('#per')) && /Sin internet: con la copia de este equipo/.test(await p.textContent('#per')), 6000),
       'servicio médico sin internet: la copia del equipo (no la tiene), y lo dice');
    await ctx.setOffline(false);
    ok(!p.errores.length, 'sin errores en el servicio médico' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ════ 5) ATC no la tiene: sus consultas siguen con la copia del equipo ════
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' }, AT);
    ({ ctx, p } = await equipo(b, { clave: 'ca_sesion', ses: { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') } }));
    await p.goto(BA + 'accesos.html');
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || '{}').total === 1; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.fill('#buscar-q', '287'); await p.click('#buscar-form button[type=submit]');
    ok(await hasta(async () => (await p.textContent('#per-nombre')) === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 6000), 'ATC: «Buscar persona» como siempre (con la copia del equipo)');
    await p.waitForTimeout(800);
    ok(!p.enLinea.length && !/Consultado|copia de este equipo/.test(await p.textContent('#per-sub')), 'ATC: no le pregunta al servidor por la persona ni dice de dónde salió');
    ok(!p.errores.length, 'sin errores en ATC' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
