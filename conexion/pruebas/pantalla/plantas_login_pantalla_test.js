// Cada quien entra a SU planta sin elegir (login.html, js/planta.js, index.html y cuentas.html). Pedido del usuario: «necesito que el
// personal de ATC y de CDU estén ya cada quien a su planta. Ellos no tienen por qué seleccionar una. Nosotros con antelación se las
// debemos de asignar». Una tableta nueva (la app abre ATC): el guardia de CDU escribe su usuario y su contraseña y entra a la caseta de
// CDU, y la tableta queda de CDU; una cuenta de ATC en esa tableta la regresa a ATC; contraseña equivocada; una computadora; el menú de
// Administración para preparar tabletas («Pasarla a la planta CDU»); Cuentas avisa usuarios repetidos. Contra las dos plantas
// (tests/referencia/plantas.sh). Cuentas inventadas.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const espera = ms => new Promise(r => setTimeout(r, ms));
// Lo guardado en el equipo, tal cual (sin el prefijo que pone js/planta.js en cada planta)
const guardado = p => p.evaluate(() => { const r = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); r[k] = localStorage.getItem.call(localStorage, k); } return r; });

async function equipo(b, op = {}) {
  const ctx = await b.newContext(op.app ? { viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }
                                        : { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
  if (op.app) await ctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
  if (op.sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, op.sesion);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function entrar(p, usuario, password) {
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', password);
  await p.click('#b-login');
}

(async () => {
  const b = await chromium.launch();
  try {
    // Administración crea cada cuenta en su planta: ésa es su asignación
    let r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.guardia', nombre: 'Guardia de prueba CDU', rol: 'ACCESOS', turno: 'D', password: 'clave-cdu-123' });
    ok(r.status === 'success', 'la cuenta del guardia de CDU, creada en CDU');
    r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'atc.guardia', nombre: 'Guardia de prueba ATC', rol: 'ACCESOS', turno: 'N', password: 'clave-atc-123' });
    ok(r.status === 'success', 'la del guardia de ATC, en ATC');

    // ── 1) Una tableta nueva: la app abre ATC; el guardia de CDU sólo escribe su usuario y su contraseña ──
    const t = await equipo(b, { app: true });
    await t.goto(ATC + 'login.html');
    await t.waitForSelector('#f-login:not([hidden])');
    ok(await t.$('#otras-plantas') === null && !/otra planta/i.test(await t.textContent('main')), 'el inicio de sesión ya no pregunta de qué planta eres');
    ok(/Planta ATC/.test(await t.textContent('h1')), 'la tableta nueva abre ATC (dice «Planta ATC»)');
    await entrar(t, 'cdu.guardia', 'clave-cdu-123');
    await t.waitForURL(/controlaccesos-cdu\/accesos\.html/, { timeout: 10000 });
    ok(true, 'entra directo a la caseta de CDU, sin elegir');
    await t.waitForFunction(() => window.CA_PLANTA && CA_PLANTA.clave === 'cdu' && document.getElementById('sub-usuario').textContent.length > 0);
    ok(/GUARDIA DE PRUEBA CDU/i.test(await t.textContent('#sub-usuario')) && /Planta CDU/.test(await t.textContent('h1')), 'con su nombre y «Planta CDU»');
    let g = await guardado(t);
    ok(g.caeq_planta === 'cdu', 'la tableta queda de CDU');
    ok(!!g.ca_cdu_sesion && JSON.parse(g.ca_cdu_sesion).rol === 'ACCESOS' && JSON.parse(g.ca_cdu_sesion).llave_envio && !g.ca_sesion,
       'su sesión se guarda como la de CDU («ca_cdu_sesion», con su llave de subida); ATC no tiene sesión');
    // La app siempre abre ATC: la tableta se va sola a CDU
    await t.goto(ATC + 'accesos.html');
    await t.waitForURL(/controlaccesos-cdu\/accesos\.html/);
    ok(true, 'al volver a abrir la app (que abre ATC), va sola a CDU');
    // Al cerrar sesión, el inicio de sesión que sale es el de su planta
    await t.evaluate(() => localStorage.removeItem('ca_sesion'));          // en una página de CDU es «ca_cdu_sesion»
    await t.goto(ATC + 'login.html');
    await t.waitForURL(/controlaccesos-cdu\/login\.html/);
    await t.waitForSelector('#f-login:not([hidden])');
    ok(/Planta CDU/.test(await t.textContent('h1')), 'sin sesión, la tableta abre el inicio de sesión de CDU');

    // ── 2) Contraseña equivocada: se queda, con el mensaje de siempre ──
    await entrar(t, 'cdu.guardia', 'no-es-su-clave');
    await t.waitForFunction(() => /incorrectos/.test(document.getElementById('err-login').textContent));
    ok(t.url().includes('/controlaccesos-cdu/login.html') && await t.isEnabled('#b-login'), 'contraseña equivocada: «Usuario o contraseña incorrectos.» y puede volver a intentar');

    // ── 3) Una cuenta de ATC en esa tableta: entra a ATC y la tableta vuelve a ser de ATC ──
    await entrar(t, 'atc.guardia', 'clave-atc-123');
    await t.waitForURL(/\/controlaccesos\/accesos\.html/, { timeout: 10000 });
    g = await guardado(t);
    ok(g.caeq_planta === 'atc' && !!g.ca_sesion && JSON.parse(g.ca_sesion).usuario === 'atc.guardia', 'una cuenta de ATC en la tableta de CDU: entra a ATC y la tableta queda de ATC');
    await t.goto(ATC + 'accesos.html'); await espera(700);
    ok(t.url().includes('/controlaccesos/accesos.html'), '…y la app ya abre ATC');
    await t.context().close();

    // ── 4) En una computadora: lo mismo, por la dirección que se abra ──
    const c = await equipo(b);
    await c.goto(ATC + 'login.html');
    await entrar(c, 'cdu.guardia', 'clave-cdu-123');
    await c.waitForURL(/controlaccesos-cdu\/accesos\.html/, { timeout: 10000 });
    g = await guardado(c);
    ok(!!g.ca_cdu_sesion && !g.caeq_planta, 'en una computadora también entra directo a CDU (y no se anota ninguna tableta)');
    await c.evaluate(() => localStorage.setItem('caeq_planta', 'cdu'));
    await c.goto(ATC + 'login.html'); await espera(600);
    ok(c.url().includes('/controlaccesos/login.html'), '…y aunque ese equipo hubiera sido una tableta de CDU, fuera de la app cada planta se abre por su dirección');
    await c.context().close();

    // ── 5) Administración prepara tabletas: «Pasarla a la planta CDU» (sólo Administración AVBA) ──
    const a = await equipo(b, { app: true, sesion: ['ca_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }] });
    await a.goto(ATC + 'index.html');
    await a.waitForSelector('#otra-planta:not([hidden])');
    ok(/Esta tableta es de la planta ATC\. Pasarla a la planta CDU/.test(await a.textContent('#otra-planta')), 'el menú de Administración: «Esta tableta es de la planta ATC. Pasarla a la planta CDU»');
    await a.click('#otra-planta a');
    await a.waitForURL(/controlaccesos-cdu\/login\.html\?cambiar=1/);
    ok((await guardado(a)).caeq_planta === 'cdu', 'al tocarlo, la tableta queda de CDU');
    await a.goto(ATC + 'login.html');
    await a.waitForURL(/controlaccesos-cdu\/login\.html/);
    ok(true, 'y la app ya abre el inicio de sesión de CDU (el guardia sólo escribe su usuario)');
    await a.context().close();
    const pc = await equipo(b, { sesion: ['ca_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }] });
    await pc.goto(ATC + 'index.html');
    await pc.waitForSelector('#plantas-sel:not([hidden]) a');
    ok(await pc.isHidden('#otra-planta') && /Planta ATC\s*Planta CDU/.test((await pc.textContent('#plantas-sel')).replace(/\s+/g, ' ')), 'en una computadora no: ahí cambia de planta con los botones de arriba (Planta ATC · Planta CDU)');
    await pc.context().close();
    const pl = await equipo(b, { app: true, sesion: ['ca_sesion', { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' }] });
    await pl.goto(ATC + 'index.html');
    await pl.waitForFunction(() => !document.getElementById('dentro').hidden);
    await espera(400);
    ok(await pl.isHidden('#otra-planta'), 'el administrador de la planta no ve cómo cambiar de planta (sólo Administración AVBA)');
    await pl.context().close();

    // ── 6) Cuentas avisa los usuarios repetidos en otra planta ──
    const cu = await equipo(b, { sesion: ['ca_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }] });
    await cu.goto(ATC + 'cuentas.html');
    await cu.waitForFunction(() => /atc\.guardia/.test(document.body.textContent));
    const filas = await cu.$$eval('.cuenta', l => l.map(x => ({ u: x.querySelector('.u').textContent.trim(), t: x.textContent.replace(/\s+/g, ' ') })));
    const fila = u => (filas.find(f => f.u === u) || { t: '' }).t;
    ok(/También existe en la planta CDU/.test(fila('punto1')), 'Cuentas avisa que «punto1» también existe en CDU');
    ok(!/También existe/.test(fila('atc.guardia')), '…y no lo dice de una cuenta que sólo es de ATC');
    await cu.screenshot({ path: 'tests/referencia/pantalla/plantas_cuentas.png' });
    await cu.context().close();
  } catch (e) {
    fallas++;
    console.log('FALLA (error) ' + (e.stack || e));
  } finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
