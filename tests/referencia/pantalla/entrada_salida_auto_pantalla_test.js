// TMZ: la MISMA tableta registra las entradas y las salidas (regla tarjeta.entradaSalidaAuto de api/plantas/tmz.json; cuidado 52).
// Pedido del usuario: «Necesito que en TMZ la misma tablet funcione para entradas y salidas, ya que va a haber menos personal. Si alguien
// ya checó entrada, se debe marcar como salida la próxima vez que escanee, y así en la misma hacemos la doble gestión».
//  1) «Lectura continua» → «ENTRADA Y SALIDA» (o «Cómo registra este equipo»): la cámara se queda abierta y la tableta lo recuerda.
//  2) Entra (verde), sale (azul, con lo que estuvo dentro), vuelve a entrar; con el turno del reloj, no con el del guardia.
//  3) La misma credencial vista dos veces en 5 minutos no lo saca: amarillo «ENTRADA YA REGISTRADA» con el botón «Registrar mi SALIDA».
//  4) El turno de noche que entró hace 12 h: salida. Quien no pasó su credencial al salir ayer (17 h): entrada.
//  5) A quien se le niega la entrada, siempre en rojo (nunca se le marca salida); si está adentro, su salida sí se registra.
//  6) Corregir con un toque: «Sigo ADENTRO», «Voy ENTRANDO», «Voy de SALIDA»; el que no puede entrar no entra por ahí.
//  7) Sin internet, con la copia del equipo; al volver la señal llega todo en orden.
//  8) Los demás botones siguen a la mano y la cámara vuelve sola sólo cuando nadie usa el equipo. Quitarlo pide la contraseña.
//  9) Lo que se borra de la lista ya no cuenta. 10) El servidor. 11) CDU y ATC sin cambios.
// Con las TRES plantas (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh); la cámara se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const TMZ = B + 'controlaccesos-tmz/', CDU = B + 'controlaccesos-cdu/', ATC = B + 'controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (planta, accion, tok, payload = {}) => (await fetch(planta + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const QRS = {};
const svgQR = t => QRS[t] || (QRS[t] = 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64'));
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
let nUid = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++nUid).padStart(5, '0')}`;
/** La hora de la planta, hace tantos minutos */
const hace = min => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const sumarDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const turnoReloj = cap => { const f = cap.slice(0, 10), m = +cap.slice(11, 13) * 60 + +cap.slice(14, 16); return m >= 330 && m < 1050 ? f + '-D' : m >= 1050 ? f + '-N' : sumarDias(f, -1) + '-N'; };
const regs = codigo => sql(`SELECT GROUP_CONCAT(tipo ORDER BY capturado, id SEPARATOR ',') FROM accesos_registros WHERE codigo='${codigo}'`).replace('NULL', '');
const ultimo = codigo => sql(`SELECT CONCAT(tipo, '|', turno_fecha, '-', turno, '|', usuario) FROM accesos_registros WHERE codigo='${codigo}' ORDER BY capturado DESC, id DESC LIMIT 1`);
/** Otra cuenta ya le registró su entrada hace tantos minutos */
const entroHace = async (codigo, min) => (await post(TMZ, 'ACCESO_REGISTRAR', 'tok-punto2', { uid: uid('previa'), tipo: 'entrada', capturado: hace(min), lugar: 'ACCESO', codigo, origen: 'tarjeta', modo_equipo: '' })).status;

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
/** Una tableta con la sesión de esa cuenta. min: los minutos de la regla entradaSalidaMin (sin él, la del servidor: 5) */
async function tableta(b, planta, pref, sesion, { min, ancho = 800, alto = 1280 } = {}) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  if (min) await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {
    try { const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.entradaSalidaMin = min; await rt.fulfill({ response: resp, json: j }); } catch (e) { rt.abort().catch(() => {}); }
  });
  await ctx.addInitScript(([k, s]) => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    window.CA_FIJO_VUELVE_MS = 3000;
  }, [pref + 'sesion', sesion]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(planta + 'accesos.html');
  if (planta === ATC) { await p.waitForSelector('.cap.ent'); await espera(1500); return { ctx, p }; }     // (sin la app, no hay lector)
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'); return !!x; } catch (e) { return false; } }, null, { timeout: 10000 });
  await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
  return { ctx, p };
}
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const panel = p => p.evaluate(() => {
  const x = document.querySelector('#lqr .lqr-panel'); if (!x || x.hidden) return null;
  const bs = [...x.querySelectorAll('[data-accion]')], alto = innerHeight;
  // Lo que se encima: cada renglón contra la pregunta y sus botones (lo que queda detrás de su fondo, en un teléfono chico, no se ve)
  const caja = e => e.getBoundingClientRect(), acc = x.querySelector('.lqr-p-acc');
  const encima = acc ? [...x.querySelectorAll('.lqr-p-nom,.lqr-p-emp,.lqr-p-lin li,.lqr-p-sinpm')].filter(e => { const r = caja(e), a = caja(acc); return r.bottom > a.top + 2 && r.top < a.bottom - 2; }).map(e => e.textContent) : [];
  return { encima, clase: x.className.replace('lqr-panel ', '').replace('con-acc', '').trim(), texto: x.textContent.replace(/\s+/g, ' '), botones: bs.map(b => b.textContent),
           aLaVista: bs.every(b => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.bottom <= alto && (e === b || b.contains(e)); }) };
});
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });
const sinPanel = p => p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 12000 });
/** Enseña su QR hasta que sale el resultado y lo baja. Responde el resultado */
async function pasar(p, qr, re = 'REGISTRAD|NEGADO|ADENTRO') {
  await sinPanel(p);
  await p.evaluate(u => window.__qr(u), svgQR(qr));
  try { await esperaPanel(p, re); } finally { await p.evaluate(() => window.__qr(null)); }
  return panel(p);
}
const tocar = (p, id) => p.click(`#lqr .lqr-panel [data-accion="${id}"]`, { timeout: 4000 });
/** La misma credencial se vuelve a leer hasta que la cámara dejó de verla 6 s */
const otraVez = async (p, ms = 6600) => { await espera(ms); };
async function salirDeLaCamara(p) {
  await sinPanel(p);
  const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
  await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
  await p.mouse.down(); await espera(2600); await p.mouse.up();
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de TMZ: personas inventadas (sus IDs los pone el sistema, del 30001) y una del control documental, sin documentos ──
    const ids = [];
    for (const nombre of ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA OCHOA MIRELES', 'PEDRO VEGA CRUZ', 'NORMA ISELA TREVIÑO GARZA', 'JORGE ALBERTO CANTU SALAZAR', 'ANA PAULINA ESCOBEDO RIVAS', 'TOMAS ARRIAGA LEDEZMA', 'ELISA CORONADO PRUNEDA', 'SERGIO ALAN MONTEMAYOR RICO']) {
      const r = await post(TMZ, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
      if (r.status !== 'success') ok(false, 'en la base: ' + JSON.stringify(r));
      ids.push(sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`));
    }
    const [P1, P2, P3, P4, P5, P6, P7, P8, P9] = ids;
    ok(ids.every((x, i) => x === String(30001 + i)), 'nueve personas en la base de TMZ: ' + ids.join(', '));
    await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
    const emp = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios de Prueba', usuario: 'andamios.prueba', password: 'proveedor-123' });
    const prov = (await post(TMZ, 'LOGIN', '', { usuario: 'andamios.prueba', password: 'proveedor-123' })).token;
    const doc = await post(TMZ, 'DOC_PERSONA_GUARDAR', prov, { nombre: 'Julián Mercado Sifuentes', puesto: 'Andamiero' });
    ok(emp.status === 'success' && doc.persona && doc.persona.carnet === 'TMZ-0001', 'y una del control documental sin sus documentos: TMZ-0001 (no puede entrar)');

    // El guardia, en el turno contrario al del reloj: así se ve con cuál turno llega cada registro
    const RELOJ = () => turnoReloj(hace(0)), T_GUARDIA = RELOJ().endsWith('-D') ? 'N' : 'D';
    sql(`UPDATE usuarios SET turno = '${T_GUARDIA}', modo = NULL WHERE usuario = 'punto1'`);
    const S1 = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: T_GUARDIA, modo: '', llave_envio: llave('punto1') };

    // ══ 1) Elegirlo ══
    const T = await tableta(b, TMZ, 'ca_tmz_', S1, { min: 0.03 });          // (para probar rápido: 2 s en lugar de 5 minutos)
    const p = T.p;
    await p.waitForSelector('#btn-carril-auto:not([hidden])', { timeout: 10000 });
    ok(/ENTRADA Y SALIDA/.test(await txt(p, '#btn-carril-auto')) && await p.isVisible('#btn-carril-ent') && await p.isVisible('#btn-carril-sal'),
       '«Lectura continua» ofrece «ENTRADA Y SALIDA», además de sólo la entrada o sólo la salida');
    if (process.env.CA_CAPTURAS) await p.locator('#tarjeta-fijo').screenshot({ path: process.env.CA_CAPTURAS + '/tmz_auto_elegir.png' });
    await p.click('#btn-modo');
    ok(await p.isVisible('#modo-opc [data-modo="A"]') && /ENTRADA Y SALIDA/.test(await txt(p, '#modo-opc [data-modo="A"]')), 'también en «¿Cómo registra este equipo?»');
    await p.click('#modo-cancelar');
    await p.click('#btn-carril-auto');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    ok(/^ENTRADA Y SALIDA/.test(await txt(p, '#lqr .lqr-tit')), 'un toque y la cámara se abre: «ENTRADA Y SALIDA»');
    ok(await p.evaluate(() => localStorage.getItem('ca_accesos_modo_equipo')) === '"A"', 'la tableta lo recuerda');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 9; } catch (e) { return false; } }, null, { timeout: 12000 });

    // ══ 2) Entra, sale y vuelve a entrar ══
    let x = await pasar(p, P1);
    ok(x.clase === 'verde' && /ENTRADA REGISTRADA/.test(x.texto) && /RAMIRO/.test(x.texto), 'la primera vez que pasa: ENTRADA, en verde');
    ok(!x.encima.length, 'nada se encima con la pregunta: ' + x.encima.join(' · '));
    ok(x.botones.join('|') === 'Voy de SALIDA' && x.aLaVista && /¿No vas entrando\?/.test(x.texto), '…con el botón para corregir: «¿No vas entrando? Voy de SALIDA»');
    if (process.env.CA_CAPTURAS) await p.screenshot({ path: process.env.CA_CAPTURAS + '/tmz_auto_entrada.png' });
    ok(await hasta(() => ultimo(P1) === `entrada|${RELOJ()}|punto1`), 'se registra con el turno del reloj (la tableta trabaja día y noche), no con el del guardia: ' + ultimo(P1));
    await otraVez(p);
    x = await pasar(p, P1);
    ok(x.clase === 'azul' && /SALIDA REGISTRADA/.test(x.texto) && /Entró a las \d\d:\d\d · [01] min dentro/.test(x.texto), 'la siguiente vez que escanea: SALIDA, en azul, con la hora a la que entró: ' + x.texto.slice(0, 120));
    ok(!x.encima.length, 'nada se encima con la pregunta: ' + x.encima.join(' · '));
    ok(x.botones.join('|') === 'Voy ENTRANDO|Sigo ADENTRO' && x.aLaVista && /¿No vas de salida\?/.test(x.texto), '…«¿No vas de salida?» con «Voy ENTRANDO» y «Sigo ADENTRO»');
    if (process.env.CA_CAPTURAS) await p.screenshot({ path: process.env.CA_CAPTURAS + '/tmz_auto_salida.png' });
    ok(await hasta(() => regs(P1) === 'entrada,salida'), 'en el servidor: su entrada y su salida');
    await otraVez(p);
    x = await pasar(p, P1);
    ok(/ENTRADA REGISTRADA/.test(x.texto) && !/Ya tenía entrada/.test(x.texto) && await hasta(() => regs(P1) === 'entrada,salida,entrada'), 'y si regresa (la comida), otra vez ENTRADA');

    // ══ 4) El turno de noche y quien olvidó su salida ══
    ok(await entroHace(P3, 12 * 60) === 'success' && await entroHace(P4, 17 * 60) === 'success', 'otra cuenta registró a 30003 hace 12 h y a 30004 hace 17 h');
    x = await pasar(p, P3);
    ok(/SALIDA REGISTRADA/.test(x.texto) && /12 h/.test(x.texto), 'entró hace 12 h (el turno de noche que sale en la mañana): SALIDA');
    ok(await hasta(() => regs(P3) === 'entrada,salida') && sql(`SELECT COUNT(DISTINCT CONCAT(turno_fecha, turno)) FROM accesos_registros WHERE codigo='${P3}'`) === '1', '…y cuenta en el mismo turno en que entró');
    x = await pasar(p, P4);
    ok(/ENTRADA REGISTRADA/.test(x.texto) && await hasta(() => regs(P4) === 'entrada,entrada'), 'entró hace 17 h y no pasó su credencial al salir: es su ENTRADA de hoy');

    // ══ 5) A quien se le niega la entrada ══
    x = await pasar(p, 'TMZ-0001');
    ok(x.clase === 'rojo' && /ACCESO NEGADO/.test(x.texto) && !x.botones.length, 'sin sus documentos: ACCESO NEGADO en rojo (sin botones)');
    await sinPanel(p); await otraVez(p, 3000);
    x = await pasar(p, 'TMZ-0001');
    ok(x.clase === 'rojo' && /ACCESO NEGADO/.test(x.texto) && regs('00001') === '', 'si lo vuelve a intentar, otra vez rojo: nunca se le marca salida ni entrada');
    ok(await entroHace('00001', 120) === 'success', '(estaba adentro: entró hace 2 h, antes de que se le venciera un documento)');
    await sinPanel(p); await otraVez(p, 3000);
    x = await pasar(p, 'TMZ-0001', 'REGISTRADA|NEGADO');
    ok(/SALIDA REGISTRADA/.test(x.texto) && await hasta(() => regs('00001') === 'entrada,salida'), 'si está adentro, su SALIDA sí se registra aunque ya no pueda entrar');
    await tocar(p, 'entrada');
    await esperaPanel(p, 'NEGADO');
    x = await panel(p);
    ok(x.clase === 'rojo' && regs('00001') === 'entrada,salida', '«Voy ENTRANDO» de quien no puede entrar: rojo, no entra (y su salida se queda)');

    // ══ 6) Corregir con un toque ══
    ok(await entroHace(P5, 300) === 'success', '30005 entró hace 5 h');
    x = await pasar(p, P5);
    ok(/SALIDA REGISTRADA/.test(x.texto), 'la cámara vio su credencial al pasar: SALIDA');
    await hasta(() => regs(P5) === 'entrada,salida');
    await espera(500);                                                     // (ya llegó al servidor)
    await tocar(p, 'quitar');
    await esperaPanel(p, 'SIGUE ADENTRO');
    x = await panel(p);
    ok(x.clase === 'verde' && /entró a las/.test(x.texto) && await hasta(() => regs(P5) === 'entrada'), '«Sigo ADENTRO»: se quita su salida y sigue adentro desde su entrada: ' + x.texto.slice(0, 110));
    await otraVez(p);
    x = await pasar(p, P5);
    ok(/SALIDA REGISTRADA/.test(x.texto) && /5 h/.test(x.texto), 'cuando de verdad sale: SALIDA, con sus 5 h dentro');
    await hasta(() => regs(P5) === 'entrada,salida'); await espera(500);
    await tocar(p, 'entrada');
    await esperaPanel(p, 'ENTRADA REGISTRADA');
    ok(/Ya tenía entrada|ID/.test((await panel(p)).texto) && await hasta(() => regs(P5) === 'entrada,entrada'), '«Voy ENTRANDO» (salió antes sin pasar su credencial): cambia la salida por su entrada');
    x = await pasar(p, P6);
    ok(/ENTRADA REGISTRADA/.test(x.texto), '30006: ENTRADA…');
    await tocar(p, 'salida');                                              // (al momento: puede que apenas se esté enviando)
    await esperaPanel(p, 'SALIDA REGISTRADA');
    ok(await hasta(() => regs(P6) === 'salida'), '…«Voy de SALIDA» (su entrada no quedó registrada): se cambia por su salida: ' + regs(P6));
    await otraVez(p);
    x = await pasar(p, P6);
    ok(/ENTRADA REGISTRADA/.test(x.texto), '…y la siguiente vez, ENTRADA');
    await hasta(() => regs(P6) === 'salida,entrada');

    // ══ 9) Lo que se borra de la lista ya no cuenta ══
    await salirDeLaCamara(p);
    ok(['.cap.ent', '.cap.sal', '.cap.inc', '.cap.obs', '.cap.tmpe', '.cap.tmps', '#btn-validar'].length === (await p.evaluate(() => ['.cap.ent', '.cap.sal', '.cap.inc', '.cap.obs', '.cap.tmpe', '.cap.tmps', '#btn-validar'].filter(s => { const e = document.querySelector(s); return !e.hidden && e.getClientRects().length; }).length)),
       '8) al salir de la cámara están todos los botones del guardia: ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN, temporales y VALIDAR');
    ok(/Vuelve a leer sola en \d+ s si nadie usa el equipo/.test(await txt(p, '#fijo-estado')) && /Cómo registra este equipo: ENTRADA Y SALIDA/.test(await txt(p, '#fijo-modo')), '…«Vuelve a leer sola en N s si nadie usa el equipo»');
    if (process.env.CA_CAPTURAS) await p.screenshot({ path: process.env.CA_CAPTURAS + '/tmz_auto_pagina.png' });
    await p.fill('#buscar-q', P1); await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    await espera(5000);
    ok(await p.isHidden('#lqr') && await p.isVisible('#v-persona'), 'con una ventana abierta (Buscar persona) la cámara no se le viene encima al guardia');
    await p.click('#per-cerrar');
    await p.fill('#buscar-q', '');
    const idE = +sql(`SELECT id FROM accesos_registros WHERE codigo='${P6}' AND tipo='entrada' ORDER BY id DESC LIMIT 1`);
    await p.waitForSelector(`[data-borrar="${idE}"]`, { timeout: 12000, state: 'attached' });
    await p.evaluate(id => document.querySelector(`[data-borrar="${id}"]`).click(), idE);
    ok(await hasta(() => regs(P6) === 'salida'), 'el guardia borra de la lista esa entrada');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    ok(/^ENTRADA Y SALIDA/.test(await txt(p, '#lqr .lqr-tit')), 'nadie toca el equipo: la cámara vuelve sola');
    x = await pasar(p, P6);
    ok(/ENTRADA REGISTRADA/.test(x.texto), 'como esa entrada ya no existe, la siguiente vez es ENTRADA (no salida)');

    // ══ 7) Sin internet ══
    await hasta(() => regs(P6) === 'salida,entrada');
    await T.ctx.setOffline(true);
    x = await pasar(p, P7);
    ok(/ENTRADA REGISTRADA/.test(x.texto) && /Sin internet/.test(x.texto), 'sin internet, 30007: ENTRADA (con la copia del equipo)');
    x = await pasar(p, P3);
    ok(/ENTRADA REGISTRADA/.test(x.texto), '…30003, que ya había salido: ENTRADA');
    await otraVez(p);
    x = await pasar(p, P7);
    ok(/SALIDA REGISTRADA/.test(x.texto), '…30007 otra vez: SALIDA');
    await tocar(p, 'quitar');
    await esperaPanel(p, 'SIGUE ADENTRO');
    ok(true, '…«Sigo ADENTRO» también sin internet (todavía no se había enviado)');
    await otraVez(p);
    x = await pasar(p, P7);
    ok(/SALIDA REGISTRADA/.test(x.texto), '…y al salir de verdad, SALIDA');
    await T.ctx.setOffline(false);
    ok(await hasta(() => regs(P7) === 'entrada,salida' && regs(P3) === 'entrada,salida,entrada', 40000), 'al volver la señal llega todo, en orden: 30007 ' + regs(P7) + ' · 30003 ' + regs(P3));

    // ══ 1b) La tableta lo recuerda y quitarlo pide la contraseña ══
    await p.reload();
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 12000 });
    ok(/^ENTRADA Y SALIDA/.test(await txt(p, '#lqr .lqr-tit')), 'al volver a abrir la página sigue leyendo entradas y salidas');
    await salirDeLaCamara(p);
    // Los botones de siempre, con la tableta en este modo
    await p.click('.cap.sal');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR(P8));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 9000 });
    ok(/SALIDA/.test(await txt(p, '#hecho')) && await hasta(() => regs(P8) === 'salida'), 'el botón SALIDA del guardia sigue sirviendo (30008, sin entrada)');
    await p.evaluate(() => window.__qr(null));
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });
    await p.click('#btn-modo');
    await p.click('#modo-opc [data-modo=""]');
    ok(await p.isVisible('#modo-pass-c') && /para quitar «ENTRADA Y SALIDA»/.test(await txt(p, '#modo-pass-tx')), 'para quitarlo pide la contraseña del guardia');
    await p.fill('#modo-pass', 'prueba-local'); await p.click('#modo-guardar');
    await p.waitForSelector('#fijo-elegir:not([hidden])', { timeout: 8000 });
    ok(/Cómo registra este equipo: Normal/.test(await txt(p, '#fijo-modo')) && await p.evaluate(() => localStorage.getItem('ca_accesos_modo_equipo')) === '""', 'con su contraseña vuelve a Normal');
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · '));
    await T.ctx.close();

    // ══ 3) Dos veces la misma credencial (la regla de la planta: 5 minutos), en un teléfono chico ══
    const T2 = await tableta(b, TMZ, 'ca_tmz_', S1, { ancho: 390, alto: 700 });
    const q = T2.p;
    await q.waitForSelector('#btn-carril-auto:not([hidden])', { timeout: 10000 });
    ok(await q.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '390 px: nada se sale de lado');
    await q.click('#btn-carril-auto');
    await q.waitForSelector('#lqr:not([hidden])', { timeout: 10000 });
    await q.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 9; } catch (e) { return false; } }, null, { timeout: 12000 });
    x = await pasar(q, P2);
    ok(/ENTRADA REGISTRADA/.test(x.texto) && x.aLaVista, '30002: ENTRADA (y su botón a la vista también en un teléfono)');
    await hasta(() => regs(P2) === 'entrada');
    await otraVez(q);
    x = await pasar(q, P2);
    ok(x.clase === 'amarillo' && /ENTRADA YA REGISTRADA/.test(x.texto) && /No se registró otra vez/.test(x.texto), 'la cámara la vuelve a ver a los pocos segundos: amarillo «ENTRADA YA REGISTRADA», no la saca');
    ok(!x.encima.length, '390 × 700: nada se encima con la pregunta: ' + x.encima.join(' · '));
    ok(x.botones.join('|') === 'Registrar mi SALIDA' && x.aLaVista && /¿Ya vas de salida\?/.test(x.texto), '…«¿Ya vas de salida?» con su botón');
    if (process.env.CA_CAPTURAS) await q.screenshot({ path: process.env.CA_CAPTURAS + '/tmz_auto_repetida.png' });
    await espera(800);
    ok(regs(P2) === 'entrada', 'y no se registró nada');
    await tocar(q, 'salida');
    await esperaPanel(q, 'SALIDA REGISTRADA');
    ok(await hasta(() => regs(P2) === 'entrada,salida'), 'si de verdad se va, con un toque queda su SALIDA (y su entrada se conserva)');
    await otraVez(q);
    x = await pasar(q, P2);
    ok(x.clase === 'amarillo' && /SALIDA YA REGISTRADA/.test(x.texto) && x.botones.join('|') === 'Registrar mi ENTRADA', 'lo mismo después de salir: «SALIDA YA REGISTRADA» · «Registrar mi ENTRADA»');
    // Otra tableta lo registró hace un momento: también cuenta
    ok(await entroHace(P8, 1) === 'success', 'otra cuenta registró la entrada de 30008 hace 1 minuto');
    x = await pasar(q, P8);
    ok(/ENTRADA YA REGISTRADA|SALIDA YA REGISTRADA/.test(x.texto), '…y esta tableta no la contradice: ' + x.texto.slice(0, 60));
    // «Sigo ADENTRO» y la credencial colgada se vuelve a ver: no lo saca otra vez
    const antes = regs(P1);
    ok(await entroHace(P9, 180) === 'success', '30009 está adentro desde hace 3 h');
    x = await pasar(q, P9);
    ok(/SALIDA REGISTRADA/.test(x.texto), '…su credencial se lee al pasar: SALIDA');
    await hasta(() => regs(P9) === 'entrada,salida');
    await espera(400); await tocar(q, 'quitar');
    await esperaPanel(q, 'SIGUE ADENTRO');
    ok(await hasta(() => regs(P9) === 'entrada'), '«Sigo ADENTRO»');
    await otraVez(q);
    x = await pasar(q, P9);
    ok(x.clase === 'amarillo' && /ENTRADA YA REGISTRADA/.test(x.texto) && x.botones.join('|') === 'Registrar mi SALIDA' && regs(P9) === 'entrada', '…y si la cámara la vuelve a ver enseguida, no lo saca: amarillo con su botón');
    ok(regs(P1) === antes, '(lo de los demás, igual)');
    ok(!q.errores.length, 'sin errores en la página: ' + q.errores.join(' · '));
    await T2.ctx.close();

    // ══ 10) El servidor ══
    const reg = (planta, d) => post(planta, 'ACCESO_REGISTRAR', 'tok-punto1', Object.assign({ uid: uid('srv'), capturado: hace(0), lugar: 'ACCESO', origen: 'tarjeta' }, d));
    await reg(TMZ, { tipo: 'entrada', codigo: '30050', modo_equipo: 'A' }); await reg(TMZ, { tipo: 'salida', codigo: '30050', modo_equipo: 'A' });
    ok(regs('30050') === 'entrada,salida' && ultimo('30050') === `salida|${RELOJ()}|punto1`, 'TMZ: una tableta en ENTRADA Y SALIDA registra los dos tipos, con el turno del reloj: ' + ultimo('30050'));
    await reg(TMZ, { tipo: 'entrada', codigo: '30051', modo_equipo: '' });
    ok(ultimo('30051').split('|')[1].endsWith('-' + T_GUARDIA), '…y una Normal, con el turno del guardia: ' + ultimo('30051'));
    sql(`UPDATE usuarios SET turno = '${T_GUARDIA}', modo = NULL WHERE usuario = 'punto1'`, 'ca_prueba_cdu');
    await reg(CDU, { tipo: 'entrada', codigo: '00451', modo_equipo: 'A' });
    ok(sql("SELECT turno FROM accesos_registros WHERE codigo='00451'", 'ca_prueba_cdu') === T_GUARDIA, 'CDU no tiene la regla: ese modo cuenta como Normal');

    // ══ 11) CDU y ATC sin cambios ══
    const C = await tableta(b, CDU, 'ca_cdu_', S1);
    await C.p.waitForSelector('#fijo-modo:not([hidden])', { timeout: 8000 });
    ok(await C.p.isHidden('#btn-carril-auto') && !/ENTRADA Y SALIDA/.test(await txt(C.p, '#fijo-estado')), 'CDU: «Lectura continua» como siempre (sin «ENTRADA Y SALIDA»)');
    await C.p.click('#btn-modo');
    ok(await C.p.isHidden('#modo-opc [data-modo="A"]') && (await C.p.locator('#modo-opc button:visible').count()) === 3, 'CDU: «¿Cómo registra este equipo?» con sus tres opciones de siempre');
    await C.p.evaluate(() => localStorage.setItem('ca_accesos_modo_equipo', '"A"'));
    await C.p.reload(); await C.p.waitForSelector('#fijo-modo:not([hidden])', { timeout: 8000 }); await espera(1500);
    ok(/Normal/.test(await txt(C.p, '#fijo-modo')) && await C.p.isHidden('#lqr') && !C.p.errores.length, 'CDU: aunque la tableta trajera ese modo, es Normal');
    await C.ctx.close();
    const A = await tableta(b, ATC, 'ca_', S1);
    await espera(800);
    ok(await A.p.isHidden('#btn-carril-auto') && await A.p.isHidden('#fijo-modo') && !A.p.errores.length, 'ATC: sin cambios');
    await A.ctx.close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e.message).slice(0, 900)); }
  finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
