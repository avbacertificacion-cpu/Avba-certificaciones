// Pantalla «Llegadas por turno» de CDU (asistencia.html, ASIS_TURNOS): de un día, a qué hora llegó cada quien del personal de AVBA al
// turno de día y al de noche, su salida (aunque sea al día siguiente) o si sigue dentro, quién no pasó su credencial y quién no
// tiene. El personal es el que se dio de alta en Colaboradores: cada quien con su QR de AVBA (90001…) y, mientras no se apaguen, también
// con su carnet del cliente («AVBA-0801»): lo que la caseta lee de los dos es de la misma persona. De la base del cliente no se agrega
// nadie solo, aunque diga AVBA. API real local, con personas inventadas; el reloj a las 12:00 de hoy en el navegador y en el servidor
// (X-Prueba-Ahora).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), ANTIER = dia(-2), D14 = dia(-14);
const AHORA = `${hoy} 12:00:00`;
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const corta = f => DIAS[new Date(f + 'T12:00:00Z').getUTCDay()] + ' ' + f.slice(8, 10) + '/' + f.slice(5, 7);
const api = async (accion, tok, payload = {}, ahora = AHORA, metodo = 'POST') => (await fetch(metodo === 'GET' ? A + '?' + new URLSearchParams({ ...payload, action: accion }) : A, {
  method: metodo, headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': ahora, Authorization: 'Bearer ' + tok }, body: metodo === 'GET' ? undefined : JSON.stringify({ action: accion, payload })
})).json();
let n = 0;
const reg = (tipo, cap, codigo) => sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
  VALUES ('tur-pant-${++n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','punto1','PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','tarjeta')`);
const sesion = (s) => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;
const llave = u => 'L' + require('crypto').createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);

(async () => {
  // ── La base del cliente: RAMIRO con su carnet, otra persona de AVBA que nadie ha dado de alta y un contratista (todos entran por el mismo acceso) ──
  for (const [codigo, nombre, empresa, cargo] of [['AVBA-0801', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'SUPERVISOR'],
       ['AVBA-0805', 'DIANA LAURA ZAMORA ITURBE', 'AVBA INSPECTIONS', 'INSPECTORA'], ['AVBA-0807', 'GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']])
    await api('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo });
  // Nómina los dio de alta hace dos semanas (cada quien recibe su QR de AVBA; a RAMIRO se le puso también su carnet del cliente); uno más,
  // de antes de que hubiera QR de AVBA, sin nada
  const ALTA = `${D14} 12:00:00`;
  const PLANTA = (await api('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' }, ALTA)).id;
  const alta = async (nombre, puesto, turno, mas = {}) => (await api('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, turno, planta_id: PLANTA, ...mas }, ALTA)).qr_propio;
  const RAMIRO = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Supervisores de seguridad', 'D', { credenciales: '0801', credenciales_desde: D14 });
  const ANA = await alta('ANA SOFIA TORRES LUNA', 'Control de acceso', 'N');
  const CARLOS = await alta('CARLOS IVAN NAVA SOTO', 'Paramédicos', 'D');
  sql(`INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES ('301', 'OSCAR DANIEL IBARRA FLORES', ${PLANTA}, 'PUNTO DE HIDRATACION', 1, '${ALTA}', '${ALTA}')`);
  const r0 = await api('ASIS_COLABORADORES', 'tok-nomina', {}, AHORA, 'GET');
  ok([RAMIRO, ANA, CARLOS].join() === '90001,90002,90003' && r0.colaboradores.length === 4 && r0.colaboradores.find(c => c.nombre.startsWith('RAMIRO')).credenciales.join() === '00801',
     'tres dados de alta con su QR de AVBA (90001 a 90003; RAMIRO, también con su carnet AVBA-0801) y uno de antes, sin QR; de la base del cliente no se agregó nadie');
  reg('entrada', `${ANTIER} 05:40:00`, CARLOS); reg('salida', `${ANTIER} 17:45:00`, CARLOS);
  reg('entrada', `${AYER} 05:38:00`, '00801'); reg('salida', `${AYER} 17:48:00`, RAMIRO);         // entró con su carnet del cliente y salió con su QR de AVBA
  reg('entrada', `${AYER} 17:40:00`, ANA); reg('salida', `${hoy} 06:02:00`, ANA);
  reg('entrada', `${AYER} 05:40:00`, '00807'); reg('entrada', `${hoy} 05:45:00`, '00807'); reg('entrada', `${hoy} 05:50:00`, '00805');
  reg('entrada', `${hoy} 05:42:00`, RAMIRO);

  const b = await chromium.launch();
  const nuevo = async (ancho, alto, ses, movil) => {
    const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: !!movil, hasTouch: !!movil, timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
    await ctx.addInitScript(sesion(ses));
    const p = await ctx.newPage();
    await p.clock.install({ time: new Date(`${hoy}T12:00:00-06:00`) });
    const errores = []; p.on('pageerror', e => errores.push(e.message));
    return { ctx, p, errores };
  };
  const tarjeta = (p, titulo) => p.locator('#t-listas .card').filter({ has: p.locator('h2, summary', { hasText: titulo }) });
  const renglon = (p, titulo, nombre) => tarjeta(p, titulo).locator('.lleg', { hasText: nombre });

  // ══ Computadora: quien administra la asistencia ══
  const adm = await nuevo(1280, 900, { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA AVBA', llave_envio: llave('nomina') });
  const a = adm.p;
  const pedidas = []; a.on('request', q => { const u = new URL(q.url()); if (u.searchParams.get('action') === 'ASIS_TURNOS') pedidas.push(Object.fromEntries(u.searchParams)); });
  await a.goto(B + 'asistencia.html'); await a.waitForSelector('#t-listas .lleg');
  ok(await a.isVisible('#v-turnos') && await a.getAttribute('#pestanas button[data-v=turnos]', 'aria-selected') === 'true' && (await a.textContent('#pestanas button')).trim() === 'Llegadas por turno',
     'quien administra empieza en «Llegadas por turno» (la primera pestaña)');
  ok(await a.inputValue('#t-fecha') === hoy && pedidas[0]?.fecha === hoy, 'el día de hoy');
  let res = await a.textContent('#t-resumen');
  ok(/1\s*☀️ Turno de día/.test(res) && /0\s*🌙 Turno de noche/.test(res) && /2\s*Todavía no pasan su credencial/.test(res) && /1\s*Sin credencial/.test(res) && /1\s*Dentro ahora/.test(res),
     'las cifras de hoy: 1 de día, 0 de noche, 2 no han pasado, 1 sin credencial, 1 dentro: ' + res.replace(/\s+/g, ' '));
  let t = await renglon(a, 'Turno de día', 'RAMIRO').textContent();
  ok(/05:42\s*llegó/.test(t) && /Sigue dentro · lleva 6 h 18 min/.test(t) && /SUPERVISORES DE SEGURIDAD · CDU/.test(t), 'RAMIRO llegó a las 05:42 y lleva 6 h 18 min dentro (con su puesto y su planta): ' + t);
  ok(/Todavía no llega nadie: llegan desde las 15:30/.test(await tarjeta(a, 'Turno de noche').textContent()), 'al turno de noche todavía no llega nadie (llegan desde las 15:30)');
  ok(!/SOLIS MEZA|ZAMORA ITURBE/.test(await a.textContent('#t-listas')), 'el contratista no sale, aunque entró por el mismo acceso; tampoco quien dice AVBA en la base del cliente y no se ha dado de alta en Colaboradores');
  t = await renglon(a, 'Todavía no pasan su credencial', 'ANA SOFIA').textContent();
  ok(/Noche/.test(t) && new RegExp(`Su última llegada: ${corta(AYER)} a las 17:40 · salió a las 06:02 \\(${corta(hoy)}\\)`).test(t), 'ANA no ha pasado hoy: su última llegada fue anoche, salió hoy a las 06:02: ' + t);
  t = await renglon(a, 'Todavía no pasan su credencial', 'CARLOS').textContent();
  ok(/Día/.test(t) && new RegExp(`${corta(ANTIER)} a las 05:40 · salió a las 17:45`).test(t), 'CARLOS: su última llegada fue antier de día');
  const orden = await tarjeta(a, 'Todavía no pasan su credencial').locator('.lleg b').allTextContents();
  ok(orden[0] === 'CARLOS IVAN NAVA SOTO' && orden[1] === 'ANA SOFIA TORRES LUNA', 'primero quien la última vez llegó de día: ' + orden.join(', '));
  ok(await tarjeta(a, 'Sin credencial ligada').locator('details').getAttribute('open') === null && /OSCAR DANIEL IBARRA FLORES/.test(await tarjeta(a, 'Sin credencial ligada').textContent()),
     'quien no tiene credencial va aparte (cerrado: se le pasa lista a mano)');
  await a.screenshot({ path: D + 'asis_turnos_hoy.png', fullPage: true });

  // ── Ayer: «Ver ayer ›» desde el turno de noche ──
  await tarjeta(a, 'Turno de noche').locator('button[data-ir]').click(); await renglon(a, 'Turno de noche', 'ANA SOFIA').waitFor();
  ok(await a.inputValue('#t-fecha') === AYER, '«Ver ayer ›» abre el día de ayer');
  t = await renglon(a, 'Turno de día', 'RAMIRO').textContent();
  ok(/05:38\s*llegó/.test(t) && /Salió a las 17:48 · 12 h 10 min en planta/.test(t) && (await tarjeta(a, 'Turno de día').locator('.lleg').count()) === 1,
     'ayer: RAMIRO llegó 05:38 (con su carnet del cliente) y salió 17:48 (con su QR de AVBA): una sola jornada de 12 h 10 min');
  t = await renglon(a, 'Turno de noche', 'ANA SOFIA').textContent();
  ok(/17:40\s*llegó/.test(t) && new RegExp(`Salió a las 06:02 \\(${corta(hoy)}\\) · 12 h 22 min en planta`).test(t), 'el turno de noche de ayer: ANA llegó 17:40 y salió hoy a las 06:02 (12 h 22 min): ' + t);
  res = await a.textContent('#t-resumen');
  ok(/1\s*☀️ Turno de día/.test(res) && /1\s*🌙 Turno de noche/.test(res) && /1\s*Sin entrada/.test(res) && !/Dentro ahora/.test(res), 'las cifras de ayer (sin «Dentro ahora»)');
  await a.fill('#t-q', 'ana');
  ok((await a.locator('#t-listas .lleg').count()) === 1 && /ANA SOFIA/.test(await a.textContent('#t-listas')), 'buscar por nombre deja sólo a quien coincide');
  await a.fill('#t-q', '');
  await a.click('#t-hoy'); await tarjeta(a, 'Todavía no pasan su credencial').waitFor();
  ok(await a.inputValue('#t-fecha') === hoy && (await tarjeta(a, 'Turno de día').locator('.lleg').count()) === 1, '«Hoy» regresa a hoy');

  // ── Cada minuto se pone al día sola: sin cambios, el servidor sólo lo dice; con una llegada nueva, aparece ──
  pedidas.length = 0;
  await a.clock.runFor(61000); await a.waitForTimeout(800);
  ok(pedidas.length === 1 && pedidas[0].firma, 'al minuto vuelve a preguntar, con la firma de lo que tiene');
  reg('entrada', `${hoy} 11:50:00`, CARLOS);
  await a.clock.runFor(61000); await renglon(a, 'Turno de día', 'CARLOS').waitFor({ timeout: 10000 }).catch(() => {});
  ok((await tarjeta(a, 'Turno de día').locator('.lleg').count()) === 2 && /11:50\s*llegó/.test(await renglon(a, 'Turno de día', 'CARLOS').textContent()),
     'CARLOS pasó su QR de AVBA a las 11:50: aparece solo en el turno de día');
  ok(!adm.errores.length, 'sin errores de JavaScript' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  // ══ Teléfono: Administración AVBA ══
  const tel = await nuevo(390, 844, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION', llave_envio: llave('admin') }, true);
  await tel.p.goto(B + 'asistencia.html'); await tel.p.waitForSelector('#t-listas .lleg');
  ok(await tel.p.isVisible('#v-turnos') && (await tarjeta(tel.p, 'Turno de día').locator('.lleg').count()) === 2, 'en el teléfono también empieza en las llegadas por turno');
  ok(await tel.p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await tel.p.screenshot({ path: D + 'asis_turnos_telefono.png', fullPage: true });
  ok(!tel.errores.length, 'sin errores de JavaScript en el teléfono' + (tel.errores.length ? ': ' + tel.errores.join(' | ') : ''));

  // ══ Quien pasa lista no tiene pestañas: sigue en su pase de lista ══
  const lis = await nuevo(390, 844, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA', llave_envio: llave('lista1') }, true);
  await lis.p.goto(B + 'asistencia.html'); await lis.p.waitForSelector('#lista .col');
  ok(await lis.p.isHidden('#pestanas') && await lis.p.isVisible('#v-lista') && await lis.p.isHidden('#v-turnos'), 'quien pasa lista sigue en su pase de lista (sin pestañas)');
  ok(!lis.errores.length, 'sin errores de JavaScript' + (lis.errores.length ? ': ' + lis.errores.join(' | ') : ''));

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
