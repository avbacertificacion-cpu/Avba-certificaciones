// La planta LAL (La Laguna, Gómez Palacio, Durango; cuidado 50), en su carpeta controlaccesos-lal con su base de datos y sus cuentas (plantas.sh).
// Pedido del usuario (28/12/2026): «Necesito que prepares la planta de Gómez Palacio Durango. Creo que es La Laguna». Lee el QR del carnet, con la
// ficha de cada persona, la base local, la consulta en línea y los descansos programados, y tiene sus propios números para que una
// credencial de otra planta nunca se tome por la de una persona de aquí: el carnet «LAL-0001», los IDs del sistema desde el 20001 (también el
// personal de AVBA: un solo QR por persona, cuidado 60) y las credenciales temporales «VLAL-0100». La cámara se simula: getUserMedia entrega un lienzo
// con el QR que «enseña» la persona.
// (Lo que pasa de una planta a otra: conexion/pruebas/pantalla/app_lal_pantalla_test.js.) Personas, IDs y credenciales inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload })
})).json();
const get = async (raiz, accion, tok, q = '') => (await fetch(raiz + 'api/index.php?action=' + accion + q, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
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
async function equipo(b, s, op = {}) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_lal_sesion', s]);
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
    // ── 1) Las reglas de la planta LAL ──
    let r = await post(LAL, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
    const R = r.reglas || {};
    ok(r.status === 'success' && R.planta && R.planta.clave === 'lal' && R.planta.nombre === 'LAL' && R.planta.lector === 'qr',
       'LAL es su propia planta: «LAL», lee el QR');
    ok(R.qr && R.qr.carnet && R.qr.carnet.prefijo === 'LAL' && R.qr.carnet.digitos === 4, 'el carnet de ingreso de LAL es «LAL-0001»');
    ok(R.temporal && JSON.stringify(R.temporal.prefijos) === '["VLAL"]', 'las credenciales temporales de LAL son «VLAL-0100» (no empiezan como el carnet)');
    ok(R.descansos === true && R.fichaPersona === true && R.baseLocal === true && R.consultaEnLinea === true && R.registraSoloGuardia === true,
       'lo de CDU (ficha, base local, consulta en línea, sólo el guardia registra) y los descansos de ATC');
    ok(R.ingreso && R.ingreso.rutaCritica === true && R.ingreso.accesoDenegado === true && R.ingreso.condiciones === true,
       'la base de ingreso con su ruta crítica, el acceso denegado y las condiciones de trabajo');

    r = await get(LAL, 'INSTALAR_ESTADO', '');
    ok(r.planta_publica === 'La Laguna (Gómez Palacio, Durango)', 'para las empresas se llama «' + r.planta_publica + '» (LAL son las siglas del cliente)');

    // ── 2) La versión anunciada de su app ──
    r = await get(LAL, 'APP_ANUNCIADA', '', '&app=lal');
    ok(r.status === 'success' && r.app === 'lal' && r.version === 0, 'la app «AVBA LAL» pregunta su propia versión anunciada (appMinimaLal: 0 todavía)');
    for (const app of ['otra', '../../etc']) {
      r = await get(LAL, 'APP_ANUNCIADA', '', '&app=' + app);
      ok(r.status === 'success' && r.version === 0, 'por una app que no es la suya no contesta un número (' + app + ')');
    }

    // ── 3) La base de LAL: el carnet «LAL-0007» es el ID 00007; sin carnet, el sistema pone desde el 20001 ──
    // (desde la fase 2 del control documental, cuidado 51, los carnets «LAL-…» los da el control documental: Personal y permisos no
    //  los da de alta a mano; aquí la persona se pone directo en la base, como si ya viniera de ahí)
    r = await post(LAL, 'PADRON_GUARDAR', 'tok-admin', { codigo: 'LAL-0007', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES HUASTECA', cargo: 'SOLDADOR' });
    ok(r.status !== 'success' && /control documental/.test(r.message || ''), 'LAL: «LAL-0007» es del control documental: Personal y permisos no lo da de alta a mano');
    sql("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('7', '00007', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES HUASTECA', 'SOLDADOR', NOW(), NOW(), 'PRUEBA')");
    ok(sql("SELECT codigo FROM personal WHERE nombre LIKE 'RAMIRO%'") === '00007', 'LAL: «LAL-0007» es el ID 00007');
    r = await post(LAL, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES HUASTECA', cargo: 'AYUDANTE' });
    ok(r.status === 'error' && /Personal por empresa/.test(r.message) && sql("SELECT COUNT(*) FROM personal WHERE nombre LIKE 'LUCIA%'") === '0', 'sin carnet tampoco se agrega a mano en Personal y permisos: entraría sin documentos («' + r.message + '»)');
    const MH = (await post(LAL, 'BASE_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'MONTAJES HUASTECA', correos: 'obra@prueba-demo.com' })).clave;
    r = await post(LAL, 'BASE_PERSONA_GUARDAR', 'tok-admin', { nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: MH, area: 'AYUDANTE', apto: 'SI' });
    ok(r.status === 'success' && sql("SELECT codigo FROM personal WHERE nombre LIKE 'LUCIA%'") === '20001', 'en «Personal por empresa», el sistema le pone el 20001 (en CDU empieza en el 10001)');
    ok(sql("SELECT COUNT(*) FROM personal") === '2', 'LAL guarda su base en su propia base de datos');
    r = await post(LAL, 'QR_ETIQUETAS', 'tok-admin', { quien: 'ids', ids: '7, 20001' });
    const textos = (r.etiquetas || []).map(e => e.texto).join(',');
    ok(r.status === 'success' && textos === 'LAL-0007,20001', 'las etiquetas QR de LAL dicen «LAL-0007» y «20001» (' + textos + ')');

    // ── 4) El personal de AVBA de la nómina entra a «Personal por empresa» y su QR es el de ahí: ya no hay un 70001 aparte (cuidado 60) ──
    r = await post(LAL, 'ASIS_PLANTA_GUARDAR', 'tok-admin', { nombre: 'LAL' });
    const PL = (await get(LAL, 'ASIS_PLANTAS', 'tok-admin')).plantas[0].id;
    await post(LAL, 'BASE_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'AVBA', correos: 'avba@prueba-demo.com' });
    r = await post(LAL, 'ASIS_COLABORADOR_GUARDAR', 'tok-admin', { nombre: 'GERARDO IVAN SOLIS MEZA', puesto: 'CONTROL DE ACCESO', planta_id: PL });
    ok(r.status === 'success' && /^200\d\d$/.test(r.qr_propio || ''), 'el colaborador nuevo recibe un solo QR, el de «Personal por empresa» (' + (r.message || '') + ')');
    r = await get(LAL, 'ASIS_COLABORADORES', 'tok-admin');
    ok(r.un_solo_qr === true && r.propios === undefined, 'Colaboradores sabe que en LAL cada persona tiene un solo QR');

    // ── 5) Los descansos programados ──
    const manana = masDias(hoyMx(), 1);
    r = await post(LAL, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '7', desde: manana });
    ok(r.status === 'success', 'LAL: Administración programa un descanso (' + (r.message || '') + ')');

    // ── 6) La caseta de LAL: el QR «LAL-0007» registra; el carnet de CDU («AVBA-0007») no es de aquí ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(LAL + 'accesos.html');
    await p.waitForFunction(() => window.CA_PLANTA && document.querySelector('.planta-nombre') && !document.querySelector('.planta-nombre').hidden);
    ok((await p.textContent('h1')).includes('Planta LAL'), 'la caseta dice «Planta LAL» en su título');
    ok(await p.evaluate(() => CA_PLANTA.clave === 'lal' && CA_PLANTA.lector === 'qr' && CA_PLANTA.prefijo === 'ca_lal_' && !!window.CA_LECTOR_QR),
       'lee el QR con la página y guarda lo suyo con «ca_lal_»');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 3; } catch (e) { return false; } }, null, { timeout: 10000 });   // RAMIRO, LUCIA y GERARDO (su QR de AVBA)
    ok(await p.evaluate(() => localStorage.getItem.call(localStorage, 'ca_lal_padron') !== null), 'la copia de la base se guarda como «ca_lal_padron»');
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0007'));
    await p.waitForFunction(() => /no es de una credencial/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 6000 });
    ok(await p.isVisible('#lqr'), 'el carnet de CDU («AVBA-0007») en LAL: «Ese QR no es de una credencial» y no se registra');
    await p.evaluate(u => window.__qr(u), svgQR('LAL-0007'));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const hecho = await p.textContent('#hecho');
    ok(/ENTRADA REGISTRADA/.test(hecho) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(hecho), 'el carnet «LAL-0007» registra la ENTRADA de RAMIRO (la base de LAL)');
    await p.evaluate(() => window.__qr(null));
    for (let i = 0; i < 40 && sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00007' AND tipo='entrada'") !== '1'; i++) await espera(250);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00007' AND tipo='entrada'") === '1', 'la entrada llega a la base de LAL');

    // ── 7) La credencial temporal «VLAL-0100»: con ENTRADA se rechaza; con INGRESO TEMPORAL abre su ventana ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    const antes = sql('SELECT COUNT(*) FROM accesos_registros');
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('VLAL-0100'));
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 6000 });
    await p.waitForFunction(() => /CREDENCIAL TEMPORAL/.test(document.getElementById('toast').textContent), null, { timeout: 4000 }).catch(() => {});
    ok(/CREDENCIAL TEMPORAL/.test(await p.textContent('#toast')), '«VLAL-0100» con ENTRADA: «usa INGRESO TEMPORAL»');
    await espera(800);
    ok(sql('SELECT COUNT(*) FROM accesos_registros') === antes, '…y no se registra nada');
    await p.evaluate(() => window.__qr(null));
    await p.click('.cap.tmpe');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('VLAL-0100'));
    await p.waitForSelector('#v-tmp:not([hidden])', { timeout: 6000 });
    ok(await p.inputValue('#tmp-cred') === 'VLAL-0100', 'INGRESO TEMPORAL: el QR «VLAL-0100» abre la ventana con la credencial temporal');
    await p.evaluate(() => window.__qr(null));
    await p.screenshot({ path: 'tests/referencia/pantalla/lal_caseta.png' });
    await p.context().close();

    // ── 8) Su app, «AVBA LAL» (se reconoce por su agente) ── (una planta que todavía usa la de ATC no pasa por aquí)
    if (!/apk: 'avba-control-accesos-lal'/.test(await (await fetch(LAL + 'js/planta.js')).text())) console.log('  (todavía sin app propia)');
    else {
      const a = await equipo(b, null, { agente: 'Mozilla/5.0 (Linux; Android 14; Tableta) AppleWebKit/537.36 Chrome/120 Mobile AVBAPlanta/lal' });
      await a.goto(LAL + 'login.html');
      ok(await a.evaluate(() => CA_PLANTA.app === 'lal' && CA_PLANTA.appNombre === 'AVBA LAL' && CA_PLANTA.apk === 'avba-control-accesos-lal'),
         'su app sabe que es «AVBA LAL», con su propia APK');
      await a.context().close();
    }
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
