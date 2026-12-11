// ATC: el guardia quita cualquier permiso y cambia su vigencia desde la caseta (accesos.html: «Buscar persona» y «Última credencial
// leída») y Administración y la planta también desde Personal y permisos (personal.html). Pedido del usuario: «En ATC necesito ver
// el tema de los permisos para poder quitar o que los guardias puedan quitar un permiso de teléfono o en su defecto modificar la
// vigencia». En CDU (regla permisosEditables false) no salen los botones. Contra las dos plantas (tests/referencia/plantas.sh); la
// app de ATC se simula. Personas y equipos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, modo) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' && !modo ? 'D' : '', modo: modo || '', llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();

function app() {
  window.__lecturas = [];
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: () => Promise.resolve({ remove() {} }) } } };
}
async function pagina(b, raiz, s, ruta, conApp) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  if (conApp) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogo = d.message(); d.accept(); });
  await p.goto(raiz + ruta);
  return p;
}
async function caseta(b, raiz, s, conApp) {
  const p = await pagina(b, raiz, s, 'accesos.html', conApp);
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 1 && x.permisos && x.permisos['287']; } catch (e) { return false; } }, null, { timeout: 15000 });
  await espera(500);
  return p;
}
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.press('#buscar-q', 'Enter');
  await p.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
  await p.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
  await espera(300);
}

(async () => {
  const b = await chromium.launch();
  try {
    let ids = {};
    for (const [raiz, base] of [[ATC, 'ca_prueba'], [CDU, 'ca_prueba_cdu']]) {
      await post(raiz, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
      const r = await post(raiz, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'Samsung A15 negro', vigencia: '2027-06-30' });
      ids[base] = r.id;
      ok(!!r.id, (raiz === CDU ? 'CDU' : 'ATC') + ': una persona con un permiso de celular (lo dio Administración)');
    }
    const id1 = ids.ca_prueba;

    // ── 1) ATC, el guardia, en «Buscar persona»: cambiar la vigencia ──
    const g = await caseta(b, ATC, ses('punto1', 'ACCESOS'), true);
    await buscar(g, '00287');
    ok(await g.isVisible('#per-permisos [data-pm-vig]') && await g.isVisible('#per-permisos [data-pm-quitar]'),
       '«Buscar persona»: el permiso trae «📅 Cambiar vigencia» y «Quitar permiso» (aunque lo dio Administración)');
    await g.click('#per-permisos [data-pm-vig]');
    ok(await g.inputValue('#per-permisos .pm-acc input[type=date]') === '2027-06-30', '«Cambiar vigencia»: la fecha de ahora, para cambiarla');
    await g.fill('#per-permisos .pm-acc input[type=date]', '2026-12-31');
    await g.screenshot({ path: D + 'permisos_editar_vigencia.png' });
    await g.click('#per-permisos [data-pm-vig-ok]');
    ok(await hasta(async () => /Vigente hasta el 31\/12\/2026/.test(await txt(g, '#per-permisos'))), 'al guardar: «Vigente hasta el 31/12/2026», al momento');
    ok(/Vigencia cambiada hoy a las \d\d:\d\d · CASETA PUNTO 1 \(antes: hasta el 30\/06\/2027\)/.test(await txt(g, '#per-permisos')),
       '…y quién la cambió: «' + ((await txt(g, '#per-permisos')).match(/Vigencia cambiada[^)]*\)/) || [''])[0] + '»');
    ok(sql('ca_prueba', `SELECT vigencia FROM personal_permisos WHERE id=${id1}`) === '2026-12-31', '…en el servidor');
    ok(await g.isVisible('#per-permisos [data-pm-vig]'), '…y los botones regresan');
    const ancho = await g.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= 390, 'en el teléfono (390 px) nada se sale de lado (' + ancho + ' px)');
    // «Sin fecha»
    await g.click('#per-permisos [data-pm-vig]');
    await g.click('#per-permisos [data-pm-vig-sin]');
    ok(await hasta(async () => !/Vigente hasta/.test(await txt(g, '#per-permisos')) && /antes: hasta el 31\/12\/2026/.test(await txt(g, '#per-permisos'))),
       '«Sin fecha»: el permiso ya no vence');
    ok(sql('ca_prueba', `SELECT IFNULL(vigencia,'-') FROM personal_permisos WHERE id=${id1}`) === '-', '…en el servidor');
    // «Cancelar» no cambia nada
    await g.click('#per-permisos [data-pm-vig]');
    await g.click('#per-permisos [data-pm-vig-no]');
    ok(await g.isVisible('#per-permisos [data-pm-quitar]') && sql('ca_prueba', `SELECT COUNT(*) FROM personal_permisos_cambios WHERE permiso_id=${id1}`) === '2', '«Cancelar» no cambia nada');
    await g.click('#per-cerrar');

    // ── 2) «Última credencial leída»: quitar el permiso ──
    await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', ms: 500 }));
    await g.click('.cap.ent');
    await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    await g.click('#hecho').catch(() => {});
    await g.waitForSelector('#hecho', { state: 'hidden', timeout: 8000 }).catch(() => {});
    ok(await g.isVisible('#tarjeta-ultima [data-pm-quitar]'), '«Última credencial leída»: también con «Quitar permiso» y «Cambiar vigencia»');
    await g.screenshot({ path: D + 'permisos_editar_ultima.png', fullPage: false });
    await g.click('#tarjeta-ultima [data-pm-quitar]');
    ok(/¿Quitar el permiso de celular \(«Samsung A15 negro»\) de RAMIRO ESTEBAN VILLARREAL DUARTE\?/.test(g.__dialogo || ''), 'pregunta antes: «' + (g.__dialogo || '').split('\n')[0] + '»');
    ok(await hasta(() => sql('ca_prueba', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${id1}`) === '0|CASETA PUNTO 1'), 'se quita en el servidor, a nombre del guardia');
    ok(await hasta(async () => !(await g.$('#tarjeta-ultima .pmc')) && /Sin permisos especiales/.test(await txt(g, '#tarjeta-ultima'))), '…y deja de verse al momento');
    await buscar(g, '00287');
    ok(!(await g.$('#per-permisos .pmc')), '«Buscar persona» tampoco lo enseña');
    await g.close();

    // Otra tableta (otro guardia): ya no lo tiene en su copia
    const g2 = await pagina(b, ATC, ses('punto2', 'ACCESOS'), 'accesos.html', false);
    ok(await hasta(() => g2.evaluate(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return !!x && x.total >= 1 && !(x.permisos || {})['287']; } catch (e) { return false; } })),
       'otra tableta baja la copia sin ese permiso');
    await g2.close();

    // El equipo fijo (una tableta «Siempre ENTRADA») no tiene los botones
    const r2 = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'Laptop Dell Latitude', vigencia: '2027-01-15' });
    const fijo = await caseta(b, ATC, ses('fijo.entrada', 'ACCESOS', 'E'), false);
    await buscar(fijo, '00287').catch(() => {});
    ok(!(await fijo.$('[data-pm-vig]')), 'el equipo fijo («Siempre ENTRADA») no tiene los botones');
    await fijo.close();

    // ── 3) Personal y permisos (Administración): «📅 Cambiar vigencia» ──
    const ad = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html?id=287', false);
    await ad.waitForSelector('#sec-permisos:not([hidden]) .permiso', { timeout: 10000 });
    ok(await ad.isVisible('[data-vig="' + r2.id + '"]') && await ad.isVisible('[data-quitar="' + r2.id + '"]'), 'Personal y permisos: «📅 Cambiar vigencia» y «Quitar»');
    await ad.click('[data-vig="' + r2.id + '"]');
    await ad.fill('[data-vig-de="' + r2.id + '"] input', '2027-03-01');
    await ad.click('[data-vig-ok="' + r2.id + '"]');
    ok(await hasta(async () => /Vigente hasta el 01\/03\/2027/.test(await txt(ad, '#sec-permisos')) && /Vigencia cambiada el .* por ADMIN.*\(antes: hasta el 15\/01\/2027\)/.test(await txt(ad, '#sec-permisos'))),
       '…se guarda y dice quién la cambió');
    ok(sql('ca_prueba', `SELECT vigencia FROM personal_permisos WHERE id=${r2.id}`) === '2027-03-01', '…en el servidor');
    await ad.screenshot({ path: D + 'permisos_editar_personal.png', fullPage: true });
    await ad.close();

    // ── 4) CDU: como siempre ──
    const c = await caseta(b, CDU, ses('punto1', 'ACCESOS'), false);
    await buscar(c, '00287');
    ok(await c.$('#per-permisos .pmc') && !(await c.$('[data-pm-vig]')) && !(await c.$('[data-pm-quitar]')), 'CDU: el permiso se ve, sin «Cambiar vigencia» ni «Quitar permiso»');
    await c.close();
    const ac = await pagina(b, CDU, ses('admin', 'ADMIN'), 'personal.html?id=287', false);
    await ac.waitForSelector('#sec-permisos:not([hidden]) .permiso', { timeout: 10000 });
    ok(!(await ac.$('[data-vig]')) && !!(await ac.$('[data-quitar]')), 'CDU, Personal y permisos: «Quitar» como siempre, sin «Cambiar vigencia»');
    await ac.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
