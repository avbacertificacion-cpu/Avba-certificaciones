// Pantalla del control de asistencia (asistencia.html): el pase de lista en un teléfono (quien pasa
// lista: su planta, hoy o ayer, asistió / no asistió, sin señal) y la administración en una
// computadora (plantas, colaboradores, cuentas, semana y su Excel). API real local; datos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const ayer = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const sesion = (s) => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;
const llave = u => 'L' + require('crypto').createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const fila = (p, nombre) => p.locator('#lista .col', { hasText: nombre });

(async () => {
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Norte' })).id;
  const SUR = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Sur' })).id;
  const alta = async (numero, nombre, planta_id, puesto) => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id, puesto })).id;
  const N1 = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', NORTE, 'Soldador');
  const N2 = await alta('102', 'LUCIA MENDEZ RIOS', NORTE, '');
  const N3 = await alta('103', 'PEDRO VEGA CRUZ', NORTE, 'Ayudante');
  await alta('201', 'ERNESTO FABIAN QUINTERO LUGO', SUR, '');
  await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: +sql("SELECT id FROM usuarios WHERE usuario = 'lista1'"), plantas: [NORTE] });

  const b = await chromium.launch();
  // ══ Teléfono: quien pasa lista ══
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(sesion({ token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }));
  const p = await ctx.newPage();
  const errores = []; p.on('pageerror', e => errores.push(e.message)); p.on('dialog', d => d.accept());

  await p.goto(B + 'accesos.html'); await p.waitForTimeout(1500);
  ok(/asistencia\.html$/.test(p.url()), 'la app abre accesos.html y quien pasa lista pasa a su pantalla');
  ok(await p.isHidden('#pestanas') && await p.isHidden('#b-atras'), 'sin pestañas de administración ni flecha al menú');
  ok(await p.isVisible('#planta-fija') && (await p.textContent('#planta-nombre')) === 'PLANTA NORTE' && await p.isVisible('#campo-dias'), 'su única planta, y «Hoy / Ayer»');
  ok((await p.locator('#lista .col').count()) === 3 && /0\s*Asistieron\s*0\s*No asistieron\s*3\s*Sin marcar/.test(await p.textContent('#cifras')), 'los 3 colaboradores de la planta, sin marcar');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await p.screenshot({ path: D + 'asis_lista.png', fullPage: true });

  await fila(p, 'RAMIRO').locator('button[data-e=A]').click(); await p.waitForTimeout(2000);
  ok(await fila(p, 'RAMIRO').locator('button[data-e=A]').getAttribute('aria-pressed') === 'true', 'tocar «Asistió» lo marca');
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N1} AND fecha = '${hoy}'`) === 'A', '…y se guarda en el servidor');
  ok(/marcó LISTA PLANTA NORTE a las/.test(await fila(p, 'RAMIRO').textContent()) && /todo enviado/.test(await p.textContent('#senal')), 'dice quién marcó y a qué hora; todo enviado');
  // Se equivocó: lo corrige
  await fila(p, 'RAMIRO').locator('button[data-e=F]').click(); await p.waitForTimeout(2000);
  ok(sql(`SELECT GROUP_CONCAT(estado ORDER BY capturado, id) FROM asis_marcas WHERE colaborador_id = ${N1}`) === 'A,F', 'la corrección queda como la última marca (y el historial guarda las dos)');

  // ── Sin señal ──
  await ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await fila(p, 'LUCIA').locator('button[data-e=A]').click(); await p.waitForTimeout(900);
  ok(/Sin señal/.test(await p.textContent('#senal')) && /1 marca por enviar/.test(await p.textContent('#senal')) && /Por enviar/.test(await fila(p, 'LUCIA').textContent()),
     'sin señal: la marca se guarda en el teléfono («1 marca por enviar»)');
  ok(/1\s*Asistieron\s*1\s*No asistieron\s*1\s*Sin marcar/.test(await p.textContent('#cifras')), 'las cifras cuentan lo que espera en el teléfono');
  await p.screenshot({ path: D + 'asis_sin_senal.png', fullPage: true });
  await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(2500);
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N2}`) === 'A' && /todo enviado/.test(await p.textContent('#senal')), 'al volver la señal se manda sola');

  // Buscar y filtrar
  await p.fill('#q', 'vega'); await p.waitForTimeout(200);
  ok((await p.locator('#lista .col').count()) === 1, 'buscar por nombre');
  await p.fill('#q', ''); await p.click('#filtro button[data-f=S]'); await p.waitForTimeout(200);
  ok((await p.locator('#lista .col').count()) === 1 && /PEDRO VEGA/.test(await p.textContent('#lista')), '«Sin marcar»: sólo quien falta de marcar');
  await p.click('#filtro button[data-f=""]');

  // Ayer
  await p.click('.dias button[data-d="-1"]'); await p.waitForTimeout(1200);
  ok(/0\s*Asistieron\s*0\s*No asistieron\s*3\s*Sin marcar/.test(await p.textContent('#cifras')), 'la lista de ayer, sin marcar');
  await fila(p, 'PEDRO').locator('button[data-e=A]').click(); await p.waitForTimeout(2000);
  ok(sql(`SELECT fecha FROM asis_marcas WHERE colaborador_id = ${N3}`) === ayer, 'la marca de ayer va a la lista de ayer');
  await p.click('.dias button[data-d="0"]'); await p.waitForTimeout(1000);

  // Lo que quedó en el teléfono se sube aunque se cierre la sesión (desde el inicio de sesión)
  await ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  await fila(p, 'PEDRO').locator('button[data-e=F]').click(); await p.waitForTimeout(500);
  await p.evaluate(() => localStorage.removeItem('ca_cdu_sesion'));
  await ctx.setOffline(false);
  await p.goto(B + 'login.html'); await p.waitForTimeout(3500);
  ok(sql(`SELECT CONCAT(estado, ' ', usuario) FROM asis_marcas WHERE colaborador_id = ${N3} AND fecha = '${hoy}'`) === 'F lista1',
     'sin nadie en sesión, el inicio de sesión sube la marca a nombre de quien la hizo');
  // Entrar con usuario y contraseña lleva al pase de lista
  await p.fill('#usuario', 'lista1'); await p.fill('#password', 'prueba-local'); await p.click('#b-login'); await p.waitForTimeout(2000);
  ok(/asistencia\.html$/.test(p.url()), 'al entrar, quien pasa lista va directo al pase de lista');
  await p.goto(B + 'index.html'); await p.waitForTimeout(800);
  ok(/asistencia\.html$/.test(p.url()), 'el menú también lo manda al pase de lista');

  // ══ Computadora: administración de asistencia (nómina) ══
  const c2 = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/Mexico_City', acceptDownloads: true });
  await c2.addInitScript(sesion({ token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA', llave_envio: llave('nomina') }));
  const q = await c2.newPage();
  q.on('pageerror', e => errores.push(e.message)); q.on('dialog', d => d.accept());
  await q.goto(B + 'asistencia.html'); await q.waitForTimeout(1500);
  ok(await q.isVisible('#pestanas') && await q.isVisible('#v-turnos') && await q.isHidden('#v-lista'), 'administración: pestañas, y empieza en «Llegadas por turno»');
  await q.click('#pestanas button[data-v=lista]'); await q.waitForTimeout(800);
  ok(await q.isVisible('#campo-fecha') && await q.isVisible('#campo-planta'), 'el pase de lista de administración: planta y cualquier día');

  // Plantas
  await q.click('#pestanas button[data-v=plantas]'); await q.waitForTimeout(600);
  await q.fill('#fp-nombre', 'planta oriente'); await q.click('#fp-guardar'); await q.waitForTimeout(900);
  ok(/PLANTA ORIENTE/.test(await q.textContent('#p-lista')) && /PLANTA NORTE/.test(await q.textContent('#p-lista')), 'agrega una planta');
  // Colaboradores
  await q.click('#pestanas button[data-v=colab]'); await q.waitForTimeout(800);
  ok(/4 colaboradores activos/.test(await q.textContent('#c-n')), 'la lista de colaboradores');
  await q.click('#c-nuevo'); await q.fill('#fc-numero', '301'); await q.fill('#fc-nombre', 'julian andres castaneda orozco');
  await q.selectOption('#fc-planta', { label: 'PLANTA ORIENTE' }); await q.fill('#fc-puesto', 'Electricista'); await q.click('#fc-guardar'); await q.waitForTimeout(900);
  ok(/JULIAN ANDRES CASTANEDA OROZCO/.test(await q.textContent('#c-lista')) && /5 colaboradores activos/.test(await q.textContent('#c-n')), 'agrega un colaborador (en mayúsculas)');
  await q.locator('#c-lista .reng', { hasText: 'JULIAN' }).locator('button').click();
  await q.fill('#fc-puesto', 'Supervisor'); await q.click('#fc-guardar'); await q.waitForTimeout(900);
  ok(/SUPERVISOR/.test(await q.locator('#c-lista .reng', { hasText: 'JULIAN' }).textContent()), 'lo edita');
  await q.locator('#c-lista .reng', { hasText: 'JULIAN' }).locator('button').click(); await q.click('#fc-baja'); await q.waitForTimeout(900);
  ok(!/JULIAN/.test(await q.textContent('#c-lista')) && /4 colaboradores activos/.test(await q.textContent('#c-n')), 'lo da de baja (ya no sale)');
  await q.check('#c-bajas'); await q.waitForTimeout(200);
  ok(/De baja/.test(await q.locator('#c-lista .reng', { hasText: 'JULIAN' }).textContent()), '…y sale con «Ver dados de baja»');
  // Cuentas
  await q.click('#pestanas button[data-v=cuentas]'); await q.waitForTimeout(800);
  ok(/Pasa lista en: PLANTA NORTE/.test(await q.locator('#u-lista .reng', { hasText: 'lista1' }).textContent()), 'cuentas: lista1 pasa lista en la planta norte');
  await q.click('#u-nueva');
  ok(await q.isHidden('#fu-campo-rol'), 'nómina no elige perfil (sólo crea cuentas de pase de lista)');
  await q.fill('#fu-nombre', 'Lista Oriente'); await q.fill('#fu-usuario', 'lista.oriente'); await q.fill('#fu-pass', 'clave-oriente-1');
  await q.locator('#fu-plantas label', { hasText: 'PLANTA ORIENTE' }).locator('input').check();
  await q.click('#fu-guardar'); await q.waitForTimeout(900);
  ok(/Pasa lista en: PLANTA ORIENTE/.test(await q.locator('#u-lista .reng', { hasText: 'lista.oriente' }).textContent()), 'crea una cuenta de pase de lista para la planta oriente');
  ok(sql("SELECT rol FROM usuarios WHERE usuario = 'lista.oriente'") === 'ASISTENCIA', '…con el perfil de pase de lista');
  // Semana
  await q.click('#pestanas button[data-v=semana]'); await q.waitForTimeout(1200);
  const tabla = await q.textContent('#s-tabla');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tabla) && /PLANTA NORTE/.test(tabla) && /PLANTA SUR/.test(tabla), 'la semana por planta');
  const celdas = await q.locator('#s-tabla tbody tr', { hasText: 'RAMIRO' }).locator('td.F').count();
  ok(celdas === 1, 'RAMIRO: la falta de hoy (la última marca)');
  await q.screenshot({ path: D + 'asis_semana.png', fullPage: true });
  const [descarga] = await Promise.all([q.waitForEvent('download', { timeout: 8000 }).catch(() => null), q.click('#s-excel')]);
  ok(descarga && /^ASISTENCIA_.*\.xlsx$/.test(descarga.suggestedFilename()), 'descarga el Excel de la semana: ' + (descarga && descarga.suggestedFilename()));
  // Pase de lista de otro día
  await q.click('#pestanas button[data-v=lista]'); await q.waitForTimeout(800);
  await q.selectOption('#planta', String(NORTE)); await q.waitForTimeout(800);
  await q.fill('#fecha', ayer); await q.dispatchEvent('#fecha', 'change'); await q.waitForTimeout(1200);
  ok(/1\s*Asistieron/.test(await q.textContent('#cifras')), 'abre la lista de ayer de la planta norte (PEDRO asistió)');

  // ══ Administración AVBA: el mosaico del menú, la flecha y el perfil de la cuenta ══
  const c3 = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/Mexico_City' });
  await c3.addInitScript(sesion({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }));
  // Una corrección de hace 5 días que quedó en el teléfono se sube desde el menú con su sesión (con la llave no se podría)
  const hace5 = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 5 * 86400e3).toISOString().slice(0, 10);
  await c3.addInitScript(([id, f, ll]) => {
    if (sessionStorage.getItem('cola')) return; sessionStorage.setItem('cola', '1');
    localStorage.setItem('ca_cdu_asis_cola', JSON.stringify([{ uid: 'asis-admin-corr-0001', colaborador_id: id, fecha: f, estado: 'A', capturado: new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }),
      planta_id: 0, nombre: 'X', usuario: 'admin', por: 'ADMINISTRACION', llave: ll }]));
  }, [N1, hace5, llave('admin')]);
  const r = await c3.newPage(); r.on('pageerror', e => errores.push(e.message));
  await r.goto(B + 'index.html'); await r.waitForTimeout(3500);
  ok(sql(`SELECT CONCAT(fecha, ' ', estado, ' ', usuario) FROM asis_marcas WHERE uid = 'asis-admin-corr-0001'`) === `${hace5} A admin`,
     'la corrección de Administración de hace 5 días se sube desde el menú con su sesión');
  ok(await r.isVisible('#m-asistencia'), 'Administración ve «Control de asistencia» en el menú');
  await r.click('#m-asistencia'); await r.waitForTimeout(1200);
  ok(await r.isVisible('#b-atras'), 'con flecha de regreso al menú');
  await r.click('#pestanas button[data-v=cuentas]'); await r.waitForTimeout(800); await r.click('#u-nueva');
  ok(await r.isVisible('#fu-campo-rol'), 'Administración elige el perfil (también crea cuentas de nómina)');
  await r.goto(B + 'cuentas.html'); await r.waitForTimeout(900);
  ok((await r.locator('#c-rol option[value=NOMINA], #c-rol option[value=ASISTENCIA]').count()) === 2 && /Asistencia · pase de lista/.test(await r.textContent('#lista')),
     'en Cuentas están los dos perfiles nuevos');

  // ══ Pasa la medianoche con la pantalla abierta: «Hoy» vuelve a ser hoy (y avisa si la fecha del teléfono no es la del servidor) ══
  const c4 = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await c4.addInitScript(sesion({ token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }));
  const s = await c4.newPage(); s.on('pageerror', e => errores.push(e.message));
  const pedidas = []; s.on('request', q => { const u = new URL(q.url()); if (u.searchParams.get('action') === 'ASIS_LISTA') pedidas.push(u.searchParams.get('fecha')); });
  await s.clock.install({ time: new Date(`${hoy}T23:59:30-06:00`) });
  await s.goto(B + 'asistencia.html'); await s.waitForTimeout(1500);
  ok(pedidas.includes(hoy) && await s.isHidden('#aviso-lista'), 'a las 23:59 la lista es la de hoy, sin avisos');
  await s.clock.runFor(65000); await s.waitForTimeout(1500);
  const manana = new Date(new Date(hoy + 'T12:00:00Z').getTime() + 86400e3).toISOString().slice(0, 10);
  ok(pedidas.includes(manana), 'pasada la medianoche, «Hoy» pide la lista del día nuevo');
  ok(/no es la de hoy/.test(await s.textContent('#aviso-lista')), 'y como el servidor sigue en otro día, avisa que la fecha del teléfono no coincide');

  ok(!errores.length, 'sin errores en las pantallas' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
