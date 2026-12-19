// La vista previa de los perfiles (perfiles.html, js/vista-previa.js, api/VistaPrevia.php; sólo CDU). Pedido del usuario: «en planta
// CDU, en el perfil de Marcos, se pueda visualizar cómo queda el perfil del guardia, cómo queda el perfil del encargado de planta, y
// así con todos los perfiles que existen… desde ese mismo perfil poder acceder a todos».
// Contra las dos plantas (tests/referencia/plantas.sh): Administración AVBA abre «Ver como otro perfil» y cada perfil se ve como el
// suyo (sus pantallas y botones), sin guardar nada y sin tocar su propia sesión; en ATC no existe. Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const ATC = 'http://localhost:8796/controlaccesos/';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const FOTOS = 'tests/referencia/pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const sql = (base, q) => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
async function post(base, action, tok, payload) {
  const r = await fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                  body: JSON.stringify({ action, payload: payload || {} }) });
  return r.json();
}

/* La cámara del equipo, simulada: un lienzo con el QR que se le ponga (window.__qr(url)) */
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
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
/** Administración AVBA en una planta (la sesión como la deja login.html: en CDU, con su prefijo) */
async function administracion(b, raiz, op = {}) {
  const ctx = await b.newContext(op.movil ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }
                                          : { viewport: { width: 1100, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k]) => {
    if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1');
    if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }));
  }, [clave]);
  await ctx.addInitScript(camara);
  return ctx;
}
async function pagina(ctx) {
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
/** Lo que de verdad hay en el navegador (sin la vista previa ni el prefijo): con el localStorage de un iframe vacío (otro «reino») */
const real = (p, k) => p.evaluate(k => {
  const f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f);
  const v = f.contentWindow.localStorage.getItem(k); f.remove(); return v;
}, k);
const clavesDePestana = p => p.evaluate(() => { const f = document.createElement('iframe'); f.style.display = 'none'; document.body.appendChild(f);
  const s = f.contentWindow.sessionStorage, l = []; for (let i = 0; i < s.length; i++) l.push(s.key(i)); f.remove(); return l; });
/** En perfiles.html: ver como el perfil `rol` (con la cuenta `como`, si se elige en su lista) */
async function verComo(p, rol, como) {
  await p.waitForSelector('.perfil[data-rol="' + rol + '"]');
  if (como) await p.selectOption('#c-' + rol, String(como));
  await Promise.all([p.waitForNavigation(), p.click('button[data-ver="' + rol + '"]')]);
  await p.waitForSelector('#vp-etiqueta', { timeout: 8000 });
}
async function aPerfiles(p) {
  await p.goto(CDU + 'perfiles.html');
  await p.waitForSelector('.perfil');
}

(async () => {
  const b = await chromium.launch();
  try {
    let r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE', cargo: 'SOLDADOR' });
    ok(r.status === 'success', 'CDU: una persona inventada en la base');
    const punto1 = sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='punto1'");
    const lista1 = sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='lista1'");
    const medico = sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='medico'");

    // ── 1) El menú de Administración en CDU: «Ver como otro perfil» ──
    const ctx = await administracion(b, CDU);
    const p = await pagina(ctx);
    await p.goto(CDU + 'index.html');
    await p.waitForSelector('#m-perfiles:not([hidden])', { timeout: 8000 });
    ok(true, 'CDU: el menú de Administración AVBA tiene «Ver como otro perfil»');
    await Promise.all([p.waitForNavigation(), p.click('#m-perfiles')]);
    await p.waitForSelector('.perfil');
    const tarjetas = await p.$$eval('.perfil', l => l.map(x => x.getAttribute('data-rol')));
    ok(tarjetas.join(',') === 'ACCESOS,PLANTA,CLIENTE,AVBA,MEDICO,ASISTENCIA,NOMINA,SUPERVISOR,AUXILIAR,DISPOSITIVOS,INDUCCION', 'perfiles.html enseña los 11 perfiles (' + tarjetas.join(',') + ')');
    ok(/cuenta de ejemplo/.test(await p.textContent('.perfil[data-rol="SUPERVISOR"]')), 'un perfil sin cuentas (el supervisor) dice que se ve con una cuenta de ejemplo');
    ok((await p.$$eval('#c-ACCESOS option', l => l.map(o => o.textContent))).some(t => /CASETA PUNTO 1 \(punto1\) · Turno de día/.test(t)),
       'el guardia: se elige con cuál de sus cuentas (con su turno)');
    await p.screenshot({ path: FOTOS + 'vista_previa_perfiles.png', fullPage: true });

    // ── 2) Como el guardia: su caseta, con ENTRADA y SALIDA (Administración en CDU no las tiene) ──
    await verComo(p, 'ACCESOS', punto1);
    ok(/accesos\.html$/.test(new URL(p.url()).pathname), 'el guardia entra directo a la caseta, como él');
    ok(/VISTA PREVIA · GUARDIA DE CASETA/.test(await p.textContent('#vp-etiqueta')), 'arriba dice «VISTA PREVIA · GUARDIA DE CASETA»');
    ok(await p.isVisible('#vp-panel') && /CASETA PUNTO 1/.test(await p.textContent('#vp-panel')), 'la primera página explica de quién es la vista previa');
    await p.waitForSelector('.cap.ent', { state: 'visible', timeout: 8000 });
    ok(await p.isVisible('.cap.sal') && (await p.getAttribute('#atras', 'aria-label')) === 'Salir', 'se ven ENTRADA y SALIDA, y su botón de salir (como en su tableta)');
    const sesionReal = JSON.parse(await real(p, 'ca_cdu_sesion') || '{}');
    ok(sesionReal.rol === 'ADMIN' && sesionReal.token === 'tok-admin', 'la sesión de verdad sigue siendo la de Administración');
    await p.waitForFunction(() => { try { return (JSON.parse(localStorage.getItem('ca_padron') || 'null') || {}).total === 1; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await real(p, 'ca_cdu_padron') === null && (await clavesDePestana(p)).includes('vp~ca_cdu_padron'),
       'lo que la caseta guarda en el equipo queda aparte, en la pestaña («vp~…»), no en lo de la tableta');
    // Una ENTRADA de prueba: la pantalla responde como la del guardia, pero no se registra nada
    const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros');
    await p.click('#vp-boton');                                               // se cierra el panel
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('vp-boton')).display === 'none'), 'con la cámara abierta, el botón 👁 no tapa sus botones');
    await p.evaluate(u => window.__qr(u), svgQR('00287'));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 9000 });
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await p.textContent('#hecho')), 'la confirmación sale como la ve el guardia (nombre de la base)');
    await p.evaluate(() => window.__qr(null));
    await p.screenshot({ path: FOTOS + 'vista_previa_guardia.png' });
    await espera(3500);
    ok(sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === antes, '…y en el servidor no se registró nada');
    // En otra pestaña (sin vista previa) todo es de Administración
    const p2 = await pagina(ctx);
    await p2.goto(CDU + 'index.html');
    await p2.waitForSelector('#m-cuentas:not([hidden])', { timeout: 8000 });
    ok(!(await p2.$('#vp-etiqueta')), 'en otra pestaña del mismo navegador es Administración, sin vista previa');
    await p2.close();

    // ── 3) «Ver otro perfil»: la vista previa termina y regresa a la lista ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    await p.click('#vp-boton');
    await Promise.all([p.waitForNavigation(), p.click('#vp-otro')]);
    await p.waitForSelector('.perfil');
    await espera(300);
    const quedan = (await clavesDePestana(p)).filter(k => k.indexOf('vp~') === 0 || k.indexOf('vista_previa') >= 0);
    ok(/perfiles\.html$/.test(new URL(p.url()).pathname) && quedan.length === 0, '«Ver otro perfil» termina la vista previa y borra lo que se guardó aparte (' + quedan.join(',') + ')');

    // ── 4) Como el administrador de la planta: su menú; en la caseta sin ENTRADA ni SALIDA (en CDU sólo el guardia registra) ──
    await verComo(p, 'PLANTA');
    await p.waitForFunction(() => /ADMINISTRADOR DE PLANTA/.test(document.getElementById('saludo').textContent));
    ok(await p.isHidden('#m-cuentas') && await p.isVisible('#m-personal') && await p.isHidden('#m-perfiles') && await p.isVisible('#m-accesos'),
       'el administrador de la planta ve su menú: sin Cuentas ni «Ver como otro perfil», con Personal y permisos');
    await Promise.all([p.waitForNavigation(), p.click('#m-accesos')]);
    await p.waitForSelector('#nota-solo-guardia:not([hidden])', { timeout: 8000 });
    ok(await p.isHidden('.cap.ent') && await p.isVisible('#vp-etiqueta'), 'en su caseta no salen ENTRADA ni SALIDA y la vista previa sigue en la siguiente página');
    await p.click('#vp-boton');
    await Promise.all([p.waitForNavigation(), p.click('#vp-salir')]);
    await p.waitForSelector('#m-cuentas:not([hidden])', { timeout: 8000 });
    ok(!(await p.$('#vp-etiqueta')), '«Salir de la vista previa» regresa al menú de Administración');

    // ── 5) El cliente, el personal de AVBA (de ejemplo), el servicio médico, la asistencia y el supervisor (de ejemplo) ──
    await aPerfiles(p);
    await verComo(p, 'CLIENTE');
    await p.waitForSelector('[role="tab"][data-v="medico"]', { state: 'visible', timeout: 8000 });
    ok(/tablero\.html$/.test(new URL(p.url()).pathname) && /CLIENTE/.test(await p.textContent('#vp-etiqueta')), 'el cliente entra directo a su tablero, con la pestaña del servicio médico');
    await aPerfiles(p);
    await verComo(p, 'AVBA');
    await p.waitForFunction(() => /Sólo el personal de AVBA/.test((document.getElementById('periodo-txt') || {}).textContent || ''), null, { timeout: 10000 });
    ok(await p.isHidden('[role="tab"][data-v="medico"]'), 'el personal de AVBA (cuenta de ejemplo): su tablero sólo con su gente y sin el servicio médico');
    await aPerfiles(p);
    await verComo(p, 'MEDICO', medico);
    ok(/medico\.html$/.test(new URL(p.url()).pathname) && /SERVICIO MÉDICO/.test(await p.textContent('#vp-etiqueta')), 'el servicio médico entra directo a la toma de tensión');
    await aPerfiles(p);
    await verComo(p, 'ASISTENCIA', lista1);
    await p.waitForFunction(() => /Pase de lista/.test(document.getElementById('sub').textContent));
    ok(await p.isHidden('#pestanas') && await p.isHidden('#previa') && await p.isHidden('#b-salir'),
       'quien pasa lista: sólo su pase de lista (sin pestañas), sin «Salir» y sin el aviso de la otra vista previa');
    await aPerfiles(p);
    await verComo(p, 'NOMINA');
    await p.waitForSelector('#pestanas:not([hidden])', { timeout: 8000 });
    ok(/Administración/.test(await p.textContent('#sub')), 'Nómina: la administración de la asistencia, con sus pestañas');
    await aPerfiles(p);
    await verComo(p, 'SUPERVISOR');
    await p.waitForSelector('#b-escanear', { state: 'visible', timeout: 8000 });
    ok(/supervisor\.html$/.test(new URL(p.url()).pathname) && /cuenta de ejemplo/.test(await p.textContent('#vp-panel')), 'el supervisor (cuenta de ejemplo): su botón grande para escanear');
    await aPerfiles(p);
    await verComo(p, 'AUXILIAR');
    await p.waitForSelector('#b-importar', { state: 'visible', timeout: 8000 });
    ok(/cargar-base\.html$/.test(new URL(p.url()).pathname) && /AUXILIAR/.test(await p.textContent('#vp-etiqueta')) && await p.isHidden('#b-pass'),
       'el auxiliar (cuenta de ejemplo): su página para subir el Excel, sin «Cambiar mi contraseña»');

    // ── 6) «Salir» de la cuenta que se está viendo no cierra la sesión de Administración ──
    await aPerfiles(p);
    await verComo(p, 'ACCESOS', punto1);
    await p.waitForSelector('.cap.ent', { state: 'visible', timeout: 8000 });
    await Promise.all([p.waitForURL(/index\.html$/, { timeout: 10000 }), p.click('#atras')]);
    await p.waitForSelector('#m-cuentas:not([hidden])', { timeout: 8000 });
    r = await fetch(CDU + 'api/index.php?action=SESION', { headers: { Authorization: 'Bearer tok-admin' } }).then(x => x.json());
    ok(r.status === 'success' && JSON.parse(await real(p, 'ca_cdu_sesion') || '{}').rol === 'ADMIN',
       '«Salir» del guardia sólo termina la vista previa: Administración sigue con su sesión, en su menú');
    await ctx.close();

    // ── 7) ATC: no existe ──
    const atc = await administracion(b, ATC);
    const pa = await pagina(atc);
    await pa.goto(ATC + 'index.html');
    await pa.waitForSelector('#m-cuentas:not([hidden])', { timeout: 8000 });
    await espera(600);
    ok(await pa.isHidden('#m-perfiles'), 'ATC: el menú de Administración no tiene «Ver como otro perfil»');
    await pa.goto(ATC + 'perfiles.html');
    await pa.waitForSelector('#sin-permiso:not([hidden])', { timeout: 8000 });
    ok(/ATC/.test(await pa.textContent('#sin-permiso-tx')), 'ATC: perfiles.html dice que ahí no está la vista previa');
    await atc.close();
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
