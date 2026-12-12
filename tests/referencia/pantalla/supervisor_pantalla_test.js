// El perfil SUPERVISOR (supervisor.html; sólo en la planta que lo tiene: CDU). Pedido del usuario: «un perfil para supervisor, una
// pantalla muy básica solo con un botón muy grande que pida escanear qr y muestre todos los cursos Dc3 que tiene activos».
// Contra las dos plantas (tests/referencia/plantas.sh): en CDU el perfil existe y en ATC no (ATC no cambia). Con la cámara simulada.
// Personas, NSS y empresas inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const ATC = 'http://localhost:8796/controlaccesos/';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_supervisor_pantalla/';
const PASS = 'prueba-local-9';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const masMeses = (f, m) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };
async function api(base, tok, action, payload, metodo) {
  const h = tok ? { Authorization: 'Bearer ' + tok } : {};
  const r = metodo === 'GET'
    ? await fetch(base + 'api/index.php?action=' + action + (payload ? '&' + new URLSearchParams(payload) : ''), { headers: h })
    : await fetch(base + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action, payload: payload || {} }) });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) {}
  return { http: r.status, j: j || {}, t };
}
/** Una consulta con el enlace especial de los supervisores (sin sesión): la clave en el encabezado X-Enlace */
async function conEnlace(base, k, action, payload) {
  const r = await fetch(base + 'api/index.php?action=' + action + (payload ? '&' + new URLSearchParams(payload) : ''), { headers: { 'X-Enlace': k } });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) {}
  return { http: r.status, j: j || {}, t };
}
const cuantos = () => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "SELECT COUNT(*) FROM accesos_registros"`).toString().trim();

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
/** Toca el botón grande, enseña el QR a la cámara y regresa lo que dice el resultado */
async function escanear(p, texto) {
  await p.click('#b-escanear');
  await p.waitForSelector('#lqr:not([hidden])');
  const antes = await p.evaluate(() => { const r = document.getElementById('res'); return r.hidden ? '' : r.innerHTML; });
  await p.evaluate(u => window.__qr(u), svgQR(texto));
  await p.waitForSelector('#lqr', { state: 'hidden', timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  await p.waitForFunction(a => { const r = document.getElementById('res'); return !r.hidden && r.innerHTML !== a; }, antes, { timeout: 4000 });
  return (await p.textContent('#res')).replace(/\s+/g, ' ');
}
const cursosEnPantalla = p => p.evaluate(() => [...document.querySelectorAll('#res li.cu')].map(li => ({
  nombre: li.dataset.curso, clase: li.className.replace('cu ', ''), vencido: !!li.closest('details'), texto: li.textContent.replace(/\s+/g, ' ') })));

(async () => {
  const b = await chromium.launch();
  try {
    // ── 1) El perfil sólo existe en CDU: en ATC no se puede crear ni poner (ATC no cambia) ──
    let r = await api(ATC, 'tok-admin', 'CUENTA_CREAR', { usuario: 'sup.atc', nombre: 'SUPERVISOR ATC', rol: 'SUPERVISOR', password: PASS });
    ok(r.j.status === 'error' && /no existe en la planta ATC/.test(r.j.message), 'ATC: no se puede crear una cuenta de supervisor: ' + r.j.message);
    r = await api(ATC, 'tok-admin', 'CUENTAS_LISTAR', null, 'GET');
    ok(r.j.status === 'success' && Array.isArray(r.j.perfiles_planta) && r.j.perfiles_planta.length === 0, 'ATC: Cuentas no ofrece perfiles de otra planta (perfiles_planta vacío)');
    const cliente = (r.j.cuentas || []).find(c => c.usuario === 'cliente');
    r = await api(ATC, 'tok-admin', 'CUENTA_EDITAR', { id: cliente && cliente.id, rol: 'SUPERVISOR' });
    ok(r.j.status === 'error' && /no existe en la planta ATC/.test(r.j.message), 'ATC: tampoco se le puede cambiar el perfil a supervisor a una cuenta');
    r = await api(CDU, 'tok-admin', 'CUENTAS_LISTAR', null, 'GET');
    ok(r.j.status === 'success' && (r.j.perfiles_planta || []).includes('SUPERVISOR'), 'CDU: Cuentas ofrece el perfil de supervisor');
    r = await api(CDU, 'tok-admin', 'CUENTA_CREAR', { usuario: 'sup.izajes', nombre: 'SUPERVISOR DE IZAJES', rol: 'SUPERVISOR', password: PASS });
    ok(r.j.status === 'success', 'CDU: se crea la cuenta del supervisor: ' + r.j.message);

    // ── 2) La base de ingreso de CDU con sus cursos (como la del cliente): vigente, por vencer, vencido y uno sin vigencia ──
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', '12345678901', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEMO', dia(-30), dia(-20), dia(-10), 'APROBADO', dia(170), dia(-100), dia(265), dia(-400), dia(-35), null],
      ['AVBA-0002', '12345678902', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES EJEMPLO', 'VENCIDO', dia(-200), null, null, null, null, null, null, null, null],
      ['AVBA-0003', '12345678903', 'NORMA ISELA TREVIÑO GARZA', 'IZAJES PRUEBA', dia(-10), dia(-3), dia(-3), 'APROBADO', dia(178), dia(-355), dia(10), null, null, dia(-30)],
      ['AVBA-0004', '12345678904', 'OSCAR BENITO LIZARRAGA PEÑA', 'IZAJES PRUEBA', dia(-10), dia(-3), dia(-3), 'APROBADO', dia(178), null, null, dia(-500), dia(-135), null]
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas = sys.argv[1], json.load(open(sys.argv[2]))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'PERSONAL DE PRUEBA'
for col, t in ((1, 'DATOS GENERALES'), (5, 'SALUD (EXAMENES MEDICOS)'), (7, 'INDUCCION INGRESO'), (10, 'ALTURAS'), (12, 'IZAJE '), (14, 'OTROS')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION',
           'DC-3 ALTURAS', 'VIGENCIA DC3 ALTURAS', 'DC-3 IZAJE', 'VIGENCIA DC3 IZAJE ', 'DC-3 MONTACARGAS'])
v = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d') if isinstance(x, str) and len(x) == 10 and x[4] == '-' else x
for f in filas: ws.append([v(x) for x in f])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && /Requisitos de ingreso al día de 4 personas/.test(carga.message), 'la base de ingreso de CDU se carga con sus cursos: ' + carga.message);

    // ── 3) El servidor: el supervisor sólo consulta los cursos (sin llave de subida, sin permisos ni la salud) ──
    r = await api(CDU, '', 'LOGIN', { usuario: 'sup.izajes', password: PASS });
    ok(r.j.status === 'success' && r.j.rol === 'SUPERVISOR' && r.j.llave_envio === '', 'el supervisor entra (sin llave de subida: no captura nada)');
    const tok = r.j.token;
    r = await api(CDU, tok, 'CURSOS_CAJA', { version: '' }, 'GET');
    const P = r.j.personas || {};
    ok(r.j.status === 'success' && r.j.total === 4 && r.j.cursos === 5, 'CURSOS_CAJA: 4 personas con 5 cursos');
    ok(Array.isArray(P['1']) && P['1'][0] === '00001' && /RAMIRO/.test(P['1'][1]) && P['1'][2] === 'CONSTRUCTORA DEMO' && P['1'][3].length === 2 && P['2'].length === 3,
       'de cada persona sólo su ID, nombre, empresa y cursos (LUCIA, sin cursos, sin 4.º dato)');
    ok(!('permisos' in r.j) && !/VENCIDO|APROBADO|"(in|me|ad|sa|hs|k)":/.test(r.t), 'sin permisos ni la salud ni la inducción (no los necesita)');
    const v = r.j.version;
    r = await api(CDU, tok, 'CURSOS_CAJA', { version: v }, 'GET');
    ok(r.j.sin_cambios === true, 'con la versión que ya tiene: «sin cambios» (unos bytes)');
    for (const [accion, metodo, payload] of [['PADRON_CAJA', 'GET'], ['ACCESOS_PERSONA', 'GET', { id: '1' }], ['LISTAR_ACCESOS', 'GET'], ['TABLERO', 'GET'],
                                              ['CUENTAS_LISTAR', 'GET'], ['ACCESO_REGISTRAR', 'POST', { uid: 'x1', codigo: '00001', tipo: 'E' }],
                                              ['PERMISO_AGREGAR', 'POST', { codigo: '00001', tipos: 'HERRAMIENTA' }], ['LLAVE_ENVIO', 'POST'], ['ACCESO_INCIDENCIA', 'POST', { codigo: '1' }]]) {
      r = await api(CDU, tok, accion, payload, metodo);
      ok(r.http === 403 && /sólo consulta los cursos/.test(r.j.message || ''), 'el supervisor no puede ' + accion + ' (403)');
    }
    r = await api(CDU, tok, 'SESION', null, 'GET');
    ok(r.j.status === 'success' && r.j.rol === 'SUPERVISOR' && r.j.nombre_rol === 'Supervisor · cursos DC-3', 'SESION: «Supervisor · cursos DC-3»');
    r = await api(CDU, tok, 'ACCESOS_TARJETA_REGLAS', null, 'GET');
    ok(r.j.status === 'success' && r.j.reglas.qr && r.j.reglas.qr.carnet, 'las reglas del lector de QR (el carnet AVBA-0001) sí');
    const foto = await fetch(CDU + 'descargar.php?tipo=persona_foto&id=1&token=' + tok);
    ok(foto.status === 403, 'descargar.php no le da nada (403)');
    r = await api(CDU, 'tok-planta', 'CURSOS_CAJA', null, 'GET');
    ok(r.http === 403, 'la copia del supervisor no es para otros perfiles (el administrador de la planta: 403)');
    r = await api(CDU, 'tok-punto1', 'CURSOS_CAJA', null, 'GET');
    ok(r.http === 403, '…ni para el guardia (403)');

    // ── 4) La pantalla: entra, se descarga su copia y sale el botón muy grande ──
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await ctx.addInitScript(camara);
    const p = await ctx.newPage();
    p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    p.on('dialog', d => d.accept());
    await p.goto(CDU + 'login.html');
    await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'sup.izajes'); await p.fill('#password', PASS);
    await p.click('#b-login');
    await p.waitForSelector('#ca-base #cab-base.hecho', { timeout: 8000 });
    const prep = (await p.textContent('#ca-base')).replace(/\s+/g, ' ');
    ok(/Preparando este equipo/.test(prep) && /Cursos del personal/.test(prep) && /4 personas · 5 cursos/.test(prep) && !/Fotografías|Avisos/.test(prep),
       'al entrar: «Preparando este equipo» baja los cursos del personal (4 personas · 5 cursos), sin avisos ni fotos');
    await p.waitForURL(/supervisor\.html/, { timeout: 8000 });
    await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    const ls = await p.evaluate(() => ({ cursos: !!localStorage.getItem('ca_cdu_cursos'), padron: !!localStorage.getItem('ca_cdu_padron') }));
    ok(ls.cursos && !ls.padron, 'su copia va aparte (ca_cursos): no toca la base de la caseta (ca_padron)');
    const caja = await p.evaluate(() => { const r = document.getElementById('b-escanear').getBoundingClientRect(); return { alto: r.height, ancho: r.width }; });
    ok(caja.alto >= 400 && caja.ancho >= 360, 'el botón de los cursos, muy grande (abajo, el de las incidencias): ' + Math.round(caja.ancho) + '×' + Math.round(caja.alto) + ' px');
    ok(/ESCANEAR QR/.test(await p.textContent('#b-escanear')) && await p.isHidden('#res'), 'dice «ESCANEAR QR» y todavía no hay resultado');
    await p.waitForFunction(() => /4 personas con 5 cursos/.test(document.getElementById('base-tx').textContent), null, { timeout: 5000 });
    ok(true, 'abajo dice lo que tiene el equipo: «4 personas con 5 cursos… Sirve sin internet»');
    ok(await p.isHidden('#atras'), 'el supervisor no tiene menú: sólo esta pantalla (y Salir)');
    await p.screenshot({ path: 'tests/referencia/pantalla/supervisor_inicio.png' });

    // ── 5) RAMIRO: 1 curso vigente (ALTURAS) y 1 vencido (IZAJE, aparte) ──
    await p.click('#b-escanear');
    await p.waitForSelector('#lqr:not([hidden])');
    ok(/CURSOS DC-3/.test(await p.textContent('#lqr .lqr-tit')) && await p.evaluate(() => document.getElementById('lqr').classList.contains('centrado')),
       'la cámara dice «CURSOS DC-3» y el recuadro va al centro');
    await p.click('#lqr [data-a=cancelar]');
    await p.waitForSelector('#lqr', { state: 'hidden' });
    let t = await escanear(p, 'AVBA-0001');
    ok(/AVBA-0001/.test(t) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(t) && /CONSTRUCTORA DEMO/.test(t), 'leído el QR AVBA-0001: su carnet, nombre y empresa');
    ok(/1 curso DC-3 vigente/.test(await p.textContent('#res-resumen')) && (await p.getAttribute('#res-resumen', 'class')).includes('si'), '«✔ 1 curso DC-3 vigente» en verde');
    let cu = await cursosEnPantalla(p);
    ok(cu.length === 2 && cu[0].nombre === 'ALTURAS' && cu[0].clase === 'vigente' && !cu[0].vencido && cu[0].texto.includes('Vigente hasta ' + dmy(dia(265))) &&
       cu[0].texto.includes('Tomado el ' + dmy(dia(-100))), 'ALTURAS vigente hasta ' + dmy(dia(265)) + ' (tomado el ' + dmy(dia(-100)) + ')');
    ok(cu[1].nombre === 'IZAJE' && cu[1].vencido && cu[1].texto.includes('Venció el ' + dmy(dia(-35))), 'IZAJE vencido: aparte, en «vencidos (no cuentan)»');
    ok(await p.evaluate(() => !document.getElementById('res-vencidos').open), '…cerrado (con cursos vigentes, los vencidos no estorban)');
    const fijo = await p.evaluate(() => { const b = document.getElementById('b-escanear'), r = b.getBoundingClientRect();
      return { pos: getComputedStyle(b).position, abajo: innerHeight - r.bottom, alto: r.height, izq: r.left, der: innerWidth - r.right, tx: b.textContent }; });
    ok(fijo.pos === 'fixed' && fijo.abajo < 40 && fijo.alto >= 70 && /ESCANEAR OTRO QR/.test(fijo.tx), 'el botón queda abajo, fijo y grande: «ESCANEAR OTRO QR»');
    ok(Math.abs(fijo.izq - fijo.der) < 2 && fijo.der >= 10, 'con el mismo margen a los dos lados (no se sale de la pantalla): ' + Math.round(fijo.izq) + ' y ' + Math.round(fijo.der) + ' px');
    ok(/1 vencido \(no cuenta\)/.test(await p.textContent('#res-vencidos summary')), '«1 vencido (no cuenta)»');
    await p.screenshot({ path: 'tests/referencia/pantalla/supervisor_cursos.png' });

    // ── 6) NORMA: 2 vigentes: MONTACARGAS (sin columna de vigencia: un año desde el curso) y ALTURAS por vencer (en ámbar) ──
    t = await escanear(p, 'AVBA-0003');
    cu = await cursosEnPantalla(p);
    ok(/NORMA ISELA TREVIÑO GARZA/.test(t) && /2 cursos DC-3 vigentes/.test(t), 'NORMA: «2 cursos DC-3 vigentes»');
    const mont = cu.find(c => c.nombre === 'MONTACARGAS'), alt = cu.find(c => c.nombre === 'ALTURAS');
    ok(mont && mont.clase === 'vigente' && mont.texto.includes('Vigente hasta ' + dmy(masMeses(dia(-30), 12))) && /vigencia calculada: 12 meses desde el curso/.test(mont.texto) && /OTROS/.test(mont.texto),
       'MONTACARGAS sin vigencia en la base: vigente hasta ' + dmy(masMeses(dia(-30), 12)) + ' (calculada: 12 meses desde el curso)');
    ok(alt && alt.clase === 'por_vencer' && alt.texto.includes('Vence el ' + dmy(dia(10)) + ' · en 10 días'), 'ALTURAS por vencer: «⚠ Vence el ' + dmy(dia(10)) + ' · en 10 días» (en ámbar)');
    ok(cu[0].nombre === 'MONTACARGAS' && cu[1].nombre === 'ALTURAS', 'los vigentes primero, después los que están por vencer');
    // La misma regla que el servidor (Requisitos::curso): lo que dice «Buscar persona» de la caseta
    r = await api(CDU, 'tok-admin', 'ACCESOS_PERSONA', { id: '3' }, 'GET');
    const srv = ((r.j.requisitos || {}).cursos || []).map(c => c[0] + ':' + c[4]).sort().join(','), pant = cu.map(c => c.nombre + ':' + c.clase).sort().join(',');
    ok(srv && srv === pant, 'la pantalla y el servidor deciden igual qué está vigente: ' + pant + (srv === pant ? '' : ' (servidor: ' + srv + ')'));
    await p.screenshot({ path: 'tests/referencia/pantalla/supervisor_por_vencer.png' });

    // ── 7) OSCAR: sólo vencidos; LUCIA: sin cursos; un carnet que no está; una credencial temporal ──
    t = await escanear(p, 'AVBA-0004');
    ok(/OSCAR BENITO LIZARRAGA PEÑA/.test(t) && /Sin cursos DC-3 vigentes/.test(await p.textContent('#res-resumen')) && (await p.getAttribute('#res-resumen', 'class')).includes('no'),
       'OSCAR: «✖ Sin cursos DC-3 vigentes» en rojo');
    ok(await p.evaluate(() => document.getElementById('res-vencidos').open) && /IZAJE/.test(await p.textContent('#res-vencidos')), '…y sus vencidos a la vista (IZAJE)');
    t = await escanear(p, 'AVBA-0002');
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(t) && /Sin cursos registrados/.test(t), 'LUCIA: «Sin cursos registrados»');
    t = await escanear(p, 'AVBA-0999');
    ok(/AVBA-0999/.test(t) && /No está en la base del personal/.test(t), 'un carnet que no está: «No está en la base del personal»');
    t = await escanear(p, 'CDU-0100');
    ok(/CDU-0100/.test(t) && /Es una credencial temporal/.test(t), 'una credencial temporal: «Es una credencial temporal» (no es de una persona)');

    // ── 8) «Escribir ID» si el QR no se lee: el número del carnet ──
    await p.click('#b-escanear');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.click('#lqr [data-a=escribir]');
    ok(/Número del carnet, sin «AVBA-»/.test(await p.textContent('#lqr form.lqr-escribir label')) && /Ver sus cursos/.test(await p.textContent('#lqr form.lqr-escribir button[type=submit]')),
       '«Escribir ID» pide el número del carnet y su botón dice «Ver sus cursos» (no registra nada)');
    await p.fill('#lqr form.lqr-escribir input', '3');
    const antesEsc = await p.evaluate(() => document.getElementById('res').innerHTML);
    await p.click('#lqr form.lqr-escribir button[type=submit]');
    await p.waitForSelector('#lqr', { state: 'hidden' });
    // Con internet, primero se le preguntan sus cursos al servidor (la consulta en línea, cuidado 25)
    await p.waitForFunction(a => document.getElementById('res').innerHTML !== a, antesEsc, { timeout: 4000 }).catch(() => {});
    t = (await p.textContent('#res')).replace(/\s+/g, ' ');
    ok(/NORMA ISELA/.test(t) && /AVBA-0003/.test(t) && /número escrito a mano/.test(t), 'escrito «3»: NORMA (AVBA-0003), «número escrito a mano»');

    // ── 9) Sin internet: con la copia del equipo ──
    await ctx.setOffline(true);
    await p.evaluate(() => window.dispatchEvent(new Event('offline')));
    t = await escanear(p, 'AVBA-0001');
    ok(/RAMIRO/.test(t) && /1 curso DC-3 vigente/.test(t), 'sin internet: el QR de RAMIRO enseña sus cursos igual (de la copia del equipo)');
    ok(/sin internet: con la copia del equipo/.test(await p.textContent('#base-tx')), 'abajo dice «sin internet: con la copia del equipo»');
    await ctx.setOffline(false);
    await espera(300);

    // ── 10) Nada registra: no hay entradas ni salidas del supervisor ──
    ok(execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "SELECT COUNT(*) FROM accesos_registros"`).toString().trim() === '0', 'escanear no registra nada');

    // ── 11) Las demás páginas lo mandan a la suya (la app abre accesos.html) ──
    for (const pag of ['accesos.html', 'index.html', 'tablero.html']) {
      await p.goto(CDU + pag);
      await p.waitForURL(/supervisor\.html/, { timeout: 8000 });
      ok(true, pag + ' manda al supervisor a su pantalla');
    }
    // ── 12) Salir ──
    await p.waitForSelector('#b-salir');
    await p.click('#b-salir');
    await p.waitForURL(/login\.html/, { timeout: 8000 });
    ok(!(await p.evaluate(() => localStorage.getItem('ca_cdu_sesion'))), '«Salir» cierra la sesión y regresa al inicio de sesión');
    await ctx.close();

    // ── 13) Cuentas: la opción sólo en CDU (en ATC la lista no cambia) ──
    const adm = await b.newContext({ viewport: { width: 1100, height: 900 } });
    await adm.addInitScript(() => {
      if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1');
      const s = JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
      localStorage.setItem('ca_sesion', s); localStorage.setItem('ca_cdu_sesion', s);
    });
    const pa = await adm.newPage();
    pa.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    await pa.goto(CDU + 'cuentas.html');
    await pa.waitForFunction(() => /sup\.izajes/.test(document.getElementById('lista').textContent), null, { timeout: 8000 });
    ok(await pa.$('#c-rol option[value=SUPERVISOR]') !== null, 'Cuentas de CDU ofrece «Supervisor (escanea el QR del carnet y ve los cursos DC-3 vigentes…)»');
    ok(/Supervisor · cursos DC-3/.test(await pa.textContent('#lista')), 'la cuenta del supervisor sale como «Supervisor · cursos DC-3»');
    await pa.click('#b-nueva'); await pa.selectOption('#c-rol', 'SUPERVISOR');
    ok(await pa.isVisible('#nota-sup'), 'al elegirlo, explica qué hace (cursos vigentes, incidencias, sin registrar entradas ni salidas)');
    await pa.goto(ATC + 'cuentas.html');
    await pa.waitForFunction(() => /punto1/.test(document.getElementById('lista').textContent), null, { timeout: 8000 });
    ok(await pa.$('#c-rol option[value=SUPERVISOR]') === null, 'Cuentas de ATC no tiene el perfil (ATC no cambia)');
    await adm.close();

    // ── 14) El ENLACE especial de los supervisores, sin usuario ni contraseña. Pedido del usuario: «Para los supervisores no será
    //        necesario iniciar sesión, solo debe ser una URL especial». Sólo Administración AVBA lo maneja; en ATC no existe ──
    r = await api(ATC, 'tok-admin', 'SUP_ENLACE', null, 'GET');
    ok(r.j.status === 'error' && /no hay supervisores/.test(r.j.message), 'ATC: el enlace de supervisores no existe: ' + r.j.message);
    r = await api(CDU, 'tok-planta', 'SUP_ENLACE', null, 'GET');
    ok(r.http === 403, 'CDU: sólo Administración AVBA maneja el enlace (el administrador de la planta: 403)');
    r = await api(CDU, '', 'CURSOS_CAJA', { version: '' }, 'GET');
    ok(r.http === 401, 'sin sesión ni enlace no se da la copia de los cursos (401)');
    const adm2 = await b.newContext({ viewport: { width: 1100, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await adm2.addInitScript(() => {
      if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1');
      const s = JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
      localStorage.setItem('ca_sesion', s); localStorage.setItem('ca_cdu_sesion', s);
    });
    const pc = await adm2.newPage();
    pc.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    pc.on('dialog', d => d.accept());
    await pc.goto(CDU + 'cuentas.html');
    await pc.waitForSelector('#c-enlace:not([hidden]) #b-enlace-crear', { timeout: 8000 });
    ok(/Enlace para supervisores/.test(await pc.textContent('#c-enlace')) && /Todavía no hay enlace/.test(await pc.textContent('#c-enlace')) && await pc.isVisible('#qr-prueba svg'),
       'Cuentas de CDU: la tarjeta «Enlace para supervisores (sin contraseña)», todavía sin enlace, con el QR del código de prueba');
    await pc.click('#b-enlace-crear');
    await pc.waitForSelector('#enlace-url', { timeout: 8000 });
    const url = await pc.inputValue('#enlace-url');
    const K = url.split('#k=')[1] || '';
    ok(/^http:\/\/localhost:8796\/controlaccesos-cdu\/supervisor\.html#k=[A-Za-z0-9_-]{32}$/.test(url), 'al crearlo: la dirección de la pantalla del supervisor con su clave (…supervisor.html#k=…)');
    ok(await pc.isVisible('#qr-enlace svg path') && await pc.isVisible('#qr-prueba svg path'), 'con el QR del enlace (para abrirlo con la cámara del teléfono) y el del código de prueba');
    await pc.click('#b-enlace-copiar');
    await pc.waitForFunction(() => /Enlace copiado/.test(document.getElementById('toast').textContent), null, { timeout: 4000 });
    ok(await pc.evaluate(() => navigator.clipboard.readText()) === url, '«Copiar el enlace» lo deja listo para pegar en el mensaje');
    ok(await pc.getAttribute('#b-enlace-abrir', 'href') === url, '«Abrir» lleva al enlace');
    // Los dos QR se leen con el mismo lector de la página (jsQR): el del enlace trae la dirección completa
    await pc.addScriptTag({ url: CDU + 'js/qr/jsQR.min.js' });
    const leidos = await pc.evaluate(async () => {
      const lee = sel => new Promise(fin => {
        const svg = document.querySelector(sel + ' svg').cloneNode(true); svg.setAttribute('width', '600'); svg.setAttribute('height', '600');
        const i = new Image();
        i.onload = () => {
          const c = document.createElement('canvas'); c.width = c.height = 600; const g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 600); g.drawImage(i, 0, 0, 600, 600);
          const r = window.jsQR(g.getImageData(0, 0, 600, 600).data, 600, 600); fin(r ? r.data : null);
        };
        i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
      });
      return { enlace: await lee('#qr-enlace'), prueba: await lee('#qr-prueba') };
    });
    ok(leidos.enlace === url && leidos.prueba === '99999', 'los dos QR se leen: el del enlace trae la dirección completa y el de prueba «99999»');
    await pc.screenshot({ path: 'tests/referencia/pantalla/supervisor_enlace_cuentas.png', fullPage: true });

    // El servidor: con el enlace sólo la copia de los cursos y las reglas del lector; nada más
    r = await conEnlace(CDU, K, 'CURSOS_CAJA', { version: '' });
    ok(r.http === 200 && r.j.status === 'success' && r.j.total === 4 && r.j.cursos === 5, 'con el enlace (encabezado X-Enlace), sin sesión: la copia de los cursos (4 personas, 5 cursos)');
    r = await conEnlace(CDU, K, 'ACCESOS_TARJETA_REGLAS');
    ok(r.j.status === 'success' && r.j.reglas.qr && r.j.reglas.qr.prueba === '99999', '…y las reglas del lector de QR (con el código de prueba «99999»)');
    for (const accion of ['PADRON_CAJA', 'ACCESOS_PERSONA', 'TABLERO', 'CUENTAS_LISTAR', 'SESION']) {
      r = await conEnlace(CDU, K, accion, { id: '1' });
      ok(r.http === 401, 'con el enlace no se puede nada más: ' + accion + ' (401)');
    }
    r = await conEnlace(CDU, K.slice(0, -1) + (K.endsWith('A') ? 'B' : 'A'), 'CURSOS_CAJA');
    ok(r.http === 401 && r.j.codigo === 'ENLACE', 'una clave que no es la del enlace: «Este enlace ya no sirve…» (401)');
    r = await conEnlace(ATC, K, 'CURSOS_CAJA');
    ok(r.http === 401 && r.j.codigo === 'ENLACE', 'el enlace de CDU no sirve en ATC');

    // ── 15) La pantalla con el enlace, en un teléfono sin ninguna cuenta: entra directo, baja los cursos y lee el QR ──
    const sup = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await sup.addInitScript(camara);
    const ps = await sup.newPage();
    ps.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    const pedidas = [];
    ps.on('request', q => { if (q.url().includes('api/index.php')) pedidas.push({ url: q.url(), enlace: q.headers()['x-enlace'] || '' }); });
    await ps.goto(url);
    await ps.waitForFunction(() => /4 personas con 5 cursos/.test(document.getElementById('base-tx').textContent), null, { timeout: 8000 });
    ok(await ps.isVisible('#b-escanear') && await ps.isHidden('#b-salir') && await ps.isHidden('#pie-pass') && await ps.isHidden('#atras'),
       'abre directo la pantalla del supervisor, sin usuario ni contraseña (sin «Salir» ni «Cambiar mi contraseña»)');
    ok(pedidas.length > 0 && pedidas.every(x => !x.url.includes(K)) && pedidas.some(x => x.enlace === K), 'la clave nunca va en la dirección de las consultas: sólo en el encabezado X-Enlace');
    await ps.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    t = await escanear(ps, 'AVBA-0003');
    ok(/NORMA ISELA TREVIÑO GARZA/.test(t) && /2 cursos DC-3 vigentes/.test(t), 'con el enlace: el QR de NORMA enseña sus cursos vigentes');
    const lsS = await ps.evaluate(() => ({ k: localStorage.getItem('ca_cdu_sup_enlace'), cursos: !!localStorage.getItem('ca_cdu_cursos'), ses: localStorage.getItem('ca_cdu_sesion') }));
    ok(lsS.k === K && lsS.cursos && !lsS.ses, 'el equipo recuerda el enlace y guarda su copia de los cursos; no hay sesión de nadie');
    await ps.screenshot({ path: 'tests/referencia/pantalla/supervisor_enlace.png' });
    await ps.goto(CDU + 'supervisor.html');
    await ps.waitForFunction(() => /4 personas con 5 cursos/.test(document.getElementById('base-tx').textContent), null, { timeout: 8000 });
    ok(await ps.isHidden('#sin-enlace') && await ps.isVisible('#b-escanear'), 'abierta otra vez sin el «#k=…» (desde el historial): entra igual con el enlace que recuerda el equipo');

    // ── 16) El código de PRUEBA (99999): una persona de prueba con un curso de cada clase (no es de la base) ──
    await ps.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    t = await escanear(ps, '99999');
    cu = await cursosEnPantalla(ps);
    ok(await ps.isVisible('#res-prueba') && /Código de PRUEBA/.test(t) && /No es una persona real/.test(t) && /PERSONA DE PRUEBA/.test(t) && /PRUEBA · 99999/.test(t),
       'el QR de prueba: «🧪 Código de PRUEBA… No es una persona real» y «PERSONA DE PRUEBA»');
    ok(/2 cursos DC-3 vigentes/.test(await ps.textContent('#res-resumen')), '«✔ 2 cursos DC-3 vigentes» (el de alturas no cuenta: su leyenda dice NO APTO PARA ALTURAS)');
    const curso = n => cu.find(c => c.nombre === n) || {};
    ok(curso('TRABAJOS EN ALTURAS').clase === 'vigente restringido' && /NO PUEDE REALIZARLO/.test(curso('TRABAJOS EN ALTURAS').texto) &&
       curso('BLOQUEO Y ETIQUETADO (LOTO)').clase === 'vigente' && /vigencia calculada/.test(curso('BLOQUEO Y ETIQUETADO (LOTO)').texto) &&
       curso('MONTACARGAS').clase === 'por_vencer' && /en 12 días/.test(curso('MONTACARGAS').texto) && curso('ANDAMIERO').vencido === true,
       'un curso de cada clase: vigente que NO puede realizar (sus condiciones de trabajo), vigente con la vigencia calculada, por vencer («en 12 días») y vencido (aparte)');
    await ps.screenshot({ path: 'tests/referencia/pantalla/supervisor_prueba.png', fullPage: true });
    await ps.click('#b-escanear');
    await ps.waitForSelector('#lqr:not([hidden])');
    await ps.click('#lqr [data-a=escribir]');
    await ps.fill('#lqr form.lqr-escribir input', '99999');
    await ps.click('#lqr form.lqr-escribir button[type=submit]');
    await ps.waitForSelector('#lqr', { state: 'hidden' });
    t = (await ps.textContent('#res')).replace(/\s+/g, ' ');
    ok(/PERSONA DE PRUEBA/.test(t) && /número escrito a mano/.test(t), 'escrito a mano «99999»: también la persona de prueba');

    // ── 17) En la caseta el código de prueba NO se registra (ni leído ni escrito a mano) ──
    const cas = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await cas.addInitScript(() => {
      if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1');
      localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D' }));
    });
    await cas.addInitScript(camara);
    const pg = await cas.newPage();
    pg.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    pg.on('dialog', d => d.accept());
    await pg.goto(CDU + 'accesos.html');
    await pg.waitForSelector('.cap.ent', { timeout: 10000 });
    await pg.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    // (las reglas del lector ya llegaron: traen el código de prueba)
    await pg.waitForFunction(() => { try { const r = JSON.parse(localStorage.getItem('ca_cdu_tarjeta_reglas') || 'null'); return !!(r && r.qr && r.qr.prueba); } catch (e) { return false; } }, null, { timeout: 8000 });
    const antesCas = cuantos();
    await pg.click('.cap.ent');
    await pg.waitForSelector('#lqr:not([hidden])');
    await pg.evaluate(u => window.__qr(u), svgQR('99999'));
    await pg.waitForFunction(() => /código de PRUEBA/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 8000 });
    ok(await pg.isVisible('#lqr'), 'caseta: el QR de prueba no se registra — «Es el código de PRUEBA de la pantalla del supervisor: aquí no se registra nada» y la cámara sigue abierta');
    await pg.evaluate(() => window.__qr(null));
    await pg.click('#lqr [data-a=escribir]');
    await pg.fill('#lqr form.lqr-escribir input', '99999');
    await pg.click('#lqr form.lqr-escribir button[type=submit]');
    ok(/código de PRUEBA/.test(await pg.textContent('#lqr form.lqr-escribir .err')) && await pg.isVisible('#lqr'), '…ni escrito a mano «99999»');
    await espera(800);
    ok(cuantos() === antesCas, 'y no quedó ningún registro en la caseta');
    await cas.close();

    // ── 18) «Cambiar el enlace»: el anterior deja de servir y el teléfono que lo tenía borra su copia ──
    await pc.click('#b-enlace-cambiar');
    await pc.waitForFunction(u => { const i = document.getElementById('enlace-url'); return i && i.value !== u; }, url, { timeout: 8000 });
    const url2 = await pc.inputValue('#enlace-url');
    ok(url2 !== url && /#k=[A-Za-z0-9_-]{32}$/.test(url2), '«Cambiar el enlace» pone uno nuevo');
    await ps.evaluate(() => window.dispatchEvent(new Event('online')));
    await ps.waitForSelector('#enlace-mal:not([hidden])', { timeout: 8000 });
    const lsM = await ps.evaluate(() => ({ k: localStorage.getItem('ca_cdu_sup_enlace'), cursos: localStorage.getItem('ca_cdu_cursos') }));
    ok(/ya no sirve/.test(await ps.textContent('#enlace-mal')) && await ps.isHidden('#todo') && !lsM.k && !lsM.cursos,
       'el teléfono con el enlace anterior: «Este enlace ya no sirve…» y borra del equipo la clave y la copia de los cursos');
    await ps.goto('about:blank');
    await ps.goto(url2);
    await ps.waitForFunction(() => /4 personas con 5 cursos/.test(document.getElementById('base-tx').textContent), null, { timeout: 8000 });
    ok(await ps.isVisible('#b-escanear'), 'con el enlace nuevo vuelve a entrar y baja otra vez los cursos');
    await pc.click('#b-enlace-quitar');
    await pc.waitForSelector('#b-enlace-crear', { timeout: 8000 });
    r = await conEnlace(CDU, url2.split('#k=')[1], 'CURSOS_CAJA');
    ok(r.http === 401 && r.j.codigo === 'ENLACE', '«Desactivar»: ya nadie entra con el enlace (401)');
    await sup.close();

    // ── 19) Sin enlace y sin cuenta: la pantalla dice cómo se abre (no pide usuario ni contraseña) ──
    const nada = await b.newContext({ viewport: { width: 412, height: 915 } });
    const pn = await nada.newPage();
    pn.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    await pn.goto(CDU + 'supervisor.html');
    await pn.waitForSelector('#sin-enlace:not([hidden])', { timeout: 8000 });
    ok(/enlace para supervisores/.test(await pn.textContent('#sin-enlace')) && await pn.isHidden('#todo') && /login\.html/.test(await pn.getAttribute('#sin-enlace a', 'href')),
       'sin enlace ni cuenta: «Esta pantalla se abre con el enlace para supervisores…» (y Administración puede iniciar sesión)');
    await nada.close();

    // ── 20) ATC no cambia: Cuentas no tiene la tarjeta del enlace ──
    await pc.goto(ATC + 'cuentas.html');
    await pc.waitForFunction(() => /punto1/.test(document.getElementById('lista').textContent), null, { timeout: 8000 });
    ok(await pc.isHidden('#c-enlace'), 'Cuentas de ATC no tiene la tarjeta del enlace');
    await adm2.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
function espera(ms) { return new Promise(r => setTimeout(r, ms)); }
