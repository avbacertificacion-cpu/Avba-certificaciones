// Vista previa del control de asistencia de CDU (asistencia.html?como=id; Asistencia::vistaPrevia): quien administra ve la pantalla
// exactamente como la ve una de sus cuentas (la de pase de lista de una planta, la de todas, la de Nómina): sus pestañas, sus
// plantas, sus días y su gente separada por turno, y aquí sólo se ve: no se marca ni se guarda nada, ni en el servidor (tampoco se
// pone un QR de AVBA) ni en el equipo (lo de esta planta, «ca_cdu_asis_…»). El servidor responde como esa cuenta y sólo a consultas.
// Es aparte de «Ver como otro perfil» (vista_previa_pantalla_test.js). API real local, personas inventadas; el reloj, a las 12:00.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, ...AHORA }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, ...AHORA } });
  return Object.assign(await r.json(), { _http: r.status });
};
const sesion = (s) => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRADOR AVBA' };
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
// Lo que la asistencia guarda en este equipo (con el prefijo de la planta)
const guardado = p => p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter(k => /^ca_cdu_asis_/.test(k)).sort().map(k => [k, localStorage.getItem(k)])));
async function pagina(b, s, vista = { width: 1100, height: 900 }) {
  const ctx = await b.newContext({ viewport: vista, timezoneId: 'America/Mexico_City', extraHTTPHeaders: AHORA });
  await ctx.addInitScript(sesion(s));
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${hoy}T12:00:00-06:00`));
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── Dos plantas con su gente (dos con turno y uno sin él: Hidratación) y las cuentas de pase de lista (una de Planta Norte, otra de todas) ──
    const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Norte' })).id;
    const SUR = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Sur' })).id;
    for (const [nombre, planta, puesto, turno] of [['RAMIRO ESTEBAN VILLARREAL DUARTE', NORTE, 'Control de acceso', 'N'], ['LUCIA FERNANDA OCHOA MIRELES', NORTE, 'Paramédicos', 'D'],
                                                   ['OSCAR DANIEL IBARRA FLORES', NORTE, 'Punto de hidratación', ''], ['NORMA ISELA TREVIÑO GARZA', SUR, 'Control de acceso', 'D']]) {
      await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, planta_id: planta, puesto, turno });
    }
    const id = u => +sql(`SELECT id FROM usuarios WHERE usuario = '${u}'`);
    const L1 = id('lista1'), L2 = id('lista2'), NOM = id('nomina');
    await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: L1, plantas: [NORTE] });

    // ── El servidor: como esa cuenta, sólo consultas ──
    let r = await get('ASIS_INICIO', 'tok-admin', { como: L1 });
    ok(r.status === 'success' && (r.plantas || []).map(p => p.nombre).join() === 'PLANTA NORTE', 'como «lista1», el servidor responde con sus plantas: PLANTA NORTE');
    r = await get('SESION', 'tok-admin', { como: L1 });
    ok(r.usuario === 'lista1' && r.rol === 'ASISTENCIA', 'y dice que es esa cuenta (su perfil: pase de lista)');
    r = await get('ASIS_TURNOS', 'tok-admin', { como: L1 });
    ok(r._http === 403 && /sólo pasa lista/.test(r.message), 'lo que esa cuenta no puede ver, tampoco en la vista previa (Llegadas por turno)');
    r = await post('ASIS_MARCAR', 'tok-admin', { como: L1, marcas: [] });
    const r2 = await post('LLAVE_ENVIO', 'tok-admin', { como: L1 });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && r2._http === 403, 'en la vista previa no se marca ni se da su llave de subida');
    r = await get('ASIS_INICIO', 'tok-nomina', { como: NOM });
    const r3 = await get('ASIS_INICIO', 'tok-lista1', { como: L2 });
    ok(r._http === 403 && r3._http === 403, 'Nómina sólo ve como las cuentas de pase de lista; quien pasa lista no ve como nadie');

    // ── Administración: «Ver la pantalla como la ve:» por planta ──
    const p = await pagina(b, ADMIN);
    await p.goto(B + 'asistencia.html');
    await p.waitForSelector('#vp-elegir:not([hidden])');
    const grupos = await p.$$eval('#vp-cuenta optgroup', l => l.map(g => g.label + ': ' + Array.from(g.children, o => o.textContent).join(', ')));
    ok(grupos.join(' | ') === 'Pasa lista en PLANTA NORTE: LISTA PLANTA NORTE (lista1) | Pasa lista en todas las plantas: LISTA TODAS (lista2) | Administración de asistencia (Nómina): NOMINA DE PRUEBA (nomina)',
       'el selector trae las cuentas por planta: ' + grupos.join(' | '));
    // (en su pase de lista, para que el equipo tenga lo suyo guardado; después, la pestaña Semana)
    await p.click('#pestanas button[data-v=lista]');
    await p.waitForSelector('#lista .col');
    await p.click('#pestanas button[data-v=semana]');
    await p.waitForSelector('#s-tabla table');
    const antes = await guardado(p);

    await p.selectOption('#vp-cuenta', String(L1));
    await p.waitForURL(/como=/);
    await p.waitForSelector('#previa:not([hidden])');
    ok(/Vista previa: así ve la asistencia LISTA PLANTA NORTE \(lista1 · Pasa lista en PLANTA NORTE\)\. Aquí sólo se ve/.test(await texto(p, '#previa')), 'franja: «Vista previa: así ve la asistencia LISTA PLANTA NORTE…»');
    await p.waitForFunction(() => document.querySelectorAll('#lista .col').length === 3);
    ok(await p.isHidden('#pestanas') && await p.isVisible('#campo-dias') && await p.isHidden('#campo-fecha') && /LISTA PLANTA NORTE · Pase de lista/.test(await texto(p, '#sub')),
       'exactamente su pantalla: sin pestañas, sólo el pase de lista con «Hoy / Ayer»');
    ok(await p.isVisible('#planta-fija') && /PLANTA NORTE/.test(await texto(p, '#planta-nombre')) && !/NORMA/.test(await texto(p, '#lista')),
       'sólo su planta (fija) y su gente: ' + (await p.$$eval('#lista .cd > b', l => l.map(x => x.textContent))).join(', '));
    const separada = await p.$$eval('#lista > *', l => l.map(x => x.classList.contains('gturno') ? '[' + x.dataset.gturno + ']' : x.querySelector('.cd > b').textContent.split(' ')[0]));
    ok(separada.join() === '[D],LUCIA,[N],RAMIRO,[U],OSCAR' && await p.isVisible('#ft-lista'), 'separada por turno, como la ve esa cuenta (día, noche, un solo turno): ' + separada.join());
    ok(await p.isHidden('#b-salir') && await p.isHidden('#b-pass') && await p.isHidden('#vp-elegir'), 'sin «Salir» ni «Cambiar mi contraseña» de quien administra');
    const primera = p.locator('#lista .col').first().locator('button[data-e=A]');
    await primera.click();
    await p.waitForSelector('#toast:not([hidden])');
    ok(/Vista previa: aquí sólo se ve cómo lo ve LISTA PLANTA NORTE/.test(await texto(p, '#toast')) && sql('SELECT COUNT(*) FROM asis_marcas') === '0'
       && await primera.getAttribute('aria-pressed') === 'false', 'tocar «Asistió» no marca nada (lo dice)');
    await p.click('#campo-dias button[data-d="-1"]');
    await p.waitForFunction(() => document.querySelector('#campo-dias button[data-d="-1"]').getAttribute('aria-pressed') === 'true');
    ok(true, 'y puede ver «Ayer», como esa cuenta');
    await p.screenshot({ path: 'tests/referencia/pantalla/asis_vista_previa.png' });

    // ── Salir: todo como estaba ──
    await p.click('#vp-salir');
    await p.waitForURL(u => !/como=/.test(u.toString()));
    await p.waitForSelector('#pestanas:not([hidden])');
    ok(await p.isHidden('#previa') && await p.getAttribute('#pestanas button[data-v=semana]', 'aria-selected') === 'true', 'al salir, su propia pantalla en la pestaña donde estaba');
    ok(/ca_cdu_asis_vista/.test(antes) && /ca_cdu_asis_cache/.test(antes) && await guardado(p) === antes, 'lo guardado en el equipo (listas, cola, pestaña) no cambió');

    // ── Desde «Cuentas»: la de todas las plantas y la de Nómina ──
    await p.click('#pestanas button[data-v=cuentas]');
    await p.waitForSelector('#u-lista button[data-a=ver]');
    await p.click(`#u-lista button[data-a=ver][data-u="${L2}"]`);
    await p.waitForURL(/como=/);
    await p.waitForSelector('#previa:not([hidden])');
    await p.waitForFunction(() => !document.getElementById('campo-planta').hidden && document.querySelectorAll('#planta option').length === 2);
    ok(/LISTA TODAS \(lista2 · Pasa lista en todas las plantas\)/.test(await texto(p, '#previa'))
       && (await p.$$eval('#planta option', l => l.map(o => o.textContent.replace(/\s*·.*$/, '')))).join() === 'PLANTA NORTE,PLANTA SUR', '«👁 Ver como» en Cuentas: la de todas las plantas elige entre las dos');
    await p.click('#vp-salir');
    await p.waitForSelector('#pestanas:not([hidden])');
    await p.click('#pestanas button[data-v=cuentas]');
    await p.waitForSelector(`#u-lista button[data-a=ver][data-u="${NOM}"]`);
    await p.click(`#u-lista button[data-a=ver][data-u="${NOM}"]`);
    await p.waitForURL(/como=/);
    await p.waitForSelector('#previa:not([hidden])');
    ok(await p.isVisible('#pestanas') && /Administración de asistencia/.test(await texto(p, '#previa')), 'como Nómina: con sus pestañas');
    await p.click('#pestanas button[data-v=cuentas]');
    await p.waitForSelector('#u-lista .reng');
    ok(await p.locator('#u-lista button[data-a=ver]').count() === 0 && !/NOMINA DE PRUEBA/.test(await texto(p, '#u-lista')), 've sólo las cuentas de pase de lista (como Nómina) y sin «Ver como»');
    await p.click('#pestanas button[data-v=colab]');
    await p.click('#c-nuevo');
    await p.fill('#fc-nombre', 'HECTOR IVAN SALAS RUIZ');
    await p.selectOption('#fc-planta', String(NORTE));
    await p.click('#fc-guardar');
    await p.waitForSelector('#fc-err:not([hidden])');
    ok(/Vista previa/.test(await texto(p, '#fc-err')) && sql("SELECT COUNT(*) FROM asis_colaboradores WHERE nombre = 'HECTOR IVAN SALAS RUIZ'") === '0'
       && sql('SELECT MAX(CAST(clave AS UNSIGNED)) FROM personal') === '90004', 'guardar un colaborador no hace nada, ni le pone su QR de AVBA (lo dice)');
    await p.context().close();

    // ── La dirección sola (otra pestaña): se arma igual; una cuenta desactivada, no ──
    const q = await pagina(b, ADMIN, { width: 420, height: 860 });
    await q.goto(B + 'asistencia.html?como=' + L1);
    await q.waitForSelector('#previa:not([hidden])');
    ok(/LISTA PLANTA NORTE \(lista1\)/.test(await texto(q, '#previa')) && await q.isHidden('#pestanas'), 'con la dirección sola, la vista previa se arma igual (también en un teléfono)');
    await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: L2, activo: false });
    await q.goto(B + 'asistencia.html?como=' + L2);
    await q.waitForURL(u => !/como=/.test(u.toString()));
    await q.waitForSelector('#pestanas:not([hidden])');
    ok(await q.isHidden('#previa'), 'la de una cuenta desactivada no se abre: regresa a la suya');
    await q.context().close();

    // ── Nómina: sólo las de pase de lista ──
    const n = await pagina(b, NOMINA);
    await n.goto(B + 'asistencia.html');
    await n.waitForSelector('#vp-elegir:not([hidden])');
    ok((await n.$$eval('#vp-cuenta optgroup', l => l.map(g => g.label))).join() === 'Pasa lista en PLANTA NORTE', 'Nómina ve como las de pase de lista activas (no como otra de Nómina)');
    await n.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
