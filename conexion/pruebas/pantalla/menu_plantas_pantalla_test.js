// EL MENÚ DE LAS PLANTAS (plantas/atc/plantas.php): lo que abre la dirección corta, gestion.avba.com.mx/controlaccesos/. Pedido del usuario
// (24/12/2026): «quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas».
//  1) las plantas instaladas salen solas  2) cada una lleva a la suya y Administración entra una vez  3) quien sólo ve una planta pasa directo
//  6) las que todavía no se instalan abren su inicio de sesión, que no manda nada; el día que se instalen, la misma liga lleva al suyo.
//  4) la entrada de ATC (index.html) y lo que abre la app (accesos.html) siguen igual  5) la dirección corta abre el menú (.htaccess).
// Con las plantas de verdad en localhost:8796 (plantas.sh). El servidor de PHP no lee .htaccess: aquí se abre plantas.php.
const { chromium } = require('playwright');
const fs = require('fs');
const B = 'http://localhost:8796/', DIR = '/tmp/ca-plantas/', CAP = process.env.CAPTURAS || '';
let mal = 0;
const ok = (c, m) => { if (!c) mal++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const planta = (carpeta, archivos) => { for (const f in archivos) { const r = DIR + carpeta + '/' + f; fs.mkdirSync(r.slice(0, r.lastIndexOf('/')), { recursive: true }); fs.writeFileSync(r, archivos[f]); } };
const INVENTADAS = ['controlaccesos-qro', 'controlaccesos-zzz', 'controlaccesos_viejo', 'controlaccesos-atv'], TODAS = 12;
(async () => {
  const b = await chromium.launch();
  try {
    const errs = [];
    const pagina = async (sesiones = {}, op = {}) => {
      const c = await b.newContext({ viewport: { width: 1200, height: 800 }, timezoneId: 'America/Mexico_City', ...op });
      await c.addInitScript(s => { if (sessionStorage.getItem('ya')) return; sessionStorage.setItem('ya', '1'); for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); }, sesiones);
      const p = await c.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
    };
    const lista = p => p.locator('.planta').evaluateAll(l => l.map(x => ['b', 'strong', 'small'].map(e => (x.querySelector(e) || {}).textContent || '').join('|') + '|' + x.getAttribute('href')));
    const MENU = B + 'controlaccesos/plantas.php';

    // ── 1) Las plantas salen solas ──
    planta('controlaccesos-qro', { 'config/config.php': '<?php', 'api/index.php': '<?php', 'api/plantas/qro.json': '{"nombre":"QRO","nombreCompleto":"Querétaro <b>x</b>"}' });
    planta('controlaccesos-zzz', { 'api/index.php': '<?php', 'api/plantas/zzz.json': '{"nombre":"ZZZ"}' });           // publicada, sin instalar
    planta('controlaccesos_viejo', { 'config/config.php': '<?php', 'api/index.php': '<?php' });                         // no es una planta
    let p = await pagina(); await p.goto(MENU); let l = await lista(p);
    const YA = ['ATC|Altamira III y IV|Altamira, Tamaulipas|../controlaccesos/index.html?planta=atc', 'CDU|Dulces Nombres|Pesquería, Nuevo León|../controlaccesos-cdu/index.html?planta=cdu',
      'CLR|El Clérigo|Tamazunchale, San Luis Potosí|../controlaccesos-tmz/index.html?planta=tmz'], POR = ['tmh', 'atv', 'etk', 'nrs', 'lal', 'tpd', 'tbt', 'bjt', 'lvt'];
    ok(l.slice(0, 4).join() === [...YA, 'QRO|Querétaro <b>x</b>||../controlaccesos-qro/index.html?planta=qro'].join(), 'primero las instaladas, también una nueva que no está en la lista: ' + l.slice(0, 4).map(x => x.split('|')[0]).join(', '));
    ok(l.length === 13 && l.slice(4).every((x, i) => x.startsWith(POR[i].toUpperCase() + '|') && x.endsWith('|plantas.php?planta=' + POR[i]) && x.split('|').every(Boolean)), 'y luego las que faltan, con su nombre y su lugar: ' + l.slice(4).map(x => x.split('|')[0]).join(', '));
    INVENTADAS.forEach(x => fs.rmSync(DIR + x, { recursive: true, force: true }));
    await p.reload(); l = await lista(p); ok(l.length === TODAS && l.slice(0, 3).join() === YA.join(), 'hoy son doce: tres instaladas y nueve por instalar');
    ok(!/config|DB_|u218/.test(await p.content()), 'la página no enseña nada de la configuración');
    if (CAP) await p.screenshot({ path: CAP + '/menu_plantas.png', fullPage: true });

    // ── 2) Administración: elige Tamazunchale, entra una vez y le sirve en todas ──
    await p.click('.planta[data-clave=tmz]'); await p.waitForURL('**/controlaccesos-tmz/index.html?planta=tmz'); await p.locator('a[href*=login]:visible').first().click();
    await p.waitForURL('**/login.html'); await p.locator('#password').waitFor();
    await p.fill('#usuario', 'admin'); await p.fill('#password', 'prueba-local'); await p.click('#b-login');
    await p.waitForFunction(() => !/login/.test(location.href), null, { timeout: 15000 }); await p.waitForLoadState();
    ok(/controlaccesos-tmz\//.test(p.url()), 'entra en la que eligió');
    for (const [k, car] of [['atc', 'controlaccesos'], ['cdu', 'controlaccesos-cdu']]) {
      await p.goto(MENU); ok((await lista(p)).length === TODAS, 'con su sesión abierta también ve el menú');
      await p.click(`.planta[data-clave=${k}]`); await p.waitForURL(`**/${car}/index.html?planta=${k}`);
      ok(await p.locator('#dentro').isVisible(), `y en ${k.toUpperCase()} ya está dentro, sin escribir otra vez su contraseña`);
    }

    // ── 3) Cada quien a su planta ──
    const ses = (rol, x = {}) => ({ token: 'tok-punto1', usuario: 'punto1', nombre: 'CASETA', rol, expira: '2099-01-01 00:00:00', plantas: [], ...x });
    const llega = async (que, s, a, op) => { const q = await pagina(s, op); await q.goto(MENU); await q.waitForTimeout(500); ok(a ? q.url().includes(a) : q.url() === MENU && (await lista(q)).length === TODAS, que + ': ' + (a ? 'pasa directo a ' + a : 've el menú')); await q.context().close(); };
    await llega('el guardia de ATC', { ca_sesion: ses('ACCESOS') }, 'controlaccesos/accesos.html');
    await llega('el guardia de Tamazunchale', { ca_tmz_sesion: ses('ACCESOS') }, 'controlaccesos-tmz/accesos.html');
    await llega('con su sesión vencida', { ca_sesion: ses('ACCESOS', { expira: '2020-01-01 00:00:00' }) }, '');
    await llega('el cliente que ve dos plantas', { ca_sesion: ses('CLIENTE', { plantas: [{ clave: 'cdu', nombre: 'CDU' }] }) }, '');
    await llega('dos guardias en el mismo navegador', { ca_sesion: ses('ACCESOS'), ca_cdu_sesion: ses('ACCESOS') }, '');

    // ── 6) Una planta que todavía no se instala: sólo su inicio de sesión ──
    p = await pagina(); await p.goto(MENU); await p.click('.planta[data-clave=atv]'); await p.waitForURL('**/plantas.php?planta=atv');
    ok(await p.locator('h1').innerText().then(t => /Planta ATV/.test(t)) && await p.getByText('Altamira V · Altamira, Tamaulipas').isVisible() && await p.locator('#f-login').isVisible() && !await p.locator('#aviso').isVisible(), 'ATV abre su inicio de sesión');
    if (CAP) await p.screenshot({ path: CAP + '/menu_plantas_entrada.png' });
    const pide = []; p.on('request', r => pide.push(r.url())); await p.fill('#usuario', 'admin'); await p.fill('#password', 'prueba-local'); await p.click('#b-login'); await p.waitForTimeout(300);
    ok(await p.locator('#aviso').isVisible() && /ATV todavía no tiene cuentas/.test(await p.locator('#aviso').innerText()), 'al querer entrar dice que aún no tiene cuentas');
    ok(!pide.length && p.url().endsWith('?planta=atv') && await p.inputValue('#password') === '' && await p.locator('form [name]').count() === 0, 'y la contraseña no sale de la página');
    await p.getByText('Elegir otra planta').click(); await p.waitForURL(u => !u.search); ok((await lista(p)).length === TODAS, '«Elegir otra planta» regresa al menú');
    planta('controlaccesos-atv', { 'config/config.php': '<?php', 'api/index.php': '<?php', 'login.html': 'el de ATV', 'index.html': 'la de ATV' });
    await p.reload(); ok((await lista(p))[3] === 'ATV|Altamira V|Altamira, Tamaulipas|../controlaccesos-atv/index.html?planta=atv', 'el día que se instale, el menú abre la suya');
    await p.goto(MENU + '?planta=atv'); ok(/controlaccesos-atv\/login\.html$/.test(p.url()), 'y la liga de antes lleva a su inicio de sesión');
    fs.rmSync(DIR + 'controlaccesos-atv', { recursive: true, force: true });
    for (const x of ['?planta=nada', '?planta[]=atv', '?planta=../config']) { await p.goto(MENU + x); ok(p.url() === MENU && (await lista(p)).length === TODAS, x + ' regresa al menú'); }

    // ── 4) Lo de siempre ──
    p = await pagina(); await p.goto(MENU); ok(await p.evaluate(() => { const r = [...document.querySelectorAll('.planta')].map(x => x.offsetHeight); return Math.max(...r) === Math.min(...r) && [...document.querySelectorAll('.planta small')].every(x => x.offsetHeight < 24); }), 'en la computadora todas las tarjetas miden lo mismo');
    await p.goto(B + 'controlaccesos/index.html?planta=atc'); ok(await p.locator('#fuera').isVisible(), 'la entrada de ATC sigue en index.html');
    await p.goto(MENU); const t = await pagina({}, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }); await t.goto(MENU);
    ok(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.planta b, .planta strong, .planta small')].every(x => x.offsetHeight < 32)), 'en un teléfono cabe, cada nombre en un renglón');
    if (CAP) await t.screenshot({ path: CAP + '/menu_plantas_telefono.png', fullPage: true });
    // ── 5) La dirección corta ──
    ok(/^DirectoryIndex plantas\.php index\.html$/m.test(fs.readFileSync(DIR + 'controlaccesos/.htaccess', 'utf8')), 'la dirección corta abre el menú (.htaccess de ATC)');
    ok(['cdu', 'tmz'].every(x => /^DirectoryIndex index\.html$/m.test(fs.readFileSync(DIR + `controlaccesos-${x}/.htaccess`, 'utf8'))), 'la de CDU y la de TMZ siguen abriendo su entrada');
    ok(!errs.length, 'sin errores de JavaScript' + (errs.length ? ': ' + errs.join(' · ') : ''));
  } catch (e) { mal++; console.log('FALLA ' + e.message); }
  INVENTADAS.forEach(x => fs.rmSync(DIR + x, { recursive: true, force: true }));
  await b.close(); console.log(mal ? mal + ' FALLAS' : 'TODO BIEN'); process.exit(mal ? 1 : 0);
})();
