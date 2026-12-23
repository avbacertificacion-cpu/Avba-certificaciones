// «ACCESO DENEGADO» de la base de ingreso en la caseta de CDU (accesos.html + api/Requisitos.php; cuidado 46). Pedido del usuario: «Si en
// la columna CN aparece una leyenda "acceso denegado: después de los dos puntos debe existir una justificación" se debe negar el acceso
// a esa persona y mostrar el por qué, la leyenda de acceso denegado siempre va al inicio y puede ser en mayúsculas o minúsculas».
//  1) La revisión de «Cargar Excel» lo cuenta (en rojo) y avisa quién no trae el motivo.
//  2) Con los botones: la ENTRADA en ROJO «ACCESO NEGADO» con el motivo, sin registrar y el intento anotado UNA vez; también al personal
//     de AVBA; sin motivo, lo dice; su SALIDA sí se registra (en rojo, con el motivo a la vista); quien no lo trae, en verde.
//  3) «Última credencial leída», «Buscar persona» y «VALIDAR PERSONA»: «⛔ NO PUEDE ENTRAR» con el motivo (también al de AVBA).
//  4) La tableta sola (lectura continua): el panel en rojo, sin registrar. 5) Sin internet: con la copia del equipo, igual.
//  6) ATC (la app simulada): la misma base no niega a nadie.
// Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada. Personas, NSS y fechas inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = '/tmp/ca_denegado_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);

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
async function equipo(b, raiz, s, conApp, ancho = 412) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion', s]);
  await ctx.addInitScript(conApp ? app : camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function leerCon(p, boton, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return { clase: await p.getAttribute('#hecho', 'class'), texto: await txt(p, '#hecho') };
}
/** «Buscar persona» (también es «VALIDAR PERSONA» escrito): el veredicto ya con lo del servidor o la copia del equipo */
async function buscar(p, q) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.fill('#buscar-q', q);
  await p.click('#buscar-form button[type=submit]');
  await p.waitForSelector('#v-persona:not([hidden]) #per-vered:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !/^Consultando/.test(document.getElementById('per-resumen').textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await espera(400);
  return { color: await p.getAttribute('#per-vered', 'data-vered'), texto: await txt(p, '#per-vered'), req: await txt(p, '#per-req') };
}
async function cerrar(p) { await p.click('#per-cerrar'); await p.waitForSelector('#v-persona', { state: 'hidden' }); }

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ingreso de CDU con la leyenda en la columna CN (la primera libre después de «TIEMPO DE SUSPENSIÓN») ──
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'Acceso denegado: no presentó su alta del IMSS'],
      ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'ACCESO DENEGADO'],
      ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', ''],
      ['AVBA-0005', 'GERARDO MONTALVO TREJO', 'AVBA INSPECTIONS', 'ACCESO DENEGADO: SUSPENDIDO POR SEGURIDAD']
    ]));
    const hacer = (ruta, colId) => execSync(`python3 - "${ruta}" "${D}filas.json" "${dia(-20)}" "${dia(170)}" "${colId}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig, colId = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO')): ws.cell(1, col, t)
for j, t in enumerate([colId, 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ',
                       'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'SANCIONES APLICADAS', 'TIEMPO DE SUSPENSIÓN']): ws.cell(2, j + 1, t)
for i, r in enumerate(filas):
    c = r[0] if colId == 'CARNET' else r[0].replace('AVBA-', '0')
    for j, v in enumerate([c, '12345678901', 'OK', r[1], r[2], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig)]): ws.cell(3 + i, j + 1, v)
    if r[3]: ws.cell(3 + i, 92, r[3])                                   # la columna CN
wb.save(ruta)
EOF`);
    hacer(D + 'cdu.xlsx', 'CARNET');
    const cargar = async (raiz, archivo) => {
      const fd = new FormData();
      fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
      fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base_ingreso.xlsx');
      return (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    };
    const carga = await cargar(CDU, D + 'cdu.xlsx');
    ok(carga.status === 'success' && carga.requisitos && carga.requisitos.denegados === 3, 'CDU: la base se carga; 3 personas traen «ACCESO DENEGADO»: ' + carga.message);

    // ── 1) La revisión de la carga en «Personal y permisos» ──
    const adm = await equipo(b, CDU, ses('admin'));
    await adm.goto(CDU + 'personal.html');
    await adm.waitForSelector('#b-importar', { timeout: 10000 });
    await adm.click('#b-importar');
    await adm.setInputFiles('#imp-archivo', D + 'cdu.xlsx');
    await adm.waitForSelector('#imp-denegados', { timeout: 10000 });
    const rv = await txt(adm, '#imp-denegados');
    ok(/Acceso denegado en la base/.test(rv) && /3 personas traen la leyenda «ACCESO DENEGADO»/.test(rv) && /NO PRESENTÓ SU ALTA DEL IMSS/.test(rv) && /no registra su entrada/.test(rv),
       'la revisión de «Cargar Excel» lo dice: 3 personas con «ACCESO DENEGADO», con sus motivos: ' + rv.slice(0, 200));
    ok(/1 no trae el motivo después de los dos puntos/.test(await txt(adm, '#imp-denegados-sin')), '…y que 1 no trae el motivo (que corrijan el Excel)');
    ok((await adm.getAttribute('#imp-denegados', 'class')).includes('mal'), '…en rojo');
    await adm.screenshot({ path: 'tests/referencia/pantalla/denegado_revision.png' });
    await adm.context().close();

    // ── 2) La caseta de CDU con los botones ──
    const p = await equipo(b, CDU, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.personas['1'] && x.personas['1'][3] && x.personas['1'][3].dn; } catch (e) { return false; } }, null, { timeout: 15000 });
    ok(true, 'la copia de la base del equipo trae el ACCESO DENEGADO de cada persona');
    let h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto), 'RAMIRO: la pantalla en ROJO, «ACCESO NEGADO»');
    ok(/ACCESO DENEGADO EN LA BASE: NO PUEDE ENTRAR/.test(h.texto) && /«NO PRESENTÓ SU ALTA DEL IMSS»/.test(h.texto) && /No se registró su entrada/.test(h.texto) && !/ENTRADA REGISTRADA/.test(h.texto),
       '…con el motivo: «NO PRESENTÓ SU ALTA DEL IMSS», y que no se registró su entrada');
    await p.screenshot({ path: 'tests/referencia/pantalla/denegado_negado.png' });
    h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto), 'otra vez RAMIRO: sigue en rojo');
    await espera(2500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00001','1')") === '0', 'su entrada NO se registró en el servidor');
    ok(sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00001' AND tipo = 'DENEGADO'") === '1', 'el intento quedó UNA vez en las incidencias («Intentó entrar con acceso denegado en la base»)');
    h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /La base no trae el motivo/.test(h.texto), 'LUCIA («ACCESO DENEGADO» sin motivo): en rojo, «La base no trae el motivo»');
    h = await leerCon(p, '.cap.ent', 'AVBA-0005');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /«SUSPENDIDO POR SEGURIDAD»/.test(h.texto), 'GERARDO (personal de AVBA): también en rojo, con su motivo');
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    const ult = await txt(p, '#ultima');
    ok(/GERARDO MONTALVO TREJO/.test(ult) && /ACCESO DENEGADO EN LA BASE: NO PUEDE ENTRAR/.test(ult) && /«SUSPENDIDO POR SEGURIDAD»/.test(ult), '«Última credencial leída» también lo enseña (al de AVBA)');
    h = await leerCon(p, '.cap.sal', 'AVBA-0001');
    ok(/SALIDA REGISTRADA/.test(h.texto) && /vetado/.test(h.clase) && /«NO PRESENTÓ SU ALTA DEL IMSS»/.test(h.texto), 'su SALIDA sí se registra, en rojo con el motivo a la vista');
    h = await leerCon(p, '.cap.ent', 'AVBA-0003');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion|morado/.test(h.clase) && !/ACCESO DENEGADO/.test(h.texto), 'NORMA (sin la leyenda): ENTRADA REGISTRADA en verde');
    await espera(2500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00001','1') AND tipo = 'salida'") === '1' && sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00003','3') AND tipo = 'entrada'") === '1',
       'en el servidor: la salida de RAMIRO y la entrada de NORMA');

    // ── 3) «Buscar persona» y «VALIDAR PERSONA» ──
    let v = await buscar(p, 'AVBA-0001');
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /ACCESO DENEGADO: NO PRESENTÓ SU ALTA DEL IMSS/.test(v.texto) && /no se registró ninguna entrada/i.test(v.texto),
       '«Buscar persona» a RAMIRO: «⛔ NO PUEDE ENTRAR · ACCESO DENEGADO: NO PRESENTÓ SU ALTA DEL IMSS» (sólo consulta)');
    ok(/ACCESO DENEGADO EN LA BASE: NO PUEDE ENTRAR/.test(v.req) && await p.evaluate(() => !!document.querySelector('#per-req [data-denegado]')), '…y su recuadro rojo arriba de sus requisitos');
    await p.screenshot({ path: 'tests/referencia/pantalla/denegado_persona.png' });
    await cerrar(p);
    v = await buscar(p, 'AVBA-0005');
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /SUSPENDIDO POR SEGURIDAD/.test(v.texto) && !/PERSONAL DE AVBA/.test(v.texto.split('También')[0].slice(0, 40)),
       'GERARDO (AVBA): también «⛔ NO PUEDE ENTRAR» (no es algo que le falte: es una decisión)');
    await cerrar(p);
    v = await buscar(p, 'AVBA-0003');
    ok(v.color === 'verde' && /TIENE TODO/.test(v.texto), 'NORMA: «✔ TIENE TODO · PUEDE ENTRAR»');
    await cerrar(p);

    // ── 4) La tableta sola (lectura continua en la ENTRADA): el panel en rojo y sin registrar ──
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0002'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /ACCESO NEGADO/.test(x.textContent); }, null, { timeout: 8000 });
    const panel = await txt(p, '#lqr .lqr-panel');
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(panel) && /ACCESO DENEGADO EN LA BASE/.test(panel) && /La base no trae el motivo/.test(panel) && /No se registró su entrada/.test(panel),
       'lectura continua: LUCIA, «⛔ ACCESO NEGADO», «ACCESO DENEGADO EN LA BASE», sin registrar');
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('rojo'), '…a pantalla completa en ROJO');
    await p.screenshot({ path: 'tests/referencia/pantalla/denegado_tableta.png' });
    await p.evaluate(() => window.__qr(null));
    await espera(1500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00002','2')") === '0', 'su entrada no se registró');
    await p.close();

    // ── 5) Sin internet: con la copia del equipo, igual ──
    const s = await equipo(b, CDU, ses('punto1', { turno: 'D' }));
    await s.goto(CDU + 'accesos.html');
    await s.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.personas['5'] && x.personas['5'][3] && x.personas['5'][3].dn; } catch (e) { return false; } }, null, { timeout: 15000 });
    await s.context().setOffline(true);
    h = await leerCon(s, '.cap.ent', 'AVBA-0005');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /«SUSPENDIDO POR SEGURIDAD»/.test(h.texto) && /Sin internet/.test(h.texto), 'sin internet: GERARDO, en rojo con el motivo (de la copia del equipo, y lo dice)');
    await s.context().setOffline(false);
    await s.context().close();

    // ── 6) ATC (la app simulada): la misma leyenda no niega a nadie ──
    hacer(D + 'atc.xlsx', 'ID');
    const ca = await cargar(ATC, D + 'atc.xlsx');
    ok(ca.status === 'success' && !(ca.requisitos || {}).denegados, 'ATC: la base se carga sin «ACCESO DENEGADO»');
    const a = await equipo(b, ATC, ses('punto1', { turno: 'D' }), true);
    await a.goto(ATC + 'accesos.html');
    await a.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.personas['1']; } catch (e) { return false; } }, null, { timeout: 15000 });
    await a.evaluate(() => window.__lecturas.push({ codigo: '00001', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE' }));
    await a.click('.cap.ent');
    await a.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const ha = await txt(a, '#hecho');
    ok(/ENTRADA REGISTRADA/.test(ha) && !/ACCESO DENEGADO|ACCESO NEGADO/.test(ha), 'ATC: RAMIRO entra como siempre (ATC no tiene la regla)');
    await espera(2000);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00001','1') AND tipo = 'entrada'", 'ca_prueba') === '1', 'ATC: su entrada se registró');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
