// CDU: cómo registra cada tableta lo decide el guardia, también después de iniciar sesión (regla tarjeta.modoEquipo de
// api/plantas/cdu.json). Pedido del usuario, con la foto de Cuentas («Cómo registra: Normal / Siempre ENTRADA / Siempre SALIDA»):
// «Esta opción se deberá poder cambiar aún cuando ya se inició sesión, eso lo decide el guardia».
//  1) Un guardia (cuenta «Normal») pasa su tableta a «Siempre ENTRADA» sin contraseña: la cámara se abre sola, sólo ENTRADA, y lo que
//     registra va con el turno del reloj (como un equipo fijo), no con el suyo. La tableta lo recuerda al volver a abrir la página.
//     Para quitarlo pide su contraseña (sin ella o con una equivocada no cambia; mientras decide, la cámara no se vuelve a abrir);
//     en «Normal» vuelven los botones y lo que registra va con SU turno.
//  2) Una cuenta de antes con «Siempre SALIDA» (de cuando se decidía en Cuentas): la tableta que nunca eligió se queda así y lo
//     guarda como suyo; con su contraseña pasa a «Siempre ENTRADA» y el servidor le acepta la entrada (manda la tableta).
//  3) Otra tableta que entra con esa cuenta de antes también se queda así (cada tableta guarda el suyo).
//  4) El servidor: sin modo_equipo, Normal (la cuenta ya no dice cómo registra); una tableta «Siempre ENTRADA» no registra salidas;
//     la contraseña con el mismo límite de intentos del inicio de sesión y sólo por POST.
//  5) Cuentas de CDU ya no pide «Cómo registra» (pedido del usuario: «que ya no pida el cómo registra, que sea decisión del guardia
//     desde su perfil»): sólo el turno; el servidor no lo guarda aunque llegue; al editar una cuenta de antes se le quita, su inicio
//     de sesión ya no lo trae y una tableta nueva empieza en Normal. La de ATC no cambia.
//  6) ATC sin cambios: no existe (la cuenta lo decide), la caseta no tiene «Cómo registra este equipo».
// Contra las dos plantas (tests/referencia/plantas.sh); la cámara de la tableta se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/', ATC = B + 'controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (planta, accion, tok, payload = {}) => (await fetch(planta + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(250); } return false; };
let nUid = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++nUid).padStart(5, '0')}`;
const ahoraMx = () => execSync("php -r 'date_default_timezone_set(\"America/Mexico_City\"); echo date(\"Y-m-d H:i:s\");'").toString().trim();
const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** El turno del reloj de una ENTRADA (ControlAccesos::turnoDe): día de 05:30 a 17:30; la noche, con la fecha en que empezó */
const turnoReloj = cap => { const f = cap.slice(0, 10), m = +cap.slice(11, 13) * 60 + +cap.slice(14, 16); return m >= 330 && m < 1050 ? f + '-D' : m >= 1050 ? f + '-N' : sumarDias(f, -1) + '-N'; };
/** El turno de lo que registra un guardia (ControlAccesos::turnoDeGuardia): el suyo, a cualquier hora */
const turnoGuardia = (t, cap) => { const f = cap.slice(0, 10); return t === 'N' ? (+cap.slice(11, 13) < 12 ? sumarDias(f, -1) : f) + '-N' : f + '-D'; };
const turnoDe = (codigo, tipo) => sql(`SELECT CONCAT(tipo, '|', turno_fecha, '-', turno, '|', usuario) FROM accesos_registros WHERE codigo='${codigo}' AND tipo='${tipo}' ORDER BY id DESC LIMIT 1`);

/* La cámara de la tableta, simulada: una persona frente a ella y, cuando la enseña, el QR de su credencial a la altura del pecho */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(360, 1180, 330, 420, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1b1b1b'; [314, 406].forEach(x => { g.beginPath(); g.arc(x, 410, 12, 0, Math.PI * 2); g.fill(); });
    const i = window.__cam.img;
    if (i) { const s = 280, cy = 930; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, cy - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, cy - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/** Una tableta de CDU con la sesión de esa cuenta (la tableta sola vuelve a leer sola a los 3 s, no al minuto) */
async function tableta(b, sesion) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 3000;
  }, sesion);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(CDU + 'accesos.html');
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 3; } catch (e) { return false; } }, null, { timeout: 10000 });
  await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
  return { ctx, p };
}
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const modoGuardado = p => p.evaluate(() => localStorage.getItem('ca_accesos_modo_equipo'));     // (en CDU: ca_cdu_accesos_modo_equipo)
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
/** Alguien sale de la cámara: mantiene «Mantén para salir» 3 segundos */
async function salirDeLaCamara(p) {
  await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
  const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await p.mouse.down(); await espera(3400); await p.mouse.up();
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
}

(async () => {
  const b = await chromium.launch();
  try {
    for (const [codigo, nombre] of [['00401', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00402', 'LUCIA FERNANDA OCHOA MIRELES'], ['00403', 'PEDRO VEGA CRUZ']])
      ok((await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' })).status === 'success', 'en la base de CDU: ' + nombre);
    // El guardia, en el turno contrario al del reloj: así se ve con cuál turno llega cada registro
    const RELOJ = turnoReloj(ahoraMx()), T_GUARDIA = RELOJ.endsWith('-D') ? 'N' : 'D';
    sql(`UPDATE usuarios SET turno = '${T_GUARDIA}', modo = NULL WHERE usuario = 'punto1'`);
    console.log(`(el reloj va en el turno ${RELOJ}; el guardia punto1 es del turno ${T_GUARDIA === 'D' ? 'de día' : 'de noche'})`);

    // ══ 1) El guardia (cuenta «Normal») decide en su tableta ══
    const S1 = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: T_GUARDIA, modo: '', llave_envio: llave('punto1') };
    const T1 = await tableta(b, S1);
    let p = T1.p;
    await p.waitForSelector('#fijo-modo:not([hidden])', { timeout: 8000 });
    ok(/Cómo registra este equipo: Normal/.test(await txt(p, '#fijo-modo')) && await p.isVisible('#btn-modo'),
       'la caseta dice «Cómo registra este equipo: Normal» con el botón «Cambiar»');
    ok(await p.isVisible('.cap.ent') && await p.isVisible('.cap.sal') && await p.isVisible('#fijo-elegir'), 'en Normal: ENTRADA, SALIDA y la lectura continua para elegir');
    ok((await modoGuardado(p)) === null, '…y la tableta todavía no ha elegido (empieza con lo de Cuentas)');
    await p.click('#btn-modo');
    ok(await p.isVisible('#v-modo') && (await p.getAttribute('#modo-opc [data-modo=""]', 'aria-pressed')) === 'true' && await p.isHidden('#modo-pass-c'),
       'la ventana «¿Cómo registra este equipo?»: Normal marcado, sin pedir contraseña');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_modo_equipo_ventana.png' });
    await p.click('#modo-opc [data-modo="E"]');
    ok(await p.isHidden('#modo-pass-c'), 'de Normal a «Siempre ENTRADA» no pide contraseña (el guardia está usando la tableta)');
    await p.click('#modo-guardar');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 8000 });
    ok(/ENTRADA/.test(await p.textContent('#lqr .lqr-tit')) && await p.isHidden('#v-modo'), '«Siempre ENTRADA»: la cámara se abre sola, de ENTRADA');
    ok((await modoGuardado(p)) === '"E"', 'la tableta lo recuerda');
    ok(await p.evaluate(() => ['.cap.sal', '.cap.inc', '.cap.obs', '.cap.tmpe', '.cap.tmps'].every(s => document.querySelector(s).hidden)),
       'como equipo fijo: sin SALIDA, INCIDENCIA, OBSERVACIÓN ni credenciales temporales');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0401'));
    await esperaPanel(p, 'ENTRADA REGISTRADA');
    ok(await hasta(() => turnoDe('00401', 'entrada') === `entrada|${RELOJ}|punto1`),
       `lo que registra la tableta fija va con el turno del reloj (${RELOJ}), no con el del guardia: ${turnoDe('00401', 'entrada')}`);
    await p.evaluate(() => window.__qr(null));
    await p.reload();
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    ok(/ENTRADA/.test(await p.textContent('#lqr .lqr-tit')), 'al volver a abrir la página sigue en «Siempre ENTRADA» (lo recuerda la tableta, aunque la cuenta diga Normal)');

    // Quitarlo pide la contraseña del guardia
    await salirDeLaCamara(p);
    ok(/Vuelve a leer sola en \d+ s/.test(await txt(p, '#fijo-estado')) && /Cómo registra este equipo: Siempre ENTRADA/.test(await txt(p, '#fijo-modo')),
       'al salir de la cámara: «Vuelve a leer sola…» y «Cómo registra este equipo: Siempre ENTRADA» con «Cambiar»');
    await p.click('#btn-modo');
    await espera(4000);
    ok(await p.isHidden('#lqr') && await p.isVisible('#v-modo'), 'mientras decide, la cámara no se vuelve a abrir sola');
    await p.click('#modo-opc [data-modo=""]');
    ok(await p.isVisible('#modo-pass-c'), 'para quitar «Siempre ENTRADA» pide su contraseña');
    await p.click('#modo-guardar');
    ok(/Escribe tu contraseña/.test(await txt(p, '#modo-err')), 'sin contraseña no se cambia');
    await p.fill('#modo-pass', 'equivocada-123'); await p.click('#modo-guardar');
    ok(await hasta(async () => /no es correcta/.test(await txt(p, '#modo-err')), 5000) && (await modoGuardado(p)) === '"E"',
       'con una contraseña equivocada tampoco («La contraseña no es correcta.»): sigue en «Siempre ENTRADA»');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_modo_equipo_contrasena.png' });
    await p.fill('#modo-pass', 'prueba-local'); await p.click('#modo-guardar');
    await p.waitForSelector('#v-modo', { state: 'hidden', timeout: 6000 });
    ok(/Cómo registra este equipo: Normal/.test(await txt(p, '#fijo-modo')) && (await modoGuardado(p)) === '""' && await p.isVisible('.cap.ent') && await p.isVisible('.cap.sal')
       && await p.isVisible('.cap.inc') && await p.isVisible('#fijo-elegir'), 'con su contraseña: Normal, con todos sus botones');
    ok(sql("SELECT COUNT(*) FROM login_intentos WHERE usuario='punto1'") === '0', 'al acertar se borra el intento fallido');
    await espera(4000);
    ok(await p.isHidden('#lqr'), 'en Normal la cámara ya no se abre sola');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_modo_equipo_normal.png' });
    // En Normal, su SALIDA (con el botón) va con SU turno
    await p.click('.cap.sal');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 6000 });
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0401'));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const capS = ahoraMx();
    ok(/SALIDA REGISTRADA/.test(await txt(p, '#hecho')), 'en Normal, la SALIDA con su botón');
    ok(await hasta(() => turnoDe('00401', 'salida') === `salida|${turnoGuardia(T_GUARDIA, capS)}|punto1`), '…con el turno del guardia: ' + turnoDe('00401', 'salida'));
    ok(!p.errores.length, 'sin errores en la página (punto1)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await T1.ctx.close();

    // ══ 2) Una cuenta de antes con «Siempre SALIDA»: la tableta que nunca eligió se queda así (lo guarda como suyo); el guardia lo
    //       cambia con la contraseña ══
    const S2 = { token: 'tok-fijo.salida', rol: 'ACCESOS', usuario: 'fijo.salida', nombre: 'EQUIPO FIJO SALIDA', turno: '', modo: 'S', llave_envio: llave('fijo.salida') };
    const T2 = await tableta(b, S2);
    const q = T2.p;
    await q.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    ok(/SALIDA/.test(await q.textContent('#lqr .lqr-tit')) && await hasta(async () => (await modoGuardado(q)) === '"S"', 8000),
       'la cuenta de antes con «Siempre SALIDA»: la tableta se queda así (lo guarda como suyo) y abre sola la cámara');
    await salirDeLaCamara(q);
    ok(/Cómo registra este equipo: Siempre SALIDA/.test(await txt(q, '#fijo-modo')), '«Cómo registra este equipo: Siempre SALIDA»');
    await q.click('#btn-modo'); await q.click('#modo-opc [data-modo="E"]');
    ok(await q.isVisible('#modo-pass-c'), 'de «Siempre SALIDA» a «Siempre ENTRADA» también pide la contraseña');
    await q.fill('#modo-pass', 'prueba-local'); await q.click('#modo-guardar');
    await q.waitForSelector('#lqr:not([hidden])', { timeout: 8000 });
    ok(/ENTRADA/.test(await q.textContent('#lqr .lqr-tit')) && (await modoGuardado(q)) === '"E"', 'con la contraseña: «Siempre ENTRADA» y la cámara de ENTRADA');
    await q.evaluate(u => window.__qr(u), svgQR('AVBA-0402'));
    await esperaPanel(q, 'ENTRADA REGISTRADA');
    const relojE = turnoReloj(ahoraMx());
    ok(await hasta(() => turnoDe('00402', 'entrada') === `entrada|${relojE}|fijo.salida`),
       'la cuenta dice SALIDA, pero manda la tableta: el servidor acepta la ENTRADA, con el turno del reloj: ' + turnoDe('00402', 'entrada'));
    ok(!q.errores.length, 'sin errores en la página (fijo.salida)' + (q.errores.length ? ': ' + q.errores.join(' | ') : ''));
    await T2.ctx.close();

    // ══ 3) Cada tableta tiene el suyo: otra que entra con esa cuenta de antes también se queda así ══
    const T3 = await tableta(b, S2);
    await T3.p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    ok(/SALIDA/.test(await T3.p.textContent('#lqr .lqr-tit')), 'otra tableta con esa cuenta de antes se queda en «Siempre SALIDA»: lo que se eligió en la otra es de la otra');
    await T3.ctx.close();

    // ══ 4) El servidor ══
    const cap = ahoraMx();
    let r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-fijo.salida', { uid: uid('sinmodo'), tipo: 'entrada', codigo: '00403', capturado: cap });
    ok(r.status === 'success', 'sin modo_equipo (una página anterior, lo que ya estaba en la cola): Normal, la cuenta de antes ya no dice cómo registra: ' + (r.message || ''));
    r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-fijo.salida', { uid: uid('normal'), tipo: 'entrada', codigo: '00403', capturado: cap, modo_equipo: '' });
    ok(r.status === 'success', 'con la tableta en Normal, la entrada se registra');
    r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto2', { uid: uid('fija'), tipo: 'salida', codigo: '00403', capturado: cap, modo_equipo: 'E' });
    ok(r.codigo === 'MODO_FIJO', 'una tableta «Siempre ENTRADA» no registra salidas (también lo revisa el servidor): ' + r.message);
    r = await fetch(CDU + 'api/index.php?action=VERIFICAR_MI_CONTRASENA&password=prueba-local', { headers: { Authorization: 'Bearer tok-punto3' } });
    ok(r.status === 405, 'la contraseña sólo se revisa por POST');
    for (let i = 0; i < 5; i++) r = await post(CDU, 'VERIFICAR_MI_CONTRASENA', 'tok-punto3', { password: 'mal-' + i });
    ok(r.status === 'error' && r.espera > 0 && /Demasiados intentos/.test(r.message), 'con varias equivocadas hay que esperar, como al iniciar sesión: ' + r.message);
    r = await post(CDU, 'VERIFICAR_MI_CONTRASENA', 'tok-punto3', { password: 'prueba-local' });
    ok(r.status === 'error' && r.espera > 0, '…aunque luego escriba la buena');
    sql("DELETE FROM login_intentos WHERE usuario = 'punto3'");
    r = await post(CDU, 'VERIFICAR_MI_CONTRASENA', 'tok-punto3', { password: 'prueba-local' });
    ok(r.status === 'success', 'pasada la espera, la buena sí');

    // ══ 5) Cuentas de CDU ya no pide «Cómo registra»: sólo el turno (el servidor tampoco lo guarda); en ATC, como siempre ══
    r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.sinmodo', nombre: 'GUARDIA SIN MODO', rol: 'ACCESOS', password: 'contrasena-larga', modo: 'E' });
    ok(r.status === 'error' && /turno del guardia/.test(r.message), 'crear un guardia en CDU pide su turno aunque llegue «Siempre ENTRADA» (la cuenta ya no lo tiene): ' + r.message);
    r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.sinmodo', nombre: 'GUARDIA SIN MODO', rol: 'ACCESOS', password: 'contrasena-larga', modo: 'E', turno: 'D' });
    ok(r.status === 'success' && !/Equipo fijo/.test(r.message) && sql("SELECT CONCAT(COALESCE(modo, ''), '|', turno) FROM usuarios WHERE usuario = 'cdu.sinmodo'") === '|D',
       'con su turno se crea, sin «Cómo registra» aunque llegue (no se guarda): ' + r.message);
    const idFijoS = sql("SELECT id FROM usuarios WHERE usuario = 'fijo.salida'");
    r = await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: +idFijoS, nombre: 'EQUIPO FIJO SALIDA', turno: 'N' });
    ok(r.status === 'success' && /lo decide el guardia en la caseta/.test(r.message) && sql("SELECT CONCAT(COALESCE(modo, ''), '|', turno) FROM usuarios WHERE usuario = 'fijo.salida'") === '|N',
       'al editar una cuenta de antes se le quita «Siempre SALIDA» y ya lleva su turno: ' + r.message);
    r = await post(CDU, 'LOGIN', 'x', { usuario: 'fijo.salida', password: 'prueba-local', dispositivo_desc: 'Prueba' });
    ok(r.status === 'success' && r.modo === '' && r.turno === 'N', 'su inicio de sesión ya no trae «Cómo registra» (sólo su turno)');
    const T4 = await tableta(b, { token: r.token, rol: 'ACCESOS', usuario: 'fijo.salida', nombre: 'EQUIPO FIJO SALIDA', turno: 'N', modo: '', llave_envio: r.llave_envio });
    await T4.p.waitForSelector('#fijo-modo:not([hidden])', { timeout: 8000 });
    await espera(1500);
    ok(/Cómo registra este equipo: Normal/.test(await txt(T4.p, '#fijo-modo')) && await T4.p.isHidden('#lqr') && (await modoGuardado(T4.p)) === null && await T4.p.isVisible('.cap.ent'),
       'una tableta nueva con esa cuenta empieza en Normal (con los botones): cómo registra lo decide ahí el guardia');
    await T4.ctx.close();
    const C = await b.newContext({ viewport: { width: 1200, height: 900 } });
    await C.addInitScript(s => {
      if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    }, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION', llave_envio: llave('admin') });
    const c = await C.newPage();
    c.errores = []; c.on('pageerror', e => c.errores.push(e.message));
    await c.goto(CDU + 'cuentas.html');
    await c.waitForSelector('#lista .cuenta', { timeout: 8000 });
    await c.click('#b-nueva'); await c.selectOption('#c-rol', 'ACCESOS');
    ok(await hasta(async () => await c.isHidden('#campo-modo') && await c.isVisible('#campo-turno') && await c.isVisible('#nota-modo-equipo'), 8000) &&
       /lo decide el guardia en la caseta/.test(await txt(c, '#nota-modo-equipo')),
       'Cuentas de CDU: al crear un guardia ya no pide «Cómo registra», sólo su turno, y explica que lo decide el guardia en la caseta');
    ok(!/Equipo fijo/.test(await txt(c, '#lista')), 'la lista de CDU ya no dice «Equipo fijo» de ninguna cuenta (las de antes salen con su turno o «Sin turno»)');
    await c.fill('#c-nombre', 'GUARDIA DESDE CUENTAS'); await c.fill('#c-usuario', 'cdu.desde.cuentas'); await c.fill('#c-pass', 'contrasena-larga');
    await c.click('#b-guardar');
    ok(await hasta(async () => /turno del guardia/.test(await txt(c, '#f-err')), 4000), 'sin turno no se guarda: «Elige el turno del guardia: día o noche»');
    await c.selectOption('#c-turno', 'N'); await c.click('#b-guardar');
    ok(await hasta(() => sql("SELECT CONCAT(COALESCE(modo, ''), '|', turno) FROM usuarios WHERE usuario = 'cdu.desde.cuentas'") === '|N', 6000),
       'con su turno se crea (sin «Cómo registra»)');
    await c.click('#b-nueva'); await c.selectOption('#c-rol', 'ACCESOS');
    await c.screenshot({ path: 'tests/referencia/pantalla/cdu_modo_equipo_cuentas.png' });
    await c.goto(ATC + 'cuentas.html'); await c.waitForSelector('#lista .cuenta', { timeout: 8000 });
    await c.click('#b-nueva'); await c.selectOption('#c-rol', 'ACCESOS');
    ok(await c.isVisible('#campo-modo') && await c.isHidden('#nota-modo-equipo') && /Siempre ENTRADA \(equipo fijo, no se puede cambiar\)/.test(await c.textContent('#o-modo-e')),
       'Cuentas de ATC: como siempre («Cómo registra», «no se puede cambiar»)');
    ok(!c.errores.length, 'sin errores en Cuentas' + (c.errores.length ? ': ' + c.errores.join(' | ') : ''));
    await C.close();

    // ══ 6) ATC sin cambios ══
    r = await post(ATC, 'VERIFICAR_MI_CONTRASENA', 'tok-punto1', { password: 'prueba-local' });
    ok(r.status === 'error' && /lo decide la cuenta/.test(r.message), 'ATC: no hay «cómo registra este equipo» (lo decide la cuenta)');
    r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-fijo.entrada', { uid: uid('atc'), tipo: 'salida', codigo: '00287', capturado: ahoraMx(), modo_equipo: '' });
    ok(r.codigo === 'MODO_FIJO', 'ATC: lo que diga la tableta no cuenta: la cuenta de ENTRADA sigue sin registrar salidas');
    const A = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await A.addInitScript(s => {
      if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); localStorage.setItem('ca_accesos_modo_equipo', '"E"'); sessionStorage.setItem('ya', '1'); }
      window.__ev = {};
      window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
        disponible: () => Promise.resolve({ disponible: true, continuo: true, rayas: true, base: true, version: 999 }),
        leer: () => new Promise(r => setTimeout(() => r({ cancelado: true }), 120)), continuo: () => Promise.resolve({ iniciado: true }),
        addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
        detener: () => Promise.resolve(), mostrar: () => Promise.resolve({}), base: () => Promise.resolve({}), abrir: () => Promise.resolve({})
      } } };
    }, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', modo: '', llave_envio: llave('punto1') });
    const a = await A.newPage();
    a.errores = []; a.on('pageerror', e => a.errores.push(e.message));
    await a.goto(ATC + 'accesos.html'); await a.waitForTimeout(3000);
    ok(await a.isVisible('#tarjeta-fijo') && await a.isHidden('#fijo-modo') && await a.isVisible('.cap.ent') && await a.isVisible('.cap.sal')
       && (await a.evaluate(() => window.__ev.lectura ? 1 : 0)) === 0,
       'la caseta de ATC: sin «Cómo registra este equipo» y, aunque el equipo tuviera algo guardado, como la cuenta (con sus botones)');
    ok(!a.errores.length, 'sin errores en la caseta de ATC' + (a.errores.length ? ': ' + a.errores.join(' | ') : ''));
    await A.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
