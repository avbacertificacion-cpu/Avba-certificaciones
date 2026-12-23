// «VALIDAR PERSONA» en la caseta (accesos.html): el guardia busca o lee la credencial de una persona y la pantalla le dice si TIENE TODO
// para entrar o QUÉ LE FALTA, sin registrar nada. Pedido del usuario: «necesito que desde perfil de guardia puedan hacer una búsqueda de
// personas y que les muestre qué les falta o si tienen todo. Que esta búsqueda y esta validación no cuente como entrada».
//  CDU (el lector de QR de la página, con la cámara simulada): el botón «VALIDAR PERSONA» y «Buscar persona» con el ID escrito;
//   el veredicto con las mismas reglas de una ENTRADA: TIENE TODO (verde), LE FALTA (amarillo), NO PUEDE ENTRAR (rojo: la ruta
//   crítica, el veto), el personal de AVBA (verde aunque le falte algo), NO ESTÁ EN LA BASE; también sin internet (la copia del equipo).
//   Nada queda registrado: ni entradas ni salidas ni el intento de entrar en las incidencias.
//  ATC (la app simulada): el mismo botón; sin requisitos en la base, «SIN IMPEDIMENTOS»; el descanso programado de hoy, en rojo.
// Contra las dos plantas (tests/referencia/plantas.sh). Personas, NSS y fechas inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = '/tmp/ca_validar_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, extra) => Object.assign({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const espera = ms => new Promise(r => setTimeout(r, ms));
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const HOY = dia(0);

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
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
// La app de ATC simulada: leer() entrega lo que haya en __lecturas
function app() {
  window.__lecturas = []; window.__ev = {};
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, continuo: true, observaciones: true, pitido: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    continuo: () => Promise.resolve({ iniciado: true }), mostrar: () => Promise.resolve({ mostrado: true }), detener: () => Promise.resolve(),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); } } } };
}
async function equipo(b, raiz, s, conApp) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  await ctx.addInitScript(conApp ? app : camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(raiz + 'accesos.html');
  return p;
}
/** El veredicto ya con lo que dijo el servidor (o, sin internet, con la copia del equipo) */
async function veredicto(p) {
  await p.waitForSelector('#v-persona:not([hidden]) #per-vered:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !/^Consultando/.test(document.getElementById('per-resumen').textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await espera(300);
  const r = { color: await p.getAttribute('#per-vered', 'data-vered'), texto: await txt(p, '#per-vered'), hecho: await p.isVisible('#hecho') };
  return r;
}
async function cerrar(p) { await p.click('#per-cerrar'); await p.waitForSelector('#v-persona', { state: 'hidden' }); }
async function validarQR(p, id) {
  await p.click('#btn-validar');
  await p.waitForSelector('#lqr:not([hidden])');
  const tit = await txt(p, '#lqr .lqr-tit');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  const v = await veredicto(p);
  await p.evaluate(() => window.__qr(null));
  v.tit = tit;
  return v;
}
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.click('#buscar-form button[type=submit]');
  return veredicto(p);
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── CDU: la base de ingreso con su ruta crítica, salud, inducción y condiciones de trabajo ──
    fs.mkdirSync(D, { recursive: true });
    const OK = dia(-20), VIG = dia(170);
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      // carnet, IMSS, SUA sep, SUA oct, nombre, empresa, certificado, antidoping, condiciones
      ['AVBA-0001', '12-34-56-7890-1', '', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', OK, OK, 'NO APTO PARA ALTURAS'],
      ['AVBA-0002', '', '', '', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', OK, OK, ''],
      ['AVBA-0003', '12345678903', '', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', OK, 'VENCIDO', ''],
      ['AVBA-0004', '', '', '', 'TEODORO SAUCEDO IBARRA', 'AVBA INSPECTIONS', OK, OK, ''],
      ['AVBA-0005', '12345678905', '', 'OK', 'MARTA ELENA QUIROZ SALAS', 'MONTAJES DEL GOLFO', OK, OK, '']
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" "${OK}" "${VIG}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d') if len(x) == 10 and x[4] == '-' else x
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (7, 'SALUD (EXAMENES MEDICOS)'), (9, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA SEPTIEMBRE 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'CONDICIONES DE TRABAJO'])
for r in filas: ws.append(r[:6] + [f(r[6]), f(r[7]), f(fecha), 'APROBADO', f(vig), r[8]])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success', 'CDU: la base de ingreso se carga: ' + carga.message);

    const p = await equipo(b, CDU, ses('punto1', 'ACCESOS'));
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 5; } catch (e) { return false; } }, null, { timeout: 15000 });
    ok(await p.isVisible('#btn-validar') && /VALIDAR PERSONA/.test(await txt(p, '#btn-validar')) && /No registra entrada ni salida/.test(await txt(p, '#btn-validar')),
       'el guardia tiene el botón «VALIDAR PERSONA» («No registra entrada ni salida») junto a ENTRADA y SALIDA');
    ok(/Buscar o validar persona/.test(await txt(p, '#tarjeta-buscar')) && /Sólo consulta: no registra entrada ni salida/.test(await txt(p, '#tarjeta-buscar')),
       '«Buscar o validar persona» dice que sólo consulta');
    await p.screenshot({ path: D + 'botones.png' });

    // 1) Tiene todo: verde
    let v = await validarQR(p, 'AVBA-0001');
    ok(/VALIDAR PERSONA · NO REGISTRA/.test(v.tit), 'el lector se abre con «VALIDAR PERSONA · NO REGISTRA»: ' + v.tit);
    ok(v.color === 'verde' && /TIENE TODO · PUEDE ENTRAR/.test(v.texto) && /Sus requisitos de ingreso están al día/.test(v.texto), 'RAMIRO: verde «✔ TIENE TODO · PUEDE ENTRAR»: ' + v.texto.slice(0, 120));
    ok(/Condiciones de trabajo: NO APTO PARA ALTURAS/.test(v.texto), '…y «También: Condiciones de trabajo: NO APTO PARA ALTURAS»');
    ok(/Sólo consulta: no se registró ninguna entrada ni salida/.test(v.texto) && !v.hecho, '…«Sólo consulta: no se registró ninguna entrada ni salida» y sin la confirmación de una entrada');
    await p.screenshot({ path: D + 'verde.png' });
    await cerrar(p);

    // 2) Sin IMSS ni SUA (la ruta crítica): rojo, NO PUEDE ENTRAR
    v = await validarQR(p, 'AVBA-0002');
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /SIN IMSS/.test(v.texto) && /SIN SUA/.test(v.texto), 'LUCIA: rojo «⛔ NO PUEDE ENTRAR» con «SIN IMSS» y «SIN SUA»: ' + v.texto.slice(0, 160));
    await p.screenshot({ path: D + 'rojo.png' });
    await cerrar(p);

    // 3) Le falta algo (antidoping vencido): amarillo
    v = await validarQR(p, 'AVBA-0003');
    ok(v.color === 'amarillo' && /LE FALTA 1 REQUISITO/.test(v.texto) && /ANTIDOPING/i.test(v.texto) && /Puede entrar, pero la caseta lo enseña en amarillo/.test(v.texto),
       'NORMA: amarillo «⚠ LE FALTA 1 REQUISITO» con el antidoping: ' + v.texto.slice(0, 160));
    await p.screenshot({ path: D + 'amarillo.png' });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'en un teléfono de 390 px nada se sale de lado');
    await cerrar(p);

    // 4) El personal de AVBA: verde aunque le falte el IMSS y el SUA
    v = await validarQR(p, 'AVBA-0004');
    ok(v.color === 'verde' && /PUEDE ENTRAR · PERSONAL DE AVBA/.test(v.texto) && /SIN IMSS/.test(v.texto) && /Entra en verde aunque le falte algo/.test(v.texto),
       'TEODORO (AVBA): verde «✔ PUEDE ENTRAR · PERSONAL DE AVBA» y lo que tiene pendiente (SIN IMSS): ' + v.texto.slice(0, 160));
    await cerrar(p);

    // 5) Vetada (Administración la vetó hace un momento; con internet, la caseta lo sabe al momento)
    const rv = await post(CDU, 'VETO_AGREGAR', 'tok-admin', { codigo: '00005', motivo: 'Agresión a un guardia' });
    ok(rv.status === 'success', 'Administración veta a MARTA');
    v = await buscar(p, 'AVBA-0005');
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /Está VETADA: «Agresión a un guardia»/.test(v.texto), 'MARTA (escrita en «Buscar persona»): rojo, «Está VETADA: «Agresión a un guardia»»');
    ok(!(await p.isVisible('#per-ficha [data-per-quitar-veto]')) && !(await p.isVisible('#per-ficha [data-per-vetar]')), '…el guardia no quita el veto que puso Administración');
    await cerrar(p);

    // 5b) El guardia veta desde la misma pantalla (pedido del usuario: «El guardia también debe poder vetar a una persona en esa misma
    //     pantalla de búsqueda») y quita el veto que él puso
    v = await buscar(p, 'AVBA-0001');
    ok(v.color === 'verde' && await p.isVisible('#per-ficha [data-per-vetar]'), 'el guardia, en la ventana de RAMIRO (verde): «⛔ Vetar: negarle el acceso»');
    await p.click('#per-ficha [data-per-vetar]');
    await p.waitForSelector('#v-veto:not([hidden])');
    ok(/Queda a tu nombre/.test(await txt(p, '#veto-quien')), '…la ventana dice que el veto queda a su nombre');
    await p.fill('#veto-motivo', 'Llegó en estado inconveniente');
    await p.click('#veto-guardar');
    await p.waitForSelector('#v-veto', { state: 'hidden' });
    ok(/quedó vetado/.test(await txt(p, '#toast')), '…«RAMIRO… quedó vetado: la caseta le negará la entrada»');
    await p.waitForFunction(() => document.getElementById('per-vered').dataset.vered === 'rojo', null, { timeout: 10000 }).catch(() => {});
    v = await veredicto(p);
    ok(v.color === 'rojo' && /Está VETADA: «Llegó en estado inconveniente»/.test(v.texto), '…y la misma ventana ya dice «⛔ NO PUEDE ENTRAR · Está VETADA»');
    ok(sql('ca_prueba_cdu', "SELECT usuario FROM personal_vetos WHERE clave='1' AND vigente=1") === 'punto1', '…en el servidor, a nombre del guardia');
    await p.waitForSelector('#per-ficha [data-per-quitar-veto]', { timeout: 10000 }).catch(() => {});
    ok(await p.isVisible('#per-ficha [data-per-quitar-veto]'), '…y puede quitar el veto que él puso');
    await p.screenshot({ path: D + 'vetado_por_guardia.png' });
    await p.click('#per-ficha [data-per-quitar-veto]');
    await p.waitForFunction(() => document.getElementById('per-vered').dataset.vered === 'verde', null, { timeout: 10000 }).catch(() => {});
    v = await veredicto(p);
    ok(v.color === 'verde' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_vetos WHERE clave='1' AND vigente=1") === '0', 'al quitarlo, RAMIRO vuelve a verde «TIENE TODO» (el veto queda en el historial)');
    await cerrar(p);

    // 6) Un carnet que no está en la base
    v = await buscar(p, '777');
    ok(v.color === 'amarillo' && /NO ESTÁ EN LA BASE DEL PERSONAL/.test(v.texto), 'el 00777: amarillo «⚠ NO ESTÁ EN LA BASE DEL PERSONAL»');
    await cerrar(p);

    // 7) Sin internet: con la copia del equipo
    await p.context().setOffline(true);
    v = await buscar(p, '3');
    ok(v.color === 'amarillo' && /LE FALTA 1 REQUISITO/.test(v.texto), 'sin internet, NORMA con la copia del equipo: sigue «LE FALTA 1 REQUISITO»');
    await cerrar(p);
    await p.context().setOffline(false);

    await espera(2500);
    ok(sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === '0', 'CDU: ninguna entrada ni salida registrada');
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_incidencias WHERE tipo IN ('RUTA_CRITICA','VETADO')") === '0', 'CDU: tampoco se anotó ningún intento de entrar (ruta crítica ni veto)');
    await p.context().close();

    // El administrador de la planta (en CDU no registra entradas): también valida
    const pl = await equipo(b, CDU, ses('planta', 'PLANTA'));
    await pl.waitForSelector('#btn-validar');
    ok(await pl.isVisible('#btn-validar') && !(await pl.isVisible('.cap.ent')), 'CDU, el administrador de la planta: sin ENTRADA, con «VALIDAR PERSONA»');
    await pl.context().close();

    // ── ATC (la app simulada): sin requisitos en su base; el descanso programado de hoy ──
    for (const [codigo, nombre] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA']]) {
      const r = await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
      ok(r.status === 'success', 'ATC: ' + nombre + ' en la base');
    }
    const rd = await post(ATC, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '412', desde: HOY });
    ok(rd.status === 'success', 'ATC: Administración le programa a 00412 un descanso hoy: ' + rd.message);
    const a = await equipo(b, ATC, ses('punto1', 'ACCESOS'), true);
    await a.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 2; } catch (e) { return false; } }, null, { timeout: 15000 });
    ok(await a.isVisible('#btn-validar'), 'ATC: el guardia también tiene «VALIDAR PERSONA»');
    await a.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' }));
    await a.click('#btn-validar');
    v = await veredicto(a);
    ok(v.color === 'gris' && /SIN IMPEDIMENTOS PARA ENTRAR/.test(v.texto) && /no trae sus requisitos de ingreso/.test(v.texto) && !v.hecho,
       'ATC, 00287 (la base no trae requisitos): «✔ SIN IMPEDIMENTOS PARA ENTRAR», sin registrar');
    await cerrar(a);
    await a.evaluate(() => window.__lecturas.push({ codigo: '00412', nombre: 'GRISELDA PAOLA RENTERIA ACUÑA' }));
    await a.click('#btn-validar');
    v = await veredicto(a);
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /DESCANSO PROGRAMADO hoy/.test(v.texto), 'ATC, 00412: rojo «NO PUEDE ENTRAR · Tiene DESCANSO PROGRAMADO hoy»');
    await cerrar(a);
    await espera(2000);
    ok(sql('ca_prueba', 'SELECT COUNT(*) FROM accesos_registros') === '0' && sql('ca_prueba', 'SELECT COUNT(*) FROM accesos_incidencias') === '0',
       'ATC: ninguna entrada, salida ni intento anotado');
    await a.context().close();
  } catch (e) { fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
