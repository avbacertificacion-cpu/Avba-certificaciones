// La RUTA CRÍTICA en la caseta de CDU (accesos.html + api/Requisitos.php): el N° IMSS y el SUA de la base de ingreso. Pedido del
// usuario: «La validación de la plataforma debe tomar como ruta crítica el IMSS y el SUA que vienen en las bases… Si no los tienen, ya
// debe marcar en rojo porque es la ruta crítica»; sus respuestas: sin IMSS o sin SUA, ROJO Y NO ENTRA (como un veto: «ACCESO NEGADO», no
// se registra su entrada y el intento queda en las incidencias; su salida sí); la PRE ALTA entra en verde; una póliza de seguro vale
// mientras no venza. Con los botones, en la tableta sola (lectura continua) y en «Buscar persona». Contra las dos plantas
// (tests/referencia/plantas.sh), con la cámara simulada. Personas, NSS y fechas inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_ruta_critica_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = q => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmyCorto = f => f.slice(8, 10) + '-' + f.slice(5, 7) + '-' + f.slice(2, 4);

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
async function equipo(b, s) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', s]);
  await ctx.addInitScript(camara);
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
  return { clase: await p.getAttribute('#hecho', 'class'), texto: (await p.textContent('#hecho')).replace(/\s+/g, ' ') };
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ingreso de CDU con el N° IMSS y el SUA (una columna por mes), como la del cliente ──
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', '12-34-56-7890-1', '', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE'],
      ['AVBA-0002', '', '', '', 'LUCIA FERNANDA OCHOA MIRELES'],
      ['AVBA-0003', '12345678903', '', 'FALTA ALTA', 'NORMA ISELA TREVIÑO GARZA'],
      ['AVBA-0004', '', '', 'PRE ALTA ' + dmyCorto(dia(-3)), 'TEODORO SAUCEDO IBARRA'],
      ['AVBA-0005', 'ACE', '', 'VENCE ' + dmyCorto(dia(-30)), 'MARTA ELENA QUIROZ SALAS'],
      ['AVBA-0006', 'POLIZA DE SEGURO', '', 'VENCE ' + dmyCorto(dia(200)), 'ROSA ELENA GALVAN PEÑA'],
      // ACE es la póliza del EXTRANJERO (respuesta del usuario: «cuando les aparece que es ACE, es porque es extranjero… si tienen esa
      // leyenda, debería de estar correcto. Ellos no cuentan con IMSS ni con SUA»): la leyenda viene en la columna del SUA
      ['AVBA-0007', '', '', 'ACE\nVENCE ' + dmyCorto(dia(54)), 'MATIAS IGNACIO FUENTES ARAYA'],
      ['AVBA-0008', '', '', 'ACE VENCE ' + dmyCorto(dia(-10)), 'ISAURA BEATRIZ CANTU LOZANO']
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (7, 'SALUD (EXAMENES MEDICOS)'), (9, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA SEPTIEMBRE 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas: ws.append(r + ['MONTAJES DEL GOLFO', f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig)])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && carga.requisitos && carga.requisitos.ruta_critica === 4, 'la base de ingreso se carga; 4 personas no tienen su ruta crítica: ' + carga.message);

    // ── La revisión de la carga en «Personal y permisos» lo dice antes de guardar ──
    const adm = await equipo(b, ses('admin'));
    await adm.goto(CDU + 'personal.html');
    await adm.waitForSelector('#b-importar', { timeout: 8000 }).catch(() => {});
    const hayBoton = await adm.$('#b-importar');
    if (hayBoton) {
      await adm.click('#b-importar');
      await adm.setInputFiles('#imp-archivo', D + 'ingreso.xlsx');
      await adm.waitForSelector('#imp-ruta', { timeout: 10000 });
      const rv = (await adm.textContent('#imp-ruta')).replace(/\s+/g, ' ');
      ok(/Ruta crítica: IMSS y SUA/.test(rv) && /4 personas NO podrán entrar/.test(rv) && /1<\/b> sin IMSS|1 sin IMSS/.test(rv) && /2 sin SUA/.test(rv) && /2 con la póliza de seguro vencida/.test(rv) && /1 en pre alta/.test(rv),
         'la revisión de «Cargar Excel» avisa: 4 personas NO podrán entrar (1 sin IMSS, 2 sin SUA, 2 con la póliza vencida), 1 en pre alta: ' + rv.slice(0, 260));
      ok(/4 con póliza de seguro en lugar del IMSS y del SUA/.test(rv), '…y 4 con póliza de seguro en lugar del IMSS y del SUA (MARTA, ROSA y los 2 con ACE en la columna del SUA): ' + (rv.match(/\d+ con póliza[^)]*\)/) || [''])[0]);
      ok((await adm.getAttribute('#imp-ruta', 'class')).includes('mal'), '…en rojo');
      await adm.screenshot({ path: 'tests/referencia/pantalla/ruta_critica_revision.png' });
    } else ok(false, 'no se encontró el botón «Cargar Excel» (#b-importar)');
    await adm.context().close();

    // ── La caseta de CDU ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 8 && x.personas['2'] && x.personas['2'][3] && x.personas['2'][3].k.indexOf('im') >= 0; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(true, 'la copia de la base del equipo trae la ruta crítica de cada persona');

    // 1) ENTRADA de quien no tiene IMSS ni SUA: rojo, ACCESO NEGADO, no se registra
    let h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /LUCIA FERNANDA OCHOA MIRELES/.test(h.texto), 'LUCIA (sin IMSS ni SUA): la pantalla en ROJO, «ACCESO NEGADO»');
    ok(/RUTA CRÍTICA: NO PUEDE ENTRAR/.test(h.texto) && /SIN IMSS/.test(h.texto) && /SIN SUA/.test(h.texto) && /No se registró su entrada/.test(h.texto),
       '…dice «RUTA CRÍTICA: NO PUEDE ENTRAR», «SIN IMSS», «SIN SUA» y que no se registró su entrada');
    ok(!/ENTRADA REGISTRADA/.test(h.texto), '…sin «ENTRADA REGISTRADA»');
    await p.screenshot({ path: 'tests/referencia/pantalla/ruta_critica_negado.png' });
    // Otra vez al momento: sigue en rojo, y el intento se anota UNA vez (cada 2 min por persona)
    h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto), 'otra vez LUCIA: sigue en rojo');
    await espera(2500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00002','2')") === '0', 'su entrada NO se registró en el servidor');
    ok(sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo = '00002' AND tipo = 'RUTA_CRITICA'") === '1', 'el intento quedó UNA vez en las incidencias («Intentó entrar sin IMSS o SUA»)');

    // 2) Su SALIDA sí se registra, y el intento no la pone en amarillo
    h = await leerCon(p, '.cap.sal', 'AVBA-0002');
    ok(/SALIDA REGISTRADA/.test(h.texto) && !/vetado|atencion/.test(h.clase), 'su SALIDA sí se registra, sin rojo ni amarillo (el intento no cuenta como incidencia que avisar)');

    // 3) Quien lo tiene todo: verde, con «IMSS y SUA: al corriente» en sus requisitos
    h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion/.test(h.clase) && /✔\s*IMSS y SUA: al corriente/.test(h.texto), 'RAMIRO: ENTRADA REGISTRADA en verde, «✔ IMSS y SUA: al corriente»');

    // 4) La PRE ALTA entra en verde
    h = await leerCon(p, '.cap.ent', 'AVBA-0004');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion/.test(h.clase) && /✔\s*IMSS y SUA en pre alta/.test(h.texto), 'TEODORO (pre alta): ENTRADA REGISTRADA en verde');

    // 5) El SUA «FALTA ALTA» y la póliza de seguro vencida: no entran
    h = await leerCon(p, '.cap.ent', 'AVBA-0003');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /SIN SUA \(FALTA ALTA\)/.test(h.texto), 'NORMA (SUA «FALTA ALTA»): ACCESO NEGADO');
    h = await leerCon(p, '.cap.ent', 'AVBA-0005');
    ok(/vetado/.test(h.clase) && /PÓLIZA DE SEGURO VENCIDA/.test(h.texto), 'MARTA (póliza vencida): ACCESO NEGADO');
    h = await leerCon(p, '.cap.ent', 'AVBA-0006');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado/.test(h.clase) && /✔\s*Póliza de seguro vigente hasta/.test(h.texto), 'ROSA (póliza vigente): ENTRADA REGISTRADA');
    // El extranjero: el IMSS vacío y «ACE VENCE …» en el SUA. Antes: «SIN IMSS», ACCESO NEGADO; ahora entra en verde (sin internet:
    // la caseta decide con su copia de la base, con la MISMA regla del servidor)
    h = await leerCon(p, '.cap.ent', 'AVBA-0007');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion/.test(h.clase) && /✔\s*Póliza de seguro \(ACE\) vigente hasta/.test(h.texto) && !/SIN IMSS|SIN SUA/.test(h.texto),
       'MATIAS (extranjero: el IMSS vacío y ACE vigente en el SUA): ENTRADA REGISTRADA en verde, «✔ Póliza de seguro (ACE) vigente hasta …»');
    h = await leerCon(p, '.cap.ent', 'AVBA-0008');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /PÓLIZA DE SEGURO VENCIDA/.test(h.texto) && !/SIN IMSS/.test(h.texto), 'ISAURA (ACE vencida): ACCESO NEGADO por la póliza vencida (no por «SIN IMSS»)');

    // 6) «Buscar persona»: sus requisitos con la ruta crítica en rojo
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.fill('#buscar-q', 'AVBA-0002');
    await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    await p.waitForFunction(() => /SIN IMSS/.test(document.getElementById('per-req').textContent), null, { timeout: 8000 });
    const per = (await p.textContent('#per-req')).replace(/\s+/g, ' ');
    ok(/NO PUEDE ENTRAR/.test(per) && /⛔\s*SIN IMSS/.test(per) && /⛔\s*SIN SUA/.test(per), '«Buscar persona» a LUCIA: «⛔ NO PUEDE ENTRAR», «⛔ SIN IMSS», «⛔ SIN SUA»');
    ok(await p.evaluate(() => !!document.querySelector('#per-req .req-caja.critico')), '…en su caja roja');
    await p.screenshot({ path: 'tests/referencia/pantalla/ruta_critica_persona.png' });
    await p.click('#per-cerrar');

    // 7) La tableta sola (lectura continua en la ENTRADA): el panel en rojo y sin registrar
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0005'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /ACCESO NEGADO/.test(x.textContent); }, null, { timeout: 8000 });
    const panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    ok(/MARTA ELENA QUIROZ SALAS/.test(panel) && /PÓLIZA DE SEGURO VENCIDA/.test(panel) && /No se registró su entrada/.test(panel), 'lectura continua: MARTA, «⛔ ACCESO NEGADO», la póliza vencida, sin registrar');
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('rojo'), '…a pantalla completa en ROJO');
    await p.screenshot({ path: 'tests/referencia/pantalla/ruta_critica_tableta.png' });
    await p.evaluate(() => window.__qr(null));
    await espera(1500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('00005','5')") === '0', 'su entrada no se registró');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
