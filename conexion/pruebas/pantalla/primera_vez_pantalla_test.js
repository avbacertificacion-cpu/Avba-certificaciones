// LA PRIMERA VEZ: quien nunca ha entrado y abre la dirección de una planta llega al menú de las plantas. Pedido del usuario (24/12/2026): «si es la
// primera vez que alguien abre el link, aun cuando tengan la URL completa como CDU, TMZ y demás, si no han iniciado sesión por primera vez, lo regresa a
// la pantalla de selección de plantas». Y una misma cuenta del administrador de la planta entra a todas las que se le marcaron.
//  1) en cada planta: al menú; elige y se queda en la suya (sin vueltas)  2) quien ya entró, no: aunque cierre su sesión o se le venza
//  3) lo de antes de este cambio (la caseta ya usada), las páginas de dentro, el inicio de sesión y la app, como siempre  4) una cuenta, tres plantas
const { chromium } = require('playwright');
const B = 'http://localhost:8796/', MENU = B + 'controlaccesos/plantas.php';
const P = { atc: B + 'controlaccesos/', cdu: B + 'controlaccesos-cdu/', tmz: B + 'controlaccesos-tmz/' }, PRE = { atc: 'ca_', cdu: 'ca_cdu_', tmz: 'ca_tmz_' };
let mal = 0;
const ok = (c, m) => { if (!c) mal++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const post = async (planta, accion, tok, payload = {}) => (await fetch(P[planta] + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
(async () => {
  const b = await chromium.launch(), errs = [];
  try {
    const nuevo = async (guardado = {}, op = {}, extra) => {
      const c = await b.newContext({ viewport: { width: 1100, height: 800 }, timezoneId: 'America/Mexico_City', ...op });
      await c.addInitScript(g => { if (location.protocol === 'about:') return; if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1'); for (const k in g) localStorage.setItem(k, typeof g[k] === 'string' ? g[k] : JSON.stringify(g[k])); }, guardado);
      if (extra) await c.addInitScript(extra);
      const p = await c.newPage(); p.idas = []; p.on('pageerror', e => errs.push(e.message)); p.on('framenavigated', f => { if (f === p.mainFrame()) p.idas.push(f.url()); }); return p;
    };
    const quieta = async p => { await p.waitForLoadState('networkidle'); await p.waitForTimeout(400); return p.url(); };
    const entrar = async (p, u, c) => { await p.locator('#usuario').waitFor(); await p.fill('#usuario', u); await p.fill('#password', c); await p.click('#b-login'); await p.waitForURL(x => !/login/.test(x.href), { timeout: 20000 }); };
    for (const k of ['cdu', 'tmz', 'atc']) {
      const dir = k === 'atc' ? P.atc + 'index.html' : P[k], N = k.toUpperCase();
      // ── 1) Nunca ha entrado ──
      let p = await nuevo(); await p.goto(dir);
      ok(await quieta(p) === MENU && await p.locator('.planta').count() === 12, N + ': la primera vez, su dirección completa lleva al menú de las plantas');
      await p.click(`.planta[data-clave=${k}]`);
      ok((await quieta(p)).startsWith(P[k] + 'index.html') && await p.locator('#fuera a[href="login.html"]').isVisible(), '…elige la suya y se queda ahí, con «Iniciar sesión»');
      await p.reload(); ok((await quieta(p)).startsWith(P[k] + 'index.html'), '…también si vuelve a cargar la página');
      await p.click('#otra-elegir'); ok(await quieta(p) === MENU, '…«Elegir otra planta» regresa al menú'); await p.click(`.planta[data-clave=${k}]`); await quieta(p);
      await p.click('#fuera a[href="login.html"]'); await p.locator('#usuario').waitFor(); await p.locator('main a[href="index.html"]').click();
      ok((await quieta(p)).startsWith(P[k] + 'index.html'), '…y del inicio de sesión a «Inicio» no lo saca');
      // ── 2) Ya entró ──
      await p.click('#fuera a[href="login.html"]'); await entrar(p, 'medico', 'prueba-local'); await quieta(p);
      await p.evaluate(s => localStorage.removeItem(s), 'ca_sesion'); await p.goto('about:blank'); await p.goto(dir);
      ok((await quieta(p)).startsWith(P[k]) && await p.locator('#fuera').isVisible(), N + ': quien ya entró y cerró su sesión va directo a su planta, no al menú');
      ok(p.idas.length < 25, '…sin vueltas entre páginas'); await p.context().close();
      p = await nuevo({ [PRE[k] + 'sesion']: { token: 'tok-vencido', rol: 'PLANTA', usuario: 'x', nombre: 'X', plantas: [] } }); await p.goto(dir); await p.locator('#fuera').waitFor({ state: 'visible' });
      ok((await quieta(p)).startsWith(P[k]), '…tampoco si su sesión se venció'); await p.context().close();
      // ── 3) Lo de siempre ──
      p = await nuevo({ [PRE[k] + 'accesos_lugar']: 'ACCESO' }); await p.goto(dir); ok((await quieta(p)).startsWith(P[k]) && await p.locator('#fuera').isVisible(), N + ': una tableta que ya se usaba antes de este cambio, igual'); await p.context().close();
      p = await nuevo(); await p.goto(P[k] + 'accesos.html'); ok(/login\.html\?volver=accesos\.html$/.test(await quieta(p)), '…la caseta sin sesión, a su inicio de sesión');
      await p.context().close(); p = await nuevo(); await p.goto(P[k] + 'login.html'); ok(await quieta(p) === P[k] + 'login.html', '…y login.html se abre directo'); await p.context().close();
    }
    let p = await nuevo({}, { userAgent: 'Mozilla/5.0 (Linux; Android 13) AVBAPlanta/cdu' }); await p.goto(P.cdu); ok((await quieta(p)).startsWith(P.cdu) && !await p.locator('#otra-elegir').isVisible(), 'en la app de CDU no hay menú'); await p.context().close();
    p = await nuevo({}, {}, () => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; }); await p.goto(P.atc + 'index.html'); ok(await quieta(p) === P.atc + 'index.html', 'ni en la de ATC'); await p.context().close();

    // ── 4) Una misma cuenta entra a todas (el administrador de la planta) ──
    const r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'jefa.accesos', nombre: 'Jefa de accesos de prueba', rol: 'PLANTA', password: 'clave-de-prueba-1', plantas: ['cdu', 'tmz'] });
    ok(r.status === 'success', 'una administradora de la planta que vive en ATC, con CDU y TMZ marcadas: ' + (r.message || ''));
    p = await nuevo(); await p.goto(P.tmz); await quieta(p); await p.click('.planta[data-clave=tmz]'); await p.click('#fuera a[href="login.html"]'); await entrar(p, 'jefa.accesos', 'clave-de-prueba-1'); await quieta(p);
    ok(p.url().startsWith(P.tmz) && await p.locator('#dentro').isVisible(), 'entra a Tamazunchale (CLR) con su usuario');
    for (const k of ['atc', 'cdu', 'tmz']) { await p.goto(MENU); await p.click(`.planta[data-clave=${k}]`); await quieta(p); ok(p.url().startsWith(P[k]) && await p.locator('#dentro').isVisible(), '…y en ' + k.toUpperCase() + ' ya está dentro'); }
    ok(!errs.length, 'sin errores de JavaScript' + (errs.length ? ': ' + errs.join(' · ') : ''));
  } catch (e) { mal++; console.log('FALLA ' + e.message); }
  await b.close(); console.log(mal ? mal + ' FALLAS' : 'TODO BIEN'); process.exit(mal ? 1 : 0);
})();
