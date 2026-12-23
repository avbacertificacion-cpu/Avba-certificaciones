// Pantalla «Días omitidos» de CDU (omitidos.html, sólo Administración), en un teléfono: los días con registros; omitir el de pruebas de
// las tres formas que hay aquí (regla omitirTurnoNoche): todo el día, todo el día y su turno de noche —hasta las 05:30 del día siguiente:
// también lo que se registró pasada la medianoche— o sólo unas horas; primero dice cuánto se deja de contar y de hoy, sólo hasta ahora;
// volver a contar y el historial. El menú sólo la muestra a Administración. Las fotografías de personas de lo omitido, el turno de noche
// que todavía no termina y lo que ve la caseta: omitidos_fotos_pantalla_test.js.
// El servidor está siempre a las 12:00 de hoy (X-Prueba-Ahora): la prueba da igual a cualquier hora. Datos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const ayer = new Date(new Date(hoy + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const AHORA = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
// Los días como los escribe la pantalla: «lun 21 dic» (con el año sólo si no es el de hoy)
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const diaTxt = f => { const d = new Date(f + 'T12:00:00Z'); return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}` + (f.slice(0, 4) !== hoy.slice(0, 4) ? ' ' + f.slice(0, 4) : ''); };
const reg = (uid, tipo, cap, codigo, nombre, usr, usrNom, turno = 'D', delTurno = cap.slice(0, 10)) => sql(
  `INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
   VALUES ('${uid}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','${usr}','${usrNom}','${delTurno}','${turno}','${nombre}','${codigo}','tarjeta')`);
const entradas = async () => (await (await fetch(A + '?action=TABLERO&desde=' + ayer + '&hasta=' + hoy, { headers: { Authorization: 'Bearer tok-cliente', ...AHORA } })).json()).kpis.entradas;
const ses = (rol, u) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase() });

(async () => {
  // Ayer: pruebas con la cuenta de prueba y, ya de madrugada, otra del turno de noche; hoy en la mañana: lo real
  reg('omp-00000001', 'entrada', `${ayer} 09:00:00`, '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'punto1', 'CASETA PUNTO 1');
  reg('omp-00000002', 'salida', `${ayer} 10:00:00`, '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'punto1', 'CASETA PUNTO 1');
  reg('omp-00000003', 'entrada', `${ayer} 09:30:00`, '00777', 'PERSONA DE PRUEBA', 'punto1', 'CASETA PUNTO 1');
  sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
       VALUES ('omp-inc00001','OTRO','Prueba del botón','${ayer}','${ayer} 09:40:00','${ayer} 09:40:00','${ayer}','D','00777','PERSONA DE PRUEBA','punto1','CASETA PUNTO 1')`);
  reg('omp-00000004', 'entrada', `${hoy} 01:10:00`, '00412', 'ANA SOFIA RUIZ PAEZ', 'noche1', 'CASETA PUNTO 1 NOCHE', 'N', ayer);
  reg('omp-00000005', 'entrada', `${hoy} 06:05:00`, '00316', 'PEDRO VEGA CRUZ', 'punto2', 'CASETA PUNTO 2');
  ok(await entradas() === 4, 'antes: el tablero cuenta las 4 entradas (3 de prueba)');

  const b = await chromium.launch();
  const tel = async s => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City', extraHTTPHeaders: AHORA });
    await ctx.addInitScript(s => localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)), s);
    const p = await ctx.newPage();
    p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
    return { ctx, p };
  };

  // ── El menú ──
  let { ctx, p } = await tel(ses('ADMIN', 'admin'));
  // Se espera a lo que se comprueba (hasta 10 s), no un tiempo fijo
  const texto = async sel => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
  const hasta = async (f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await p.waitForTimeout(100); } return false; };
  const dice = (sel, re) => hasta(async () => re.test(await texto(sel)));
  const revisada = () => p.waitForFunction(() => { const r = document.getElementById('f-rev'); return r.hidden || r.textContent !== 'Revisando…'; });
  const abrir = async f => { await p.click(`button[data-omitir="${f}"]`); await revisada(); };
  const opcion = async v => { await p.check(`input[name=rango][value=${v}]`); await revisada(); };
  await p.goto(B + 'index.html');
  ok(await hasta(() => p.isVisible('#m-omitidos')), 'Administración ve «Días omitidos» en el inicio');
  await p.click('#m-omitidos');
  await p.waitForSelector('#dias .dia');
  ok(/omitidos\.html$/.test(p.url()), 'y entra a la pantalla');

  // ── Los días con registros ──
  const filaDe = f => p.locator('#dias .dia', { has: p.locator(`button[data-omitir="${f}"]`) });
  let t = await filaDe(ayer).textContent();
  ok(/2 entradas · 1 salida · 1 incidencia/.test(t) && /de 09:00 a 10:00/.test(t) && /CASETA PUNTO 1/.test(t), 'ayer: cuántos, de qué hora a qué hora y con qué cuenta: ' + t.replace(/\s+/g, ' ').trim());
  t = await filaDe(hoy).textContent();
  ok(/· hoy/.test(t) && /de 01:10 a 06:05/.test(t) && /CASETA PUNTO 1 NOCHE, CASETA PUNTO 2/.test(t), 'hoy aparece marcado y con sus cuentas (también la de la madrugada): ' + t.replace(/\s+/g, ' ').trim());
  ok(/No hay días omitidos/.test(await p.textContent('#omitidos')), 'todavía no hay días omitidos');
  await p.screenshot({ path: D + 'omitidos_lista.png', fullPage: true });

  // ── Hoy: sólo hasta ahora ──
  await abrir(hoy);
  ok(await p.isVisible('#f-hoy') && /Hoy se omite sólo hasta ahora \(12:00\): lo que se registre después sí cuenta/.test(await texto('#f-hoy')), 'hoy: avisa que se omite sólo hasta ahora (12:00)');
  const opciones = (await p.$$eval('#f-rango label', l => l.filter(x => x.getClientRects().length).map(x => x.textContent.trim())));
  ok(opciones.join(' | ') === 'Todo el día | Todo el día y el turno de noche de hoy (hasta mañana a las 05:30) | Sólo unas horas', 'CDU: tres formas de omitir: ' + opciones.join(' | '));
  ok(/2 entradas · 0 salidas \(2 personas\), de 00:00 a 12:00/.test(await texto('#f-rev')), 'y dice cuánto, hasta ahora: ' + await texto('#f-rev'));
  await p.click('#b-cancelar');
  ok(await p.isHidden('#f-omitir'), 'Cancelar cierra sin omitir');

  // ── Ayer: antes de omitir dice cuánto, con cada opción ──
  await abrir(ayer);
  ok(await texto('#f-tit') === 'Omitir el ' + diaTxt(ayer) && await p.isHidden('#f-hoy'), 'título: ' + await texto('#f-tit'));
  t = await texto('#f-rev');
  ok(/Se dejarán de contar: 2 entradas · 1 salida · 1 incidencia \(2 personas\), de 00:00 a 23:59/.test(t) && /CASETA PUNTO 1$/.test(t), 'antes de omitir dice cuánto: ' + t);
  // Con su turno de noche: también lo de la madrugada de hoy
  ok(await texto('#txt-noche') === `Todo el día y su turno de noche (hasta las 05:30 del ${diaTxt(hoy)})`, 'la opción del turno de noche dice hasta cuándo: ' + await texto('#txt-noche'));
  await opcion('noche');
  t = await texto('#f-rev');
  ok(t.includes(`Se dejarán de contar: 3 entradas · 1 salida · 1 incidencia (3 personas), del ${diaTxt(ayer)} 00:00 al ${diaTxt(hoy)} a las 05:30.`) && /CASETA PUNTO 1, CASETA PUNTO 1 NOCHE/.test(t) && !/tampoco contará/.test(t),
     'con su turno de noche se suma la entrada de la 01:10 (y nada queda en curso: ya terminó): ' + t);
  ok(await texto('#f-hoy') === `Hasta las 05:30 del ${diaTxt(hoy)}: incluye todo su turno de noche.`, 'y lo explica: ' + await texto('#f-hoy'));
  // Unas horas: la revisión cambia
  await opcion('horas'); await p.fill('#f-desde', '09:15'); await p.fill('#f-hasta', '09:45');
  await p.dispatchEvent('#f-hasta', 'change');
  ok(await dice('#f-rev', /1 entrada · 0 salidas · 1 incidencia \(1 persona\), de 09:15 a 09:45/), 'sólo de 09:15 a 09:45: ' + await texto('#f-rev'));

  // ── Omitir ayer, todo el día: la madrugada de hoy sigue contando ──
  await opcion('dia');
  await p.fill('#f-motivo', 'Pruebas del lector');
  await p.screenshot({ path: D + 'omitidos_form.png', fullPage: true });
  await p.click('#b-omitir');
  ok(await dice('#toast', /3 registros y 1 incidencia ya no cuentan/), 'aviso: ' + await p.textContent('#toast'));
  await dice('#omitidos', /todo el día/);
  t = await texto('#omitidos');
  ok(t.startsWith(diaTxt(ayer) + ' · todo el día Pruebas del lector') && /Omitido por ADMIN/.test(t), 'aparece en «Omitidos ahora»: ' + t.slice(0, 140));
  ok(await p.locator(`button[data-omitir="${ayer}"]`).count() === 0 && /Omitido/.test(await p.locator('#dias .dia.omitido').first().textContent()), 'ayer queda marcado «Omitido», sin botón');
  ok(await entradas() === 2, 'el tablero del cliente ya no cuenta lo de ayer (la entrada de la 01:10 y la de la mañana sí)');
  const ancho = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  ok(ancho, 'en el teléfono no se sale de la pantalla');
  await p.screenshot({ path: D + 'omitidos_hecho.png', fullPage: true });

  // ── Volver a contar ──
  await p.click('button[data-contar]');
  ok(await dice('#toast', /vuelven a contar/) && await dice('#omitidos', /No hay días omitidos/), 'Volver a contar: ' + await p.textContent('#toast'));
  ok(await p.isVisible('#c-hist') && /vuelto a contar por ADMIN/.test(await p.textContent('#historial')), 'queda en el historial');
  ok(await entradas() === 4, 'el tablero vuelve a contar todo');

  // ── Omitir ayer con su turno de noche: hoy empieza limpio, desde las 05:30 ──
  await abrir(ayer); await opcion('noche');
  await p.click('#b-omitir');
  ok(await dice('#toast', /4 registros y 1 incidencia ya no cuentan/), 'con su turno de noche: ' + await p.textContent('#toast'));
  await dice('#omitidos', /turno de noche/);
  t = await texto('#omitidos');
  ok(t.startsWith(`${diaTxt(ayer)} · todo el día y su turno de noche (hasta el ${diaTxt(hoy)} a las 05:30)`) && !/Sigue omitiendo/.test(t), '«Omitidos ahora» lo dice: ' + t.slice(0, 160));
  ok(/Omitido en parte \(1 de 2\)/.test(await filaDe(hoy).textContent()), 'hoy queda «Omitido en parte (1 de 2)»: sólo lo de antes de las 05:30');
  ok(await entradas() === 1, 'el tablero sólo cuenta lo real: la entrada de las 06:05');
  await p.click('button[data-contar]'); await dice('#omitidos', /No hay días omitidos/);

  // Otra fecha sin registros
  await p.fill('#otra-fecha', '2020-01-15'); await p.click('#b-otra');
  ok(await dice('#f-err', /no hay registros/) && await p.isDisabled('#b-omitir'), 'otra fecha sin registros: no hay nada que omitir');
  ok(!p.errores.length, 'sin errores de JavaScript' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── La planta no ──
  ({ ctx, p } = await tel(ses('PLANTA', 'planta')));
  await p.goto(B + 'index.html');
  ok(await hasta(() => p.isVisible('#m-personal')) && await p.isHidden('#m-omitidos'), 'el administrador de la planta no ve «Días omitidos» en su menú');
  await p.goto(B + 'omitidos.html');
  ok(await hasta(() => p.isVisible('#sin-permiso')) && await p.isHidden('#todo'), 'y si abre la dirección: «Sólo Administración AVBA omite días»');
  await ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
