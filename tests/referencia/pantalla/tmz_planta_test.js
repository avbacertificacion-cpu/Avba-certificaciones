// La planta TMZ (Quantum Tamazunchale, 21/12/2026): la tercera copia del sistema, en su carpeta controlaccesos-tmz con su base
// de datos y sus cuentas. Pedido del usuario: «Necesito que prepares todo para una nueva planta, quantum tamazunchale, todo lo
// que ya tenemos». Es lo de CDU (lee el QR del carnet, la ficha de cada persona, la base local…) más los descansos de ATC, con
// sus propios números para que una credencial de otra planta nunca se tome por la de otra persona: el carnet «TMZ-0001», los IDs
// del sistema desde el 30001, el QR propio del personal de AVBA desde el 70001 y las credenciales temporales «VIS-0100».
// Corre con las TRES plantas en el mismo dominio (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh). La cámara se simula como en
// cdu_qr_pantalla_test.js. Personas, IDs y credenciales inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/', TMZ = B + 'controlaccesos-tmz/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload })
})).json();
const get = async (raiz, accion, tok, q = '') => (await fetch(raiz + 'api/index.php?action=' + accion + q, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hoyMx = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/* La cámara del equipo, simulada: un lienzo de 1280×720 con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 1280, 720);
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function equipo(b, raiz, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === TMZ ? 'ca_tmz_sesion' : raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  await ctx.addInitScript(camara);
  if (op.agente) await ctx.addInitScript(a => { Object.defineProperty(navigator, 'userAgent', { get: () => a }); }, op.agente);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('  [error de la página] ' + e.message));
  p.on('dialog', d => d.accept());
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── 1) Las reglas de la planta TMZ ──
    let r = await post(TMZ, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
    const R = r.reglas || {};
    ok(r.status === 'success' && R.planta && R.planta.clave === 'tmz' && R.planta.nombre === 'TMZ' && R.planta.lector === 'qr',
       'TMZ es su propia planta: «TMZ», lee el QR');
    ok(R.qr && R.qr.carnet && R.qr.carnet.prefijo === 'TMZ' && R.qr.carnet.digitos === 4, 'el carnet de ingreso de TMZ es «TMZ-0001»');
    ok(R.temporal && JSON.stringify(R.temporal.prefijos) === '["VIS"]', 'las credenciales temporales de TMZ son «VIS-0100» (no empiezan como el carnet)');
    ok(R.descansos === true && R.fichaPersona === true && R.baseLocal === true && R.consultaEnLinea === true && R.registraSoloGuardia === true,
       'lo de CDU (ficha, base local, consulta en línea, sólo el guardia registra) y los descansos de ATC');
    ok(R.ingreso && R.ingreso.rutaCritica === true && R.ingreso.accesoDenegado === true && R.ingreso.condiciones === true,
       'la base de ingreso con su ruta crítica, el acceso denegado y las condiciones de trabajo');
    r = await post(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
    ok(r.reglas.planta.nombre === 'CDU' && r.reglas.qr.carnet.prefijo === 'AVBA' && JSON.stringify(r.reglas.temporal.prefijos) === '["CDU"]' && r.reglas.descansos === false,
       'CDU no cambia: carnet «AVBA-0001», temporales «CDU-…», sin descansos');
    r = await post(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
    ok(r.reglas.planta.clave === '' && !r.reglas.qr && r.reglas.descansos === true, 'ATC no cambia');

    // ── 2) La versión anunciada de cada app, aparte ──
    r = await get(TMZ, 'APP_ANUNCIADA', '', '&app=tmz');
    ok(r.status === 'success' && r.app === 'tmz' && r.version === 0, 'la app «AVBA TMZ» pregunta su propia versión anunciada (appMinimaTmz: 0 todavía)');
    r = await get(TMZ, 'APP_ANUNCIADA', '', '&app=cdu');
    ok(r.app === 'cdu', 'la de CDU sigue con la suya');
    r = await get(TMZ, 'APP_ANUNCIADA', '', '&app=../../etc');
    ok(r.app === 'atc' && r.version === 129, 'una app que no existe cuenta como la de ATC');

    // ── 3) La base de TMZ: el carnet «TMZ-0007» es el ID 00007; sin carnet, el sistema pone desde el 30001 ──
    // (desde la fase 2 del control documental, cuidado 51, los carnets «TMZ-…» los da el control documental: Personal y permisos no
    //  los da de alta a mano; aquí la persona se pone directo en la base, como si ya viniera de ahí)
    r = await post(TMZ, 'PADRON_GUARDAR', 'tok-admin', { codigo: 'TMZ-0007', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES HUASTECA', cargo: 'SOLDADOR' });
    ok(r.status !== 'success' && /control documental/.test(r.message || ''), 'TMZ: «TMZ-0007» es del control documental: Personal y permisos no lo da de alta a mano');
    sql('ca_prueba_tmz', "INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('7', '00007', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES HUASTECA', 'SOLDADOR', NOW(), NOW(), 'PRUEBA')");
    ok(sql('ca_prueba_tmz', "SELECT codigo FROM personal WHERE nombre LIKE 'RAMIRO%'") === '00007', 'TMZ: «TMZ-0007» es el ID 00007');
    r = await post(TMZ, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES HUASTECA', cargo: 'AYUDANTE' });
    ok(r.status === 'success' && sql('ca_prueba_tmz', "SELECT codigo FROM personal WHERE nombre LIKE 'LUCIA%'") === '30001', 'sin carnet, el sistema le pone el 30001 (en CDU empieza en el 10001)');
    r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00007', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'SERVICIOS CDU', cargo: 'ELECTRICISTA' });
    ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE codigo = '00007'") === 'NORMA ISELA TREVIÑO GARZA' &&
       sql('ca_prueba_tmz', "SELECT COUNT(*) FROM personal") === '2', 'cada planta con su base: el 00007 de CDU es otra persona');
    r = await post(TMZ, 'QR_ETIQUETAS', 'tok-admin', { quien: 'ids', ids: '7, 30001' });
    const textos = (r.etiquetas || []).map(e => e.texto).join(',');
    ok(r.status === 'success' && textos === 'TMZ-0007,30001', 'las etiquetas QR de TMZ dicen «TMZ-0007» y «30001» (' + textos + ')');

    // ── 4) Las cuentas: la cuenta dice la planta (cuidado 18), también la de TMZ ──
    r = await post(TMZ, 'CUENTA_CREAR', 'tok-admin', { usuario: 'tmz.caseta', nombre: 'Caseta TMZ', rol: 'ACCESOS', turno: 'D', password: 'clave-tmz-123' });
    ok(r.status === 'success', 'una cuenta de guardia de TMZ');
    r = await post(ATC, 'LOGIN', '', { usuario: 'tmz.caseta', password: 'clave-tmz-123', equipo: { id: 'eq-prueba', desc: 'prueba' } });
    ok(r.codigo === 'OTRA_PLANTA' && r.planta === 'tmz' && r.planta_nombre === 'TMZ', 'entrando desde ATC, el inicio de sesión sabe que la cuenta es de TMZ');
    r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'tmz.caseta', nombre: 'Otra', rol: 'ACCESOS', turno: 'D', password: 'clave-otra-123' });
    ok(r.status !== 'success' && /TMZ/.test(r.message || ''), 'el usuario no se repite en otra planta: «' + (r.message || '') + '»');
    r = await post(ATC, 'CUENTAS_LISTAR', 'tok-admin');
    ok((r.plantas_otras || []).some(x => x.clave === 'tmz' && x.nombre === 'TMZ'), 'en Cuentas de ATC, TMZ es una de las «Plantas que puede ver»');

    // ── 5) El QR propio del personal de AVBA de TMZ empieza en el 70001 ──
    await post(TMZ, 'ASIS_PLANTA_GUARDAR', 'tok-admin', { nombre: 'TMZ' });
    const PL = (await get(TMZ, 'ASIS_PLANTAS', 'tok-admin')).plantas[0].id;
    r = await post(TMZ, 'ASIS_COLABORADOR_GUARDAR', 'tok-admin', { nombre: 'GERARDO IVAN SOLIS MEZA', puesto: 'CONTROL DE ACCESO', planta_id: PL });
    ok(r.status === 'success' && r.qr_propio === '70001', 'el primer colaborador de TMZ recibe su QR de AVBA 70001 (' + (r.message || '') + ')');
    r = await get(TMZ, 'ASIS_COLABORADORES', 'tok-admin');
    ok(r.propios === true && r.propios_desde === 70001, 'Colaboradores sabe que en TMZ el QR de AVBA empieza en el 70001');
    r = await post(TMZ, 'CARNETS_AVBA', 'tok-admin', { cuantos: 1 });
    ok(r.status === 'success' && r.qr_desde === 70001, 'el carnet del personal de AVBA también');

    // ── 6) Los descansos programados (de ATC) también en TMZ; en CDU, no ──
    const manana = masDias(hoyMx(), 1);
    r = await post(TMZ, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '7', desde: manana });
    ok(r.status === 'success', 'TMZ: Administración programa un descanso (' + (r.message || '') + ')');
    r = await post(CDU, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '7', desde: manana });
    ok(r.status !== 'success', 'CDU sigue sin descansos');

    // ── 7) La caseta de TMZ: el QR «TMZ-0007» registra; el carnet de CDU («AVBA-0007») no es de aquí ──
    const p = await equipo(b, TMZ, ses('punto1', { turno: 'D' }));
    await p.goto(TMZ + 'accesos.html');
    await p.waitForFunction(() => window.CA_PLANTA && document.querySelector('.planta-nombre') && !document.querySelector('.planta-nombre').hidden);
    ok((await p.textContent('h1')).includes('Planta TMZ'), 'la caseta dice «Planta TMZ» en su título');
    ok(await p.evaluate(() => CA_PLANTA.clave === 'tmz' && CA_PLANTA.lector === 'qr' && CA_PLANTA.prefijo === 'ca_tmz_' && !!window.CA_LECTOR_QR),
       'lee el QR con la página y guarda lo suyo con «ca_tmz_»');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 3; } catch (e) { return false; } }, null, { timeout: 10000 });   // RAMIRO, LUCIA y GERARDO (su QR de AVBA)
    ok(await p.evaluate(() => localStorage.getItem.call(localStorage, 'ca_tmz_padron') !== null), 'la copia de la base se guarda como «ca_tmz_padron»');
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0007'));
    await p.waitForFunction(() => /no es de una credencial/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 6000 });
    ok(await p.isVisible('#lqr'), 'el carnet de CDU («AVBA-0007») en TMZ: «Ese QR no es de una credencial» y no se registra');
    await p.evaluate(u => window.__qr(u), svgQR('TMZ-0007'));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const hecho = await p.textContent('#hecho');
    ok(/ENTRADA REGISTRADA/.test(hecho) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(hecho), 'el carnet «TMZ-0007» registra la ENTRADA de RAMIRO (la base de TMZ)');
    await p.evaluate(() => window.__qr(null));
    for (let i = 0; i < 40 && sql('ca_prueba_tmz', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00007' AND tipo='entrada'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_tmz', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00007' AND tipo='entrada'") === '1', 'la entrada llega a la base de TMZ');
    ok(sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === '0' && sql('ca_prueba', 'SELECT COUNT(*) FROM accesos_registros') === '0', '…y nada a CDU ni a ATC');

    // ── 8) La credencial temporal «VIS-0100»: con ENTRADA se rechaza; con INGRESO TEMPORAL abre su ventana ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    const antes = sql('ca_prueba_tmz', 'SELECT COUNT(*) FROM accesos_registros');
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('VIS-0100'));
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 6000 });
    await p.waitForFunction(() => /CREDENCIAL TEMPORAL/.test(document.getElementById('toast').textContent), null, { timeout: 4000 }).catch(() => {});
    ok(/CREDENCIAL TEMPORAL/.test(await p.textContent('#toast')), '«VIS-0100» con ENTRADA: «usa INGRESO TEMPORAL»');
    await espera(800);
    ok(sql('ca_prueba_tmz', 'SELECT COUNT(*) FROM accesos_registros') === antes, '…y no se registra nada');
    await p.evaluate(() => window.__qr(null));
    await p.click('.cap.tmpe');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('VIS-0100'));
    await p.waitForSelector('#v-tmp:not([hidden])', { timeout: 6000 });
    ok(await p.inputValue('#tmp-cred') === 'VIS-0100', 'INGRESO TEMPORAL: el QR «VIS-0100» abre la ventana con la credencial temporal');
    await p.evaluate(() => window.__qr(null));
    await p.screenshot({ path: 'tests/referencia/pantalla/tmz_caseta.png' });
    await p.context().close();

    // ── 9) La app «AVBA TMZ» (su agente): es sólo de TMZ; una página de otra planta se cambia sola a la de TMZ ──
    const a = await equipo(b, null, null, { agente: 'Mozilla/5.0 (Linux; Android 14; Tableta) AppleWebKit/537.36 Chrome/120 Mobile AVBAPlanta/tmz' });
    await a.goto(ATC + 'login.html');
    await a.waitForURL(/controlaccesos-tmz\/login\.html/, { timeout: 8000 }).catch(() => {});
    ok(/controlaccesos-tmz\/login\.html/.test(a.url()), 'la app de TMZ abre una página de ATC y se cambia sola a la de TMZ');
    ok(await a.evaluate(() => CA_PLANTA.app === 'tmz' && CA_PLANTA.appNombre === 'AVBA TMZ' && CA_PLANTA.apk === 'avba-control-accesos-tmz'),
       'sabe que es «AVBA TMZ», con su propia APK');
    await a.fill('#usuario', 'admin').catch(() => {});
    await a.context().close();

    // ── 10) El menú de Administración de ATC ofrece ir a CDU y a TMZ; Cuentas dice que los correos de cada planta van aparte ──
    const m = await equipo(b, ATC, ses('admin'), { escritorio: true });
    await m.goto(ATC + 'index.html');
    await m.waitForSelector('#otra-planta:not([hidden])', { timeout: 8000 });
    const otra = await m.textContent('#otra-planta');
    ok(/Ir a la planta CDU/.test(otra) && /Ir a la planta TMZ/.test(otra), 'el menú de Administración en ATC: «Ir a la planta CDU · Ir a la planta TMZ»');
    await m.goto(ATC + 'cuentas.html');
    await m.waitForSelector('#co-planta a', { timeout: 8000 });
    ok(await m.isVisible('#co-ir-cdu') && await m.isVisible('#co-ir-tmz'), 'Cuentas: «Ir a Cuentas de la planta CDU» y «…de la planta TMZ»');
    await m.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
