// LAL: Administración AVBA registra entradas y salidas igual que la cuenta del guardia (regla tarjeta.registraAdministracion; cuidado 56).
// Pedido del usuario: «Desde la cuenta de administrador de AVBA también debo poder registrar entradas y salidas, tal cual como lo haría un control
// de accesos. Recuerda que hay distintas condiciones».
//  1) El servidor: Administración sí; el administrador de la planta, no; «Dar salida» sigue igual; con la regla apagada, sólo el guardia.
//  2) La pantalla: INICIAR ESCANEO, ENTRADA, SALIDA, INCIDENCIA y OBSERVACIÓN; la cámara no se abre sola ni cambia lo que recuerda la tableta.
//  3) Las mismas condiciones que el guardia: entra, sale, repetida, sin documentos, vetada, fuera de la base, corregir con un toque.
//  4) De una en una (ENTRADA y SALIDA), escribiendo el ID. 5) Sin internet. 6) El guardia, en la misma tableta, como siempre.
// Contra la planta LAL con sus reglas de verdad (plantas.sh); la cámara se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { listaTipica } = require('./lista_tipica.js');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', REGLAS = '/tmp/ca-plantas/controlaccesos-lal/api/plantas/lal.json', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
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
async function equipo(b, rol, usuario, nombre, { ancho = 800, alto = 1280, modo, sinCamara } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 900, hasTouch: ancho < 900, timezoneId: 'America/Mexico_City' });
  await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {               // la credencial vista dos veces: 2 s en lugar de 5 minutos
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.entradaSalidaSeg = 2; await rt.fulfill({ response: resp, json: j }); } catch (e) { rt.abort().catch(() => {}); } });
  await ctx.addInitScript(([s, modo, sin]) => {
    if (sin) sessionStorage.setItem('sin-camara', '1');
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); if (modo !== undefined && modo !== null) localStorage.setItem('ca_lal_accesos_modo_equipo', JSON.stringify(modo)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 2500;
  }, [{ token: 'tok-' + usuario, rol, usuario, nombre, turno: '', modo: '', llave_envio: llave(usuario), expira: '2099-01-01 00:00:00' }, modo, sinCamara]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(LAL + 'accesos.html');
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
  const b = await chromium.launch(), original = fs.readFileSync(REGLAS, 'utf8');
  try {
    const ids = [];                                                          // directo en la base: a mano sólo se agrega en «Personal por empresa» (cuidado 61)
    for (const nombre of ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA OCHOA MIRELES', 'PEDRO VEGA CRUZ', 'NORMA ISELA TREVIÑO GARZA', 'JORGE ALBERTO CANTU SALAZAR', 'ANA PAULINA ESCOBEDO RIVAS']) {
      const id = String(20001 + ids.length); ids.push(id);
      sql(`INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('${id}', '${id}', '${nombre}', 'MONTAJES DEL GOLFO', 'AYUDANTE', NOW(), NOW(), 'PRUEBA')`);
    }
    const [P1, P2, P3, P4, P5, P6] = ids;
    ok(sql('SELECT COUNT(*) FROM personal') === '6', 'seis personas en la base: ' + ids.join(', '));
    await listaTipica(LAL);
    await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios de Prueba', usuario: 'andamios.prueba', password: 'proveedor-123' });
    const prov = (await post('LOGIN', '', { usuario: 'andamios.prueba', password: 'proveedor-123' })).token;
    const doc = await post('DOC_PERSONA_GUARDAR', prov, { nombre: 'Julián Mercado Sifuentes', puesto: 'Andamiero' });
    const veto = await post('VETO_AGREGAR', 'tok-admin', { codigo: P6, motivo: 'Agresión a un guardia' });
    ok(doc.persona && doc.persona.carnet === 'LAL-0001' && veto.status === 'success', 'una sin sus documentos (LAL-0001) y una vetada');

    // ══ 1) El servidor ══
    let r = await reg('tok-admin', { tipo: 'entrada', codigo: P5, lugar: 'OTRO LADO' });
    ok(r.status === 'success' && ultimo(P5) === 'entrada|ACCESO|admin|tarjeta', 'Administración registra una entrada, en el acceso y a su nombre: ' + ultimo(P5));
    r = await reg('tok-admin', { tipo: 'salida', codigo: P5, modo_equipo: 'A' }); ok(r.status === 'success' && regs(P5) === 'entrada,salida', '…y su salida');
    r = await reg('tok-planta', { tipo: 'entrada', codigo: P5 }); ok(r.codigo === 'SOLO_GUARDIA' && /Administración AVBA/.test(r.message), 'el administrador de la planta, no: ' + r.message);
    r = await reg('tok-cliente', { tipo: 'entrada', codigo: P5 }); ok(r.status === 'error' && regs(P5) === 'entrada,salida', 'ni el cliente');
    await reg('tok-punto1', { tipo: 'entrada', codigo: P5 });
    r = await post('ACCESOS_DAR_SALIDA', 'tok-admin', { id: P5 });
    ok(r.status === 'success' && ultimo(P5) === 'salida|ADMINISTRACION|admin|admin', '«Dar salida» sigue marcada como de Administración: ' + ultimo(P5) + ' ' + (r.message || ''));
    const sin = JSON.parse(original); sin.tarjeta.registraAdministracion = false; fs.writeFileSync(REGLAS, JSON.stringify(sin));
    r = await reg('tok-admin', { tipo: 'entrada', codigo: P5 }); fs.writeFileSync(REGLAS, original);
    ok(r.codigo === 'SOLO_GUARDIA', 'con la regla apagada, sólo el guardia');

    // ══ 2) La pantalla ══ (en una tableta que el guardia dejó en ENTRADA Y SALIDA)
    const A = await equipo(b, 'ADMIN', 'admin', 'ADMINISTRACION', { modo: 'A' }), p = A.p;
    await p.waitForSelector('#btn-carril-auto:visible', { timeout: 12000 });
    const BOT = ['#btn-carril-auto', '.cap.ent', '.cap.sal', '.cap.inc', '.cap.obs', '#btn-validar'], NO = ['#nota-solo-guardia', '.cap.tmpe', '.cap.tmps', '#btn-carril-ent', '#btn-carril-sal', '#fijo-modo'];
    ok((await seVen(p, BOT)).length === BOT.length && /INICIAR ESCANEO/.test(await txt(p, '#btn-carril-auto')), 'INICIAR ESCANEO, ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN y VALIDAR: ' + (await seVen(p, BOT)).join(' '));
    ok(!(await seVen(p, NO)).length, 'sin el aviso de «sólo el guardia», sin temporales ni «Cómo registra este equipo»: ' + (await seVen(p, NO)).join(' '));
    await espera(3500); ok(await p.isHidden('#lqr') && !await p.evaluate(() => window.__cam.abierta), 'la cámara no se abre sola: puede entrar a revisar');
    if (CAP) await p.screenshot({ path: CAP + '/admin_registra.png' });

    // ══ 3) Las mismas condiciones que el guardia ══
    await p.click('#btn-carril-auto'); await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    ok(/^ENTRADA Y SALIDA/.test(await txt(p, '#lqr .lqr-tit')), 'un toque y se abre la cámara: ENTRADA Y SALIDA');
    let x = await pasar(p, P1);
    ok(x.clase === 'verde' && /ENTRADA REGISTRADA/.test(x.texto) && /RAMIRO/.test(x.texto) && !x.botones.length, 'pasa su QR: ENTRADA en verde, sin nada que tocar (cuidado 59)');
    if (CAP) await p.screenshot({ path: CAP + '/admin_registra_entrada.png' });
    ok(await hasta(() => ultimo(P1) === 'entrada|ACCESO|admin|tarjeta'), 'queda a nombre de Administración: ' + ultimo(P1));
    x = await pasar(p, 'LAL-0001'); ok(x.clase === 'rojo' && /NO AUTORIZADO PARA ENTRAR/.test(x.texto) && regs('00001') === '', 'sin sus documentos: rojo, no se registra');
    x = await pasar(p, P6); ok(x.clase === 'rojo' && /NO AUTORIZADO PARA ENTRAR/.test(x.texto) && regs(P6) === '', 'vetada: rojo, no se registra');
    x = await pasar(p, '29999'); ok(x.clase === 'rojo' && /NO AUTORIZADO PARA ENTRAR/.test(x.texto) && regs('29999') === '', 'no está en la base: rojo, no se registra');
    x = await pasar(p, P1); ok(x.clase === 'azul' && /SALIDA REGISTRADA/.test(x.texto) && await hasta(() => regs(P1) === 'entrada,salida'), 'vuelve a pasar: SALIDA en azul');
    x = await pasar(p, P2); ok(/ENTRADA REGISTRADA/.test(x.texto), 'otra persona: ENTRADA…');
    await hasta(() => regs(P2) === 'entrada'); await espera(6600); x = await pasar(p, P2);
    ok(x.clase === 'azul' && await hasta(() => regs(P2) === 'entrada,salida'), '…y al volver a pasar su QR, su SALIDA');
    // Sin internet
    await A.ctx.setOffline(true); x = await pasar(p, P3); ok(/ENTRADA REGISTRADA/.test(x.texto) && /Sin internet/.test(x.texto), 'sin internet: ENTRADA, con la copia del equipo');
    await A.ctx.setOffline(false); ok(await hasta(() => ultimo(P3) === 'entrada|ACCESO|admin|tarjeta', 40000), '…y llega sola al volver la señal: ' + ultimo(P3));
    await salir(p); await espera(4500);
    ok(await p.isHidden('#lqr') && (await seVen(p, BOT)).length === BOT.length, 'al cerrar la cámara regresa a sus botones y no se vuelve a abrir sola');
    ok(await p.evaluate(() => localStorage.getItem('ca_lal_accesos_modo_equipo')) === '"A"', 'la tableta sigue recordando lo del guardia');

    // ══ 4) De una en una, escribiendo el ID ══
    await p.click('.cap.ent'); await p.waitForSelector('#lqr:not([hidden])'); await p.click('#lqr [data-a=escribir]');
    await p.fill('#lqr input', P4); await p.keyboard.press('Enter'); await p.waitForSelector('#hecho:not([hidden])', { timeout: 9000 });
    ok(/ENTRADA/.test(await txt(p, '#hecho')) && await hasta(() => ultimo(P4) === 'entrada|ACCESO|admin|manual'), 'ENTRADA escribiendo el ID: ' + ultimo(P4));
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 12000 });
    // Viendo un turno anterior, escanear regresa al de ahora
    await p.click('#t-ant'); await p.waitForSelector('#aviso-dia:visible'); await p.click('#btn-carril-auto'); await p.waitForSelector('#lqr:not([hidden])');
    ok(await p.evaluate(() => document.getElementById('aviso-dia').hidden), 'viendo un turno anterior, escanear regresa al turno en curso'); await salir(p);
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · '));

    // ══ 6) El guardia, en la misma tableta ══
    await p.evaluate(s => localStorage.setItem('ca_lal_sesion', JSON.stringify(s)), { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: '', modo: '', llave_envio: llave('punto1'), expira: '2099-01-01 00:00:00' });
    await p.reload(); await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    ok(/^ENTRADA Y SALIDA/.test(await txt(p, '#lqr .lqr-tit')), 'entra el guardia: su cámara se abre sola, como siempre');
    await salir(p); await p.waitForSelector('#lqr:not([hidden])', { timeout: 12000 }); ok(true, '…y vuelve sola');
    await A.ctx.close();
    const G = await equipo(b, 'ACCESOS', 'punto2', 'CASETA PUNTO 2', { modo: '' }); await G.p.waitForSelector('#btn-carril-auto:visible');
    ok((await seVen(G.p, ['.cap.ent', '.cap.sal', '#btn-validar', '.cap.tmpe'])).length === 0 && (await seVen(G.p, ['.cap.inc', '.cap.obs'])).length === 2, 'su pantalla sencilla, igual'); await G.ctx.close();

    // El administrador de la planta: igual que antes. Y Administración en una computadora sin cámara
    const L = await equipo(b, 'PLANTA', 'planta', 'ADMINISTRADOR DE PLANTA', { ancho: 1200, alto: 900 }); await L.p.waitForSelector('#nota-solo-guardia:visible');
    ok(!(await seVen(L.p, ['.cap.ent', '.cap.sal', '#tarjeta-fijo'])).length, 'el administrador de la planta no registra: ' + await txt(L.p, '#nota-solo-guardia')); await L.ctx.close();
    const C = await equipo(b, 'ADMIN', 'admin', 'ADMINISTRACION', { ancho: 1200, alto: 900, sinCamara: true }), c = C.p;
    await c.waitForSelector('.cap.ent:visible'); if (CAP) await c.screenshot({ path: CAP + '/admin_registra_pc.png' });
    await c.click('.cap.sal'); await c.waitForSelector('#lqr:not([hidden])'); await c.waitForTimeout(500);
    await c.click('#lqr [data-a=escribir]').catch(() => {}); await c.fill('#lqr input', P4); await c.keyboard.press('Enter');
    ok(await hasta(() => regs(P4) === 'entrada,salida'), 'en una computadora sin cámara: SALIDA escribiendo el ID');
    ok(!c.errores.length, 'sin errores en la página: ' + c.errores.join(' · ')); await C.ctx.close();
    const F = await equipo(b, 'ADMIN', 'admin', 'ADMINISTRACION', { ancho: 360, alto: 740 }); await F.p.waitForSelector('#btn-carril-auto:visible');
    ok(await F.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'en un teléfono nada se sale de lado'); if (CAP) await F.p.screenshot({ path: CAP + '/admin_registra_telefono.png' }); await F.ctx.close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e.message).slice(0, 900)); }
  finally { fs.writeFileSync(REGLAS, original); await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
