// EL AVISO DE PRIVACIDAD, en pantalla (proveedor.html, privacidad.html, login.html, documental.html; cuidado 66). Pedido del usuario (29/12/2026): «Al iniciar sesión deberá pedir aceptar
// el aviso de privacidad o también podrán leerlo. Eso solamente la primera vez que acepten la invitación.» En teléfono y en computadora. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const texto = async (p, sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n, todo = true) => { if (CAP) { await p.waitForTimeout(1000); await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: todo }); } };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const pagina = async (b, ancho, s) => {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' }); ctx.setDefaultTimeout(8000);
  if (s) await ctx.addInitScript(s => localStorage.setItem('ca_lal_sesion', JSON.stringify(s)), s);
  const p = await ctx.newPage(); p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); }); return p;
};
const entrar = async (p, u, c) => { await p.goto(LAL + 'login.html?volver=proveedor.html'); await p.waitForSelector('#f-login:not([hidden])'); await p.fill('#usuario', u); await p.fill('#password', c); await Promise.all([p.waitForURL(/proveedor\.html$/), p.click('#b-login')]); };
(async () => {
  const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig.replace(/^define\('SIN_AVISO_PRIVACIDAD'.*\n/m, ''));
  const b = await chromium.launch();
  try {
    await api('DOC_TIPOS_TIPICOS', 'tok-admin'); const E = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales Demo SA de CV', usuario: 'montajes.demo', password: 'Muro-Alto-26' })).id;
    // ── 1) Leerlo sin cuenta ──
    const l = await pagina(b, 390); await l.goto(LAL + 'login.html?volver=proveedor.html'); await l.waitForSelector('#f-login:not([hidden])');
    await Promise.all([l.waitForURL(/privacidad\.html/), l.click('#pie a[href*=privacidad]')]); ok(/Quién es responsable de tus datos/.test(await texto(l, '#aviso')) && /servidor privado y seguro/i.test(await texto(l, '#puntos')), 'desde el inicio de sesión se lee, sin cuenta');
    await foto(l, 'priv-1-pagina'); ok(await deLado(l) <= 0, 'nada se sale de lado en el teléfono'); await l.setViewportSize({ width: 320, height: 640 }); ok(await deLado(l) <= 0, 'ni en uno angosto');
    await l.setViewportSize({ width: 1280, height: 900 }); await foto(l, 'priv-2-pagina-compu');

    // ── 2) La primera vez que entra ──
    const p = await pagina(b, 390); await entrar(p, 'montajes.demo', 'Muro-Alto-26'); await p.waitForSelector('#c-privacidad:not([hidden])');
    ok(!(await p.isVisible('#todo')) && !(await p.isVisible('#cargando')) && (await p.locator('#priv-puntos li').count()) === 4, 'al entrar sale el aviso, con lo principal en 4 puntos; el portal, no'); ok(/bienvenida/.test(await texto(p, '#hola')) && /La Laguna/.test(await texto(p, '#hola')), 'le da la bienvenida a la planta');
    await foto(p, 'priv-3-aceptar'); ok(await deLado(p) <= 0, 'nada se sale de lado');
    ok(!(await p.isVisible('#priv-texto')), 'el texto completo, cerrado'); await p.click('#priv-leer summary'); ok(await p.isVisible('#priv-texto') && /archivo muerto/.test(await texto(p, '#priv-texto')), 'y se puede leer ahí mismo'); await foto(p, 'priv-4-leer');
    await p.click('#b-priv'); await p.waitForSelector('#priv-err:not([hidden])'); ok(/Marca la casilla/.test(await texto(p, '#priv-err')) && sql('SELECT COUNT(*) FROM doc_privacidad') === '0', 'sin marcar la casilla no entra y dice por qué');
    const caja = await p.locator('.acepto').boundingBox(); ok(caja.height >= 44, 'la casilla es fácil de tocar (' + Math.round(caja.height) + ' px)');
    // Quien sale sin aceptar lo vuelve a ver
    await p.reload(); await p.waitForSelector('#c-privacidad:not([hidden])'); ok(true, 'si recarga sin aceptar, se lo vuelve a pedir');
    await p.check('#priv-ok'); await p.click('#b-priv'); await p.waitForSelector('#todo:not([hidden])');
    ok(!(await p.isVisible('#c-privacidad')) && /Montajes Industriales Demo/.test(await texto(p, '#hola')) && sql('SELECT COUNT(*) FROM doc_privacidad') === '1', 'lo acepta y entra a su portal'); await foto(p, 'priv-5-portal', false);

    // ── 3) Sólo la primera vez ──
    await p.reload(); await p.waitForSelector('#todo:not([hidden])'); ok(!(await p.isVisible('#c-privacidad')), 'al recargar ya no se pide');
    const q = await pagina(b, 1280); await entrar(q, 'montajes.demo', 'Muro-Alto-26'); await q.waitForSelector('#todo:not([hidden])'); ok(!(await q.isVisible('#c-privacidad')), 'ni en otro equipo'); ok(await q.isVisible('.liga-priv'), 'y lo puede volver a leer desde «Tu cuenta»');
    // En computadora, con otra cuenta
    await api('DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: E, usuario: 'montajes.dos', password: 'Muro-Alto-26' }); const c = await pagina(b, 1280); await entrar(c, 'montajes.dos', 'Muro-Alto-26'); await c.waitForSelector('#c-privacidad:not([hidden])'); await foto(c, 'priv-6-compu'); ok(await deLado(c) <= 0, 'en computadora tampoco se sale nada');

    // ── 4) AVBA lo ve en la ficha ──
    const a = await pagina(b, 1280, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }); await a.goto(LAL + 'documental.html'); await a.click('[data-tab=emp]'); await a.locator('#emp-lista [data-emp]').first().click(); await a.waitForSelector('#f-cuentas .cta');
    const t = await texto(a, '#f-cuentas'); ok(/aceptó el aviso de privacidad el \d\d\/\d\d\/\d{4}/.test(t) && /todavía no acepta el aviso de privacidad/.test(t), 'la ficha de la empresa dice quién ya lo aceptó y quién no');
  } catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
  await b.close(); fs.writeFileSync(CONFIG, orig);
  console.log(fallas ? fallas + ' FALLAS' : 'Aviso de privacidad en pantalla: todo pasó'); process.exit(fallas ? 1 : 0);
})();
