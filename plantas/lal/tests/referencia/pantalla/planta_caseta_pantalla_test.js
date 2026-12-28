// LAL: EL ADMINISTRADOR DE LA PLANTA QUE TAMBIÉN ES LA CASETA (la casilla de Cuentas; regla cuentaCaseta; cuidado 58). Pedido del usuario, para las
// cuentas de la caseta: «ellos podrán autorizar accesos o negarlos así como ver las estadísticas, algo como administrador de planta».
//  1) Cuentas: la casilla, sólo para el administrador de la planta; pasar a un guardia a este perfil conserva su contraseña.
//  2) El servidor: registra, autoriza en la caseta y administra la base; sin la casilla, sigue sin registrar.
//  3) El menú: primero la caseta, luego su gente y el tablero.  4) La caseta: escanea, y la cámara se abre y vuelve sola como la del guardia.
// Contra la planta LAL con sus reglas de verdad (plantas.sh); la cámara se simula. Personas y cuentas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', REGLAS = '/tmp/ca-plantas/controlaccesos-lal/api/plantas/lal.json', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
let nUid = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++nUid).padStart(5, '0')}`;
const hace = min => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const regs = c => sql(`SELECT GROUP_CONCAT(tipo ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${c}'`).replace('NULL', '');
const ultimo = c => sql(`SELECT CONCAT(tipo, '|', lugar, '|', usuario, '|', origen) FROM accesos_registros WHERE codigo='${c}' ORDER BY capturado DESC, id DESC LIMIT 1`);
const reg = (tok, d) => post('ACCESO_REGISTRAR', tok, { uid: uid('srv'), capturado: hace(0), lugar: 'ACCESO', origen: 'tarjeta', ...d });

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d'); window.__cam = { img: null, abierta: 0 };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    const i = window.__cam.img; if (i) { g.fillStyle = '#fff'; g.fillRect(198, 768, 324, 324); g.drawImage(i, 220, 790, 280, 280); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
    window.__cam.abierta++; if (sessionStorage.getItem('sin-camara')) throw Object.assign(new Error('sin cámara'), { name: 'NotFoundError' }); return lienzo.captureStream(15); };
}
async function equipo(b, sesion, { ancho = 800, alto = 1280, modo, sinCamara, pagina = 'accesos.html' } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 900, hasTouch: ancho < 900, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {               // la credencial vista dos veces: 2 s en lugar de 5 minutos
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.entradaSalidaSeg = 2; await rt.fulfill({ response: resp, json: j }); } catch (e) { rt.abort().catch(() => {}); } });
  await ctx.addInitScript(([s, modo, sin]) => {
    if (sin) sessionStorage.setItem('sin-camara', '1');
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); if (modo !== undefined && modo !== null) localStorage.setItem('ca_lal_accesos_modo_equipo', JSON.stringify(modo)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 2500;
  }, [sesion, modo, sinCamara]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(LAL + pagina); if (pagina !== 'accesos.html') return { ctx, p };
  await p.waitForFunction(() => !!window.jsQR && !!JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'), null, { timeout: 12000 });
  await p.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 6; }, null, { timeout: 12000 });
  return { ctx, p };
}
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const panel = p => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden ? null : { clase: x.className.replace('lqr-panel ', '').replace('con-acc', '').trim(), texto: x.textContent.replace(/\s+/g, ' '), botones: [...x.querySelectorAll('[data-accion]')].map(b => b.textContent) }; });
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
async function pasar(p, qr, re = 'REGISTRADA|NO AUTORIZADO') {
  await sinPanel(p); await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await esperaPanel(p, re); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const otraVez = () => espera(6600);                                             // la misma credencial, hasta que la cámara dejó de verla 6 s
async function salir(p) {
  await sinPanel(p); const c = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await p.mouse.down(); await espera(2600); await p.mouse.up();
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
}
const seVen = (p, l) => p.evaluate(l => l.filter(s => { const e = document.querySelector(s); return e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden'; }), l);

(async () => {
  const b = await chromium.launch(), original = fs.readFileSync(REGLAS, 'utf8'), CLAVE = 'clave-simple-1';
  const entra = async (u, c) => { const { status, message, ...s } = await post('LOGIN', '', { usuario: u, password: c, dispositivo_desc: 'prueba' }); return status === 'success' ? s : { error: message }; };
  try {
    let r = await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', correos: 'obra@montajes-demo.com' }); const M = sql('SELECT clave FROM base_empresas LIMIT 1'), id = {};
    for (const [k, nombre, apto, nota] of [['ramiro', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'SI', ''], ['lucia', 'LUCIA FERNANDA OCHOA MIRELES', 'NO', 'Falta su examen médico'], ['pedro', 'PEDRO VEGA CRUZ', 'SI', ''], ['ana', 'ANA PAULINA ESCOBEDO RIVAS', 'SI', ''], ['norma', 'NORMA ISELA TREVIÑO GARZA', 'SI', ''], ['jorge', 'JORGE ALBERTO CANTU SALAZAR', 'SI', '']]) {
      await post('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: M, nombre, apto, nota }); id[k] = sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`); }
    const cuentas = async () => (await post('CUENTAS_LISTAR', 'tok-admin', {})).cuentas, una = async u => (await cuentas()).find(c => c.usuario === u);

    // ══ 1) Cuentas ══
    r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'porton', nombre: 'Caseta de prueba', rol: 'PLANTA', password: CLAVE, caseta: 1 }); ok(r.status === 'success' && /como la caseta/.test(r.message), 'se crea la cuenta: ' + r.message);
    r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'solocliente', nombre: 'Cliente de prueba', rol: 'CLIENTE', password: CLAVE, caseta: 1 }); ok(r.status === 'success' && !(await una('solocliente')).caseta, 'a otro perfil no se le puede marcar');
    ok((await una('porton')).caseta === true && !(await una('planta')).caseta, 'la lista dice cuál lo es');
    r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'garita', nombre: 'Garita de prueba', rol: 'ACCESOS', password: CLAVE, turno: 'R' }); const g = await una('garita'), antes = await entra('garita', CLAVE);
    r = await post('CUENTA_EDITAR', 'tok-admin', { id: g.id, nombre: 'Garita de prueba', rol: 'PLANTA', caseta: 1 }); ok(r.status === 'success', 'un guardia pasa a este perfil: ' + r.message);
    ok((await post('SESION', antes.token, {})).codigo === 'SIN_SESION', 'su sesión de antes se cierra'); let s = await entra('garita', CLAVE); ok(s.rol === 'PLANTA' && s.caseta === true && !!s.llave_envio, '…y entra con su misma contraseña, ya con el nivel nuevo');
    r = await post('CUENTA_EDITAR', 'tok-admin', { id: g.id, nombre: 'Garita principal' }); ok((await una('garita')).caseta === true, 'cambiarle el nombre no se la quita');
    r = await post('CUENTA_EDITAR', 'tok-admin', { id: g.id, rol: 'CLIENTE' }); ok((await una('garita')).caseta === false && sql('SELECT COUNT(*) FROM cuentas_caseta') === '1', 'si cambia de perfil, se le quita sola');
    ok((await post('CUENTA_CREAR', 'tok-planta', { usuario: 'otra.mas', nombre: 'X Y', rol: 'PLANTA', password: CLAVE, caseta: 1 })).status === 'error', 'sólo Administración AVBA la marca');

    // ══ 2) El servidor ══
    s = await entra('porton', CLAVE); const T = s.token;
    r = await reg(T, { tipo: 'entrada', codigo: id.jorge, lugar: 'OTRO' }); ok(r.status === 'success' && ultimo(id.jorge) === 'entrada|ACCESO|porton|tarjeta', 'registra una entrada, en el acceso: ' + ultimo(id.jorge));
    r = await reg('tok-planta', { tipo: 'salida', codigo: id.jorge }); ok(r.codigo === 'SOLO_GUARDIA', 'el administrador de la planta sin la casilla sigue sin registrar');
    r = await post('CASETA_APTO', T, { codigo: id.jorge, apto: 'NO', motivo: 'Prueba' }); ok(r.status === 'success', 'niega desde la caseta'); r = await post('CASETA_APTO', T, { codigo: id.jorge, apto: 'SI', password: CLAVE }); ok(r.status === 'success', '…y autoriza con su contraseña');
    r = await post('BASE_PERSONA_GUARDAR', T, { empresa: M, nombre: 'Teresa Guzmán Olvera', apto: 'SI' }); ok(r.status === 'success', 'agrega gente a la base, como el administrador de la planta');
    r = await post('BASE_EMPRESAS', T, {}); ok(r.status === 'success' && r.empresas.length === 1, '…y la ve por empresa');
    r = await (await fetch(LAL + 'api/index.php?action=TABLERO&token=' + T, { headers: { Authorization: 'Bearer ' + T } })).json(); ok(r.status === 'success', 'y el tablero: ' + (r.message || 'bien'));
    r = await post('CUENTAS_LISTAR', T, {}); ok(r.status === 'error', 'las cuentas, no: son de Administración AVBA');
    const sin = JSON.parse(original); sin.cuentaCaseta = false; fs.writeFileSync(REGLAS, JSON.stringify(sin)); r = await reg(T, { tipo: 'salida', codigo: id.jorge }); fs.writeFileSync(REGLAS, original); ok(r.codigo === 'SOLO_GUARDIA', 'con la regla apagada no registra');

    // ══ 3) El menú ══
    let q = await equipo(b, s, { pagina: 'index.html' }), p = q.p; await p.waitForSelector('#m-base-empresas:visible', { timeout: 12000 }); await espera(500);
    const mos = await p.$$eval('#m-tablero', l => [...l[0].parentNode.children].filter(e => e.offsetParent).map(e => (e.querySelector('b') || {}).textContent));
    ok(mos.slice(0, 4).join('|') === 'Caseta: entradas y salidas|Contratistas y sus documentos|Personal por empresa|Tablero', 'primero la caseta, luego los documentos, quien entra sin ellos y el tablero: ' + mos.join(' · ')); if (CAP) await p.screenshot({ path: CAP + '/planta_caseta_menu.png' });
    await p.click('#m-tablero'); await p.waitForURL('**/tablero.html'); await espera(1500); ok(/tablero\.html/.test(p.url()) && !p.errores.length, 'el tablero abre'); if (CAP) await p.screenshot({ path: CAP + '/planta_caseta_tablero.png' });
    await p.goto(LAL + 'base-empresas.html'); await p.waitForFunction(() => /Montajes Demo/i.test(document.body.textContent), null, { timeout: 9000 }); ok(true, 'y «Personal por empresa»'); await q.ctx.close();

    // ══ 4) La caseta ══
    q = await equipo(b, s); p = q.p; await p.waitForSelector('#btn-carril-auto:visible', { timeout: 12000 }); await espera(2500);
    ok(await p.isHidden('#lqr'), 'en un equipo nuevo la cámara no se abre sola'); if (CAP) await p.screenshot({ path: CAP + '/planta_caseta.png' });
    await p.click('#btn-carril-auto'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    let x = await pasar(p, id.ramiro); ok(x.clase === 'verde' && !x.botones.length && await hasta(() => ultimo(id.ramiro) === 'entrada|ACCESO|porton|tarjeta'), 'INICIAR ESCANEO: pasa su QR y queda su entrada: ' + ultimo(id.ramiro));
    x = await pasar(p, id.lucia); ok(x.clase === 'rojo' && /NO AUTORIZADO PARA ENTRAR/.test(x.texto) && !x.botones.length && regs(id.lucia) === '', 'no apta: rojo, sin botones (cuidado 59)');
    await salir(p); await p.fill('#buscar-q', id.lucia); await p.press('#buscar-q', 'Enter'); await p.click('#per-ficha [data-aut=SI]', { timeout: 9000 }); await p.fill('#aut-pass', CLAVE); await p.click('#aut-ok');
    await p.waitForSelector('#per-ficha [data-aut=NO]', { timeout: 9000 }); await p.click('#per-cerrar'); ok(regs(id.lucia) === '', 'la autoriza en «Buscar persona», con su contraseña'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 20000 }); ok(true, '…la cámara vuelve sola, como la del guardia');
    x = await pasar(p, id.lucia); ok(x.clase === 'verde' && await hasta(() => regs(id.lucia) === 'entrada'), '…y ahora sí entra');
    await q.ctx.setOffline(true); x = await pasar(p, id.pedro); ok(/ENTRADA REGISTRADA/.test(x.texto), 'sin internet registra con la copia…'); await q.ctx.setOffline(false); ok(await hasta(() => regs(id.pedro) === 'entrada', 40000), '…y llega sola');
    await p.reload(); await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 }); ok(true, 'al recargar la página la cámara se abre sola: la tableta recuerda');
    await salir(p); ok((await seVen(p, ['.cap.ent', '.cap.sal', '.cap.inc', '.cap.obs', '#t-ant'])).length === 5, 'al salir están los botones y puede ver turnos anteriores');
    await p.click('#atras'); await p.waitForURL('**/index.html'); ok(true, 'y regresa a su menú sin cerrar sesión'); ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await q.ctx.close();
    // El administrador de la planta de siempre
    q = await equipo(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'PLANTA', turno: '', modo: '', expira: '2099-01-01 00:00:00' }, { modo: 'A' }); await q.p.waitForSelector('#nota-solo-guardia:visible', { timeout: 12000 }); await espera(2500);
    ok(await q.p.isHidden('#lqr') && !(await seVen(q.p, ['#btn-carril-auto', '.cap.ent'])).length, 'el administrador de la planta sin la casilla: su pantalla de siempre, sin escanear'); await q.ctx.close();

    // ══ La casilla en Cuentas ══
    q = await equipo(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMIN', expira: '2099-01-01 00:00:00', plantas: [] }, { ancho: 1200, alto: 900, pagina: 'cuentas.html' }); p = q.p;
    const cta = async u => { const c = await una(u); await p.click(`.cuenta[data-id="${c.id}"] [data-editar]`); }; await p.waitForSelector('[data-caseta]', { timeout: 9000 });
    await cta('porton'); ok(await p.isVisible('#campo-caseta') && await p.isChecked('#c-caseta'), 'Cuentas: la casilla sale marcada'); await p.selectOption('#c-rol', 'CLIENTE'); ok(!await p.isVisible('#campo-caseta'), '…y con otro perfil no sale');
    await p.click('#b-cancelar'); await cta('planta'); ok(await p.isVisible('#campo-caseta') && !await p.isChecked('#c-caseta'), 'la del administrador de siempre, sin marcar'); await p.check('#c-caseta'); await p.click('#b-guardar');
    ok(await hasta(async () => (await una('planta')).caseta === true), 'se marca desde ahí'); ok(!p.errores.length, 'sin errores: ' + p.errores.join(' · ')); await q.ctx.close();
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  fs.writeFileSync(REGLAS, original); await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN'); process.exit(fallas ? 1 : 0);
})();
