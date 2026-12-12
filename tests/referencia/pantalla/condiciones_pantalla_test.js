// Las CONDICIONES DE TRABAJO de cada persona en las pantallas (CDU: regla ingreso.condiciones de api/plantas/cdu.json; accesos.html,
// supervisor.html y la revisión de «Cargar Excel»). Pedido del usuario: «para CDU en la columna BS vamos a encontrar unas leyendas. Ahí
// se van a poner las condiciones de trabajo. Por ejemplo, no apto para alturas. Cuando el supervisor escanee o cuando los del ingreso
// escaneen, deberá aparecer esa leyenda de no apto para alturas. O en su defecto cualquier otra observación que se tenga». La caseta la
// enseña como una observación (su recuadro en la confirmación de la entrada y de la salida, en «Última credencial leída» y en «Buscar
// persona»; en la tableta sola, el panel en amarillo), también al personal de AVBA, y el supervisor arriba de sus cursos, también sin
// internet. Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada. Personas y fechas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const A = CDU + 'api/index.php';
const D = '/tmp/ca_condiciones_pantalla/';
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
// Una foto JPEG inventada (un cuadro de color): así nadie pide «la primera vez» su foto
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
async function equipo(b, s, ancho = 412) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', s]);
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
           cond: await p.evaluate(() => { const c = document.querySelector('#hecho .cond-caja'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; }) };
}
/** El supervisor: toca el botón grande, enseña el QR a la cámara y regresa lo que dice el resultado */
async function escanear(p, texto) {
  await p.click('#b-escanear');
  await p.waitForSelector('#lqr:not([hidden])');
  const antes = await p.evaluate(() => { const r = document.getElementById('res'); return r.hidden ? '' : r.innerHTML; });
  await p.evaluate(u => window.__qr(u), svgQR(texto));
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  await p.waitForFunction(a => { const r = document.getElementById('res'); return !r.hidden && r.innerHTML !== a; }, antes, { timeout: 6000 });
  return { texto: (await p.textContent('#res')).replace(/\s+/g, ' '),
           cond: await p.evaluate(() => { const c = document.getElementById('res-condiciones'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; }) };
}
const registros = (c, t) => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('${c}','${String(+c)}') AND tipo = '${t}'`);

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ingreso de CDU con la columna «CONDICIONES DE TRABAJO» (con su título, después de la suspensión) ──
    // [carnet, nombre, empresa, condiciones de trabajo]
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'No apto para alturas'],
      ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'NA'],
      ['AVBA-0003', 'TEODORO SAUCEDO IBARRA', 'AVBA INSPECTIONS', 'No apto para espacios confinados'],       // de AVBA: también
      ['AVBA-0004', 'PAULINA ROSALES ESCAMILLA', 'SERVICIOS DEL NORTE', 'Sólo trabajos en piso'],           // la tableta sola
      ['AVBA-0005', 'JULIAN ANDRES BECERRA OLVERA', 'SERVICIOS DEL NORTE', '']                              // la tableta sola, sin nada
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" "${dia(-20)}" "${dia(170)}" "${dia(-40)}" "${dia(325)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig, fcur, vcur = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5], sys.argv[6]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO'), (11, 'IZAJE')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ',
           'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'DC3 TRABAJOS EN ALTURAS', 'VIGENCIA', 'TIEMPO DE SUSPENSIÓN', 'CONDICIONES DE TRABAJO'])
for r in filas: ws.append([r[0], '12345678901', 'OK', r[1], r[2], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig), f(fcur), f(vcur), '', r[3]])
wb.save(ruta)
EOF`);

    // ── 1) La revisión de «Cargar Excel» lo dice antes de guardar ──
    const adm = await equipo(b, ses('admin'));
    await adm.goto(CDU + 'personal.html');
    await adm.waitForSelector('#b-importar', { timeout: 8000 });
    await adm.click('#b-importar');
    await adm.setInputFiles('#imp-archivo', D + 'ingreso.xlsx');
    await adm.waitForSelector('#imp-condiciones', { timeout: 10000 });
    const rv = (await adm.textContent('#imp-condiciones')).replace(/\s+/g, ' ');
    ok(/3 personas traen condiciones de trabajo/.test(rv) && /NO APTO PARA ALTURAS/.test(rv) && /la caseta y el supervisor las enseñan/.test(rv),
       'la revisión: «3 personas traen condiciones de trabajo (p. ej. «NO APTO PARA ALTURAS»…): la caseta y el supervisor las enseñan…»: ' + rv);
    await adm.context().close();
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && (carga.requisitos || {}).condiciones === 3, 'la base se carga (3 con condiciones de trabajo): ' + carga.message);
    for (let k = 1; k <= 5; k++) { const f = await fotoDe('0000' + k, k); if (f.status !== 'success') ok(false, 'la foto de ' + k + ': ' + JSON.stringify(f)); }

    // ── 2) La caseta de CDU, con los botones ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 5 && x.personas['1'] && x.personas['1'][3] && x.personas['1'][3].ct; } catch (e) { return false; } }, null, { timeout: 10000 })
      .then(() => ok(true, 'la copia de la base de la caseta trae la leyenda de RAMIRO'), () => ok(false, 'la copia de la base de la caseta no trae la leyenda'));
    let h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto) && !/vetado|morado/.test(h.clase), 'RAMIRO: «ENTRADA REGISTRADA» (entra: es informativa) (' + h.clase + ')');
    ok(/CONDICIONES DE TRABAJO/.test(h.cond) && /NO APTO PARA ALTURAS/.test(h.cond), '…con el recuadro «CONDICIONES DE TRABAJO · NO APTO PARA ALTURAS»: ' + h.cond);
    const tam = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#hecho .cond-caja .ley')).fontSize));
    ok(tam >= 20, '…con la leyenda en grande (' + tam + ' px)');
    await p.screenshot({ path: 'tests/referencia/pantalla/condiciones_entrada.png' });
    const ult = await p.evaluate(() => { const c = document.querySelector('#ultima .cond-caja'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; });
    ok(/NO APTO PARA ALTURAS/.test(ult), '«Última credencial leída» también la enseña');
    h = await leerCon(p, '.cap.sal', 'AVBA-0001');
    ok(/SALIDA REGISTRADA/.test(h.texto) && /NO APTO PARA ALTURAS/.test(h.cond), 'en su SALIDA también');
    h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && h.cond === '', 'LUCIA («NA» en la columna): sin el recuadro');
    h = await leerCon(p, '.cap.ent', 'AVBA-0003');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/atencion|vetado/.test(h.clase) && /NO APTO PARA ESPACIOS CONFINADOS/.test(h.cond),
       'TEODORO (de AVBA): entra en verde y la leyenda se enseña igual');
    await espera(2000);
    ok(registros('00001', 'entrada') === '1' && registros('00001', 'salida') === '1' && registros('00003', 'entrada') === '1', 'las entradas y la salida se registraron');

    // ── 3) «Buscar persona» ──
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.fill('#buscar-q', 'AVBA-0001');
    await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])');
    await p.waitForFunction(() => !!document.querySelector('#per-req .cond-caja'), null, { timeout: 8000 }).catch(() => {});
    const per = await p.evaluate(() => { const c = document.querySelector('#per-req .cond-caja'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; });
    ok(/NO APTO PARA ALTURAS/.test(per), '«Buscar persona» a RAMIRO: el recuadro arriba de sus requisitos y cursos');
    ok(/TRABAJOS EN ALTURAS/.test(await p.textContent('#per-req')), '…y su curso DC-3 de alturas sigue en sus cursos (la leyenda no se lee como curso)');
    await p.screenshot({ path: 'tests/referencia/pantalla/condiciones_persona.png' });
    await p.click('#per-cerrar');

    // ── 4) La tableta sola (lectura continua en la ENTRADA): PAULINA en amarillo con su leyenda; JULIAN en verde ──
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0004'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /PAULINA ROSALES ESCAMILLA/.test(x.textContent); }, null, { timeout: 8000 });
    let panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    let clase = await p.getAttribute('#lqr .lqr-panel', 'class');
    ok(/ENTRADA REGISTRADA/.test(panel) && clase.includes('amarillo') && /CONDICIONES DE TRABAJO: SÓLO TRABAJOS EN PISO/.test(panel),
       'tableta sola: PAULINA, «ENTRADA REGISTRADA» en AMARILLO con «CONDICIONES DE TRABAJO: SÓLO TRABAJOS EN PISO» (' + clase + ')');
    await p.screenshot({ path: 'tests/referencia/pantalla/condiciones_tableta.png' });
    await p.evaluate(() => window.__qr(null));
    await espera(800);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0005'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /JULIAN ANDRES/.test(x.textContent); }, null, { timeout: 8000 });
    panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    clase = await p.getAttribute('#lqr .lqr-panel', 'class');
    ok(clase.includes('verde') && !/CONDICIONES DE TRABAJO/.test(panel), 'tableta sola: JULIAN (sin leyenda), en verde');
    await p.evaluate(() => window.__qr(null));
    await espera(1500);
    ok(registros('00004', 'entrada') === '1' && registros('00005', 'entrada') === '1', 'las dos entradas de la tableta sola se registraron');
    await p.context().close();

    // ── 5) El supervisor, con su enlace (sin cuenta), en un teléfono de 390 px ──
    const r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: CDU });
    const url = String(r.url || '');
    ok(url.includes('supervisor.html#k='), 'Administración crea el enlace de los supervisores');
    const ps = await equipo(b, null, 390);
    await ps.goto(url);
    await ps.waitForFunction(() => /5 personas/.test(document.getElementById('base-tx').textContent), null, { timeout: 10000 });
    await ps.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    // Pedido del usuario: «el supervisor debe ver la leyenda de que no se puede realizar trabajos en altura… y debe ser la prioridad,
    // debe aparecer antes que todos los cursos»
    let s = await escanear(ps, 'AVBA-0001');
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(s.texto) && /⛔ CONDICIONES DE TRABAJO/.test(s.cond) && /NO APTO PARA ALTURAS/.test(s.cond) &&
       (await ps.getAttribute('#res-condiciones', 'class')).includes('no-apto'), 'supervisor: RAMIRO con «⛔ CONDICIONES DE TRABAJO · NO APTO PARA ALTURAS», en rojo');
    ok(/No puede realizar TRABAJOS EN ALTURAS aunque su curso esté vigente/.test(s.cond), '…y dice qué curso no puede realizar aunque esté vigente');
    const orden = await ps.evaluate(() => [...document.querySelectorAll('#res-condiciones, #res-restringidos-tx, #res-resumen, #res li.cu')].map(e => e.id || 'curso'));
    ok(orden[0] === 'res-condiciones' && orden.indexOf('res-restringidos-tx') > 0, '…la leyenda es lo primero, antes que todos los cursos: ' + orden.join(' > '));
    ok(await ps.evaluate(() => { const li = document.querySelector('#res-restringidos li.cu');
                                 return !!li && li.classList.contains('restringido') && li.dataset.curso === 'TRABAJOS EN ALTURAS' && /NO PUEDE REALIZARLO/.test(li.textContent) && /Su curso: Vigente hasta/.test(li.textContent); }),
       '…su curso de alturas, vigente, marcado «⛔ NO PUEDE REALIZARLO» (con su vigencia)');
    ok(/1 curso vigente que NO puede realizar/.test(s.texto) && /Sin otros cursos DC-3 vigentes/.test(await ps.textContent('#res-resumen')), '…«⛔ 1 curso vigente que NO puede realizar» y «✖ Sin otros cursos DC-3 vigentes»');
    const tamSup = await ps.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#res-condiciones span')).fontSize));
    ok(tamSup >= 24, '…la leyenda en letra grande (' + tamSup + ' px)');
    ok(await ps.evaluate(() => document.documentElement.scrollWidth <= 390), '…sin moverse de lado en 390 px');
    await ps.screenshot({ path: 'tests/referencia/pantalla/condiciones_supervisor.png' });
    s = await escanear(ps, 'AVBA-0002');
    ok(/LUCIA FERNANDA/.test(s.texto) && s.cond === '' && /1 curso DC-3 vigente/.test(s.texto), 'supervisor: LUCIA, sin el recuadro y con su curso vigente');
    s = await escanear(ps, 'AVBA-0004');
    ok(/SÓLO TRABAJOS EN PISO/.test(s.cond) && !(await ps.getAttribute('#res-condiciones', 'class')).includes('no-apto') && /1 curso DC-3 vigente/.test(s.texto) &&
       await ps.isHidden('#res-restringidos').catch(() => true), 'supervisor: PAULINA («Sólo trabajos en piso», sin un «NO»): la leyenda arriba, en ámbar, y no se le marca ningún curso');
    // Sin internet: con la copia del equipo
    await ps.context().setOffline(true);
    s = await escanear(ps, 'AVBA-0003');
    ok(/TEODORO SAUCEDO IBARRA/.test(s.texto) && /NO APTO PARA ESPACIOS CONFINADOS/.test(s.cond) && /sin internet|copia/i.test(await ps.textContent('#res')),
       'supervisor SIN INTERNET: TEODORO con su leyenda, de la copia del equipo');
    ok((await ps.getAttribute('#res-condiciones', 'class')).includes('no-apto') && /1 curso DC-3 vigente/.test(s.texto) && !(await ps.$('#res-restringidos')),
       '…en rojo, y su curso de alturas no choca con «espacios confinados»: sigue vigente');
    s = await escanear(ps, '99999');
    ok(/PERSONA DE PRUEBA/.test(s.texto) && /NO APTO PARA ALTURAS \(EJEMPLO DE PRUEBA\)/.test(s.cond) && /1 curso vigente que NO puede realizar/.test(s.texto),
       'el código de PRUEBA enseña una leyenda de ejemplo y su curso de alturas como que no lo puede realizar');
    await ps.context().setOffline(false);
    await ps.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
