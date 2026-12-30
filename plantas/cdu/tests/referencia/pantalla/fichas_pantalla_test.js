// La ficha de cada persona en la caseta (accesos.html + js/lector-qr.js + api/Personas.php), en la planta CDU que lee QR, con
// la cámara simulada (getUserMedia entrega un lienzo con el QR que «enseña» la persona). Pedido del usuario: «Todas las
// personas deberán de tener una fotografía. En el primer acceso se les tomará… en los consiguientes se muestre… su fotografía
// para validar»; «al ingreso muestre claramente si se registró alguna incidencia… amarillo… o rojo si… se vetó a la persona…
// negar el acceso». Contra las dos plantas (tests/referencia/plantas.sh). Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(CDU + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

/* La cámara del equipo, simulada: un lienzo de 1280×720 con el QR que se le ponga (window.__qr(url)) */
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
async function equipo(b, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', s]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
/** Lee un QR con un botón (ENTRADA o SALIDA) y espera la confirmación grande */
async function leerCon(p, boton, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return { clase: await p.getAttribute('#hecho', 'class'), texto: (await p.textContent('#hecho')).replace(/\s+/g, ' ') };
}
/** La consulta de cada minuto, ahora (la página la hace al volver la señal) */
async function alDia(p, cond) {
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  return hasta(() => p.evaluate(cond), 8000);
}
const fichas = 'JSON.parse(localStorage.getItem("ca_accesos_fichas") || "{}")';

(async () => {
  const b = await chromium.launch();
  try {
    // La base de CDU (inventada)
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES DEL BAJIO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00555', nombre: 'PEDRO VEGA CRUZ', empresa: 'MONTAJES DEL BAJIO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00777', nombre: 'MARIA JOSE TREVIÑO SALAS', empresa: 'SERVICIOS DEL NORTE' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00888', nombre: 'JORGE ALBERTO RIOS LARA', empresa: 'SERVICIOS DEL NORTE' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00999', nombre: 'ANA LUISA PEREZ GUERRA', empresa: 'SERVICIOS DEL NORTE' });

    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => !!window.jsQR && !!window.CA_LECTOR_QR, null, { timeout: 10000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 6; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await alDia(p, `${fichas}.fotos_v !== undefined && ${fichas}.fotos_v !== ''`), 'el teléfono recibe la ficha de las personas (quién tiene foto, vetos, incidencias) en la consulta de cada minuto');

    // ── 1) Primera vez: falta su fotografía → se toma con la misma cámara (un óvalo para la cara) y se sube una vez ──
    let h = await leerCon(p, '.cap.ent', '00287');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /hecho entrada/.test(h.clase) && !/atencion|vetado/.test(h.clase), 'ENTRADA normal: la pantalla en verde');
    ok(/Primera vez: falta su fotografía/.test(h.texto) && await p.isVisible('#hecho [data-foto-per]'), 'la primera vez: «Primera vez: falta su fotografía» con «Tomar su fotografía»');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_primera_vez.png' });
    await p.click('#hecho [data-foto-per]');
    await p.waitForSelector('#lqr.modo-foto:not([hidden])');
    ok(/FOTOGRAFÍA/.test(await p.textContent('#lqr .lqr-tit')) && /RAMIRO/.test(await p.textContent('#lqr .lqr-sub')) && await p.isVisible('#lqr [data-a=foto-tomar]')
       && await p.isHidden('#lqr [data-a=escribir]'), 'se abre la cámara para la foto: «FOTOGRAFÍA», su nombre, un óvalo y «Tomar foto»');
    await espera(500);
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_tomar_foto.png' });
    await p.click('#lqr [data-a=foto-tomar]');
    await p.waitForSelector('#lqr.congelada');
    ok(await p.isVisible('#lqr [data-a=foto-guardar]') && await p.isVisible('#lqr [data-a=foto-repetir]'), 'la foto se congela: «Guardar» o «Repetir»');
    await p.click('#lqr [data-a=foto-repetir]');
    ok(!(await p.getAttribute('#lqr', 'class') || '').includes('congelada') && await p.isVisible('#lqr [data-a=foto-tomar]'), '«Repetir» vuelve a la cámara');
    await p.click('#lqr [data-a=foto-tomar]'); await p.waitForSelector('#lqr.congelada');
    await p.click('#lqr [data-a=foto-guardar]');
    await p.waitForSelector('#lqr', { state: 'hidden' });
    ok(await hasta(async () => /Fotografía de RAMIRO ESTEBAN VILLARREAL DUARTE guardada/.test(await p.textContent('#toast')), 4000), 'al guardarla: «Fotografía de … guardada»');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287' AND vigente=1") === '1'), 'la fotografía llega a la base de CDU (una sola vez)');
    ok(sql("SELECT usuario FROM personal_fotos WHERE clave='287'") === 'punto1', '…con quién la tomó');

    // ── 2) Las siguientes: su fotografía para validar que sea la persona; ya no la pide. La salida va en azul ──
    h = await leerCon(p, '.cap.sal', '00287');
    ok(/SALIDA REGISTRADA/.test(h.texto) && !/Primera vez/.test(h.texto) && await p.isVisible('#hecho .per-foto img') && /Verifica que sea la persona/.test(h.texto),
       'en la siguiente lectura sale su fotografía («Verifica que sea la persona») y ya no la pide');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('hecho')).backgroundColor) === 'rgb(24, 95, 165)', 'la salida normal va en azul (el rojo es del veto)');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_con_foto.png' });
    ok(await alDia(p, `${fichas}.fotos && ${fichas}.fotos['287'] > 0`), 'los demás teléfonos saben que ya tiene fotografía (la consulta de cada minuto)');

    // ── 3) Con incidencias: en la ENTRADA la pantalla en MORADO (regla incidenciaMorado de CDU; antes amarillo) con lo que pasó ──
    let r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: 'inc-0000000001', incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva en la mañana', capturado: `${hoy} 06:20:00`, lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });
    ok(r.status === 'success', 'otra tableta anota una incidencia de 00412');
    ok(await alDia(p, `(${fichas}.inc || []).some(x => x.codigo === '00412')`), 'el teléfono la recibe');
    h = await leerCon(p, '.cap.ent', '00412');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /morado/.test(h.clase) && /TIENE UNA INCIDENCIA/.test(h.texto) && /ALCOHOLÍMETRO POSITIVO/.test(h.texto) && /Prueba positiva en la mañana/.test(h.texto),
       'ENTRADA de alguien con incidencias: la pantalla en morado, «TIENE UNA INCIDENCIA» y qué pasó');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('hecho')).backgroundColor) === 'rgb(107, 33, 168)', '…morado (constancia de la incidencia), ya no el verde normal');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_incidencia.png' });
    await p.click('#hecho [data-foto-no]');
    ok(await p.isHidden('#hecho'), '«Ahora no»: se le pedirá su fotografía la próxima vez');
    ok(/TIENE UNA INCIDENCIA/.test(await p.textContent('#tarjeta-ultima')), '«Última credencial leída» también dice su incidencia');

    // ── 4) Vetada: ACCESO NEGADO en rojo, no se registra su entrada y el intento queda en las incidencias ──
    r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00555', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', 'Administración veta a 00555: ' + r.message);
    ok(await alDia(p, `(${fichas}.vetos || []).length === 1`), 'el teléfono recibe el veto');
    const antes = sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00555'");
    h = await leerCon(p, '.cap.ent', '00555');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /PERSONA VETADA: NO PUEDE ENTRAR/.test(h.texto) && /Agresión a un guardia/.test(h.texto) && /No se registró su entrada/.test(h.texto),
       'ENTRADA de alguien vetado: «ACCESO NEGADO» en rojo, el motivo, y no se registra');
    ok(await p.evaluate(() => /rgb\(143, 16, 16\)/.test(getComputedStyle(document.getElementById('hecho')).backgroundColor)), '…la pantalla en rojo');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_vetado.png' });
    ok(await hasta(() => sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo='00555' AND tipo='VETADO'") === '1'), 'el intento queda como incidencia «Intentó entrar estando vetado»');
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00555'") === antes, '…y su entrada NO se registró');
    h = await leerCon(p, '.cap.sal', '00555');
    ok(/SALIDA REGISTRADA/.test(h.texto) && /vetado/.test(h.clase) && /PERSONA VETADA/.test(h.texto), 'su SALIDA sí se registra, en rojo y con el veto a la vista');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00555' AND tipo='salida'") === '1'), '…y llega al servidor');

    // ── 5) Lectura continua (equipo fijo): incidencias en morado (la entrada), vetada en rojo, su foto en el panel y la foto de la primera vez ──
    // 00777 tiene una incidencia y no tiene foto; 00888 ya tiene foto (la tomó otra tableta)
    await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: 'inc-0000000002', incidencia: 'CONDUCTA', detalle: 'Discutió con el guardia', capturado: `${hoy} 05:50:00`, lugar: 'ACCESO', codigo: '00777', origen: 'tarjeta' });
    const jpg = execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString();
    const fd = new FormData(); fd.append('action', 'PERSONA_FOTO'); fd.append('uid', 'fp-0000000088'); fd.append('codigo', '00888');
    fd.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'f.jpg');
    ok((await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json()).status === 'success', 'otra tableta le tomó su foto a 00888');
    ok(await alDia(p, `(${fichas}.inc || []).some(x => x.codigo === '00777') && ${fichas}.fotos['888'] > 0`), 'el teléfono lo sabe');
    await p.evaluate(() => { const x = document.getElementById('hecho'); if (!x.hidden) x.click(); });
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('00777'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /ENTRADA REGISTRADA/.test(x.textContent); }, null, { timeout: 8000 });
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('morado') && /TIENE UNA INCIDENCIA/.test(await p.textContent('#lqr .lqr-p-inc')),
       'lectura continua: con incidencias, en la entrada el panel va en morado con su recuadro');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_continua_incidencia.png' });
    await p.evaluate(() => window.__qr(null));
    await p.waitForSelector('#lqr.modo-foto', { timeout: 6000 });
    ok(/MARIA JOSE/.test(await p.textContent('#lqr .lqr-sub')), 'sin fotografía: la cámara pasa sola a tomarla («FOTOGRAFÍA», su nombre)');
    ok(/Primera vez: mira a la cámara/.test(await p.textContent('#lqr .lqr-estado')), '…el aviso le habla a la persona («Primera vez: mira a la cámara…»)');
    await p.click('#lqr [data-a=foto-tomar]'); await p.waitForSelector('#lqr.congelada');
    ok(/Se guarda sola/.test(await p.textContent('#lqr .lqr-estado')), 'tomada: «Se guarda sola en 4 s» (el equipo fijo no espera a nadie)');
    await p.waitForFunction(() => { const x = document.getElementById('lqr'); return !x.hidden && !x.classList.contains('modo-foto'); }, null, { timeout: 8000 });
    ok(await p.isVisible('#lqr [data-a=salir]'), '…se guardó sola y sigue leyendo');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='777' AND vigente=1") === '1'), 'su fotografía llega al servidor');
    await espera(1500);
    await p.evaluate(u => window.__qr(u), svgQR('00555'));
    await p.waitForFunction(() => /ACCESO NEGADO/.test(document.querySelector('#lqr .lqr-panel').textContent), null, { timeout: 8000 });
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('rojo'), 'vetada: «ACCESO NEGADO» en rojo, sin registrar su entrada');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_continua_vetado.png' });
    await p.evaluate(() => window.__qr(null)); await espera(800);
    await p.evaluate(u => window.__qr(u), svgQR('00888'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /JORGE/.test(x.textContent) && /REGISTRADA/.test(x.textContent); }, null, { timeout: 8000 });
    ok(await p.isVisible('#lqr .lqr-p-foto') && (await p.getAttribute('#lqr .lqr-panel', 'class')).includes('verde'), 'con fotografía: el panel la enseña (verde, sin avisos)');
    await p.screenshot({ path: 'tests/referencia/pantalla/fichas_continua_foto.png' });
    await p.evaluate(() => window.__qr(null));
    // Si nadie toca nada (la tableta sola: «Es tomar QR, tomar la foto»), la foto se toma sola tras contar 3, 2, 1 y se guarda sola
    // a los 4 s: la fila no se detiene
    await p.evaluate(() => window.__qr(null)); await espera(800);
    await p.evaluate(u => window.__qr(u), svgQR('00999'));
    await p.waitForSelector('#lqr.modo-foto', { timeout: 8000 });
    await p.evaluate(() => window.__qr(null));
    const t0 = Date.now();
    await p.waitForFunction(() => { const x = document.getElementById('lqr'); return !x.hidden && !x.classList.contains('modo-foto'); }, null, { timeout: 25000 });
    const seg = (Date.now() - t0) / 1000;
    ok(seg > 5 && seg < 11 && await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='999' AND vigente=1") === '1') &&
       sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00999' AND tipo='entrada'") === '1',
       'si nadie toca nada, la foto se toma sola (cuenta 3, 2, 1) y se guarda sola: a los ' + seg.toFixed(1) + ' s sigue leyendo (la entrada y la foto quedaron)');
    await p.evaluate(u => window.__qr(u), svgQR('00888'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /JORGE/.test(x.textContent); }, null, { timeout: 8000 });
    ok(true, '…y lee a la siguiente persona');
    await p.evaluate(() => window.__qr(null));
    const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
    await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
    await p.mouse.down(); await espera(3400); await p.mouse.up();
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00555' AND tipo='entrada'") === '0', 'la persona vetada nunca quedó registrada como dentro');

    await p.context().close();

    // ── 6) Administración: la lista de vetados y, en «Buscar persona», su fotografía, vetar y quitar el veto ──
    const a = await equipo(b, ses('admin', { rol: 'ADMIN' }), { escritorio: true });
    await a.goto(CDU + 'accesos.html');
    await a.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 6; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await alDia(a, `(${fichas}.vetos || []).length === 1`), 'Administración recibe la ficha');
    await a.waitForSelector('#tarjeta-vetos:not([hidden])', { timeout: 5000 }).catch(() => {});
    ok(/Personas vetadas/.test(await a.textContent('#tarjeta-vetos')) && /PEDRO VEGA CRUZ/.test(await a.textContent('#lista-vetos')) && /Agresión a un guardia/.test(await a.textContent('#lista-vetos')),
       'Administración ve la tarjeta «Personas vetadas» con quién y por qué');
    // Modificar un veto desde la lista (30/12/2026): con un toque, de «sin fecha» a dos días
    const dV = n => { const d = new Date(Date.now() + n * 864e5); return d.toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }); }, dmy = f => f.split('-').reverse().join('/'), CAP = process.env.CA_CAPTURAS;
    ok(/Sin fecha de fin: hasta que se quite/.test(await a.textContent('#lista-vetos')), 'la lista dice que no tiene fecha de fin');
    await a.click('#lista-vetos [data-veto-editar]'); await a.waitForSelector('#v-veto:not([hidden])');
    ok(await a.textContent('#veto-tit') === 'Modificar el veto' && await a.inputValue('#veto-motivo') === 'Agresión a un guardia' && await a.inputValue('#veto-hasta') === '' && /PEDRO VEGA CRUZ/.test(await a.textContent('#veto-quien')) && await a.getAttribute('#veto-dias [data-dias="0"]', 'aria-pressed') === 'true', '«Modificar» abre su veto como está');
    await a.click('#veto-dias [data-dias="2"]'); ok(await a.inputValue('#veto-hasta') === dV(1) && (await a.textContent('#veto-cuando')).includes('ya puede entrar desde el ' + dmy(dV(2))), '«2 días» son hoy y mañana, y dice desde cuándo entra: ' + await a.textContent('#veto-cuando'));
    if (CAP) await a.screenshot({ path: CAP + '/veto-modificar.png' });
    await a.click('#veto-guardar'); await a.waitForSelector('#v-veto', { state: 'hidden' });
    ok(sql("SELECT CONCAT_WS('|', hasta, motivo) FROM personal_vetos WHERE clave='555' AND vigente=1") === dV(1) + '|Agresión a un guardia', 'queda guardado con la fecha nueva');
    ok(await hasta(async () => (await a.textContent('#lista-vetos')).includes('ya puede entrar desde el ' + dmy(dV(2)))) && /modificado hoy/.test(await a.textContent('#lista-vetos')), 'y la lista lo dice: ' + (await a.textContent('#lista-vetos')).replace(/\s+/g, ' ').trim());
    if (CAP) await a.locator('#tarjeta-vetos').screenshot({ path: CAP + '/veto-lista.png' });
    // Desde la persona
    await a.fill('#buscar-q', '555'); await a.press('#buscar-q', 'Enter'); await a.waitForSelector('#per-ficha [data-per-editar-veto]'); if (CAP) await a.screenshot({ path: CAP + '/veto-persona.png' });
    await a.click('#per-ficha [data-per-editar-veto]'); await a.waitForSelector('#v-veto:not([hidden])'); ok(await a.inputValue('#veto-hasta') === dV(1), 'desde la persona, igual'); await a.fill('#veto-hasta', dV(4)); await a.click('#veto-guardar'); await a.waitForSelector('#v-veto', { state: 'hidden' });
    ok(await hasta(async () => (await a.textContent('#per-ficha')).includes('hasta el ' + dmy(dV(4)))) && sql("SELECT hasta FROM personal_vetos WHERE clave='555' AND vigente=1") === dV(4), 'y se puede cambiar otra vez, escribiendo la fecha');
    await a.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    // Del menú a la lista
    await a.goto(CDU + 'index.html'); await a.waitForSelector('#m-vetos:not([hidden])'); await a.click('#m-vetos'); await a.waitForSelector('#lista-vetos [data-veto-editar]'); await a.waitForTimeout(400);
    ok(await a.evaluate(() => { const t = document.getElementById('tarjeta-vetos').getBoundingClientRect(); return t.top >= 0 && t.top < 420; }), '«Vetos» del menú abre la lista hasta arriba');
    await a.setViewportSize({ width: 360, height: 760 }); await a.click('#lista-vetos [data-veto-editar]'); await a.waitForSelector('#v-veto:not([hidden])'); if (CAP) await a.screenshot({ path: CAP + '/veto-telefono.png' });
    ok(await a.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('#v-veto button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), 'en un teléfono nada se sale de lado');
    await a.click('#veto-cancelar'); await a.setViewportSize({ width: 1200, height: 900 });
    await a.fill('#buscar-q', '287'); await a.press('#buscar-q', 'Enter');
    await a.waitForSelector('#v-persona:not([hidden])');
    await a.waitForFunction(() => document.querySelector('#per-ficha [data-per-vetar]') && /Fotografía tomada/.test(document.getElementById('per-ficha').textContent), null, { timeout: 8000 });
    ok(await a.isVisible('#per-ficha img.foto'), '«Buscar persona»: su fotografía, cuándo se tomó y quién');
    await a.click('#per-ficha [data-per-vetar]');
    await a.waitForSelector('#v-veto:not([hidden])');
    ok(await a.textContent('#veto-tit') === 'Negarle el acceso' && await a.inputValue('#veto-motivo') === '', 'uno nuevo empieza en blanco');
    await a.click('#veto-guardar');
    ok(/motivo/.test(await a.textContent('#veto-err')), 'vetar sin motivo: lo pide');
    await a.fill('#veto-motivo', 'Ingresó objetos prohibidos');
    await a.click('#veto-guardar');
    await a.waitForSelector('#v-veto', { state: 'hidden' });
    ok(await hasta(() => sql("SELECT motivo FROM personal_vetos WHERE clave='287' AND vigente=1") === 'Ingresó objetos prohibidos'), 'Administración veta desde «Buscar persona»');
    await a.waitForFunction(() => /PERSONA VETADA/.test(document.getElementById('per-ficha').textContent), null, { timeout: 8000 });
    await a.screenshot({ path: 'tests/referencia/pantalla/fichas_persona_vetada.png' });
    await a.click('#per-ficha [data-per-quitar-veto]');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_vetos WHERE clave='287' AND vigente=1") === '0'), '…y quita el veto');
    await a.waitForFunction(() => document.querySelector('#per-ficha [data-per-quitar-foto]'), null, { timeout: 8000 });
    await a.click('#per-ficha [data-per-quitar-foto]');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287' AND vigente=1") === '0'), '«Quitar la fotografía» (una mal tomada): se le pedirá otra');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
