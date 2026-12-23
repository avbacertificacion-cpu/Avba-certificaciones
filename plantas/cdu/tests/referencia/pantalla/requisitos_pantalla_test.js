// Requisitos de ingreso en la caseta (accesos.html + api/Requisitos.php), en la planta CDU que lee QR, con la cámara simulada.
// Pedido del usuario: «tenemos salud, exámenes médicos, y ahí dice que ya están vencidos… Nos tiene que dar ese aviso de que
// está vencido. Todos los que estén aprobados en calificación de inducción también, la vigencia de inducción»; y el siguiente
// paso: «un supervisor… haga el escaneo del QR… y le muestre… los cursos que tiene activos». La base de ingreso se carga con
// «Cargar Excel» (la columna CARNET «AVBA-0001» y las de salud, inducción y cursos). Contra las dos plantas
// (tests/referencia/plantas.sh). Personas, NSS y fechas inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_requisitos_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);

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
    // ── La base de ingreso de CDU: carnet, nombre, empresa, salud, inducción y cursos (como la del cliente) ──
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', '12345678901', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA', dia(-30), dia(-20), dia(-10), 'APROBADO', dia(170), dia(-100), dia(265), dia(-400), dia(-35)],
      ['AVBA-0002', '12345678902', 'LUCIA FERNANDA OCHOA MIRELES', 'GE-ATENSA', 'VENCIDO ', dia(-200), null, null, null, null, null, null, null],
      ['AVBA-0003', '12345678903', 'NORMA ISELA TREVIÑO GARZA', 'GE-OLAGUE', dia(-10), 'VENCIDO', dia(-3), 'APROBADO', dia(178), null, null, null, null],
      ['AVBA-0004', '12345678904', 'TEODORO SAUCEDO IBARRA', 'GE VERNOVA', 'NO APTO', 'DENEGADO', dia(-5), 'APROBADO', dia(175), null, null, null, null],
      ['AVBA-0005', '12345678905', 'MARTA ELENA QUIROZ SALAS', 'GE VERNOVA', dia(-30), 'NA', dia(-10), 'APROBADO', dia(170), null, null, null, null]
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas = sys.argv[1], json.load(open(sys.argv[2]))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (5, 'SALUD (EXAMENES MEDICOS)'), (7, 'INDUCCION INGRESO'), (10, 'ALTURAS'), (12, 'IZAJE ')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION',
           'DC-3 ALTURAS', 'VIGENCIA DC3 ALTURAS', 'DC-3 IZAJE', 'VIGENCIA DC3 IZAJE '])
v = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d') if isinstance(x, str) and len(x) == 10 and x[4] == '-' else x
for f in filas: ws.append([v(x) for x in f])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && /Requisitos de ingreso al día de 5 personas/.test(carga.message), 'la base de ingreso de CDU se carga con sus requisitos: ' + carga.message);

    // ── La caseta de CDU: la base con sus requisitos llega al equipo ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 5 && x.personas['2'] && x.personas['2'][3]; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(true, 'la copia de la base del equipo trae los requisitos de cada persona');

    // 1) ENTRADA de quien no cumple: la pantalla en amarillo con lo que le falta o tiene vencido
    let h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /LUCIA FERNANDA OCHOA MIRELES/.test(h.texto), 'el QR del carnet AVBA-0002 registra la ENTRADA de LUCIA');
    ok(/atencion/.test(h.clase), 'le falta la inducción y tiene vencido el examen: la confirmación va en AMARILLO');
    ok(/⚠ REQUISITOS DE INGRESO/.test(h.texto) && /✖\s*SIN INDUCCIÓN/.test(h.texto) && /✖\s*CERTIFICADO MÉDICO VENCIDO/.test(h.texto) &&
       new RegExp('✖\\s*ANTIDOPING VENCIDO \\(es del ' + dmy(dia(-200)) + '\\)').test(h.texto),
       'la caja «REQUISITOS DE INGRESO» dice: sin inducción, certificado médico vencido y antidoping vencido (con su fecha)');
    await p.screenshot({ path: 'tests/referencia/pantalla/requisitos_entrada.png' });
    ok(await p.evaluate(() => { const c = document.querySelector('#hecho .req-caja'); return !!c && c.classList.contains('mal'); }), '…en su caja de aviso');

    // 2) ENTRADA de quien cumple: su inducción y su examen vigentes, sin amarillo
    h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(!/atencion|vetado/.test(h.clase) && /REQUISITOS DE INGRESO/.test(h.texto) && !/✖/.test(h.texto) &&
       new RegExp('✔\\s*Inducción vigente hasta ' + dmy(dia(170))).test(h.texto) && /✔\s*Certificado médico vigente hasta/.test(h.texto) && /✔\s*Antidoping vigente hasta/.test(h.texto),
       'RAMIRO cumple: inducción, certificado y antidoping vigentes (✔), en verde');

    // 2b) Un resultado que dice que NO pasó: el certificado «NO APTO» y el antidoping «DENEGADO» son ✖ (como vencidos), en amarillo
    h = await leerCon(p, '.cap.ent', 'AVBA-0004');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /TEODORO SAUCEDO IBARRA/.test(h.texto) && /atencion/.test(h.clase) &&
       /✖\s*CERTIFICADO MÉDICO: NO APTO/.test(h.texto) && /✖\s*ANTIDOPING: DENEGADO/.test(h.texto) && /✔\s*Inducción vigente/.test(h.texto),
       'certificado «NO APTO» y antidoping «DENEGADO»: ✖ en la caja de requisitos y la confirmación en AMARILLO (antes salían como aviso)');

    // 2c) «NA» en el antidoping = no aplica (respuesta del usuario): no se avisa; con lo demás vigente, en verde
    h = await leerCon(p, '.cap.ent', 'AVBA-0005');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /MARTA ELENA QUIROZ SALAS/.test(h.texto) && !/atencion|vetado/.test(h.clase) && !/✖/.test(h.texto) &&
       /✔\s*Antidoping: no aplica/.test(h.texto) && /✔\s*Certificado médico vigente/.test(h.texto),
       'antidoping «NA»: «✔ Antidoping: no aplica» y la entrada en verde (antes: «✖ SIN ANTIDOPING» en amarillo)');

    // 3) En la SALIDA no se revisan
    h = await leerCon(p, '.cap.sal', 'AVBA-0002');
    ok(/SALIDA REGISTRADA/.test(h.texto) && !/REQUISITOS DE INGRESO/.test(h.texto) && !/atencion/.test(h.clase), 'en la SALIDA no salen los requisitos (son para entrar)');

    // 4) «Última credencial leída»: también sus requisitos
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    const ult = (await p.textContent('#tarjeta-ultima')).replace(/\s+/g, ' ');
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(ult) && /SIN INDUCCIÓN/.test(ult) && /ANTIDOPING VENCIDO/.test(ult), '«Última credencial leída» también enseña sus requisitos');

    // 5) «Buscar persona» por su carnet: requisitos y cursos (el supervisor ve qué tiene vigente)
    await p.fill('#buscar-q', 'AVBA-0001');
    await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    await p.waitForFunction(() => /Cursos:/.test(document.getElementById('per-req').textContent), null, { timeout: 8000 });
    const per = (await p.textContent('#per-req')).replace(/\s+/g, ' ');
    ok(/RAMIRO/.test(await p.textContent('#per-nombre')), 'buscar «AVBA-0001» abre a RAMIRO');
    ok(/Cursos: 1 vigente · 1 vencido/.test(per) && new RegExp('ALTURAS\\s*vigente hasta ' + dmy(dia(265))).test(per) && new RegExp('IZAJE\\s*VENCIDO el ' + dmy(dia(-35))).test(per),
       'sus cursos: ALTURAS vigente y IZAJE vencido: ' + per.slice(0, 220));
    ok(await p.evaluate(() => { const l = [...document.querySelectorAll('#per-req [data-curso] b')].map(x => x.textContent); return l[0] === 'ALTURAS' && l[1] === 'IZAJE'; }), 'los cursos vigentes van primero');
    await p.screenshot({ path: 'tests/referencia/pantalla/requisitos_persona.png' });
    await p.click('#per-cerrar');

    // 6) «📷 Leer credencial» en «Buscar persona»: se lee el QR y se abre esa persona
    ok(await p.isVisible('#buscar-leer'), '«Buscar persona» tiene el botón «📷 Leer credencial»');
    await p.click('#buscar-leer');
    await p.waitForSelector('#lqr:not([hidden])');
    ok(/BUSCAR PERSONA/.test(await p.textContent('#lqr .lqr-tit')), 'la cámara dice «BUSCAR PERSONA»');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0003'));
    await p.waitForFunction(() => !document.getElementById('v-persona').hidden && /NORMA/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 });
    await p.evaluate(() => window.__qr(null));
    ok(/ANTIDOPING VENCIDO/.test(await p.textContent('#per-req')), 'leído su QR, se abre NORMA con sus requisitos (antidoping vencido)');
    await espera(1500);
    ok(execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00003'"`).toString().trim() === '0',
       'buscar no registra nada (ni entrada ni salida)');
    await p.click('#per-cerrar');

    // 7) Lectura continua (equipo fijo en la ENTRADA): el panel en amarillo con lo que le falta
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0003'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRADA/.test(x.textContent); }, null, { timeout: 8000 });
    const panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    ok(/ENTRADA REGISTRADA/.test(panel) && /NORMA ISELA/.test(panel) && /✖ ANTIDOPING VENCIDO/.test(panel), 'lectura continua: el panel dice «✖ ANTIDOPING VENCIDO»');
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('amarillo'), '…en amarillo');
    await p.evaluate(() => window.__qr(null));
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
