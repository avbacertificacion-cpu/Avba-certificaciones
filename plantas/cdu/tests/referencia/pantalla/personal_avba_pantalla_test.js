// Pantalla del perfil «Personal de AVBA» (rol AVBA): su menú sólo tiene el tablero; la caseta lo regresa al tablero; el
// tablero es sólo de su gente (sin la pestaña del servicio médico), con «Asistencia por persona» y «Entradas y salidas»,
// y su Excel se llama TABLERO_AVBA_…. Administración ve lo mismo con «Personas: sólo el personal de AVBA» y crea la
// cuenta en Cuentas. API real local con personas inventadas; el reloj fijo a las 15:00 de hoy (X-Prueba-Ahora).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 15:00:00`;
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': AHORA, ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload })
})).json();
let n = 0;
const reg = (tipo, hora, codigo) => sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
  VALUES ('avba-p-${++n}','${tipo}','${hoy}','${hoy} ${hora}','${hoy} ${hora}','ACCESO','punto1','PUNTO 1','${hoy}','D','','${codigo}','tarjeta')`);
const sesion = s => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;

(async () => {
  // ── La base del cliente (gente de AVBA y de otras empresas) y lo que pasó hoy en la caseta ──
  const AV = 'AVBA INSPECTIONS';
  for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', AV], ['00288', 'LUCIA MENDEZ RIOS', AV], ['00291', 'OSCAR DANIEL IBARRA FLORES', 'AVBA ICM'],
       ['00415', 'JUAN PEREZ LOPEZ', 'ACEROS DEL NORTE'], ['00416', 'MARIA LOPEZ SANTOS', 'GRUAS DEL PACIFICO']]) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  reg('entrada', '06:00:00', '00287'); reg('salida', '14:00:00', '00287');        // RAMIRO: 8 h
  reg('entrada', '06:30:00', '00288');                                            // LUCIA: sigue dentro
  reg('entrada', '07:00:00', '00291');                                            // OSCAR: sigue dentro
  reg('entrada', '06:00:00', '00415'); reg('entrada', '06:20:00', '00416');        // otras empresas: siguen dentro
  let r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'avba.super', nombre: 'Supervisor AVBA', rol: 'AVBA', password: 'clave-de-prueba' });
  r = await post('LOGIN', null, { usuario: 'avba.super', password: 'clave-de-prueba', dispositivo_desc: 'Prueba' });
  ok(r.status === 'success' && r.rol === 'AVBA', 'la cuenta «Personal de AVBA» entra');
  const SES = { token: r.token, usuario: r.usuario, nombre: r.nombre, rol: r.rol, expira: r.expira, llave_envio: '' };

  const b = await chromium.launch();
  const nuevo = async (ancho, alto, s, movil) => {
    const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: !!movil, hasTouch: !!movil, timezoneId: 'America/Mexico_City',
                                     acceptDownloads: true, extraHTTPHeaders: { 'X-Prueba-Ahora': AHORA } });
    await ctx.addInitScript(sesion(s));
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(`${hoy}T15:00:00-06:00`));
    const errores = []; p.on('pageerror', e => errores.push(e.message));
    return { ctx, p, errores };
  };

  // ══ El personal de AVBA ══
  const av = await nuevo(1280, 900, SES);
  const p = av.p;
  await p.goto(B + 'index.html'); await p.waitForTimeout(900);
  ok(await p.isVisible('#m-tablero') && await p.isVisible('#m-pass') && await p.isHidden('#m-accesos') && await p.isHidden('#m-personal') && await p.isHidden('#m-cuentas')
     && await p.isHidden('#m-asistencia') && await p.isHidden('#m-medico') && await p.isHidden('#m-omitidos'), 'su menú: sólo el tablero y su contraseña');
  ok(/Personal de AVBA/.test(await p.textContent('#saludo')) && /personal de AVBA/.test(await p.textContent('#m-tablero')), 'el menú dice su perfil y que el tablero es de su gente');
  await p.goto(B + 'accesos.html'); await p.waitForURL(/tablero\.html/, { timeout: 5000 }).catch(() => {});
  ok(/tablero\.html/.test(p.url()), 'la pantalla de la caseta lo regresa al tablero');
  await p.waitForTimeout(1200);
  await p.click('[data-p="hoy"]'); await p.waitForTimeout(1500);
  ok(await p.isHidden('.vistas') && await p.isHidden('#personal'), 'sin la pestaña del servicio médico (ni el selector de Administración)');
  ok(/SUPERVISOR AVBA · Personal de AVBA/.test(await p.textContent('#sub')) && /Sólo el personal de AVBA · 3 credenciales/.test(await p.textContent('#periodo-txt')),
     'arriba dice que es sólo el personal de AVBA: ' + (await p.textContent('#sub')) + ' / ' + (await p.textContent('#periodo-txt')).replace(/\s+/g, ' '));
  const vista = await p.textContent('#v-accesos');
  ok(!/JUAN PEREZ|MARIA LOPEZ|ACEROS|GRUAS/.test(vista), 'nada de las demás empresas en la pantalla');
  const kpis = await p.$$eval('.kpi', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(/^Dentro de la planta ahora 2/.test(kpis[0]) && /Entradas 3/.test(kpis[1]) && /Personas distintas 3/.test(kpis[3]), 'sus cifras: 2 dentro, 3 entradas, 3 personas → ' + kpis.slice(0, 4).join(' | '));
  ok(await p.isVisible('#c-personas') && (await p.locator('#t-personas tbody tr').count()) === 3 && /3 personas/.test(await p.textContent('#n-personas')), 'Asistencia por persona: sus 3 personas');
  const ram = (await p.locator('#t-personas tbody tr', { hasText: 'RAMIRO' }).innerText()).replace(/\s+/g, ' ');
  ok(/00287 RAMIRO ESTEBAN VILLARREAL DUARTE AVBA INSPECTIONS 1 1 8\.0 h/.test(ram), 'cada quien con los días que entró, sus visitas y sus horas: ' + ram);
  ok(await p.isVisible('#c-movs') && (await p.locator('#t-movs tbody tr').count()) === 3 && /3 visitas/.test(await p.textContent('#n-movs')), 'Entradas y salidas: sus 3 visitas');
  const mov = (await p.locator('#t-movs tbody tr', { hasText: 'RAMIRO' }).innerText()).replace(/\s+/g, ' ');
  ok(/06:00/.test(mov) && /14:00/.test(mov) && /8 h 00 min/.test(mov), 'cada entrada con su salida y el tiempo dentro: ' + mov);
  await p.fill('#buscar-movs', 'lucia'); await p.waitForTimeout(200);
  ok((await p.locator('#t-movs tbody tr').count()) === 1 && /Dentro de la planta/.test(await p.textContent('#t-movs')), 'se puede buscar (LUCIA sigue dentro)');
  await p.fill('#buscar-movs', '');
  ok(/2 personas/.test(await p.textContent('#n-planta')) && !/JUAN PEREZ/.test(await p.textContent('#t-planta')), 'quién está dentro: sólo su gente');
  await p.screenshot({ path: D + 'avba_tablero.png', fullPage: true });
  const [bajada] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }).catch(() => null), p.click('#b-excel')]);
  ok(bajada && /^TABLERO_AVBA_/.test(bajada.suggestedFilename()), 'su Excel se llama TABLERO_AVBA_…: ' + (bajada ? bajada.suggestedFilename() : 'no se descargó'));
  ok(!av.errores.length, 'sin errores de JavaScript' + (av.errores.length ? ': ' + av.errores.join(' | ') : ''));
  // En el teléfono
  const tel = await nuevo(390, 844, SES, true);
  await tel.p.goto(B + 'tablero.html'); await tel.p.waitForTimeout(1500);
  await tel.p.click('[data-p="hoy"]'); await tel.p.waitForTimeout(1500);
  ok(await tel.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1) && await tel.p.isVisible('#c-personas'), 'en el teléfono cabe a lo ancho (las tablas se recorren dentro de su tarjeta)');
  await tel.p.screenshot({ path: D + 'avba_tablero_tel.png', fullPage: true });

  // ══ Administración AVBA: lo ve igual con «Personas: sólo el personal de AVBA» ══
  const adm = await nuevo(1280, 900, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
  const a = adm.p;
  await a.goto(B + 'tablero.html'); await a.waitForTimeout(1200);
  await a.click('[data-p="hoy"]'); await a.waitForTimeout(1500);
  ok(await a.isVisible('#personal') && await a.isHidden('#c-personas') && /JUAN PEREZ LOPEZ/.test(await a.textContent('#t-planta')), 'Administración ve toda la planta y el selector «Personas»');
  await a.selectOption('#f-personal', 'avba'); await a.waitForTimeout(1500);
  ok(await a.isVisible('#c-personas') && (await a.locator('#t-personas tbody tr').count()) === 3 && !/JUAN PEREZ/.test(await a.textContent('#v-accesos'))
     && /Sólo el personal de AVBA/.test(await a.textContent('#periodo-txt')), 'con «Sólo el personal de AVBA» ve lo mismo que ese perfil');
  const [bajadaA] = await Promise.all([a.waitForEvent('download', { timeout: 15000 }).catch(() => null), a.click('#b-excel')]);
  ok(bajadaA && /^TABLERO_AVBA_/.test(bajadaA.suggestedFilename()), 'y su Excel también es sólo del personal de AVBA');
  await a.click('.vistas button[data-v=medico]'); await a.waitForTimeout(800);
  ok(await a.isHidden('#personal'), 'en el servicio médico no aplica');
  await a.click('.vistas button[data-v=accesos]'); await a.waitForTimeout(800);
  await a.selectOption('#f-personal', ''); await a.waitForTimeout(1500);
  ok(await a.isHidden('#c-personas') && /JUAN PEREZ LOPEZ/.test(await a.textContent('#t-planta')), 'y regresa a toda la planta');
  // Cuentas: el perfil nuevo
  await a.goto(B + 'cuentas.html'); await a.waitForTimeout(900);
  await a.click('#b-nueva'); await a.selectOption('#c-rol', 'AVBA'); await a.waitForTimeout(200);
  ok(await a.isVisible('#nota-avba') && /sólo de la gente de AVBA/.test(await a.textContent('#nota-avba')) && await a.isHidden('#campos-guardia'), 'en Cuentas se elige «Personal de AVBA» y explica qué ve');
  ok(/Personal de AVBA · entradas y salidas/.test(await a.textContent('#lista')), 'y la cuenta sale con su perfil en la lista');
  ok(!adm.errores.length, 'sin errores de JavaScript (Administración)' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
