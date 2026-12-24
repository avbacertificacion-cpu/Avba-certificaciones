// Administración AVBA brinca de una planta a otra (login.html, index.html, cuentas.html, js/conexion.js, js/planta.js). Pedido del usuario:
// «administradores, que también pueden ir brincando de una planta a otra, tal vez utilizando el mismo usuario y la misma contraseña». En
// Cuentas de ATC se le marcan «Todas las plantas» (si ya tenía cuenta en otra, se pregunta si es la misma persona y se unen); entra una vez
// y arriba tiene un botón por planta; «Salir» en cualquier página sale de todas, sin tocar la sesión de otra persona en ese navegador. La que
// sólo es de una planta no ve botones ni puede dar otras. Y una planta recién instalada se abre con esa cuenta. Con ATC, CDU y TMZ en el
// mismo dominio. Cuentas inventadas.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/', TMZ = B + 'controlaccesos-tmz/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const base = r => r === ATC ? 'ca_prueba' : r === CDU ? 'ca_prueba_cdu' : 'ca_prueba_tmz';
const sql = (r, q) => execFileSync('mariadb', ['--default-character-set=utf8mb4', '-N', '-B', '-uprueba', '-pprueba', '-h127.0.0.1', base(r), '-e', q]).toString().trim();
const huella = c => execFileSync('php', ['-r', 'echo password_hash($argv[1], PASSWORD_DEFAULT);', c]).toString();
const nueva = (r, u, rol, c) => sql(r, `INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES ('${u}', '${huella(c)}', '${rol}', '${u.toUpperCase()}', 1)`);
const abiertas = (r, u) => +sql(r, `SELECT COUNT(*) FROM sesiones_usuario s JOIN usuarios u ON u.id = s.usuario_id WHERE u.usuario = '${u}'`);
// Lo guardado en el navegador, tal cual (sin el prefijo que js/planta.js le pone a lo de cada planta)
const guardado = p => p.evaluate(() => { const lee = Storage.prototype.__caGet || Storage.prototype.getItem, r = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); r[k] = lee.call(localStorage, k); } return r; });
const hasta = async (f, ms) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await f()) return true; await new Promise(r => setTimeout(r, 150)); } return false; };
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const ADMIN = { token: 'tok-admin', usuario: 'admin', nombre: 'ADMINISTRACION', rol: 'ADMIN', plantas: [{ clave: 'cdu', nombre: 'CDU' }, { clave: 'tmz', nombre: 'TMZ' }] };

async function equipo(b, op = {}) {
  const ctx = await b.newContext({ viewport: op.tel ? { width: 390, height: 844 } : { width: 1200, height: 900 }, isMobile: !!op.tel, hasTouch: !!op.tel, timezoneId: 'America/Mexico_City' });
  if (op.app) await ctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
  if (op.sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, op.sesion);
  const p = await ctx.newPage();
  p.avisos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.avisos.push(d.message()); p.rechaza ? d.dismiss() : d.accept(); });
  return p;
}
async function entrar(p, usuario, password) {
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', password); await p.click('#b-login');
}
const casillas = p => p.$$eval('#c-plantas label', ls => ls.filter(l => l.offsetParent).map(l => { const i = l.querySelector('input'); return { p: i.dataset.planta || '', si: i.checked, no: i.disabled }; }));

(async () => {
  const b = await chromium.launch();
  try {
    // La misma persona ya tenía su cuenta de Administración en CDU; y hay otra que sólo es de CDU
    nueva(CDU, 'jefa', 'ADMIN', 'clave-de-cdu-1'); nueva(CDU, 'solo.cdu', 'ADMIN', 'clave-solo-cdu');

    // ── 1) Cuentas de ATC: la cuenta de Administración con «Todas las plantas» ──
    let p = await equipo(b, { sesion: ['ca_sesion', ADMIN] });
    await p.goto(ATC + 'cuentas.html');
    await p.waitForSelector('.cuenta');
    ok(/Ve todas las plantas/.test(await txt(p, '.cuenta:has-text("ADMINISTRACION")')), 'la cuenta propia dice «Ve todas las plantas»');
    ok(/Planta ATC/.test(await txt(p, 'h1')), 'quien ve varias plantas siempre sabe en cuál está: «Cuentas · Planta ATC»');
    ok((await p.$$('#co-planta a')).length === 2 && await p.$('#co-ir-cdu') && await p.$('#co-ir-tmz'), 'los correos de cada planta: con el enlace a las Cuentas de las otras');
    await p.click('.cuenta:has-text("ADMINISTRACION") [data-editar]');
    ok((await casillas(p)).every(c => c.no) && /las cambia otra cuenta de Administración/.test(await txt(p, '#s-plantas-no')), 'a uno mismo no se le tocan las plantas');
    await p.click('#b-cancelar');
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'CLIENTE');
    ok((await casillas(p)).map(c => c.p).join() === ',cdu,tmz', 'el cliente: una casilla por planta, sin «Todas»');
    await p.selectOption('#c-rol', 'ADMIN');
    ok((await casillas(p)).map(c => c.p).join() === ',cdu,tmz,todas', 'Administración AVBA: también «Todas las plantas (también las que se agreguen después)»');
    await p.check('#c-plantas input[data-planta=todas]');
    let cs = await casillas(p);
    ok(cs.filter(c => c.p === 'cdu' || c.p === 'tmz').every(c => c.si && c.no), 'con «Todas», cada planta queda marcada');
    await p.uncheck('#c-plantas input[data-planta=todas]');
    ok((await casillas(p)).filter(c => c.p === 'cdu' || c.p === 'tmz').every(c => !c.no && !c.si), 'al quitarla quedan como estaban y se eligen una por una');
    // Cambiar de perfil no toca lo que se marcó (ni vuelve a marcar lo que se quitó)
    await p.check('#c-plantas input[data-planta=cdu]'); await p.selectOption('#c-rol', 'PLANTA');
    ok((await casillas(p)).map(c => c.p + +c.si).join() === '1,cdu1,tmz0', 'al corregir el perfil se queda lo que se marcó (sin «Todas», que es sólo de Administración)');
    await p.uncheck('#c-plantas input[data-planta=cdu]'); await p.selectOption('#c-rol', 'CLIENTE'); await p.selectOption('#c-rol', 'ADMIN');
    ok((await casillas(p)).map(c => c.p + +c.si).join() === '1,cdu0,tmz0,todas0', '…y lo que se quitó no se vuelve a marcar solo');
    await p.check('#c-plantas input[data-planta=todas]');
    await p.fill('#c-nombre', 'Jefa de prueba'); await p.fill('#c-usuario', 'jefa'); await p.fill('#c-pass', 'clave-de-atc-1');
    p.rechaza = true; await p.click('#b-guardar');
    await hasta(() => p.avisos.length > 0, 5000);
    ok(/En la planta CDU ya hay una cuenta de Administración «jefa»/.test(p.avisos[0]) && /¿Es la misma persona\?/.test(p.avisos[0]), 'pregunta antes de unirla con la que ya había: ' + p.avisos[0].split('\n')[0]);
    await new Promise(r => setTimeout(r, 300));
    ok(sql(ATC, "SELECT COUNT(*) FROM usuarios WHERE usuario = 'jefa'") === '0' && await p.isVisible('#f-cuenta') && await p.isEnabled('#b-guardar'), 'si no lo es, no se guarda y se puede corregir');
    p.rechaza = false; await p.click('#b-guardar');
    await p.waitForFunction(() => /jefa/.test(document.getElementById('lista').textContent));
    ok(/Ve todas las plantas/.test(await txt(p, '.cuenta:has-text("jefa")')), 'la cuenta queda creada y ve todas las plantas');
    await p.screenshot({ path: '/tmp/admin_plantas_cuentas.png', fullPage: true });
    await p.context().close();

    // ── 2) Entra UNA vez y brinca de una a otra ──
    p = await equipo(b);
    await p.goto(ATC + 'login.html');
    await entrar(p, 'jefa', 'clave-de-atc-1');
    await p.waitForURL(/\/controlaccesos\/index\.html/, { timeout: 20000 });
    let g = await guardado(p);
    ok(['ca_sesion', 'ca_cdu_sesion', 'ca_tmz_sesion'].every(k => g[k] && JSON.parse(g[k]).usuario === 'jefa' && JSON.parse(g[k]).rol === 'ADMIN'), 'con un solo inicio de sesión quedan abiertas las tres plantas');
    await p.waitForSelector('#plantas-sel:not([hidden]) a');
    ok(await txt(p, '#plantas-sel') === 'PlantaPlanta ATCPlanta CDUPlanta TMZ' && await txt(p, '#plantas-sel .actual') === 'Planta ATC', 'arriba, un botón por planta y en cuál está');
    ok(await p.isVisible('#m-maqueta') && await p.isHidden('#otra-planta'), 'en ATC sigue la maqueta; en una computadora no se habla de tabletas');
    await p.screenshot({ path: '/tmp/admin_plantas_menu.png' });
    await p.click('#plantas-sel a:has-text("Planta CDU")');
    await p.waitForURL(/\/controlaccesos-cdu\/index\.html/, { timeout: 20000 });
    await p.waitForSelector('#dentro:not([hidden])', { timeout: 60000 });
    ok(await txt(p, '#plantas-sel .actual') === 'Planta CDU' && await p.isVisible('#m-cuentas') && await p.isHidden('#m-maqueta'), 'un toque y ya está en CDU, con el menú de Administración de CDU (sin la maqueta, que vive en ATC)');
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('.cuenta');
    ok(/Cuenta de la planta ATC/.test(await txt(p, '.cuenta:has-text("jefa")')) && await p.$('.cuenta:has-text("jefa") button') === null, 'en Cuentas de CDU su cuenta dice que es de ATC (allá se administra)');
    await p.goto(CDU + 'tablero.html');
    await p.waitForSelector('#plantas-sel:not([hidden]) a');
    ok((await p.$$('#plantas-sel a')).length === 2, 'también en el tablero');
    for (const f of ['omitidos.html', 'diagnostico.html']) {
      await p.goto(CDU + f); await p.waitForSelector('h1');
      ok(/Planta CDU/.test(await txt(p, 'h1')), f + ' también dice en qué planta está: «' + await txt(p, 'h1') + '»');
    }

    // ── 3) «Salir» desde cualquier página sale de todas; la sesión de otra persona en ese navegador no se toca ──
    await p.evaluate(() => CA_PLANTA.guardarDe('tmz', 'ca_sesion', JSON.stringify({ token: 'tok-punto1', usuario: 'punto1', rol: 'ACCESOS' })));
    ok(abiertas(ATC, 'jefa') === 1 && abiertas(CDU, 'jefa') === 1 && abiertas(TMZ, 'jefa') === 1, '(una sesión abierta en cada planta)');
    await p.goto(CDU + 'medico.html');
    await p.waitForSelector('#b-salir');
    await p.click('#b-salir');
    await p.waitForURL(/controlaccesos-cdu\/login\.html/, { timeout: 10000 });
    ok(await hasta(async () => abiertas(CDU, 'jefa') === 0 && abiertas(ATC, 'jefa') === 0, 5000), 'al salir en el servicio médico de CDU se cierra también la de ATC');
    g = await guardado(p);
    ok(!g.ca_sesion && !g.ca_cdu_sesion && JSON.parse(g.ca_tmz_sesion).usuario === 'punto1', 'en el navegador ya no queda ninguna de ella, y la del guardia de TMZ sigue ahí');
    await p.context().close();

    // ── 3 bis) En ese navegador está abierta la caseta de CDU con la cuenta del guardia (otra pestaña): Administración no se la quita ──
    const caseta = await equipo(b);
    await caseta.goto(CDU + 'index.html?planta=cdu');        // (como llega del menú de las plantas)
    await caseta.evaluate(() => localStorage.setItem('ca_sesion', JSON.stringify({ token: 'tok-punto1', usuario: 'punto1', nombre: 'CASETA PUNTO 1', rol: 'ACCESOS', expira: new Date(Date.now() + 6 * 3600e3).toLocaleString('sv-SE') })));
    p = await caseta.context().newPage(); p.avisos = [];
    p.on('dialog', d => { p.avisos.push(d.message()); p.rechaza ? d.dismiss() : d.accept(); });
    await p.goto(ATC + 'login.html');
    await entrar(p, 'jefa', 'clave-de-atc-1');
    await p.waitForURL(/\/controlaccesos\/index\.html/, { timeout: 20000 });
    g = await guardado(p);
    ok(JSON.parse(g.ca_cdu_sesion).usuario === 'punto1' && JSON.parse(g.ca_tmz_sesion).usuario === 'jefa' && abiertas(CDU, 'jefa') === 0, 'al entrar a ATC se abre también TMZ, pero la caseta de CDU sigue siendo del guardia (sus registros salen a su nombre)');
    await p.waitForSelector('#plantas-sel:not([hidden]) a');
    p.rechaza = true; await p.click('#plantas-sel a:has-text("Planta CDU")');
    await hasta(() => p.avisos.length > 0, 5000); await new Promise(r => setTimeout(r, 300));
    ok(/la planta CDU está abierta con la cuenta de «CASETA PUNTO 1»/.test(p.avisos[0]) && /controlaccesos\/index\.html/.test(p.url()) && JSON.parse((await guardado(p)).ca_cdu_sesion).usuario === 'punto1', 'el botón de CDU lo dice y pregunta; si dice que no, no pasa nada: ' + p.avisos[0].split('\n')[0]);
    await p.goto(ATC + 'tablero.html'); await p.waitForSelector('#plantas-sel:not([hidden]) a');
    p.avisos.length = 0; await p.click('#plantas-sel a:has-text("Planta CDU")'); await hasta(() => p.avisos.length > 0, 5000);
    ok(p.avisos.length === 1 && /controlaccesos\/tablero\.html/.test(p.url()), '…también en el tablero');
    await p.goto(ATC + 'cuentas.html'); await p.waitForSelector('#co-ir-cdu');
    p.avisos.length = 0; await p.click('#co-ir-cdu'); await hasta(() => p.avisos.length > 0, 5000);
    ok(p.avisos.length === 1 && /controlaccesos\/cuentas\.html/.test(p.url()), '…y en «Ir a Cuentas de la planta CDU»');
    await p.goto(ATC + 'index.html'); await p.waitForSelector('#plantas-sel:not([hidden]) a');
    p.rechaza = false; await p.click('#plantas-sel a:has-text("Planta CDU")');
    await p.waitForURL(/controlaccesos-cdu\//, { timeout: 20000 });
    ok(!(await guardado(p)).ca_cdu_sesion && await hasta(async () => sql(CDU, "SELECT COUNT(*) FROM sesiones_usuario WHERE token = 'tok-punto1'") === '0', 5000), 'si dice que sí, la del guardia se cierra ahí y CDU pide entrar');
    // Otra cuenta de CDU que entra por ATC con la caseta de alguien abierta ahí: también se pregunta
    await caseta.evaluate(() => localStorage.setItem('ca_sesion', JSON.stringify({ token: 'tok-punto2', usuario: 'punto2', nombre: 'CASETA PUNTO 2', rol: 'ACCESOS', expira: new Date(Date.now() + 6 * 3600e3).toLocaleString('sv-SE') })));
    await p.evaluate(() => { CA_PLANTA.quitarDe('atc', 'ca_sesion'); });
    await p.goto(ATC + 'login.html'); p.avisos.length = 0; p.rechaza = true;
    await entrar(p, 'solo.cdu', 'clave-solo-cdu');
    await p.waitForSelector('#err-login:not([hidden])', { timeout: 15000 });
    ok(/está abierta con la cuenta de «CASETA PUNTO 2»/.test(p.avisos[0] || '') && /sigue abierta con la cuenta de otra persona/.test(await txt(p, '#err-login')) && JSON.parse((await guardado(p)).ca_cdu_sesion).usuario === 'punto2', 'una cuenta de CDU que entra por ATC: pregunta; si dice que no, no le quita la caseta a nadie');
    p.rechaza = false; await p.click('#b-login');
    await p.waitForURL(/controlaccesos-cdu\/index\.html/, { timeout: 60000 });
    ok(JSON.parse((await guardado(p)).ca_cdu_sesion).usuario === 'solo.cdu', '…y si dice que sí, entra');
    await caseta.context().close();

    // ── 4) La de Administración que sólo es de CDU ──
    p = await equipo(b);
    await p.goto(CDU + 'login.html');
    await entrar(p, 'solo.cdu', 'clave-solo-cdu');
    await p.waitForURL(/controlaccesos-cdu\/index\.html/, { timeout: 60000 });
    await p.waitForSelector('#dentro:not([hidden])', { timeout: 60000 });
    await new Promise(r => setTimeout(r, 500));
    ok(await p.isHidden('#plantas-sel') && await p.isHidden('#otra-planta'), 'no ve botones de otras plantas');
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('.cuenta');
    ok((await p.$$('#co-planta a')).length === 0 && /Los correos de otra planta se agregan en su propia pantalla/.test(await txt(p, '#co-planta')), 'ni enlaces a las Cuentas de las otras');
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'CLIENTE');
    ok((await casillas(p)).filter(c => c.p).every(c => c.no && !c.si) && /Tu cuenta no ve las plantas ATC y TMZ/.test(await txt(p, '#s-plantas-no')), 'las casillas de las otras, apagadas y con el porqué: ' + await txt(p, '#s-plantas-no'));
    await p.selectOption('#c-rol', 'ADMIN');
    ok(await p.isHidden('#campo-plantas') && /sólo de la planta CDU.*se crea en Cuentas de la planta ATC/.test(await txt(p, '#nota-admin-planta')), 'una de Administración creada aquí es sólo de CDU: ' + await txt(p, '#nota-admin-planta'));
    await p.context().close();

    // ── 5) En un teléfono, y en la app de ATC (preparar una tableta) ──
    p = await equipo(b, { tel: true, sesion: ['ca_sesion', ADMIN] });
    await p.goto(ATC + 'index.html');
    await p.waitForSelector('#plantas-sel:not([hidden]) a');
    ok(await sinLado(p), 'en un teléfono (390 px) los botones de las plantas caben');
    await p.goto(ATC + 'cuentas.html'); await p.waitForSelector('.cuenta'); await p.click('#b-nueva'); await p.selectOption('#c-rol', 'ADMIN');
    ok(await sinLado(p), '…y las casillas en Cuentas también');
    await p.screenshot({ path: '/tmp/admin_plantas_tel.png' });
    await p.context().close();
    p = await equipo(b, { app: true, sesion: ['ca_sesion', ADMIN] });
    await p.goto(ATC + 'index.html');
    await p.waitForSelector('#otra-planta:not([hidden])');
    ok(await txt(p, '#otra-planta') === 'Esta tableta es de la planta ATC. Pasarla a la planta CDU · Pasarla a la planta TMZ' && await p.isHidden('#plantas-sel'), 'en la app de ATC: «' + await txt(p, '#otra-planta') + '»');
    await p.context().close();
    // Su contraseña, desde una tableta de CDU: se cambia en ATC y, como la app no sale de CDU, dice dónde (sin un enlace que regresa a lo mismo)
    p = await equipo(b, { app: true });
    await p.goto(CDU + 'login.html?cambiar=1');
    await entrar(p, 'jefa', 'clave-de-atc-1');
    await p.waitForURL(/controlaccesos-cdu\/index\.html/, { timeout: 60000 });
    await p.waitForSelector('#dentro:not([hidden])', { timeout: 60000 });
    await p.click('#m-pass'); await p.fill('#p-actual', 'clave-de-atc-1'); await p.fill('#p-nueva', 'clave-nueva-123'); await p.fill('#p-nueva2', 'clave-nueva-123'); await p.click('#b-pass');
    await p.waitForSelector('#msg-pass:not([hidden])');
    ok(/navegador del teléfono o en una computadora: localhost:\d+\/controlaccesos\//.test(await txt(p, '#msg-pass')) && !await p.$('#msg-pass a'), 'en la app de una tableta de CDU: «' + await txt(p, '#msg-pass') + '»');
    await p.context().close();

    // ── 6) Una planta recién instalada, sin cuentas: se abre con la de Administración AVBA de ATC ──
    sql(TMZ, 'DELETE FROM sesiones_usuario; DELETE FROM cuentas_plantas; DELETE FROM usuarios');
    p = await equipo(b);
    await p.goto(TMZ + 'login.html');
    await p.waitForSelector('#f-login:not([hidden])');
    ok(await p.isVisible('#planta-nueva') && await p.isHidden('#f-instalar') && /Entra con tu cuenta de Administración AVBA de la planta ATC/.test(await txt(p, '#planta-nueva')), 'dice que es nueva y con qué cuenta entrar');
    await p.click('#b-primera');
    ok(await p.isVisible('#f-instalar') && await p.isHidden('#f-login'), '(o crear una cuenta sólo de esa planta, con la clave de instalación)');
    await p.reload();
    await entrar(p, 'jefa', 'clave-de-atc-1');
    await p.waitForURL(/controlaccesos-tmz\/index\.html/, { timeout: 60000 });
    await p.waitForSelector('#dentro:not([hidden])', { timeout: 60000 });
    ok(await p.isVisible('#m-cuentas') && await txt(p, '#plantas-sel .actual') === 'Planta TMZ', 'entra y ya puede dar de alta a su personal');
    await p.context().close();
  } catch (e) {
    fallas++; console.log('FALLA (error) ' + (e.stack || e));
  } finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
