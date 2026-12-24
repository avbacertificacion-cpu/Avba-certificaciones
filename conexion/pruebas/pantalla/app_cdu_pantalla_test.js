// La app propia de CDU («AVBA CDU», el sabor «cdu» de mobile/caseta). Pedido del usuario: «La aplicación de CDU no tiene nada que ver
// con la de ATC, solo comparten funcionalidad… cuando yo emita una actualización para CDU no tiene por qué afectar a ATC… en CDU estamos
// manejando códigos QR». Se simula la app como la ve la página: su agente («AVBAPlanta/cdu», lo agrega su capacitor.config.json) y su
// plugin (LectorTarjeta, que responde app 'cdu'). Contra las dos plantas en el mismo dominio (tests/referencia/plantas.sh).
//  1) Abre CDU aunque se le pida una página de ATC, y nunca sale de CDU (ni con la tableta marcada de ATC).
//  2) Una cuenta de ATC no entra (el mensaje lo dice y no se abre sesión en ninguna planta); una de CDU entra a su caseta.
//  3) Lee el QR con la cámara (el lector de la página), no con el lector de la credencial de la app.
//  4) Sus actualizaciones van aparte: pide avba-control-accesos-cdu.json y APP_ANUNCIADA con app=cdu; lo anunciado para ATC no le
//     sale; lo suyo sí («Actualizar ahora»); «Buscar actualización» le ofrece la suya y la descarga con el navegador es la APK de CDU.
//  5) El menú de Administración no ofrece pasar la tableta a otra planta.
//  6) La app de ATC no cambia: en una tableta que usa en CDU sigue con sus archivos (avba-control-accesos.json) y su anuncio.
//  7) En un navegador, la página de CDU ofrece descargar la app de CDU y la de ATC la suya.
//  8) El servidor: cada app le pregunta a SU planta (APP_ANUNCIADA: en ATC, appMinima; en CDU con app=cdu, appMinimaCdu).
// Cuentas, personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const APK_CDU = ATC + 'descargas/avba-control-accesos-cdu.apk', APK_ATC = ATC + 'descargas/avba-control-accesos.apk';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
// Lo guardado en el equipo, tal cual (sin el prefijo que pone js/planta.js en cada planta)
const guardado = p => p.evaluate(() => { const r = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); r[k] = localStorage.getItem.call(localStorage, k); } return r; });
const txt = async (p, sel) => (await p.locator(sel).count()) ? (await p.textContent(sel)).replace(/\s+/g, ' ').trim() : null;
const UA = 'Mozilla/5.0 (Linux; Android 13; Tableta de prueba Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Safari/537.36';
const REGLAS = JSON.parse(fs.readFileSync('api/accesos-tarjeta.json', 'utf8'));

/* La cámara del equipo, simulada: un lienzo con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, abiertas: 0 };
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
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__cam.abiertas++; return lienzo.captureStream(15); };
}

/* Una tableta. op.app: 'cdu' (la app de CDU: su agente y su plugin), 'atc' (la de ATC: sin agente propio) o nada (un navegador).
   op.caeq: la planta que la tableta tiene anotada (caeq_planta). op.publicada {atc, cdu}: lo que dice el .json de cada app
   (sin él, no existe). op.anunciadaCdu: lo que responde el servidor a APP_ANUNCIADA con app=cdu (sin él, el servidor de verdad). */
async function tableta(b, op = {}) {
  const ctx = await b.newContext(Object.assign({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' },
    op.app ? { userAgent: UA + (op.app === 'cdu' ? ' AVBAPlanta/cdu' : '') } : {}));
  const pedidos = [];
  ctx.on('request', r => { const u = r.url(); if (/descargas\/|APP_ANUNCIADA|action%22%3A%22LOGIN|\/api\/index\.php/.test(u)) pedidos.push({ u, m: r.method(), d: r.postData() || '' }); });
  const pub = op.publicada || {};
  await ctx.route('**/descargas/avba-control-accesos-cdu.json*', r => pub.cdu ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pub.cdu) }) : r.fulfill({ status: 404, body: 'no' }));
  await ctx.route('**/descargas/avba-control-accesos.json*', r => pub.atc ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pub.atc) }) : r.fulfill({ status: 404, body: 'no' }));
  if (op.anunciadaCdu !== undefined) await ctx.route(/action=APP_ANUNCIADA.*app=cdu/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'success', app: 'cdu', version: op.anunciadaCdu }) }));
  if (op.sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya-ses')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya-ses', '1'); } }, op.sesion);
  await ctx.addInitScript(camara);
  await ctx.addInitScript(([app, caeq]) => {
    if (caeq && !sessionStorage.getItem('ya-caeq')) { localStorage.setItem('caeq_planta', caeq); sessionStorage.setItem('ya-caeq', '1'); }
    window.__nativo = []; window.__abiertos = []; window.__act = 0;
    if (!app) return;
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
      disponible: () => Promise.resolve({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true,
                                          version: app.version, actualiza: app.actualiza, instala: true, firma: 'AABBCCDD', sdk: 33, app: app.clave }),
      leer: () => { window.__nativo.push('leer'); return Promise.resolve({ cancelado: true }); },
      continuo: () => { window.__nativo.push('continuo'); return Promise.resolve({ iniciado: true }); },
      mostrar: () => Promise.resolve({}), detener: () => Promise.resolve(), base: () => Promise.resolve({}),
      abrir: x => { window.__abiertos.push(x.url); return Promise.resolve(); },
      addListener: () => Promise.resolve({ remove() {} }),
      actualizar: () => { window.__act++; return Promise.resolve({ iniciado: true }); },
    } } };
  }, [op.app ? { clave: op.app, version: op.version || 131, actualiza: op.actualiza !== false } : null, op.caeq || null]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  p.pedidos = pedidos;
  return p;
}
async function entrar(p, usuario, password) {
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', password);
  await p.click('#b-login');
}
const PUB = (v, extra) => Object.assign({ version: v, bytes: 23068672, sha256: 'cd'.repeat(32), firma: 'AA:BB:CC:DD', fecha: '2026-12-04T12:00:00Z' }, extra || {});

(async () => {
  const b = await chromium.launch();
  try {
    // Cada cuenta en su planta (ésa es su asignación) y una persona en la base de CDU
    let r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.tableta', nombre: 'Caseta CDU tableta', rol: 'ACCESOS', turno: 'D', password: 'clave-cdu-123' });
    ok(r.status === 'success', 'la cuenta del guardia de CDU, creada en CDU');
    r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'atc.tableta', nombre: 'Caseta ATC tableta', rol: 'ACCESOS', turno: 'D', password: 'clave-atc-123' });
    ok(r.status === 'success', 'la del guardia de ATC, en ATC');
    r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE', cargo: 'SOLDADOR' });
    ok(r.status === 'success', 'una persona en la base de CDU');

    // ── 1) La app de CDU abre CDU y nunca sale de ella (aunque la tableta esté marcada de ATC) ──
    const t = await tableta(b, { app: 'cdu', caeq: 'atc' });
    await t.goto(ATC + 'accesos.html');
    await t.waitForURL(/\/controlaccesos-cdu\/login\.html/, { timeout: 10000 });
    ok(true, 'una página de ATC en la app de CDU se cambia sola a la de CDU (y sin sesión, a su inicio de sesión)');
    await t.waitForSelector('#f-login:not([hidden])');
    ok(/Planta CDU/.test(await t.textContent('h1')), 'dice «Planta CDU»');
    ok(await t.evaluate(() => CA_PLANTA.clave === 'cdu' && CA_PLANTA.app === 'cdu' && CA_PLANTA.apk === 'avba-control-accesos-cdu' && CA_PLANTA.appNombre === 'AVBA CDU'),
       'la página sabe que está en la app de CDU (CA_PLANTA.app «cdu», su APK y su nombre «AVBA CDU»)');
    for (const pag of ['index.html', 'medico.html', 'login.html?cambiar=1']) {
      await t.goto(ATC + pag);
      await t.waitForURL(u => u.pathname.startsWith('/controlaccesos-cdu/'), { timeout: 10000 });
    }
    ok(true, 'también el menú, el servicio médico y «Pasarla a la planta ATC» (login.html?cambiar=1): siempre a CDU');
    let g = await guardado(t);
    ok(g.caeq_planta === 'atc', 'la app de CDU no toca la planta anotada de la tableta (es de la app de ATC) y no la obedece');

    // ── 2) Una cuenta de ATC no entra en la app de CDU; una de CDU, sí ──
    const antesAtc = t.pedidos.filter(x => x.u.startsWith(ATC + 'api/')).length;
    await entrar(t, 'atc.tableta', 'clave-atc-123');
    await t.waitForFunction(() => /sólo de la planta CDU/.test(document.getElementById('err-login').textContent), null, { timeout: 8000 });
    const msg = await txt(t, '#err-login');
    ok(/Tu cuenta es de la planta ATC/.test(msg) && /Esta app es sólo de la planta CDU/.test(msg) && /AVBA Control de Accesos/.test(msg),
       'una cuenta de ATC: «Tu cuenta es de la planta ATC. Esta app es sólo de la planta CDU… usa su app («AVBA Control de Accesos»)»');
    ok(t.url().includes('/controlaccesos-cdu/login.html') && await t.isEnabled('#b-login'), '…se queda en el inicio de sesión de CDU y puede volver a intentar');
    g = await guardado(t);
    ok(!g.ca_sesion && !g.ca_cdu_sesion && g.caeq_planta === 'atc', '…sin abrir sesión en ninguna planta');
    ok(t.pedidos.filter(x => x.u.startsWith(ATC + 'api/') && /LOGIN/.test(x.d)).length === 0 && t.pedidos.filter(x => x.u.startsWith(ATC + 'api/')).length >= antesAtc,
       '…y su contraseña no se manda al servidor de ATC');
    await entrar(t, 'cdu.tableta', 'clave-cdu-123');
    await t.waitForURL(/\/controlaccesos-cdu\/accesos\.html/, { timeout: 20000 });
    ok(true, 'la cuenta de CDU entra a la caseta de CDU (después de bajar la base local)');
    g = await guardado(t);
    ok(!!g.ca_cdu_sesion && JSON.parse(g.ca_cdu_sesion).usuario === 'cdu.tableta' && !g.ca_sesion && g.caeq_planta === 'atc',
       'su sesión se guarda como la de CDU («ca_cdu_sesion») y la tableta no cambia de planta anotada');

    // ── 3) La caseta de CDU en su app lee el QR con la cámara (el lector de la página) ──
    await t.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await t.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 1; } catch (e) { return false; } }, null, { timeout: 10000 });
    await t.click('.cap.ent');
    await t.waitForSelector('#lqr:not([hidden])', { timeout: 5000 });
    ok(await t.evaluate(() => window.__nativo.length === 0 && window.__cam.abiertas === 1), 'ENTRADA abre la cámara de la página para el QR (no el lector de la credencial de la app)');
    await t.evaluate(u => window.__qr(u), svgQR('AVBA-0287'));
    await t.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const hecho = await t.textContent('#hecho');
    ok(/ENTRADA REGISTRADA/.test(hecho) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(hecho), 'el QR del carnet registra la ENTRADA con el nombre de la base de CDU');
    await t.evaluate(() => window.__qr(null));
    for (let i = 0; i < 40 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00287'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00287'") === '1' && sql('ca_prueba', 'SELECT COUNT(*) FROM accesos_registros') === '0',
       '…llega a la base de CDU y nada a la de ATC');

    // ── 4) Las actualizaciones de la app de CDU van aparte ──
    let pedidosApp = t.pedidos.filter(x => /descargas\/|APP_ANUNCIADA/.test(x.u)).map(x => x.u);
    ok(pedidosApp.some(u => u.startsWith(ATC + 'descargas/avba-control-accesos-cdu.json')) && !pedidosApp.some(u => /avba-control-accesos\.json/.test(u)),
       'pregunta qué versión está publicada en SU archivo (avba-control-accesos-cdu.json), nunca en el de ATC');
    ok(pedidosApp.some(u => u.startsWith(CDU + 'api/index.php?action=APP_ANUNCIADA&app=cdu')) && pedidosApp.filter(u => /APP_ANUNCIADA/.test(u)).every(u => /app=cdu/.test(u)),
       'y su versión anunciada con APP_ANUNCIADA&app=cdu');
    ok(await t.evaluate(() => { const a = document.getElementById('app-nueva'); return !a || !a.textContent.trim(); }),
       'lo anunciado para ATC no le sale: sin aviso de versión nueva (la de CDU no tiene nada anunciado)');
    await t.close();

    // Hay una de CDU publicada y anunciada: el aviso sale y «Actualizar ahora» la instala (desde su app)
    const a2 = await tableta(b, { app: 'cdu', version: 131, sesion: ['ca_cdu_sesion', JSON.parse(g.ca_cdu_sesion)], publicada: { cdu: PUB(135), atc: PUB(140) }, anunciadaCdu: 135 });
    await a2.goto(CDU + 'accesos.html');
    await a2.waitForFunction(() => /Versión nueva de la app \(135\)/.test((document.getElementById('app-aviso') || {}).textContent || ''), null, { timeout: 10000 });
    ok(true, 'con una versión de CDU anunciada (135): «⬆ Versión nueva de la app (135)» (no la 140 de ATC)');
    await a2.click('#app-nueva button[data-a="ver"]');
    await a2.waitForSelector('#app-nueva button[data-a="actualizar"]', { timeout: 5000 });
    await a2.click('#app-nueva button[data-a="actualizar"]');
    await a2.waitForFunction(() => window.__act === 1, null, { timeout: 5000 });
    ok(true, '«Actualizar ahora» se lo pide a la app de CDU (su actualizador baja su APK: las direcciones están fijas en cada app)');
    await a2.close();

    // «Buscar actualización» le ofrece la última publicada de CDU; la app anterior (sin actualizador) la baja con el navegador
    const a3 = await tableta(b, { app: 'cdu', version: 131, actualiza: false, sesion: ['ca_cdu_sesion', JSON.parse(g.ca_cdu_sesion)], publicada: { cdu: PUB(133) } });
    await a3.goto(CDU + 'accesos.html');
    await a3.waitForSelector('#app-version', { timeout: 8000 });
    ok(/App AVBA CDU · versión 131/.test(await txt(a3, '#app-version')), 'abajo: «App AVBA CDU · versión 131 · Buscar actualización»');
    await a3.click('#app-version button');
    await a3.waitForFunction(() => /133/.test((document.getElementById('app-aviso') || {}).textContent || ''), null, { timeout: 8000 });
    ok(true, '«Buscar actualización» ofrece la 133 de CDU, la última publicada');
    await a3.click('#app-nueva button[data-a="ver"]');
    const descargar = a3.locator('#app-nueva button[data-a="navegador"]');
    await descargar.waitFor({ timeout: 5000 });
    ok(/Descargar la versión nueva/.test(await descargar.first().textContent()), 'la app anterior (sin actualizador): «Descargar la versión nueva»');
    await descargar.first().click();
    await a3.waitForFunction(() => window.__abiertos.length > 0, null, { timeout: 5000 });
    ok((await a3.evaluate(() => window.__abiertos)).join() === APK_CDU, 'la descarga con el navegador abre la APK de CDU (' + APK_CDU.replace(B, '/') + ')');
    await a3.close();

    // ── 5) Administración en la app de CDU: el menú no ofrece pasar la tableta a otra planta ──
    const ad = await tableta(b, { app: 'cdu' });
    await ad.goto(CDU + 'login.html');
    await entrar(ad, 'admin', 'prueba-local');
    await ad.waitForURL(/\/controlaccesos-cdu\/index\.html/, { timeout: 20000 });
    await ad.waitForSelector('#dentro:not([hidden])', { timeout: 8000 });
    await espera(400);
    ok(await ad.isHidden('#otra-planta'), 'el menú de Administración en la app de CDU no dice «Pasarla a la planta ATC»');
    g = await guardado(ad);
    ok(!g.caeq_planta && !!g.ca_cdu_sesion && !g.ca_sesion, 'la cuenta de Administración (también existe en ATC) entra a CDU y la tableta no queda anotada');
    await ad.close();

    // ── 6) La app de ATC no cambia: en una tableta que usa en CDU sigue con sus archivos y su anuncio ──
    const at = await tableta(b, { app: 'atc', version: 129, caeq: 'cdu', sesion: ['ca_cdu_sesion', JSON.parse(g.ca_cdu_sesion)], publicada: { atc: PUB(129), cdu: PUB(135) } });
    await at.goto(ATC + 'accesos.html');
    await at.waitForURL(/\/controlaccesos-cdu\/accesos\.html/, { timeout: 10000 });
    ok(await at.evaluate(() => CA_PLANTA.app === 'atc'), 'la app de ATC en una tableta de CDU va a CDU como antes (caeq_planta) y la página sabe que es la de ATC');
    await at.waitForSelector('#app-version', { timeout: 8000 });
    pedidosApp = at.pedidos.filter(x => /descargas\/|APP_ANUNCIADA/.test(x.u)).map(x => x.u);
    ok(pedidosApp.some(u => u.startsWith(ATC + 'descargas/avba-control-accesos.json')) && !pedidosApp.some(u => /-cdu\.json/.test(u))
       && pedidosApp.filter(u => /APP_ANUNCIADA/.test(u)).every(u => !/app=/.test(u)),
       'pide SUS archivos (avba-control-accesos.json) y su anuncio (APP_ANUNCIADA sin app): una versión de CDU no le llega');
    ok(pedidosApp.filter(u => /APP_ANUNCIADA/.test(u)).length > 0 && pedidosApp.filter(u => /APP_ANUNCIADA/.test(u)).every(u => u.startsWith(ATC + 'api/')),
       '…y el anuncio se lo pregunta a ATC, no a CDU (cada proyecto anuncia sólo su app)');
    ok(/App AVBA Control de Accesos · versión 129/.test(await txt(at, '#app-version')), 'abajo dice «App AVBA Control de Accesos · versión 129»');
    await at.close();

    // ── 7) En un navegador: cada planta ofrece descargar su app ──
    const nav = await tableta(b, {});
    await nav.goto(CDU + 'index.html?planta=cdu');            // (como llega del menú de las plantas)
    await nav.waitForSelector('#fuera:not([hidden])');
    let enlace = await nav.evaluate(() => document.querySelector('#fuera a[href*="descargas/"]').href);
    ok(enlace === APK_CDU, 'la página de CDU: «Descargar la app» baja la de CDU');
    ok(/«AVBA CDU»/.test(await txt(nav, '#app-txt')) && /QR/.test(await txt(nav, '#app-txt')), '…y dice que es la app «AVBA CDU», que lee el QR');
    ok(await nav.evaluate(() => CA_PLANTA.app === ''), 'en un navegador la página no se cree app');
    await nav.goto(ATC + 'index.html?planta=atc');
    await nav.waitForSelector('#fuera:not([hidden])');
    enlace = await nav.evaluate(() => document.querySelector('#fuera a[href*="descargas/"]').href);
    ok(enlace === APK_ATC && /«AVBA Control de Accesos»/.test(await txt(nav, '#app-txt')), 'la de ATC sigue con la suya («AVBA Control de Accesos»)');
    await nav.close();

    // ── 8) El servidor: cada app con su versión anunciada ──
    const anun = async (raiz, app) => (await fetch(raiz + 'api/index.php?action=APP_ANUNCIADA' + (app ? '&app=' + app : ''))).json();
    let an = await anun(ATC, '');
    ok(an.status === 'success' && an.version === REGLAS.appMinima && an.app === 'atc', 'ATC: APP_ANUNCIADA responde la de su app (' + an.version + ')');
    an = await anun(CDU, 'cdu');
    ok(an.status === 'success' && an.version === (REGLAS.appMinimaCdu || 0) && an.app === 'cdu', 'CDU, con app=cdu: la de la suya (' + an.version + ')');
    an = await anun(ATC, 'cdu');
    ok(an.status === 'success' && an.version === 0, 'por la app de otra planta no contesta un número (0): nunca se confunden');
    const reglas = await (await fetch(CDU + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    ok(reglas.reglas && 'appMinimaCdu' in reglas.reglas, 'las reglas del lector traen appMinimaCdu (sin señal, la página la toma de su copia)');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
