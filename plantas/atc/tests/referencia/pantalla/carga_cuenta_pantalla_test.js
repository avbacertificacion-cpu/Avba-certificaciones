// ATC: la casilla «Puede subir el Excel de la base», en las pantallas (cuidado 55). Pedido del usuario: «necesito que habilites la opción de
// subir Excel en el perfil de… ATC» (una cuenta de permisos de dispositivos y una del cliente).
//  0) Sin la casilla, no sale. 1) Administración la marca en Cuentas. 2) La de permisos de dispositivos, en un teléfono: su página ofrece «Subir
//  el Excel», la revisión y «Cargar a la base». 3) La del cliente: desde su tablero y su menú. 4) Personal y permisos: quién la cargó.
//  Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const path = require('path');
const ATC = 'http://localhost:8796/controlaccesos/';
const CAP = process.env.CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, s) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, s);
const sinScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('.ventana')].every(v => v.scrollWidth <= v.clientWidth + 1));
const dia = (mas = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(Date.now() + mas * 86400e3));
const PASS = 'Clave-prueba-1';
const excel = (n, filas, guardado) => { const f = '/tmp/ca-carga-pantalla-' + process.pid + '-' + n + '.xlsx'; execFileSync('python3', [path.join(__dirname, '../excel_imss_atc.py'), f, JSON.stringify(filas)], { env: { ...process.env, GUARDADO: guardado } }); return f; };
const RAM = ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'], GRI = ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA', 'MONTAJES DEL GOLFO', 'AYUDANTE'],
      NOR = ['01105', 'NORMA ISELA TREVIÑO GARZA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'];
const dialogos = [];
let b;
async function nueva(ancho = 390, alto = 844) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: ancho < 600, hasTouch: ancho < 600, timezoneId: 'America/Mexico_City' });
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { dialogos.push(d.message()); d.accept(); });
  return p;
}
async function entrar(p, u, clave = PASS, volver = '') {
  await p.goto(ATC + 'login.html' + (volver ? '?volver=' + volver : ''));
  await p.fill('#usuario', u); await p.fill('#password', clave);
  await Promise.all([p.waitForURL(x => !/login\.html/.test(x.pathname)), p.click('#b-login')]);
  await p.waitForLoadState('load'); await espera(500);
}
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: path.join(CAP, n + '.png'), fullPage: true }); };
const regla = require('./regla_imss.js');
(async () => {
  b = await chromium.launch();
  try {
    regla(true);                                      // (la fecha límite del IMSS: en el proyecto está EN PAUSA, cuidado 54)
    const admin = await nueva(1100, 900);
    const api = (accion, payload) => fetch(ATC + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' }, body: JSON.stringify({ action: accion, payload }) }).then(r => r.json());
    await api('CUENTA_CREAR', { usuario: 'disp.uno', nombre: 'TERESA ABIGAIL MONTEMAYOR LUNA', rol: 'DISPOSITIVOS', password: PASS });
    await api('CUENTA_CREAR', { usuario: 'cliente.uno', nombre: 'SAUL ERNESTO GAYTAN MORA', rol: 'CLIENTE', password: PASS });
    { const fd = new FormData(); fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
      fd.append('archivo', new Blob([require('fs').readFileSync(excel('base', [[...RAM, dia(5)], [...GRI, dia(60)]], '2026-12-18T15:00:00Z'))]), 'registro.xlsx');
      const r = await (await fetch(ATC + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json(); ok(r.status === 'success', 'Administración cargó la base'); }

    // ── 0) Sin la casilla ──
    let p = await nueva();
    await entrar(p, 'disp.uno');
    ok(/dispositivos\.html$/.test(p.url()) && !(await visible(p, '#c-carga')), 'sin la casilla: su página de permisos, sin «Subir el Excel»');
    await p.goto(ATC + 'cargar-base.html'); await p.waitForURL(/dispositivos\.html$/, { timeout: 6000 }).catch(() => {});
    ok(/dispositivos\.html$/.test(p.url()), 'y cargar-base.html la regresa a su página');

    // ── 1) Cuentas ──
    await admin.goto(ATC + 'login.html');
    await admin.evaluate(() => localStorage.setItem('ca_sesion', JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMIN' })));
    await admin.goto(ATC + 'cuentas.html');
    for (const u of ['disp.uno', 'cliente.uno']) {
      const c = admin.locator('.cuenta', { hasText: u }).first();
      await c.locator('button', { hasText: 'Editar' }).click();
      await admin.waitForSelector('#campo-carga:not([hidden])');
      await foto(admin, 'cuentas-' + u);
      await admin.check('#c-carga');
      await admin.locator('#f-cuenta button[type=submit], #b-guardar').first().click();
      await admin.waitForFunction(u => [...document.querySelectorAll('.cuenta')].some(x => x.textContent.includes(u) && x.querySelector('[data-sube-excel]')), u, { timeout: 8000 });
    }
    ok(sql('SELECT COUNT(*) FROM cuentas_carga WHERE activo = 1') === '2', 'Cuentas: la casilla marcada en las dos y la lista dice «📤 Sube el Excel de la base»');
    await admin.locator('.cuenta', { hasText: 'punto1' }).first().locator('button', { hasText: 'Editar' }).click(); await espera(300);
    ok(!(await visible(admin, '#campo-carga')), 'al guardia no se le ofrece');

    // ── 2) La de permisos de dispositivos, en su teléfono ──
    await p.goto(ATC + 'dispositivos.html'); await p.waitForSelector('#c-carga:not([hidden])', { timeout: 6000 });
    ok(await visible(p, '#c-perm') && await visible(p, '#b-carga') && await sinScroll(p), 'su página: los permisos de siempre y «Subir el Excel» (sin volver a entrar)');
    await foto(p, 'dispositivos');
    await p.click('#b-carga'); await p.waitForURL(/cargar-base\.html/); await espera(600);
    ok(await visible(p, '#b-importar') && !(await visible(p, '#c-sp')) && !(await visible(p, '#c-perm')) && !(await visible(p, '#c-carnets')) && await visible(p, '#hola-imss'), 'cargar-base.html: sólo «Cargar Excel», con lo del IMSS');
    ok(await p.getAttribute('#atras', 'href') === 'dispositivos.html' && await visible(p, '#atras') && await sinScroll(p), 'con «Regresar» a su página');
    await foto(p, 'cargar-base');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel('nuevo', [[...RAM, dia(90)], [...GRI, dia(60)], [...NOR, dia(-1)]], '2026-12-21T15:00:00Z'));
    await p.waitForSelector('#imp-limite', { timeout: 15000 });
    ok(/3\s*personas en el archivo/.test(await txt(p, '#imp-cuenta')) && await visible(p, '#imp-aplicar') && await sinScroll(p), 'la revisión de siempre, sin moverse de lado: ' + (await txt(p, '#imp-cuenta')));
    ok(!(await p.$('#imp-sustituir')) && !(await p.$('#imp-reemplazar')), 'sin «Sustituir» ni «Reemplazar» la base');
    await foto(p, 'revision');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test((document.querySelector('#imp-msg') || {}).textContent || ''), null, { timeout: 10000 });
    ok(/1 persona NO podrá entrar desde hoy/.test(dialogos.join(' ')) && sql('SELECT COUNT(*) FROM personal') === '3', 'pregunta antes (a cuántos les niega la entrada) y la carga');

    // ── 3) La del cliente ──
    const c = await nueva();
    await entrar(c, 'cliente.uno');
    await c.waitForSelector('#ir-carga:not([hidden])', { timeout: 6000 });
    ok(/tablero\.html$/.test(c.url()) && await sinScroll(c), 'el tablero del cliente ofrece «Subir el Excel de la base»');
    await foto(c, 'tablero');
    await c.goto(ATC + 'index.html'); await c.waitForSelector('#m-carga:not([hidden])', { timeout: 6000 });
    ok(!(await visible(c, '#m-personal')), 'y su menú (sin Personal y permisos)');
    await c.click('#m-carga'); await c.waitForURL(/cargar-base\.html/); await espera(500);
    ok(await c.getAttribute('#atras', 'href') === 'tablero.html', '«Regresar» lo lleva a su tablero');
    await c.click('#b-importar');
    await c.setInputFiles('#imp-archivo', excel('viejo', [[...RAM, dia(5)], [...GRI, dia(60)]], '2026-12-19T15:00:00Z'));
    await c.waitForSelector('#imp-viejo', { timeout: 15000 });
    ok(/quien ya renovó podría quedarse sin entrar/.test(await txt(c, '#imp-viejo')), 'una copia más vieja, en rojo: «' + (await txt(c, '#imp-viejo')).slice(0, 190) + '…»');
    await c.setInputFiles('#imp-archivo', excel('otra-planta', [1, 2, 3, 4, 5].map(n => ['AVBA-000' + n, 'PERSONA INVENTADA ' + 'ABCDE'[n - 1].repeat(3) + ' PRUEBA', 'MONTAJES DEL GOLFO', 'SOLDADOR', dia(60)]), '2026-12-21T16:00:00Z'));
    await c.waitForSelector('#imp-bloqueo', { timeout: 15000 });
    ok(/parece la base de otra planta/.test(await txt(c, '#imp-bloqueo')) && !(await visible(c, '#imp-aplicar')), 'la base de otra planta: no la puede cargar');
    await foto(c, 'otra-planta');
    await entrar(await (async () => { await c.evaluate(() => localStorage.clear()); return c; })(), 'cliente.uno', PASS, 'cargar-base.html');
    ok(/cargar-base\.html$/.test(c.url()), 'si su sesión venció ahí, al entrar regresa a subir el Excel');

    // ── 4) Personal y permisos: quién cargó ──
    await admin.goto(ATC + 'personal.html'); await admin.waitForSelector('#c-cargas:not([hidden])', { timeout: 8000 });
    const h = await txt(admin, '#cargas');
    ok(/TERESA ABIGAIL MONTEMAYOR LUNA \(permisos de dispositivos\)/.test(h) && /Fecha límite del IMSS: 3 personas con fecha, 2 cambiaron · 1 ya no podía entrar/.test(h), '«Últimas cargas de la base»: ' + h.slice(0, 260));
    await foto(admin, 'historial');

    // ── 5) Con la fecha límite del IMSS EN PAUSA (como está ATC): se sube igual y ninguna pantalla la menciona ──
    regla(false);
    await p.goto(ATC + 'cargar-base.html'); await p.waitForSelector('#b-importar'); await espera(800);
    ok(await visible(p, '#b-importar') && !(await visible(p, '#hola-imss')), 'en pausa: «Cargar Excel» sin lo del IMSS');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel('pausa', [[...RAM, dia(-1)], [...GRI, dia(-1)]], '2026-12-19T15:00:00Z'));
    await p.waitForSelector('#imp-cuenta', { timeout: 15000 }); await espera(300);
    // (sin contar las listas para elegir la columna: enseñan los títulos del archivo, que dice «ALTA DE SEGURO (IMSS)»)
    const rev = await p.evaluate(() => { const c = document.querySelector('#v-imp').cloneNode(true); c.querySelectorAll('select').forEach(s => s.remove()); return c.textContent; });
    ok(!(await p.$('#imp-limite')) && !/IMSS|SUA|SharePoint/.test(rev), '…y la revisión tampoco: ' + (await txt(p, '#imp-cuenta')));
    await foto(p, 'en-pausa');
    for (const pag of ['index.html', 'tablero.html']) { await c.goto(ATC + pag); await espera(700); ok(!/IMSS/.test(await c.evaluate(() => document.body.innerText)), 'en pausa, ' + pag + ' del cliente no menciona el IMSS'); }
    regla(true);
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  await b.close();
  console.log(fallas ? '\n' + fallas + ' FALLAS' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
