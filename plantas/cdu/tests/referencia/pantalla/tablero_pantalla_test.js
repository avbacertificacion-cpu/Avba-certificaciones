// Pantalla del tablero (tablero.html) con la API real local y un mes de datos inventados
// (php/sembrar_tablero.php): el cliente entra directo al tablero, cifras, gráficas, periodos,
// «Ver datos», buscar quién está dentro, descargas de Excel y PDF (con las gráficas) y el teléfono.
const { chromium } = require('playwright');
const fs = require('fs');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() - n * 86400e3).toISOString().slice(0, 10);
// De madrugada (antes de las 06:30 de México) los datos sembrados todavía no traen entradas de hoy (empiezan a las 06:00;
// lo de más tarde que «ahora» no se siembra) y, antes de las 05:30, el turno de hoy empezó ayer
const madrugada = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Mexico_City' }).slice(0, 5) < '06:30';

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/Mexico_City', acceptDownloads: true });
  const p = await ctx.newPage();
  const errores = []; p.on('pageerror', e => errores.push(e.message));

  // ── El cliente entra con su contraseña y va directo al tablero ──
  await p.goto(B + 'login.html');
  await p.fill('#usuario', 'cliente'); await p.fill('#password', 'prueba-local');
  await p.click('#f-login button[type=submit]');
  await p.waitForURL(/tablero\.html/); await p.waitForTimeout(1500);
  ok(/tablero\.html$/.test(p.url()), 'el cliente entra directo al tablero');
  ok(/CLIENTE DE PRUEBA · Cliente/.test(await p.textContent('#sub')), 'encabezado: ' + await p.textContent('#sub'));
  ok(await p.getAttribute('[data-p="7"]', 'aria-pressed') === 'true' && /7 días/.test(await p.textContent('#periodo-txt')), 'empieza con los últimos 7 días');
  const kpis = await p.$$eval('.kpi', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(kpis.length === 6 && /^Dentro de la planta ahora \d+/.test(kpis[0]) && /Entradas \d/.test(kpis[1]) && /Incidencias \d/.test(kpis[5]), 'seis cifras: ' + kpis[0] + ' | ' + kpis[1]);
  ok((madrugada ? /^Horas en planta [\d,.]+ Horas hombre hasta ahora \(\d\d:\d\d\) [\d,.]+ h de \d+ (dentro|sin salida)/ : /^Horas en planta [\d,.]+ Horas hombre hasta ahora \(\d\d:\d\d\) [\d,.]+ h de \d+ dentro/).test(kpis[4]),
     'horas en planta: las horas hombre hasta ahora → ' + kpis[4]);
  const graficas = async () => p.$$eval('#v-accesos .graf[data-g]', l => l.filter(c => !c.hidden).map(c => ({ g: c.dataset.g, chart: !!Chart.getChart(c.querySelector('canvas')), vacio: !c.querySelector('.vacio').hidden })));
  let g = await graficas();
  ok(g.length === 6 && g.every(x => x.chart && !x.vacio), 'seis gráficas dibujadas: ' + g.map(x => x.g).join(', '));
  ok(/Máximo en cada hora/.test(await p.textContent('[data-g="ocupacion"] [data-sub]')), 'con 7 días, las personas dentro van hora por hora');
  await p.screenshot({ path: D + 'tab_7dias.png', fullPage: true });

  // ── Periodos ──
  await p.click('[data-p="30"]'); await p.waitForTimeout(1500);
  ok(/30 días/.test(await p.textContent('#periodo-txt')) && /Máximo de cada día/.test(await p.textContent('[data-g="ocupacion"] [data-sub]')), '30 días: el máximo de cada día');
  const e30 = +(await p.textContent('.kpi:nth-child(2) .v')).replace(/\D/g, '');
  await p.click('[data-p="hoy"]'); await p.waitForTimeout(1200);
  g = await graficas();
  ok(!g.some(x => x.g === 'dia') && /1 día/.test(await p.textContent('#periodo-txt')), 'hoy: sin la gráfica por día (la cuenta la de por hora)');
  const eHoy = +(await p.textContent('.kpi:nth-child(2) .v')).replace(/\D/g, '');
  ok(e30 > eHoy && (eHoy > 0 || madrugada), `las entradas cambian con el periodo (30 días ${e30}, hoy ${eHoy}${madrugada ? ': de madrugada todavía no hay entradas de hoy' : ''})`);
  // «Turno de hoy (desde 05:30)»: la pantalla pide las horas del turno (y el Excel y el PDF también)
  const pedidas = [];
  p.on('request', q => { if (/api\/index\.php/.test(q.url())) pedidas.push(q.url() + ' ' + (q.postData() || '')); });
  await p.click('[data-p="turno"]'); await p.waitForTimeout(1500);
  const pTurno = pedidas.filter(u => /action=TABLERO(&|$)/.test(u)).pop() || '';
  ok(/hora_desde=05%3A30|hora_desde=05:30/.test(pTurno) && (madrugada ? /05:30/ : /de las 05:30/).test(await p.textContent('#periodo-txt')),
     'turno de hoy: pide desde las 05:30 → ' + (pTurno.match(/hora_desde=[^&\s]*/) || ['(sin hora)'])[0] + ' · ' + (await p.textContent('#periodo-txt')).trim());
  await p.click('[data-p="hoy"]'); await p.waitForTimeout(1200);
  await p.click('[data-p="otro"]');
  ok(await p.isVisible('#fechas'), '«Otras fechas» muestra desde y hasta');
  await p.fill('#desde', dia(70)); await p.fill('#hasta', dia(60)); await p.click('#fechas button[type=submit]'); await p.waitForTimeout(1200);
  g = await graficas();
  ok(g.every(x => x.vacio) && /Nadie aparece|Sin entradas|Nadie registró/.test(await p.textContent('.rejilla')), 'periodo sin registros: cada gráfica lo dice (sin errores)');
  await p.fill('#desde', dia(200)); await p.click('#fechas button[type=submit]'); await p.waitForTimeout(800);
  ok(/hasta 93 días/.test(await p.textContent('#msg')), 'más de 3 meses: lo avisa');
  await p.fill('#desde', dia(13)); await p.fill('#hasta', dia(0)); await p.click('#fechas button[type=submit]'); await p.waitForTimeout(1300);
  ok(/14 días/.test(await p.textContent('#periodo-txt')) && await p.isHidden('#msg'), 'otras fechas: 14 días');
  await p.reload(); await p.waitForTimeout(1500);
  ok(await p.getAttribute('[data-p="otro"]', 'aria-pressed') === 'true' && /14 días/.test(await p.textContent('#periodo-txt')), 'recuerda el periodo al volver a entrar');

  // ── Ver datos (la tabla de cada gráfica) ──
  await p.click('[data-g="perm"] .ver');
  const filas = await p.$$eval('[data-g="perm"] .tabla-env tbody tr', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(filas.length === 5 && /11 a 13 h \d+/.test(filas.join('|')) && await p.textContent('[data-g="perm"] .ver') === 'Ocultar datos', 'ver datos del tiempo dentro: ' + filas.join(' | '));

  // ── Quién está dentro: buscar ──
  const dentro = await p.$$eval('#t-planta tbody tr', l => l.length);
  const unId = (await p.textContent('#t-planta tbody tr td.id')).trim();
  await p.fill('#buscar-planta', unId.replace(/^0+/, ''));
  const encontrados = await p.$$eval('#t-planta tbody tr td.id', l => l.map(x => x.textContent));
  ok(dentro > 0 && encontrados.length === 1 && encontrados[0] === unId, `buscar por ID sin ceros (${unId}): ${encontrados.length} de ${dentro}`);
  await p.fill('#buscar-planta', 'zzz');
  ok(/Nadie coincide/.test(await p.textContent('#t-planta')), 'búsqueda sin resultados');
  await p.fill('#buscar-planta', '');
  ok((await p.$$eval('#t-incs tbody tr', l => l.length)) > 0, 'incidencias del periodo en lista');
  // Observaciones del periodo (pedido del usuario: verlas en el tablero): las 4 sembradas de hace 1, 3, 5 y 7 días
  const nObs = await p.$$eval('#t-obs tbody tr', l => l.length), tObs = (await p.textContent('#t-obs')).replace(/\s+/g, ' ');
  ok(nObs === 4 && (await p.textContent('#n-obs')).trim() === '4 observaciones · 4 personas' && (await p.$$eval('#obs-res .etq', l => l.length)) === 4 &&
     /Cadena o collar · Reloj/.test(tObs) && /Se los guardó en su casillero/.test(tObs) && /Calzado con casquillo metálico/.test(tObs),
     `observaciones del periodo: ${nObs} en la lista, con cuántas de cada cosa (${(await p.textContent('#obs-res')).replace(/\s+/g, ' ').trim()})`);
  await p.locator('#c-obs').screenshot({ path: D + 'tab_observaciones.png' });

  // ── Descargas ──
  let [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#b-excel')]);
  await d.saveAs(D + 'tablero_pantalla.xlsx');
  ok(/^TABLERO_.*\.xlsx$/.test(d.suggestedFilename()) && fs.readFileSync(D + 'tablero_pantalla.xlsx').slice(0, 2).toString() === 'PK', 'Descargar Excel: ' + d.suggestedFilename());
  const respPdf = p.waitForResponse(r => r.request().method() === 'POST' && /TABLERO_PDF/.test(r.request().postData() || ''));
  [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#b-pdf')]);
  const rp = await (await respPdf).json();
  await d.saveAs(D + 'tablero_pantalla.pdf');
  ok(/\.pdf$/.test(d.suggestedFilename()) && fs.readFileSync(D + 'tablero_pantalla.pdf').slice(0, 4).toString() === '%PDF', 'Descargar PDF: ' + d.suggestedFilename());
  ok(rp.graficas === 6 && rp.paginas >= 2, `el PDF lleva las ${rp.graficas} gráficas (${rp.paginas} páginas)`);
  ok(/Listo: el PDF/.test(await p.textContent('#msg')), 'aviso: ' + await p.textContent('#msg'));
  // El PDF sólo de las incidencias (pedido del usuario: «Necesito poder descargar un pdf con las incidencias»): en su tarjeta, el mismo periodo
  ok(await p.isVisible('#c-incs #b-inc-pdf') && /PDF de incidencias/.test(await p.textContent('#b-inc-pdf')), 'la tarjeta de incidencias trae «📄 PDF de incidencias»');
  const respInc = p.waitForResponse(r => r.request().method() === 'POST' && /TABLERO_INC_PDF/.test(r.request().postData() || ''));
  [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#b-inc-pdf')]);
  const ri = await (await respInc).json(), pedidaInc = JSON.parse((await respInc).request().postData()).payload;
  await d.saveAs(D + 'tablero_incidencias.pdf');
  const nInc = Number((await p.textContent('#n-incs')).replace(/\D/g, ''));
  ok(/^TABLERO_INCIDENCIAS_.*\.pdf$/.test(d.suggestedFilename()) && fs.readFileSync(D + 'tablero_incidencias.pdf').slice(0, 4).toString() === '%PDF' && ri.incidencias + ri.omitidas_avba === nInc,
     `Descargar el PDF de incidencias: ${d.suggestedFilename()} (${ri.incidencias} incidencias + ${ri.omitidas_avba} del personal de AVBA, que no van: las que dice la tarjeta)`);
  ok(pedidaInc.desde === rp.archivo.split('_')[1] && pedidaInc.hasta === rp.archivo.split('_')[2], '…con el mismo periodo que se ve (' + pedidaInc.desde + ' a ' + pedidaInc.hasta + ')');
  ok(/Listo: el PDF de incidencias se está descargando/.test(await p.textContent('#msg')), 'aviso: ' + (await p.textContent('#msg')).trim());
  // También arriba, junto a «Descargar PDF» (el usuario lo buscaba ahí)
  ok(await p.isVisible('.descargas #b-inc-pdf-top') && /Descargar PDF de incidencias/.test(await p.textContent('#b-inc-pdf-top')), 'arriba, junto a «Descargar PDF»: «📄 Descargar PDF de incidencias»');
  const respTop = p.waitForResponse(r => r.request().method() === 'POST' && /TABLERO_INC_PDF/.test(r.request().postData() || ''));
  [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#b-inc-pdf-top')]);
  ok(/^TABLERO_INCIDENCIAS_.*\.pdf$/.test(d.suggestedFilename()) && (await (await respTop).json()).incidencias === ri.incidencias, '…el de arriba baja el mismo PDF: ' + d.suggestedFilename());

  // ── Horario: el reporte de la noche y el del día (las horas de cada día del periodo) ──
  await p.click('[data-p="ayer"]'); await p.waitForTimeout(1300);
  ok(/1 día/.test(await p.textContent('#periodo-txt')) && await p.isVisible('#horario') && await p.getAttribute('[data-h=""]', 'aria-pressed') === 'true',
     '«Ayer»: un día, con el horario a la vista (todo el día)');
  pedidas.length = 0;
  await p.click('[data-h="noche"]'); await p.waitForTimeout(1600);
  const pNoche = pedidas.filter(u => /action=TABLERO(&|$)/.test(u)).pop() || '';
  const txtNoche = (await p.textContent('#periodo-txt')).replace(/\s+/g, ' ');
  ok(/horario=noche/.test(pNoche) && /Turno de noche · .+de las 17:30 a las 05:30 del /.test(txtNoche) && /del día siguiente/.test(await p.textContent('#h-nota')),
     'turno de noche de ayer: ' + txtNoche.trim());
  ok(/Cuadre del turno \(por entrada\)/.test(await p.textContent('#cuadre')) && /Entraron \(de 17:30 a /.test(await p.textContent('#cuadre')) && /Por entrada: cuenta a quien entró/.test(await p.textContent('#cuadre')),
     'su cuadre es por entrada: la gente que entró desde las 17:30');
  const hNoche = await p.evaluate(() => Chart.getChart(document.querySelector('[data-g="hora"] canvas')).data.labels);
  ok(hNoche.length >= 13 && hNoche.length <= 16 && hNoche[0] === '17h' && hNoche[12] === '05h', 'por hora: de las 17 a las 05 (y las horas después en que salió su gente) → ' + hNoche.join(' '));
  let [dh] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#b-excel')]);
  ok(/^TABLERO_(\d{4}-\d{2}-\d{2})_\1_NOCHE_[a-f0-9]{12}\.xlsx$/.test(dh.suggestedFilename()), 'el Excel de la noche lo dice en su nombre: ' + dh.suggestedFilename());
  // Varios días del turno de día: el cuadre de cada turno (cada uno cuadra solo)
  await p.click('[data-p="7"]'); await p.waitForTimeout(300); await p.click('[data-h="dia"]'); await p.waitForTimeout(2000);
  const filasC = await p.$$eval('#cuadre tbody tr:not(.total)', l => l.map(tr => [...tr.querySelectorAll('td.n')].map(td => +td.textContent.replace(/\D/g, ''))));
  ok(/Cuadre de cada turno/.test(await p.textContent('#cuadre')) && filasC.length >= 6 && /turnos, cada uno de las 05:30 a las 17:30/.test(await p.textContent('#periodo-txt')),
     `7 días del turno de día: ${filasC.length} turnos con su cuadre`);
  // Columnas: Entraron | = Salieron | + Siguen dentro | Personas | Salieron: con su salida | (después del fin) | sin salida (reinicio)
  ok(filasC.length && filasC.every(f => f[0] === f[1] + f[2] && f[1] === f[4] + f[6] && f[3] <= f[0]),
     'cada turno cuadra (entraron = salieron + siguen dentro; salieron = con su salida + sin salida; personas ≤ entraron): ' + filasC.map(f => `${f[0]}=${f[1]}(${f[4]}+${f[6]})+${f[2]}·${f[3]}p`).join(' · '));
  const marcasX = await p.evaluate(() => {
    const ch = Chart.getChart(document.querySelector('[data-g="ocupacion"] canvas'));
    return { etq: ch.scales.x.ticks.map(t => t.label).filter(Boolean), huecos: ch.data.datasets[0].data.filter(v => v === null).length };
  });
  ok(marcasX.etq.length === filasC.length && marcasX.etq.every(x => /^(lun|mar|mié|jue|vie|sáb|dom) \d\d\/\d\d$/.test(x)) && marcasX.huecos === filasC.length - 1,
     'personas dentro: la línea se corta entre turnos y cada turno dice su día → ' + marcasX.etq.join(' · '));
  await p.screenshot({ path: D + 'tab_horario.png', fullPage: true });
  // Otro horario (cruza la medianoche)
  await p.click('[data-h="otro"]');
  ok(await p.isVisible('#f-horas'), 'otro horario: pide de qué hora a qué hora');
  await p.fill('#hdesde', '22:00'); await p.fill('#hhasta', '06:00');
  ok(await p.isVisible('#h-sig'), 'si termina antes de la hora de inicio, avisa que es del día siguiente');
  await p.click('#f-horas button[type=submit]'); await p.waitForTimeout(1800);
  ok(/Horario de 22:00 a 06:00 · /.test(await p.textContent('#periodo-txt')), 'otro horario: ' + (await p.textContent('#periodo-txt')).replace(/\s+/g, ' ').trim());
  const respPdfH = p.waitForResponse(r => r.request().method() === 'POST' && /TABLERO_PDF/.test(r.request().postData() || ''));
  [dh] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#b-pdf')]);
  const pidePdf = JSON.parse((await respPdfH).request().postData()).payload;
  ok(pidePdf.horario === 'otro' && pidePdf.horario_de === '22:00' && pidePdf.horario_a === '06:00' && /_2200-0600_[a-f0-9]{12}\.pdf$/.test(dh.suggestedFilename()),
     'el PDF se pide con el mismo horario: ' + dh.suggestedFilename());
  await p.reload(); await p.waitForTimeout(1600);
  ok(await p.getAttribute('[data-h="otro"]', 'aria-pressed') === 'true' && /Horario de 22:00 a 06:00/.test(await p.textContent('#periodo-txt')), 'recuerda el horario al volver a entrar');
  await p.click('[data-p="turno"]'); await p.waitForTimeout(1300);
  ok(await p.isHidden('#horario'), '«Turno de hoy» ya trae sus horas: sin horario');
  await p.click('[data-v="medico"]'); await p.waitForTimeout(1200);
  ok(await p.isHidden('#horario'), 'el servicio médico cuenta días completos: sin horario');
  ok(await p.isHidden('#b-inc-pdf-top'), 'en el servicio médico no sale «Descargar PDF de incidencias»');
  await p.click('[data-v="accesos"]'); await p.waitForTimeout(800);
  // ── Sesión: inicio y fin con fecha y hora (para compartir con la planta el reporte de un turno) ──
  await p.click('[data-p="sesion"]'); await p.waitForTimeout(1500);
  ok(await p.isVisible('#f-sesion') && await p.isHidden('#horario'), 'sesión: pide el inicio y el fin (fecha y hora), sin horario');
  await p.fill('#s-dia1', dia(2)); await p.fill('#s-hora1', '17:30'); await p.fill('#s-dia2', dia(1)); await p.fill('#s-hora2', '05:30');
  pedidas.length = 0;
  await p.click('#f-sesion button[type=submit]'); await p.waitForTimeout(1800);
  const pSes = pedidas.filter(u => /action=TABLERO(&|$)/.test(u)).pop() || '';
  ok(/sesion_desde=/.test(pSes) && /Sesión · del .+ 17:30 al .+ 05:30/.test(await p.textContent('#periodo-txt')) && /Cuadre de la sesión \(por entrada\)/.test(await p.textContent('#cuadre')),
     'sesión de anteayer 17:30 a ayer 05:30: ' + (await p.textContent('#periodo-txt')).replace(/\s+/g, ' ').trim());
  const qs = await p.$$eval('#cuadre .p b', l => l.map(x => +x.textContent.replace(/\D/g, '')));
  ok(qs.length === 4 && qs[0] > 0 && qs[0] === qs[1] + qs[2] + qs[3], 'cuadra: entraron = salieron + siguen dentro + sin salida → ' + qs.join(' · '));
  const kSes = await p.$$eval('.kpi', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(/^Siguen dentro \d+/.test(kSes[0]) && /^Entraron \d+/.test(kSes[1]) && /^Salieron \d+/.test(kSes[2]), 'las cifras dicen «Siguen dentro», «Entraron» y «Salieron»: ' + kSes.slice(0, 3).join(' | '));
  // Las tarjetas cuadran solas (pedido del usuario: «si me dice que hay 0 personas en planta, me dice que entraron 10, pero las salidas
  // no son 10»): entraron = salieron + siguen dentro, y las personas distintas nunca son más que las que entraron
  const nk = (t, re) => +((t.match(re) || [])[1] || '-1').replace(/\D/g, '');
  const [kDen, kEnt, kSal, kPer] = [nk(kSes[0], /^Siguen dentro ([\d,]+)/), nk(kSes[1], /^Entraron ([\d,]+)/), nk(kSes[2], /^Salieron ([\d,]+)/), nk(kSes[3], /^Personas distintas ([\d,]+)/)];
  ok(kEnt > 0 && kEnt === kSal + kDen && kPer >= 1 && kPer <= kEnt && /con su salida registrada/.test(kSes[2]) && /^Personas distintas \d+ Las que entraron/.test(kSes[3]),
     `las tarjetas cuadran: entraron ${kEnt} = salieron ${kSal} + siguen dentro ${kDen}; personas ${kPer} → ${kSes[2]} | ${kSes[3]}`);
  await p.screenshot({ path: D + 'tab_sesion.png', fullPage: true });
  const respSes = p.waitForResponse(r => r.request().method() === 'POST' && /TABLERO_PDF/.test(r.request().postData() || ''));
  [dh] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#b-pdf')]);
  const pideSes = JSON.parse((await respSes).request().postData()).payload;
  ok(pideSes.sesion_desde === dia(2) + ' 17:30' && pideSes.sesion_hasta === dia(1) + ' 05:30' && /_SESION_1730-0530_[a-f0-9]{12}\.pdf$/.test(dh.suggestedFilename()),
     'el PDF de la sesión (para compartirlo con la planta): ' + dh.suggestedFilename());
  await p.fill('#s-hora2', '17:30'); await p.fill('#s-dia2', dia(2));
  await p.click('#f-sesion button[type=submit]'); await p.waitForTimeout(600);
  ok(/después del inicio/.test(await p.textContent('#msg')), 'un fin antes del inicio no se pide: ' + await p.textContent('#msg'));
  await p.reload(); await p.waitForTimeout(1600);
  ok(await p.getAttribute('[data-p="sesion"]', 'aria-pressed') === 'true' && await p.inputValue('#s-hora1') === '17:30' && await p.inputValue('#s-dia2') === dia(1),
     'recuerda la sesión al volver a entrar');
  await p.click('[data-p="7"]'); await p.waitForTimeout(300); await p.click('[data-h=""]'); await p.waitForTimeout(1600);
  ok(/7 días/.test(await p.textContent('#periodo-txt')) && /Cuadre del periodo/.test(await p.textContent('#cuadre')), 'todo el día: como antes');

  // ── Menú del cliente y lo que no le toca ──
  await p.goto(B + 'index.html'); await p.waitForTimeout(800);
  ok(await p.isVisible('#m-tablero') && await p.isHidden('#m-accesos') && await p.isHidden('#m-maqueta') && await p.isHidden('#m-cuentas') && await p.isVisible('#m-pass'),
     'menú del cliente: Tablero y Mi contraseña');
  await p.goto(B + 'accesos.html'); await p.waitForURL(/tablero\.html/);
  ok(/tablero\.html$/.test(p.url()), 'si abre el control de accesos, regresa al tablero');
  ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await ctx.close();

  // ── Administración: Tablero en su menú ──
  const ca = await b.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ca.addInitScript(() => localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' })));
  const pa = await ca.newPage();
  await pa.goto(B + 'index.html'); await pa.waitForTimeout(800);
  ok(await pa.isVisible('#m-tablero') && await pa.isVisible('#m-accesos') && await pa.isVisible('#m-cuentas'), 'Administración: Tablero, Control de accesos y Cuentas');
  await pa.goto(B + 'cuentas.html'); await pa.waitForTimeout(800);
  ok((await pa.$$eval('#c-rol option', l => l.map(o => o.value))).includes('CLIENTE'), 'en Cuentas se puede elegir el perfil Cliente');
  await ca.close();

  // ── En el teléfono ──
  const ct = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ct.addInitScript(() => localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-cliente', rol: 'CLIENTE', usuario: 'cliente', nombre: 'CLIENTE DE PRUEBA' })));
  const pt = await ct.newPage();
  const errT = []; pt.on('pageerror', e => errT.push(e.message));
  await pt.goto(B + 'tablero.html'); await pt.waitForTimeout(1500);
  const ancho = await pt.evaluate(() => document.documentElement.scrollWidth);
  ok(ancho <= 390, 'en el teléfono no se sale de lado (' + ancho + ' px)');
  ok(await pt.isVisible('#b-inc-pdf-top'), 'en el teléfono se ve «Descargar PDF de incidencias» junto a las otras descargas');
  await pt.locator('.descargas').screenshot({ path: D + 'tab_descargas_telefono.png' });
  const etq = await pt.evaluate(() => Chart.getChart(document.querySelector('[data-g="top"] canvas')).data.labels);
  ok(etq.every(x => x.length <= 19), 'nombres cortos en «más horas» para que quepan: ' + etq[0]);
  await pt.screenshot({ path: D + 'tab_telefono.png', fullPage: true });
  ok(!errT.length, 'sin errores de JavaScript (teléfono)' + (errT.length ? ': ' + errT.join(' | ') : ''));
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
