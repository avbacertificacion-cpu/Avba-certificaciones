// El perfil «Auxiliar» en sus pantallas (sólo CDU; cuidado 30), como en un iPhone (390 px). Pedido del usuario: «necesito poder
// crear un usuario que sea auxiliar, es decir, ese usuario solo podrá entrar a la pestaña para subir el Excel». Cuentas lo ofrece
// con su nota (en ATC no); al iniciar sesión llega a cargar-base.html (sin «Preparando este equipo»), que sólo tiene la tarjeta de
// SharePoint, «Cargar Excel» con su revisión completa («Es la misma persona» incluida), «Cambiar mi contraseña» y «Salir»; cada
// petición de la página está en su lista blanca; las demás páginas lo regresan a la suya; un Excel más viejo no le deja «Cargar a la
// base»; Administración ve su carga en «Últimas cargas de la base» con «(auxiliar)» y lo ve como él en la vista previa. Contra las
// dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const ATC = 'http://localhost:8796/controlaccesos/';
const D = '/tmp/ca_auxiliar_pantalla/';
const PASS = 'clave-auxiliar-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
// Lo que la página del auxiliar puede pedir (api/index.php): nada más
const PERMITIDAS = ['INSTALAR_ESTADO', 'SESION', 'SP_ENLACE', 'SP_ENLACE_GUARDAR', 'PADRON_IMPORTAR', 'CAMBIAR_MI_CONTRASENA', 'LOGOUT', 'LOGIN', 'APP_ANUNCIADA', 'APP_DIAGNOSTICO',
                    'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR', 'PERMISOS_IMPORTAR'];   // los permisos de dispositivos electrónicos (16/12/2026)
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
function excelPermisos(ruta, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'perm.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}perm.json" <<'EOF'
import sys, json, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'EQUIPOS'
ws.append(['CARNET', 'NOMBRE', 'TIPO DE EQUIPO', 'MARCA', 'MODELO', 'NUMERO DE SERIE', 'VIGENCIA'])
for r in json.load(open(sys.argv[2])): ws.append(r)
wb.save(sys.argv[1])
EOF`);
}

function excel(ruta, guardado, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${guardado}" <<'EOF'
import sys, json, re, zipfile, openpyxl
ruta, filas, guardado = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'FECHA DE INDUCCION'])
for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
async function api(base, tok, accion, payload) {
  const r = await fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
                                                  body: JSON.stringify({ action: accion, payload: payload || {} }) });
  return r.json();
}
async function cargarComoAdmin(archivo, extra = {}) {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar'); fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base.xlsx');
  for (const [k, v] of Object.entries(extra)) fd.append(k, JSON.stringify(v));
  return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
}
async function contexto(b, sesion) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/Mexico_City' });
  // Las peticiones multipart («Cargar Excel»): la página dice su acción (el cuerpo con el archivo no se ve desde aquí)
  await ctx.exposeBinding('__anota', (src, a) => { if (src.page && src.page.__acciones) src.page.__acciones.push(a); });
  await ctx.addInitScript(() => {
    const f0 = window.fetch;
    window.fetch = function (input, init) {
      try { const bd = init && init.body; if (bd && typeof bd.get === 'function' && bd.get('action')) window.__anota(String(bd.get('action'))); } catch (e) {}
      return f0.apply(this, arguments);
    };
  });
  if (sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  return ctx;
}
function vigilar(p) {
  p.__acciones = []; p.__descargas = []; p.__dialogos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogos.push(d.message()); d.accept(); });
  p.on('request', q => {
    const u = new URL(q.url());
    if (/descargar\.php$/.test(u.pathname)) p.__descargas.push(u.search);
    if (!/api\/index\.php$/.test(u.pathname)) return;
    let a = u.searchParams.get('action');
    if (!a) { const d = q.postData() || ''; const m = d.match(/"action":"([A-Z_]+)"/); a = m ? m[1] : ''; }
    if (a) p.__acciones.push(a);                                   // (el multipart lo anota la página: __anota, abajo)
  });
  return p;
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.$eval(sel, e => !e.hidden && !e.closest('[hidden]')).catch(() => false);
async function elegirArchivo(p, archivo) {
  await p.click('#b-importar');
  await p.waitForSelector('#v-imp:not([hidden])');
  await p.setInputFiles('#imp-archivo', archivo);
  await p.waitForSelector('#imp-res:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !document.getElementById('imp-revisar').disabled, null, { timeout: 10000 });
}
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  const b = await chromium.launch();
  try {
    const IND = '15/11/2026';
    const P = (n, nombre, puesto = 'SOLDADOR') => ['AVBA-' + String(n).padStart(4, '0'), nombre, 'MONTAJES DEL GOLFO', puesto, IND];
    const BASE = [P(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), P(2, 'LUCIA FERNANDA OCHOA MIRELES', 'AYUDANTE'), P(3, 'NORMA ISELA TREVIÑO GARZA'), P(4, 'JOEL ARMANDO CASTRO PEÑA')];
    excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', BASE);
    excel(D + 'b2.xlsx', '2026-12-07T16:00:00Z', [...BASE, P(5, 'OSCAR IVAN PALOMARES LEAL'), ['', 'ANDREA SOFIA MALDONADO RIOS', 'MONTAJES DEL GOLFO', 'AYUDANTE', IND]]);
    excel(D + 'b3.xlsx', '2026-12-08T16:00:00Z', [...BASE.slice(0, 2), P(3, 'GRISELDA PAOLA RENTERIA ACUÑA'), BASE[3], P(5, 'OSCAR IVAN PALOMARES LEAL'),
                                                   ['', 'ANDREA SOFIA MALDONADO RIOS', 'MONTAJES DEL GOLFO', 'AYUDANTE', IND]]);
    excel(D + 'viejo.xlsx', '2026-12-06T16:00:00Z', BASE);
    excel(D + 'b4.xlsx', '2026-12-09T16:00:00Z', [...BASE.slice(0, 2), P(3, 'GRISELDA PAOLA RENTERIA ACUÑA'), BASE[3], P(5, 'OSCAR IVAN PALOMARES LEAL', 'SUPERVISOR')]);
    // La hoja ordenada: ANA arriba y todos recorridos un número; RAMIRO (AVBA-0001) queda con el AVBA-0006
    excel(D + 'ordenada.xlsx', '2026-12-10T16:00:00Z', [P(1, 'ANA KAREN GUTIERREZ SOLIS'), P(2, 'GRISELDA PAOLA RENTERIA ACUÑA'), P(3, 'JOEL ARMANDO CASTRO PEÑA'),
                                                       P(4, 'LUCIA FERNANDA OCHOA MIRELES', 'AYUDANTE'), P(5, 'OSCAR IVAN PALOMARES LEAL'), P(6, 'RAMIRO ESTEBAN VILLARREAL DUARTE')]);
    let r = await cargarComoAdmin(D + 'b1.xlsx');
    ok(r.status === 'success' && r.aplicado, 'CDU: Administración carga la primera base (4 personas inventadas)');

    // ══ 1) Cuentas: CDU ofrece «Auxiliar» con su nota; ATC no ══
    let ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    let p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('#c-rol option[value="AUXILIAR"]', { state: 'attached', timeout: 8000 }).catch(() => {});
    ok(await p.$('#c-rol option[value="AUXILIAR"]') !== null, 'CDU: Cuentas ofrece el perfil «Auxiliar»');
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'AUXILIAR');
    ok(await visible(p, '#nota-aux') && /sube el Excel/.test(await texto(p, '#nota-aux')) && !(await visible(p, '#campos-guardia')), '…con su nota (sólo sube el Excel de la base) y sin turno');
    await ctx.close();
    ctx = await contexto(b, ['ca_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    p = vigilar(await ctx.newPage());
    await p.goto(ATC + 'cuentas.html');
    await p.waitForSelector('#lista .cuenta, #lista p, #lista table', { timeout: 8000 }).catch(() => {});
    await espera(500);
    ok(await p.$('#c-rol option[value="AUXILIAR"]') === null, 'ATC: Cuentas no ofrece el perfil «Auxiliar»');
    await p.goto(ATC + 'cargar-base.html');
    await p.waitForURL(/personal\.html$/, { timeout: 8000 }).catch(() => {});
    ok(/personal\.html$/.test(p.url()), 'ATC: Administración que abre cargar-base.html va a Personal y permisos');
    ok(!(await visible(p, '#c-sp')) && !(await visible(p, '#c-cargas')), 'ATC: Personal y permisos sin la tarjeta de SharePoint; sin cargas todavía, «Últimas cargas de la base» no sale');
    await ctx.close();
    r = await api(CDU, 'tok-admin', 'CUENTA_CREAR', { usuario: 'aux.base', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: PASS });
    ok(r.status === 'success', 'CDU: Administración crea la cuenta del auxiliar');

    // ══ 2) Inicia sesión: llega a su página (aunque pida volver a Personal y permisos), sin «Preparando este equipo» ══
    ctx = await contexto(b, null);
    p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'login.html?volver=personal.html');
    await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'aux.base'); await p.fill('#password', PASS);
    await Promise.all([p.waitForURL(/cargar-base\.html/, { timeout: 10000 }), p.click('#b-login')]);
    await p.waitForSelector('#todo:not([hidden])');
    ok(/cargar-base\.html$/.test(new URL(p.url()).pathname), 'Al entrar (aunque pidiera volver a Personal y permisos) llega a cargar-base.html');
    ok(await p.$('#ca-base') === null || !(await visible(p, '#ca-base')), 'Sin «Preparando este equipo» (no consulta personas)');
    await p.waitForSelector('#c-sp:not([hidden])', { timeout: 8000 }).catch(() => {});
    ok(await visible(p, '#c-sp') && await visible(p, '#b-importar') && await visible(p, '#b-pass') && await visible(p, '#b-salir'),
       'Su página: la tarjeta de SharePoint, «Cargar Excel», «Cambiar mi contraseña» y «Salir»');
    let nada = [];
    for (const s of ['#lista', '#c-drive', '#c-faltan', '#v-per', '#b-qr', '#c-cargas', '#b-excel', '#b-imp-perm', '#tarjeta-buscar']) if (await p.$(s)) nada.push(s);
    ok(!nada.length, 'Nada más: ni la lista, ni Drive, ni lo de los permisos de Personal y permisos (tiene su propia tarjeta), ni los QR, ni el historial' + (nada.length ? ' (está ' + nada.join(', ') + ')' : ''));
    ok(await sinScrollLateral(p), 'A 390 px, sin moverse de lado');

    // ══ 3) Carga una base más nueva: revisión, «Cargar a la base», sin «Imprimir los QR» ══
    await elegirArchivo(p, D + 'b2.xlsx');
    ok(await visible(p, '#imp-aplicar') && !(await p.$('#imp-bloqueo')), 'La revisión le deja «Cargar a la base»');
    ok(/se guardó en Excel el 07\/12\/2026/.test(await texto(p, '#imp-detalle')), 'La revisión dice cuándo se guardó el Excel');
    ok(await sinScrollLateral(p), 'A 390 px, la revisión sin moverse de lado');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 10000 });
    ok(p.__dialogos.some(t => /Cargar a la base/.test(t)), 'Pregunta antes de cargar');
    ok(await p.$('#imp-msg a[href^="qr.html"]') === null && /Administración AVBA imprime las etiquetas QR de la persona nueva \(10001\)/.test(await texto(p, '#imp-msg')),
       'Sin «Imprimir los QR»: dice que Administración imprime las etiquetas (' + await texto(p, '#imp-msg') + ')');
    ok(await p.getAttribute('#imp-carnets', 'href') === 'carnets.html?fecha=hoy', '…y él sí imprime sus carnets de ingreso: «🪪 Imprimir los carnets de hoy» (cuidado 41)');
    ok(sql("SELECT actualizado_por FROM personal WHERE clave='10001'") === 'MARIELA AUXILIAR DE PRUEBA', 'La persona nueva quedó con su nombre');

    // ══ 4) «Es la misma persona»: desde el 14/12/2026 el auxiliar también la aprueba antes de cargar (pedido del usuario) ══
    await p.click('#v-imp [data-cerrar]');
    await elegirArchivo(p, D + 'b3.xlsx');
    ok(await visible(p, '#imp-otra-persona') && /márcalo ahí y se carga con el nombre corregido/.test(await texto(p, '#imp-otra-persona')) &&
       !/avísale a Administración AVBA: lo aprueba/.test(await texto(p, '#imp-detalle')),
       'Un carnet con el nombre de otra persona se detiene y le dice que lo marque si es la misma persona');
    ok(await p.$('#imp-problemas input[data-misma]') !== null, '…con la casilla «Es la misma persona» en su renglón');
    ok(/la misma persona.*márcalo ahí antes de cargar/i.test(await texto(p, '#imp-problemas-aux')), '…y la nota de arriba lo explica');
    await p.check('#imp-problemas input[data-misma]');
    await p.waitForSelector('#imp-misma', { timeout: 10000 });
    await p.waitForFunction(() => !document.getElementById('imp-revisar').disabled, null, { timeout: 10000 });
    const filasM = await p.$$eval('#imp-misma-t tbody tr', l => l.map(tr => tr.textContent));
    ok(filasM.length === 1 && /AVBA-0003/.test(filasM[0]) && /GRISELDA PAOLA RENTERIA ACUÑA/.test(filasM[0]),
       'Al marcarla, la revisión la pasa a «La misma persona, con el nombre corregido» (' + filasM.join(' / ') + ')');
    ok(await visible(p, '#imp-aplicar'), '…y deja «Cargar a la base»');
    ok(await sinScrollLateral(p), 'A 390 px, sin moverse de lado');
    p.__dialogos.length = 0;
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 10000 });
    ok(/se le corrigió el nombre \(la misma persona\)/.test(await texto(p, '#imp-msg')), 'Se carga: ' + await texto(p, '#imp-msg'));
    ok(sql("SELECT nombre FROM personal WHERE clave='3'") === 'GRISELDA PAOLA RENTERIA ACUÑA', 'El carnet AVBA-0003 quedó con el nombre corregido');
    await p.click('#v-imp [data-cerrar]');

    // ══ 5) Un Excel más viejo: el aviso y sin «Cargar a la base» ══
    await elegirArchivo(p, D + 'viejo.xlsx');
    ok(await visible(p, '#imp-viejo') && await visible(p, '#imp-bloqueo') && !(await visible(p, '#imp-aplicar')),
       'Un Excel más viejo: el aviso rojo, «no lo puedes cargar tú» y sin «Cargar a la base»');
    ok(/Administración AVBA/.test(await texto(p, '#imp-bloqueo')), '…«Avísale a Administración AVBA»');
    await p.click('#v-imp [data-cerrar]');
    // La hoja ordenada (el número del carnet es una fórmula: al ordenar cambia de persona): el bloqueo lo dice, sin repetirlo aparte
    await elegirArchivo(p, D + 'ordenada.xlsx');
    ok(/parece ordenada o con renglones movidos/.test(await texto(p, '#imp-bloqueo')) && !(await p.$('#imp-reordenada')) && !(await visible(p, '#imp-aplicar')),
       'La hoja ordenada: «no lo puedes cargar tú» con el motivo, una sola vez, y sin «Cargar a la base»');
    await p.click('#v-imp [data-cerrar]');

    // ══ 5b) Permisos de dispositivos electrónicos (pedido del usuario, 16/12/2026: «el perfil de auxiliar deberá poder asignar permisos
    //       de dispositivos electrónicos»): buscar, agregar con foto, no herramientas, quitar el suyo y cargar la lista de Excel ══
    ok(await visible(p, '#c-perm') && /Permisos de dispositivos electrónicos/.test(await texto(p, '#c-perm h2')), 'Su página tiene la tarjeta «📱 Permisos de dispositivos electrónicos»');
    await p.fill('#pa-q', 'villarreal');
    await p.waitForSelector('#pa-lista .pa-op', { timeout: 8000 });
    const ops = await p.$$eval('#pa-lista .pa-op', l => l.map(b => b.textContent.replace(/\s+/g, ' ').trim()));
    ok(ops.length === 1 && /AVBA-0001/.test(ops[0]) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(ops[0]) && /MONTAJES DEL GOLFO/.test(ops[0]),
       'Busca por el nombre mientras escribe: ' + ops.join(' / '));
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    ok(await texto(p, '#pa-carnet') === 'AVBA-0001' && await texto(p, '#pa-nombre') === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && /Todavía no tiene permisos/.test(await texto(p, '#pa-permisos')),
       'La abre: su carnet, su nombre y «Todavía no tiene permisos de equipos»');
    await p.click('#pa-nuevo');
    const tiposPa = await p.$$eval('#pa-tipos input', l => l.map(i => i.value));
    ok(tiposPa.join() === 'CELULAR,COMPUTADORA,RADIO,OTRO', '«¿Qué equipo es?»: celular, computadora o tablet, radio u otro dispositivo electrónico (ni herramienta ni mochila): ' + tiposPa.join());
    await p.click('#pa-tipos label:has(input[value="OTRO"])');
    ok(/obligatorio/.test(await texto(p, '#pa-detalle-l')), 'Con «Otro», los datos son obligatorios (lo dice la etiqueta)');
    await p.click('#pa-guardar');
    ok(await visible(p, '#pa-err') && /escribe qué es/.test(await texto(p, '#pa-err')), 'Sin datos con «Otro», no lo guarda: ' + await texto(p, '#pa-err'));
    await p.click('#pa-tipos label:has(input[value="CELULAR"])');
    await p.fill('#pa-detalle', 'SAMSUNG A54, IMEI 351234567890123');
    await p.fill('#pa-vigencia', '2027-06-30');
    await p.setInputFiles('#pa-foto-equipo', { name: 'equipo.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await p.waitForSelector('#pa-previa-equipo:not([hidden])', { timeout: 8000 });
    ok(await sinScrollLateral(p), 'A 390 px, el formulario sin moverse de lado');
    await p.click('#pa-guardar');
    await p.waitForSelector('#pa-permisos .pa-pm', { timeout: 10000 });
    const pm1 = await texto(p, '#pa-permisos .pa-pm');
    ok(/Celular/.test(pm1) && /SAMSUNG A54/.test(pm1) && /Vigente hasta el 30\/06\/2027/.test(pm1) && /MARIELA AUXILIAR DE PRUEBA \(auxiliar\)/.test(pm1) && /con foto del equipo/.test(pm1) &&
       await p.$('#pa-permisos [data-quitar-pa]') !== null && await p.isHidden('#pa-form'),
       'Lo guarda y lo enseña: «' + pm1 + '» con «Quitar»');
    ok(/Permiso de celular guardado para el ID 00001\. La caseta lo ve en menos de un minuto/.test(await texto(p, '#toast')), 'El aviso: ' + await texto(p, '#toast'));
    ok(sql("SELECT CONCAT_WS('|', tipos, origen, usuario) FROM personal_permisos WHERE clave='1' AND activo=1") === 'CELULAR|auxiliar|aux.base' &&
       sql("SELECT COUNT(*) FROM personal_permisos_fotos f JOIN personal_permisos x ON x.id = f.permiso_id WHERE x.clave='1' AND f.clase='E'") === '1',
       'En la base: el permiso de celular a su nombre, con la foto del equipo');
    // Quitar el suyo
    p.__dialogos.length = 0;
    await p.click('#pa-permisos [data-quitar-pa]');
    await p.waitForFunction(() => /Todavía no tiene permisos/.test(document.getElementById('pa-permisos').textContent), null, { timeout: 8000 });
    ok(p.__dialogos.some(t => /Quitar el permiso de «Celular» de RAMIRO ESTEBAN VILLARREAL DUARTE \(AVBA-0001\)/.test(t)) &&
       sql("SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE clave='1' ORDER BY id DESC LIMIT 1") === '0|MARIELA AUXILIAR DE PRUEBA',
       'Quita el suyo (pregunta antes con qué y de quién): queda en el historial con su nombre');
    // Por el número del carnet, Enter con una sola coincidencia la abre
    await p.click('#pa-otra');
    await p.fill('#pa-q', '0002');
    await p.press('#pa-q', 'Enter');
    await p.waitForFunction(() => document.getElementById('pa-carnet').textContent === 'AVBA-0002' && !document.getElementById('pa-persona').hidden, null, { timeout: 8000 });
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(await texto(p, '#pa-nombre')), 'Por el número del carnet («0002» y Enter) abre a la persona directo');
    // «Cargar permisos desde Excel»: sólo dispositivos electrónicos
    excelPermisos(D + 'permisos.xlsx', [['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'CELULAR', 'APPLE', 'IPHONE 14', 'IMEI 356789012345678', '30/06/2027'],
                                        ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'LAPTOP', 'LENOVO', 'THINKPAD E14', 'PF3ABCDE', ''],
                                        ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'TALADRO', 'MAKITA', 'HP1630', 'TL-0099', '']]);
    await p.click('#b-pa-imp');
    await p.waitForSelector('#v-pa-imp:not([hidden])');
    await p.setInputFiles('#pi-archivo', D + 'permisos.xlsx');
    await p.waitForSelector('#pi-res:not([hidden])', { timeout: 10000 });
    ok(/^2permisosnuevos1persona(?!s)/.test((await texto(p, '#pi-cuenta')).replace(/\s/g, '')) && /No es un dispositivo electrónico/.test(await texto(p, '#pi-problemas')) &&
       (await p.$$('#pi-muestra li')).length === 2 && /AVBA-0002/.test(await texto(p, '#pi-muestra')),
       'La revisión: 2 permisos (el celular y la laptop) y el taladro en «Renglones que no se van a cargar»');
    ok(await sinScrollLateral(p), 'A 390 px, la revisión de los permisos sin moverse de lado');
    p.__dialogos.length = 0;
    await p.click('#pi-aplicar');
    await p.waitForFunction(() => /Listo: 2 permisos guardados para 1 persona\./.test(document.getElementById('pi-msg').textContent), null, { timeout: 10000 });
    ok(p.__dialogos.some(t => /Guardar 2 permisos para 1 persona\?/.test(t)), 'Pregunta antes de guardar y los guarda: ' + await texto(p, '#pi-msg'));
    await p.click('#v-pa-imp [data-cerrar]');
    await p.waitForFunction(() => document.querySelectorAll('#pa-permisos .pa-pm').length === 2, null, { timeout: 8000 });
    ok(/IPHONE 14/.test(await texto(p, '#pa-permisos')) && /lista de Excel/.test(await texto(p, '#pa-permisos')) && await p.$('#pa-permisos [data-quitar-pa]') !== null,
       'La persona abierta se pone al día: sus 2 permisos de la lista de Excel');

    // ══ 6) Las otras páginas lo regresan a la suya ══
    for (const pag of ['index.html', 'personal.html', 'tablero.html', 'accesos.html', 'cuentas.html?x=1']) {
      await p.goto(CDU + pag);
      await p.waitForURL(/cargar-base\.html/, { timeout: 8000 }).catch(() => {});
      ok(/cargar-base\.html/.test(p.url()) || (pag.startsWith('cuentas') && await visible(p, '#sin-permiso')),
         pag + ' → ' + (/cargar-base\.html/.test(p.url()) ? 'cargar-base.html' : 'sin permiso'));
    }

    // ══ 7) Toda petición de la página está en su lista blanca; descargar.php ni se pide ══
    const fuera = [...new Set(p.__acciones.filter(a => !PERMITIDAS.includes(a)))];
    ok(!fuera.length, 'Cada petición de sus páginas está en su lista blanca (' + [...new Set(p.__acciones)].join(', ') + ')' + (fuera.length ? ' — FUERA: ' + fuera.join(', ') : ''));
    ok(!p.__descargas.length, 'Ninguna página le pide algo a descargar.php');

    // ══ 8) La contraseña y «Salir» ══
    await p.goto(CDU + 'cargar-base.html');
    await p.waitForSelector('#todo:not([hidden])');
    await p.click('#b-pass');
    await p.fill('#p-actual', PASS); await p.fill('#p-nueva', PASS + 'x'); await p.fill('#p-nueva2', PASS + 'x');
    await p.click('#b-pass-ok');
    await p.waitForSelector('#msg-pass:not([hidden])');
    ok(/Contraseña cambiada/.test(await texto(p, '#msg-pass')), 'Cambia su contraseña: ' + await texto(p, '#msg-pass'));
    await Promise.all([p.waitForURL(/login\.html/, { timeout: 8000 }), p.click('#b-salir')]);
    ok(await p.evaluate(() => localStorage.getItem('ca_cdu_sesion')) === null, '«Salir» cierra su sesión y regresa al inicio de sesión');
    await ctx.close();

    // ══ 9) Administración: «Últimas cargas de la base» con «(auxiliar)» ══
    ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#c-cargas:not([hidden])', { timeout: 8000 }).catch(() => {});
    const hist = await texto(p, '#cargas');
    ok(await visible(p, '#c-cargas') && /MARIELA AUXILIAR DE PRUEBA \(auxiliar\)/.test(hist) && /Archivo de SharePoint|Cargar Excel/.test(hist), 'Personal y permisos: «Últimas cargas de la base» con «(auxiliar)»');
    ok(/«Es la misma persona».*AVBA-0003/.test(hist), '…y la «misma persona» que aprobó el auxiliar (AVBA-0003)');
    ok(/IDs nuevos: el 10001/.test(hist) && await p.$('#cargas a[href^="qr.html?ids=10001"]') !== null, '…y los IDs nuevos, con «Imprimir sus QR»');
    ok(await visible(p, '#c-sp') && await visible(p, '#b-importar'), 'Personal y permisos sigue con su tarjeta de SharePoint y «Cargar Excel» (el mismo módulo)');
    // La hoja ordenada: Administración la ve con el aviso rojo arriba (la puede cargar: lo que no es de cada quien no se carga)
    await elegirArchivo(p, D + 'ordenada.xlsx');
    ok(await visible(p, '#imp-reordenada') && /parece ordenada/.test(await texto(p, '#imp-reordenada')) && /Es la misma persona/.test(await texto(p, '#imp-reordenada')) &&
       !(await p.$('#imp-bloqueo')) && /otra persona \(ANA KAREN/.test(await texto(p, '#v-imp')),
       'Administración: «⚠ Este Excel parece reordenado» arriba, y RAMIRO con otro número en «Renglones que no se van a cargar»');
    await p.click('#v-imp [data-cerrar]');

    // ══ 10) La vista previa: «Ver como el auxiliar» revisa y no carga ══
    await p.goto(CDU + 'perfiles.html');
    await p.waitForSelector('.perfil[data-rol="AUXILIAR"]');
    ok(/📤/.test(await texto(p, '.perfil[data-rol="AUXILIAR"]')) && /Ver como el auxiliar/.test(await texto(p, 'button[data-ver="AUXILIAR"]')), 'perfiles.html: el auxiliar con 📤 y «Ver como el auxiliar»');
    await Promise.all([p.waitForNavigation(), p.click('button[data-ver="AUXILIAR"]')]);
    await p.waitForSelector('#todo:not([hidden])');
    ok(/cargar-base\.html$/.test(new URL(p.url()).pathname), 'La vista previa abre su página');
    const cargasAntes = sql('SELECT COUNT(*) FROM personal_cargas');
    await elegirArchivo(p, D + 'b4.xlsx');
    ok(await visible(p, '#imp-aplicar'), 'Vista previa: la revisión se ve');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Vista previa/.test(document.getElementById('imp-msg').textContent), null, { timeout: 8000 });
    ok(sql('SELECT COUNT(*) FROM personal_cargas') === cargasAntes, 'Vista previa: «Cargar a la base» dice «Vista previa…» y no carga nada');
    await p.click('#v-imp [data-cerrar]');
    const pmAntes = sql('SELECT COUNT(*) FROM personal_permisos');
    await p.fill('#pa-q', 'palomares');
    await p.waitForSelector('#pa-lista .pa-op', { timeout: 8000 });
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    await p.click('#pa-nuevo');
    await p.click('#pa-tipos label:has(input[value="RADIO"])');
    await p.fill('#pa-detalle', 'RADIO MOTOROLA DEP450');
    await p.click('#pa-guardar');
    await p.waitForSelector('#pa-err:not([hidden])', { timeout: 8000 });
    ok(/Vista previa/.test(await texto(p, '#pa-err')) && sql('SELECT COUNT(*) FROM personal_permisos') === pmAntes,
       'Vista previa: busca a la persona y ve el formulario, pero «Guardar permiso» dice «Vista previa…» y no guarda nada');
    await ctx.close();
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
