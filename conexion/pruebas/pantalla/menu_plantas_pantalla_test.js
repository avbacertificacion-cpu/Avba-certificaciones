// EL MENÚ DE LAS PLANTAS (plantas/atc/plantas.php): lo que abre la dirección corta, gestion.avba.com.mx/controlaccesos/. Pedido del usuario
// (24/12/2026): «quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas».
//  1) las plantas instaladas salen solas  2) cada una lleva a la suya y Administración entra una vez  3) quien sólo ve una planta pasa directo
//  4) la entrada de ATC (index.html) y lo que abre la app (accesos.html) siguen igual  5) la dirección corta abre el menú (.htaccess).
// Con las plantas de verdad en localhost:8796 (plantas.sh). El servidor de PHP no lee .htaccess: aquí se abre plantas.php.
const { chromium } = require('playwright');
const fs = require('fs');
const B = 'http://localhost:8796/', DIR = '/tmp/ca-plantas/', CAP = process.env.CAPTURAS || '';
let mal = 0;
const ok = (c, m) => { if (!c) mal++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const planta = (carpeta, archivos) => { for (const f in archivos) { const r = DIR + carpeta + '/' + f; fs.mkdirSync(r.slice(0, r.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(r, archivos[f]); } };
const INVENTADAS = ['controlaccesos-qro', 'controlaccesos-zzz', 'controlaccesos_viejo'];
(async () => {
  const b = await chromium.launch();
  try {
    const errs = [];
    const pagina = async (sesiones = {}, op = {}) => {
      const c = await b.newContext({ viewport: { width: 1200, height: 800 }, timezoneId: 'America/Mexico_City', ...op });
      await c.addInitScript(s => { if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1'); for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); }, sesiones);
      const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
    };
    const lista = p => p.locator('.planta').evaluateAll(l => l.map(x => x.querySelector('b').textContent + '|' + ((x.querySelector('small') || {}).textContent || '') + '|' + x.getAttribute('href')));
    const MENU = B + 'controlaccesos/plantas.php';

    // ── 1) Las plantas salen solas ──
    planta('controlaccesos-qro', { 'config/config.php': '<?php', 'api/index.php': '<?php', 'api/plantas/qro.json': '{"nombre":"QRO","nombreCompleto":"Querétaro <b>x</b>"}' });
    planta('controlaccesos-zzz', { 'api/index.php': '<?php', 'api/plantas/zzz.json': '{"nombre":"ZZZ"}' });           // publicada, sin instalar
    planta('controlaccesos_viejo', { 'config/config.php': '<?php', 'api/index.php': '<?php' });                         // no es una planta
    let p = await pagina(); await p.goto(MENU); let l = await lista(p);
    ok(l.join() === ['ATC III y IV|Altamira, Tamaulipas|../controlaccesos/index.html', 'CDU|Dulces Nombres|../controlaccesos-cdu/index.html', 'QRO|Querétaro <b>x</b>|../controlaccesos-qro/index.html', 'TMZ|Tamazunchale|../controlaccesos-tmz/index.html'].join(), 'salen las instaladas con sus siglas y dónde están, ATC primero, también una nueva: ' + l.map(x => x.split('|')[0]).join(', '));
    INVENTADAS.forEach(x => fs.rmSync(DIR + x, { recursive: true, force: true }));
    await p.reload(); ok((await lista(p)).length === 3, 'y hoy son tres');
    ok(!/config|DB_|u218/.test(await p.content()), 'la página no enseña nada de la configuración');
    if (CAP) await p.screenshot({ path: CAP + '/menu_plantas.png' });

    // ── 2) Administración: elige Tamazunchale, entra una vez y le sirve en todas ──
    await p.click('.planta[data-clave=tmz]'); await p.waitForURL('**/controlaccesos-tmz/index.html'); await p.locator('a[href*=login]:visible').first().click();
    await p.waitForURL('**/login.html'); await p.locator('#password').waitFor();
    await p.fill('#usuario', 'admin'); await p.fill('#password', 'prueba-local'); await p.click('#b-login');
    await p.waitForFunction(() => !/login/.test(location.href), null, { timeout: 15000 }); await p.waitForLoadState();
    ok(/controlaccesos-tmz\//.test(p.url()), 'entra en la que eligió');
    for (const [k, car] of [['atc', 'controlaccesos'], ['cdu', 'controlaccesos-cdu']]) {
      await p.goto(MENU); ok((await lista(p)).length === 3, 'con su sesión abierta también ve el menú');
      await p.click(`.planta[data-clave=${k}]`); await p.waitForURL(`**/${car}/index.html`);
      ok(await p.locator('#dentro').isVisible(), `y en ${k.toUpperCase()} ya está dentro, sin escribir otra vez su contraseña`);
    }

    // ── 3) Cada quien a su planta ──
    const ses = (rol, x = {}) => ({ token: 'tok-punto1', usuario: 'punto1', nombre: 'CASETA', rol, expira: '2099-01-01 00:00:00', plantas: [], ...x });
    const llega = async (que, s, a, op) => { const q = await pagina(s, op); await q.goto(MENU); await q.waitForTimeout(500); ok(a ? q.url().includes(a) : q.url() === MENU && (await lista(q)).length === 3, que + ': ' + (a ? 'pasa directo a ' + a : 've el menú')); await q.context().close(); };
    await llega('el guardia de ATC', { ca_sesion: ses('ACCESOS') }, 'controlaccesos/accesos.html');
    await llega('el guardia de Tamazunchale', { ca_tmz_sesion: ses('ACCESOS') }, 'controlaccesos-tmz/accesos.html');
    await llega('con su sesión vencida', { ca_sesion: ses('ACCESOS', { expira: '2020-01-01 00:00:00' }) }, '');
    await llega('el cliente que ve dos plantas', { ca_sesion: ses('CLIENTE', { plantas: [{ clave: 'cdu', nombre: 'CDU' }] }) }, '');
    await llega('dos guardias en el mismo navegador', { ca_sesion: ses('ACCESOS'), ca_cdu_sesion: ses('ACCESOS') }, '');

    // ── 4) Lo de siempre ──
    p = await pagina(); await p.goto(B + 'controlaccesos/index.html'); ok(await p.locator('#fuera').isVisible(), 'la entrada de ATC sigue en index.html');
    await p.goto(MENU); const t = await pagina({}, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }); await t.goto(MENU);
    ok(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.planta b, .planta small')].every(x => x.offsetHeight < 32)), 'en un teléfono cabe, cada nombre en un renglón');
    if (CAP) await t.screenshot({ path: CAP + '/menu_plantas_telefono.png' });
    // ── 5) La dirección corta ──
    ok(/^DirectoryIndex plantas\.php index\.html$/m.test(fs.readFileSync(DIR + 'controlaccesos/.htaccess', 'utf8')), 'la dirección corta abre el menú (.htaccess de ATC)');
    ok(['cdu', 'tmz'].every(x => /^DirectoryIndex index\.html$/m.test(fs.readFileSync(DIR + `controlaccesos-${x}/.htaccess`, 'utf8'))), 'la de CDU y la de TMZ siguen abriendo su entrada');
    ok(!errs.length, 'sin errores de JavaScript' + (errs.length ? ': ' + errs.join(' · ') : ''));
  } catch (e) { mal++; console.log('FALLA ' + e.message); }
  INVENTADAS.forEach(x => fs.rmSync(DIR + x, { recursive: true, force: true }));
  await b.close(); console.log(mal ? mal + ' FALLAS' : 'TODO BIEN'); process.exit(mal ? 1 : 0);
})();
