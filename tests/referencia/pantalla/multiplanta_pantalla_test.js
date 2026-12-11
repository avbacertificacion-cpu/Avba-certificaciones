// Una misma cuenta del cliente que ve VARIAS plantas (cuentas.html, login.html, tablero.html, index.html, js/planta.js; api/CuentasPlantas.php).
// Pedido del usuario: «que con una misma cuenta pueda revisar ATC y CDU, que le aparezcan ambas plantas en su perfil… habilitar algunas
// casillas y decir qué plantas puede ver». Administración marca «Plantas que puede ver» en Cuentas; el cliente entra una vez y en su
// tablero cambia de planta sin volver a entrar. Contra las dos plantas (tests/referencia/plantas.sh). Cuentas inventadas.
const { chromium } = require('playwright');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const get = async (raiz, accion, tok) => { const r = await fetch(raiz + 'api/index.php?action=' + accion, { headers: { Authorization: 'Bearer ' + tok } }); return Object.assign(await r.json(), { http: r.status }); };
// Lo guardado en el equipo, tal cual (sin el prefijo que pone js/planta.js en cada planta)
const guardado = p => p.evaluate(() => { const r = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); r[k] = localStorage.getItem.call(localStorage, k); } return r; });

async function equipo(b, op = {}) {
  const ctx = await b.newContext(op.tel ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, timezoneId: 'America/Mexico_City' }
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
    // ── 1) Administración, en Cuentas de ATC: «Plantas que puede ver» sólo para el cliente y el personal de AVBA ──
    const adm = await equipo(b, { sesion: ['ca_sesion', { token: 'tok-admin', usuario: 'admin', nombre: 'ADMINISTRACION', rol: 'ADMIN' }] });
    await adm.goto(ATC + 'cuentas.html');
    await adm.waitForSelector('.cuenta');
    await adm.click('#b-nueva');
    await adm.selectOption('#c-rol', 'PLANTA');
    ok(await adm.isHidden('#campo-plantas'), 'un administrador de planta: sin las casillas de plantas');
    await adm.selectOption('#c-rol', 'CLIENTE');
    ok(await adm.isVisible('#campo-plantas'), 'el cliente: «Plantas que puede ver»');
    const casillas = await adm.$$eval('#c-plantas label', ls => ls.map(l => ({ t: l.textContent.trim(), m: l.querySelector('input').checked, d: l.querySelector('input').disabled })));
    ok(casillas.length === 2 && /Planta ATC \(ésta\)/.test(casillas[0].t) && casillas[0].m && casillas[0].d && casillas[1].t === 'Planta CDU' && !casillas[1].m && !casillas[1].d,
       'ATC marcada (ésta, no se quita) y la casilla de CDU: ' + casillas.map(c => c.t).join(' · '));
    await adm.selectOption('#c-rol', 'AVBA');
    ok(await adm.isVisible('#campo-plantas'), 'el personal de AVBA también');
    await adm.selectOption('#c-rol', 'CLIENTE');
    await adm.fill('#c-nombre', 'Cliente de las dos plantas'); await adm.fill('#c-usuario', 'cliente.dos'); await adm.fill('#c-pass', 'clave-dos-123');
    await adm.check('#c-plantas input[data-planta="cdu"]');
    await adm.click('#b-guardar');
    await adm.waitForSelector('#f-cuenta[hidden]', { state: 'attached' });
    await adm.waitForFunction(() => /cliente\.dos/.test(document.getElementById('lista').textContent));
    const fila = await adm.textContent('.cuenta:has-text("cliente.dos")');
    ok(/Ve las plantas ATC y CDU/.test(fila), 'en la lista: «Ve las plantas ATC y CDU»');
    await adm.click('.cuenta:has-text("cliente.dos") [data-editar]');
    ok(await adm.isChecked('#c-plantas input[data-planta="cdu"]'), 'al editarla, la casilla de CDU sigue marcada');
    await adm.click('#b-cancelar');
    await adm.screenshot({ path: '/tmp/multi_cuentas_atc.png', fullPage: true });

    // En CDU: la cuenta de ATC, que se administra allá
    const admC = await equipo(b, { sesion: ['ca_cdu_sesion', { token: 'tok-admin', usuario: 'admin', nombre: 'ADMINISTRACION', rol: 'ADMIN' }] });
    await admC.goto(CDU + 'cuentas.html');
    await admC.waitForFunction(() => /cliente\.dos/.test(document.getElementById('lista').textContent));
    let filaC = await admC.textContent('.cuenta:has-text("cliente.dos")');
    ok(/Cuenta de la planta ATC/.test(filaC) && /Todavía no entra a esta planta/.test(filaC) && /Se administra en Cuentas de la planta ATC/.test(filaC),
       'Cuentas de CDU: «Cuenta de la planta ATC · Todavía no entra a esta planta»');
    ok(await admC.$('.cuenta:has-text("cliente.dos") button') === null, '…sin «Editar» ni «Desactivar» (se cambia en ATC)');

    // ── 2) El cliente entra UNA vez en ATC: su tablero ofrece las dos plantas ──
    const cli = await equipo(b);
    await cli.goto(ATC + 'login.html');
    await entrar(cli, 'cliente.dos', 'clave-dos-123');
    await cli.waitForURL(/controlaccesos\/tablero\.html/, { timeout: 10000 });
    let g = await guardado(cli);
    ok(!!g.ca_sesion && !!g.ca_cdu_sesion && JSON.parse(g.ca_cdu_sesion).rol === 'CLIENTE', 'al entrar se abrió su sesión en las dos plantas (la de CDU con su prefijo)');
    await cli.waitForSelector('#plantas-sel:not([hidden])');
    ok(/Planta\s*Planta ATC\s*Planta CDU/.test((await cli.textContent('#plantas-sel')).replace(/\s+/g, ' ')) && /Planta ATC/.test(await cli.textContent('#plantas-sel .actual')),
       'arriba del tablero: «Planta ATC» (en la que está) y «Planta CDU»');
    await cli.click('#periodos [data-p="ayer"]');
    await cli.waitForFunction(() => !document.getElementById('todo').classList.contains('cargando'));
    await cli.screenshot({ path: '/tmp/multi_tablero_atc.png' });
    await cli.click('#plantas-sel a[data-planta-ir="cdu"]');
    await cli.waitForURL(/controlaccesos-cdu\/tablero\.html/, { timeout: 10000 });
    await cli.waitForSelector('#plantas-sel:not([hidden])');
    ok(!/login\.html/.test(cli.url()) && /Planta CDU/.test(await cli.textContent('h1')) && /Planta CDU/.test(await cli.textContent('#plantas-sel .actual')),
       'tocar «Planta CDU» abre el tablero de CDU sin volver a entrar');
    ok(await cli.getAttribute('#periodos [data-p="ayer"]', 'aria-pressed') === 'true', '…con el mismo periodo («Ayer»)');
    await cli.waitForFunction(() => document.getElementById('kpis').children.length > 0);
    ok(true, 'y carga sus cifras');
    filaC = await (async () => { await admC.reload(); await admC.waitForFunction(() => /cliente\.dos/.test(document.getElementById('lista').textContent)); return admC.textContent('.cuenta:has-text("cliente.dos")'); })();
    ok(/Cuenta de la planta ATC/.test(filaC) && !/Todavía no entra/.test(filaC) && /último acceso/.test(filaC), 'Cuentas de CDU ya la ve como una cuenta que entró');

    // ── 3) Su menú en CDU: un mosaico por planta; su contraseña se cambia en ATC ──
    await cli.goto(CDU + 'index.html');
    await cli.waitForSelector('#dentro:not([hidden])');
    await cli.waitForSelector('[data-planta-ir="atc"]');
    ok(/Tablero · Planta CDU/.test(await cli.textContent('#m-tablero')) && /Tablero · Planta ATC/.test(await cli.textContent('[data-planta-ir="atc"]')),
       'menú: «Tablero · Planta CDU» y «Tablero · Planta ATC»');
    await cli.click('#m-pass');
    await cli.fill('#p-actual', 'clave-dos-123'); await cli.fill('#p-nueva', 'clave-dos-456'); await cli.fill('#p-nueva2', 'clave-dos-456');
    await cli.click('#b-pass');
    await cli.waitForSelector('#msg-pass:not([hidden])');
    ok(/es de la planta ATC/.test(await cli.textContent('#msg-pass')) && /controlaccesos\/index\.html$/.test(await cli.getAttribute('#msg-pass a', 'href')),
       'en CDU, «Mi contraseña» dice que se cambia en ATC, con el enlace: ' + (await cli.textContent('#msg-pass')).trim());
    await cli.click('#msg-pass a');
    await cli.waitForURL(/controlaccesos\/index\.html/);
    await cli.waitForSelector('[data-planta-ir="cdu"]');
    ok(/Tablero · Planta ATC/.test(await cli.textContent('#m-tablero')), 'el enlace lleva a su menú de ATC (ya con sesión)');
    await cli.screenshot({ path: '/tmp/multi_menu_atc.png', fullPage: true });

    // ── 4) «Salir» cierra las dos ──
    const tokAtc = JSON.parse((await guardado(cli)).ca_sesion).token, tokCdu = JSON.parse((await guardado(cli)).ca_cdu_sesion).token;
    await cli.goto(CDU + 'tablero.html');
    await cli.waitForSelector('#plantas-sel:not([hidden])');
    await cli.click('#b-salir');
    await cli.waitForURL(/controlaccesos-cdu\/login\.html/);
    await cli.waitForTimeout(400);
    g = await guardado(cli);
    ok(!g.ca_sesion && !g.ca_cdu_sesion, '«Salir» quita del equipo la sesión de las dos plantas');
    ok((await get(ATC, 'SESION', tokAtc)).http === 401 && (await get(CDU, 'SESION', tokCdu)).http === 401, '…y las cierra en el servidor de las dos');

    // ── 5) Desde el inicio de sesión de CDU, en un teléfono ──
    const tel = await equipo(b, { tel: true });
    await tel.goto(CDU + 'login.html');
    await entrar(tel, 'cliente.dos', 'clave-dos-123');
    await tel.waitForURL(/controlaccesos-cdu\/tablero\.html/, { timeout: 10000 });
    await tel.waitForSelector('#plantas-sel:not([hidden])');
    g = await guardado(tel);
    ok(!!g.ca_sesion && !!g.ca_cdu_sesion, 'entrando por CDU también se abre ATC');
    const ancho = await tel.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= 390, 'en el teléfono (390 px) los botones de planta caben sin moverse de lado (' + ancho + ' px)');
    await tel.screenshot({ path: '/tmp/multi_tablero_tel.png' });
    await tel.click('#plantas-sel a[data-planta-ir="atc"]');
    await tel.waitForURL(/controlaccesos\/tablero\.html/);
    await tel.waitForSelector('#plantas-sel:not([hidden])');
    ok(/Planta ATC/.test(await tel.textContent('#plantas-sel .actual')), 'y pasa a ATC sin volver a entrar');

    // ── 6) Un cliente de una sola planta y la app: sin botones de planta ──
    const uno = await equipo(b);
    await uno.goto(ATC + 'login.html');
    await entrar(uno, 'cliente', 'prueba-local');
    await uno.waitForURL(/tablero\.html/);
    await uno.waitForFunction(() => document.getElementById('kpis').children.length > 0);
    await uno.waitForTimeout(400);
    ok(await uno.isHidden('#plantas-sel'), 'el cliente de siempre (sólo ATC): su tablero no cambia');
    g = await guardado(uno);
    ok(!g.ca_cdu_sesion, '…y no se abre nada en CDU');
    const app = await equipo(b, { app: true, sesion: ['ca_sesion', { token: tokAtc, usuario: 'cliente.dos', nombre: 'X', rol: 'CLIENTE', plantas: [{ clave: 'cdu', nombre: 'CDU' }] }] });
    await app.goto(ATC + 'tablero.html');
    await app.waitForTimeout(800);
    ok(await app.isHidden('#plantas-sel'), 'en la app (es de una planta) no salen los botones de planta');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
