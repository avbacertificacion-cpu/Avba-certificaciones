// El personal de AVBA entra en VERDE aunque le falte algo (CDU: regla ingreso.exentas de api/plantas/cdu.json; accesos.html y
// api/Requisitos.php). Pedido del usuario: «En el ingreso, los que vengan con la compañía Avba deben aparecer en verde aún cuando les
// falte algo, solo los de Avba». A quien es de AVBA (la palabra completa en su empresa: «AVBA», «AVBA INSPECTIONS»; «AVBAR» no) no se
// le revisan en la ENTRADA los requisitos de ingreso ni la ruta crítica (sin antidoping, o sin IMSS ni SUA, entra y se registra en
// verde, sin la caja de requisitos). Lo que no es algo que le falte sigue igual: el veto (rojo) y sus incidencias (en la entrada, morado). Con los
// botones, en la tableta sola y en «Buscar persona» (sus requisitos, sin rojo). Contra las dos plantas (tests/referencia/plantas.sh),
// con la cámara simulada. Personas, NSS y fechas inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const A = CDU + 'api/index.php';
const D = '/tmp/ca_avba_verde_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = q => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const hoy = dia(0);
const post = async (accion, tok, payload = {}) => (await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                    body: JSON.stringify({ action: accion, payload }) })).json();
// Una foto JPEG inventada (un cuadro de color), como la que manda la cola del teléfono: así nadie pide «la primera vez» su foto
const jpg = (r, g, b) => Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,${r},${g},${b})); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const fotoDe = async (codigo, k) => {
  const fd = new FormData();
  for (const [c, v] of Object.entries({ action: 'PERSONA_FOTO', uid: 'fp-' + String(k).padStart(10, '0'), codigo, capturado: `${hoy} 05:40:00` })) fd.append(c, v);
  fd.append('foto', new Blob([jpg(40 + k * 20, 90, 140)], { type: 'image/jpeg' }), 'foto.jpg');
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: fd })).json();
};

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
  return { clase: await p.getAttribute('#hecho', 'class'), texto: (await p.textContent('#hecho')).replace(/\s+/g, ' '),
           caja: await p.evaluate(() => !!document.querySelector('#hecho .req-caja')) };
}
const registros = c => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('${c}','${String(+c)}') AND tipo = 'entrada'`);

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ingreso de CDU (con la ruta crítica): de AVBA, de otras empresas y una que se llama parecido (AVBAR) ──
    // [carnet, N° IMSS, SUA sep, SUA oct, nombre, empresa, sin antidoping]
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', '', '', '', 'GERARDO MONTALVO TREJO', 'AVBA', 1],                             // de AVBA: sin IMSS, SUA ni antidoping
      ['AVBA-0002', '12345678901', '', 'OK', 'PAULINA ROSALES ESCAMILLA', 'AVBA INSPECTIONS', 1], // de AVBA: sin antidoping
      ['AVBA-0003', '', '', '', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 0],        // otra empresa, sin IMSS ni SUA: NO ENTRA
      ['AVBA-0004', '12345678902', '', 'OK', 'OSCAR DANIEL AVENDAÑO RIOS', 'AVBAR SA DE CV', 1], // AVBAR no es AVBA: amarillo
      ['AVBA-0005', '12345678903', '', 'OK', 'TEODORO SAUCEDO IBARRA', 'AVBA', 0],               // de AVBA y VETADO: rojo
      ['AVBA-0006', '', '', '', 'ROSA ELENA GALVAN PEÑA', 'AVBA', 0],                            // de AVBA con una incidencia: morado
      ['AVBA-0007', '', '', '', 'JULIAN ANDRES BECERRA OLVERA', 'AVBA', 1],                      // de AVBA (la tableta sola): verde
      ['AVBA-0008', '12345678904', '', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'AVBAR SA DE CV', 1]   // AVBAR (la tableta sola): amarillo
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (7, 'SALUD (EXAMENES MEDICOS)'), (9, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA SEPTIEMBRE 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas: ws.append(r[:6] + [f(fecha), None if r[6] else f(fecha), f(fecha), 'APROBADO', f(vig)])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    const rq = carga.requisitos || {};
    ok(carga.status === 'success' && rq.exentos === 5 && rq.ruta_exentos === 3 && rq.ruta_critica === 1,
       'la base se carga: 5 son de AVBA (3 sin su IMSS ni SUA entran de todos modos) y sólo 1 NO podrá entrar: ' + JSON.stringify([rq.exentos, rq.ruta_exentos, rq.ruta_critica]));

    // ── La revisión de «Cargar Excel» lo dice antes de guardar ──
    const adm = await equipo(b, ses('admin'));
    await adm.goto(CDU + 'personal.html');
    await adm.waitForSelector('#b-importar', { timeout: 8000 });
    await adm.click('#b-importar');
    await adm.setInputFiles('#imp-archivo', D + 'ingreso.xlsx');
    await adm.waitForSelector('#imp-ruta', { timeout: 10000 });
    const ex = (await adm.textContent('#imp-exentos').catch(() => '')).replace(/\s+/g, ' ');
    const rv = (await adm.textContent('#imp-ruta')).replace(/\s+/g, ' ');
    ok(/5 personas de AVBA/.test(ex) && /entran en verde aunque les falte algo/.test(ex), 'la revisión: «5 personas de AVBA (entran en verde aunque les falte algo…)»: ' + ex);
    ok(/1 persona NO podrá entrar/.test(rv) && /3 de AVBA sin su IMSS o su SUA \(entran en verde/.test(rv), 'la ruta crítica: 1 NO podrá entrar y «3 de AVBA sin su IMSS o su SUA (entran en verde…)»: ' + rv.slice(0, 300));
    await adm.context().close();

    // ── Sus fotografías (así nadie pide la de la primera vez), el veto de TEODORO y la incidencia de ROSA ──
    for (let k = 1; k <= 8; k++) { const f = await fotoDe('0000' + k, k); if (f.status !== 'success') ok(false, 'la foto de ' + k + ': ' + JSON.stringify(f)); }
    let r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00005', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', 'se veta a TEODORO (de AVBA): ' + (r.message || ''));
    r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: 'inc-0000000001', incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: `${hoy} 05:45:00`, lugar: 'ACCESO', codigo: '00006', origen: 'tarjeta' });
    ok(r.status === 'success', 'ROSA (de AVBA) tiene una incidencia');

    // ── La caseta de CDU ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 8 && x.personas['1'] && x.personas['1'][2] === 'AVBA' && x.personas['1'][3]; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'); return x && x.ingreso && (x.ingreso.exentas || []).indexOf('AVBA') >= 0; } catch (e) { return false; } }, null, { timeout: 10000 })
      .then(() => ok(true, 'la caseta tiene la regla: AVBA entra en verde aunque le falte algo'), () => ok(false, 'la caseta no recibió la regla ingreso.exentas'));

    // 1) GERARDO (AVBA): sin IMSS, sin SUA y sin antidoping → VERDE, se registra, sin la caja de requisitos
    let h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /GERARDO MONTALVO TREJO/.test(h.texto) && !/vetado|atencion/.test(h.clase),
       'GERARDO (AVBA, sin IMSS, SUA ni antidoping): «ENTRADA REGISTRADA» en VERDE (' + h.clase + ')');
    ok(!h.caja && !/SIN IMSS|SIN SUA|SIN ANTIDOPING|ACCESO NEGADO/.test(h.texto), '…sin la caja de requisitos ni «ACCESO NEGADO»');
    await p.screenshot({ path: 'tests/referencia/pantalla/avba_verde_entrada.png' });
    const ult = (await p.textContent('#ultima')).replace(/\s+/g, ' ');
    ok(/GERARDO MONTALVO TREJO/.test(ult) && !(await p.evaluate(() => !!document.querySelector('#ultima .req-caja'))), '«Última credencial leída»: GERARDO, sin la caja de requisitos');

    // 2) PAULINA (AVBA INSPECTIONS): sin antidoping → VERDE
    h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/vetado|atencion/.test(h.clase) && !h.caja && !/SIN ANTIDOPING/.test(h.texto), 'PAULINA (AVBA INSPECTIONS, sin antidoping): VERDE');

    // 3) Las demás empresas como siempre: LUCIA sin IMSS ni SUA no entra; OSCAR (AVBAR) sin antidoping, amarillo
    h = await leerCon(p, '.cap.ent', 'AVBA-0003');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /SIN IMSS/.test(h.texto), 'LUCIA (MONTAJES DEL GOLFO, sin IMSS ni SUA): sigue en ROJO, «ACCESO NEGADO»');
    h = await leerCon(p, '.cap.ent', 'AVBA-0004');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /atencion/.test(h.clase) && h.caja && /SIN ANTIDOPING/.test(h.texto), 'OSCAR (AVBAR: no es AVBA, sin antidoping): sigue en AMARILLO con «SIN ANTIDOPING»');

    // 4) De AVBA, pero con un veto o una incidencia: eso no es algo que le falte, sigue igual
    h = await leerCon(p, '.cap.ent', 'AVBA-0005');
    ok(/vetado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /Agresión a un guardia/.test(h.texto), 'TEODORO (AVBA y VETADO): sigue en ROJO, «ACCESO NEGADO» con el motivo del veto');
    h = await leerCon(p, '.cap.ent', 'AVBA-0006');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /morado/.test(h.clase) && /INCIDENCIA/i.test(h.texto) && !h.caja && !/SIN IMSS/.test(h.texto),
       'ROSA (AVBA, sin IMSS ni SUA, con una incidencia): entra, en MORADO por la incidencia (no por lo que le falta)');
    await espera(2500);
    ok(registros('00001') === '1' && registros('00002') === '1' && registros('00006') === '1', 'las entradas de GERARDO, PAULINA y ROSA (AVBA) se registraron en el servidor');
    ok(registros('00003') === '0' && registros('00005') === '0', 'las de LUCIA (sin IMSS ni SUA) y TEODORO (vetado), no');
    ok(sql("SELECT COUNT(*) FROM accesos_incidencias WHERE codigo IN ('00001','00006') AND tipo = 'RUTA_CRITICA'") === '0', 'al personal de AVBA no se le anota «Intentó entrar sin IMSS o SUA»');

    // 5) «Buscar persona»: sus requisitos (qué le falta), sin rojo ni «NO PUEDE ENTRAR»
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.fill('#buscar-q', 'AVBA-0001');
    await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    await p.waitForFunction(() => /SIN IMSS/.test(document.getElementById('per-req').textContent), null, { timeout: 8000 });
    const per = (await p.textContent('#per-req')).replace(/\s+/g, ' ');
    ok(await p.evaluate(() => !!document.querySelector('#per-req .req-caja.exenta') && !document.querySelector('#per-req .req-caja.critico')), '«Buscar persona» a GERARDO: su caja de requisitos en verde (personal de AVBA), no en rojo');
    ok(/PERSONAL DE AVBA/.test(per) && /Entra en verde aunque le falte algo/.test(per) && /✖\s*SIN IMSS/.test(per) && /✖\s*SIN ANTIDOPING/.test(per) && !/NO PUEDE ENTRAR|⛔/.test(per),
       '…dice «PERSONAL DE AVBA · Entra en verde aunque le falte algo» y lo que le falta (✖ SIN IMSS, ✖ SIN ANTIDOPING), sin «NO PUEDE ENTRAR»');
    await p.screenshot({ path: 'tests/referencia/pantalla/avba_verde_persona.png' });
    await p.click('#per-cerrar');
    await p.fill('#buscar-q', 'AVBA-0003');
    await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    // (se espera SU caja: «SIN IMSS» ya estaba en la de GERARDO y a veces se leía antes de que se pintara la de LUCIA)
    await p.waitForFunction(() => !!document.querySelector('#per-req .req-caja.critico'), null, { timeout: 8000 }).catch(() => {});
    ok(await p.evaluate(() => !!document.querySelector('#per-req .req-caja.critico') && /NO PUEDE ENTRAR/.test(document.getElementById('per-req').textContent)), '…a LUCIA (otra empresa): sigue en rojo, «NO PUEDE ENTRAR»');
    await p.click('#per-cerrar');

    // 6) La tableta sola (lectura continua en la ENTRADA): JULIAN (AVBA) en VERDE a pantalla completa; NORMA (AVBAR) en amarillo
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0007'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /JULIAN ANDRES BECERRA OLVERA/.test(x.textContent); }, null, { timeout: 8000 });
    let panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    let clase = await p.getAttribute('#lqr .lqr-panel', 'class');
    ok(/ENTRADA REGISTRADA/.test(panel) && clase.includes('verde') && !/SIN IMSS|SIN SUA|SIN ANTIDOPING|ACCESO NEGADO/.test(panel),
       'tableta sola: JULIAN (AVBA, sin IMSS, SUA ni antidoping): «ENTRADA REGISTRADA» a pantalla completa en VERDE (' + clase + ')');
    await p.screenshot({ path: 'tests/referencia/pantalla/avba_verde_tableta.png' });
    await p.evaluate(() => window.__qr(null));
    await espera(800);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0008'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /NORMA ISELA/.test(x.textContent); }, null, { timeout: 8000 });
    panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    clase = await p.getAttribute('#lqr .lqr-panel', 'class');
    ok(clase.includes('amarillo') && /SIN ANTIDOPING/.test(panel), 'tableta sola: NORMA (AVBAR, sin antidoping): sigue en AMARILLO');
    await p.evaluate(() => window.__qr(null));
    await espera(2000);
    ok(registros('00007') === '1' && registros('00008') === '1', 'las dos entradas de la tableta sola se registraron');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
