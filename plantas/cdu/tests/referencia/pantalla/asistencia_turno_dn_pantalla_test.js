// El TURNO DE DÍA Y DE NOCHE en pantalla (Control de asistencia; cuidado 37). Pedido del usuario: «vamos a hacer la separación entre
// turno de día y turno de noche. Solo aplica para control de acceso y para médicos. Para hidratación es solo un turno». Nómina ve las
// etiquetas en Colaboradores y filtra por turno; en la ficha el campo «Turno» sólo sale con Control de acceso o Paramédicos (también al
// escribir el puesto) y se guarda; la semana, el pase de lista y los pagos vienen separados por turno (con sus cifras y lo que suma cada
// uno) y se filtran por turno («Todos · ☀ Día · 🌙 Noche · Un solo turno»); al aprobar un registro de Control de acceso hay que elegir el turno (de Hidratación, no). En un teléfono de 390 px nada se sale
// de lado. ATC sin nada de esto. Contra las dos plantas (plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const D0 = dia(dia(hoy, -new Date(hoy + 'T12:00:00Z').getUTCDay()), -7);    // el domingo de la semana pasada
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };

async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 8000 });
  return (await texto(p, '#toast'));
}
const sinScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const colab = (p, nombre) => p.locator('#c-lista .reng', { hasText: nombre });

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente (por la API) ──
    await post(CDU, 'ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const alta = async (nombre, puesto, extra = {}) => (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', Object.assign({ nombre, puesto, planta_id: PL }, extra))).id;
    const RAMIRO = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Control de acceso', { turno: 'D' });
    const LUCIA = await alta('LUCIA MENDEZ RIOS', 'Paramédicos', { turno: 'N' });
    const ERNESTO = await alta('ERNESTO FABIAN QUINTERO LUGO', 'Control de acceso');
    const MARTHA = await alta('MARTHA ISELA GARZA ORTIZ', 'Punto de hidratación');
    const marcas = [];
    for (const cid of [RAMIRO, LUCIA, ERNESTO, MARTHA]) for (let n = 0; n < 7; n++)
      marcas.push({ uid: `turno-pant-${cid}-${n}`, colaborador_id: cid, estado: 'A', fecha: dia(D0, n), capturado: `${hoy} 08:00:00` });
    const mr = await post(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas });
    await post(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Control de acceso', monto: 450, desde: D0 });
    await post(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Paramédicos', monto: 500, desde: D0 });
    await post(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Punto de hidratación', monto: 300, desde: D0 });
    ok(mr.guardadas === 28, 'preparado: cuatro colaboradores con sus días de la semana pasada y sus sueldos');

    // ── Colaboradores: las etiquetas y el filtro ──
    const n = await pagina(b, CDU, NOMINA);
    await n.goto(CDU + 'asistencia.html');
    await n.click('#pestanas button[data-v=colab]');
    await n.waitForSelector('#c-lista .reng');
    ok(await colab(n, 'RAMIRO').locator('[data-etq-turno=D]').count() === 1 && /☀ Día/.test(await colab(n, 'RAMIRO').textContent()), 'Ramiro: «☀ Día»');
    ok(await colab(n, 'LUCIA').locator('[data-etq-turno=N]').count() === 1 && /🌙 Noche/.test(await colab(n, 'LUCIA').textContent()), 'Lucía: «🌙 Noche»');
    ok(await colab(n, 'ERNESTO').locator('[data-etq-turno=S]').count() === 1, 'Ernesto (Control de acceso sin turno todavía): «⚠ Sin turno»');
    ok(await colab(n, 'MARTHA').locator('[data-etq-turno]').count() === 0, 'Martha (Hidratación): un solo turno, sin etiqueta');
    ok(await n.isVisible('#c-turno'), 'el filtro por turno');
    await n.selectOption('#c-turno', 'N');
    ok(await n.locator('#c-lista .reng').count() === 1 && await colab(n, 'LUCIA').count() === 1, 'filtrar «Turno de noche»: sólo Lucía');
    await n.selectOption('#c-turno', 'U');
    ok(await n.locator('#c-lista .reng').count() === 1 && await colab(n, 'MARTHA').count() === 1, '«Un solo turno»: sólo Martha');
    await n.selectOption('#c-turno', '');

    // ── La ficha: el turno sólo con Control de acceso o Paramédicos ──
    await colab(n, 'ERNESTO').locator('button[data-c]').click();
    await n.waitForSelector('#f-colab:not([hidden])');
    ok(await n.isVisible('#fc-campo-turno') && await n.$eval('#fc-turno', s => s.value) === '' && /El primero que le pongas vale para todas las semanas/.test(await texto(n, '#fc-turno-nota')),
       'Ernesto: el campo «Turno», vacío, con su nota: ' + await texto(n, '#fc-turno-nota'));
    await n.selectOption('#fc-turno', 'N');
    await n.screenshot({ path: 'tests/referencia/pantalla/asis_turno_dn_ficha.png' });
    await n.click('#fc-guardar');
    await toast(n, /guardado/);
    await n.waitForFunction(() => { const r = [...document.querySelectorAll('#c-lista .reng')].find(x => x.textContent.includes('ERNESTO')); return r && r.querySelector('[data-etq-turno=N]'); });
    ok(cdu(`SELECT turno FROM asis_turnos WHERE colaborador_id = ${ERNESTO}`) === 'N', 'se guardó: Ernesto de noche (y en la lista, «🌙 Noche»)');
    await colab(n, 'MARTHA').locator('button[data-c]').click();
    await n.waitForSelector('#f-colab:not([hidden])');
    ok(await n.isHidden('#fc-campo-turno'), 'Martha (Hidratación): sin el campo «Turno»');
    await n.fill('#fc-puesto', 'PARAMÉDICA');
    ok(await n.isVisible('#fc-campo-turno'), 'al escribir «PARAMÉDICA» de puesto, el campo aparece');
    await n.fill('#fc-puesto', 'Punto de hidratación');
    ok(await n.isHidden('#fc-campo-turno'), '…y con Hidratación otra vez se va');
    await n.click('#fc-cancelar');

    // ── La semana: separada por turno ──
    await n.click('#pestanas button[data-v=semana]');
    await n.waitForSelector('#s-tabla table');
    await n.click('#s-ant');
    await n.waitForFunction(() => document.querySelectorAll('#s-tabla tr.turno').length >= 3);
    const filas = await n.$$eval('#s-tabla tbody tr:not(.planta)', l => l.map(tr => tr.classList.contains('turno') ? '[' + tr.dataset.trTurno + ']' : tr.querySelector('td.n').textContent.split(' ')[0]));
    ok(filas.join(',') === '[D],RAMIRO,[N],ERNESTO,LUCIA,[U],MARTHA', 'la semana: día, noche, un solo turno: ' + filas.join(','));
    ok(/☀ Turno de día · 1 persona/.test(await texto(n, '#s-tabla tr.turno.D')) && /Un solo turno · 1 persona \(sólo Control de acceso, Paramédicos, Médicos y Supervisores de seguridad/.test(await texto(n, '#s-tabla tr.turno.U')),
       'cada turno con su título: ' + await texto(n, '#s-tabla tr.turno.U'));
    ok(/1\s*☀ Turno de día/.test(await texto(n, '[data-cifra-turno=D]')) && /2\s*🌙 Turno de noche/.test(await texto(n, '[data-cifra-turno=N]')), 'las cifras de cada turno arriba');
    // El filtro por turno (pedido del usuario: «¿Existe alguna manera de filtrar turnos de día y turnos de noche…?»)
    ok(await n.isVisible('#ft-semana') && /Turno:\s*Todos los turnos \(4\)\s*☀ Día \(1\)\s*🌙 Noche \(2\)\s*Un solo turno \(1\)/.test(await texto(n, '#ft-semana')), 'la semana: el filtro por turno: ' + await texto(n, '#ft-semana'));
    await n.click('#ft-semana button[data-t=N]');
    const soloN = await n.$$eval('#s-tabla tbody tr:not(.planta):not(.turno)', l => l.map(tr => tr.querySelector('td.n').textContent.split(' ')[0]));
    ok(soloN.join(',') === 'ERNESTO,LUCIA' && /Sólo el turno de noche: 2 personas/.test(await texto(n, '[data-ft-nota]')), 'filtrar «🌙 Noche»: sólo Ernesto y Lucía, con su nota: ' + await texto(n, '[data-ft-nota]'));
    ok(/Asistieron(\s*2){7}\s*14\s*0/.test(await texto(n, '#s-tabla tfoot')), 'los totales de abajo, sólo de ellos (2 por día, 14 asistencias): ' + await texto(n, '#s-tabla tfoot'));
    ok(await n.getAttribute('#ft-semana button[data-t=N]', 'aria-pressed') === 'true', 'la ficha elegida queda marcada');
    await n.click('#ft-semana button[data-t=""]');
    ok(await n.locator('#s-tabla tbody tr:not(.planta):not(.turno)').count() === 4 && await n.locator('[data-ft-nota]').count() === 0, '«Todos los turnos» vuelve a enseñar a los 4');

    // ── El pase de lista: separado por turno ──
    await n.click('#pestanas button[data-v=lista]');
    await n.waitForSelector('#lista .gturno');
    const pl = await n.$$eval('#lista > *', l => l.map(x => x.classList.contains('gturno') ? '[' + x.dataset.gturno + ']' : (x.querySelector('b') || {}).textContent.split(' ')[0]));
    ok(pl.join(',') === '[D],RAMIRO,[N],ERNESTO,LUCIA,[U],MARTHA', 'el pase de lista: ' + pl.join(','));
    await n.click('#ft-lista button[data-t=D]');
    ok(await n.locator('#lista .col').count() === 1 && /RAMIRO/.test(await texto(n, '#lista')) && /^0\s*Asistieron\s*0\s*No asistieron\s*1\s*Sin marcar/.test(await texto(n, '#cifras')),
       'el pase de lista con «☀ Día»: sólo Ramiro, y las cifras de ese turno: ' + await texto(n, '#cifras'));
    await n.click('#ft-lista button[data-t=""]');
    ok(await n.locator('#lista .col').count() === 4, '…y «Todos los turnos» otra vez');

    // ── Pagos: separados por turno, con lo que suma cada uno ──
    await n.click('#pestanas button[data-v=pagos]');
    await n.waitForFunction(() => document.getElementById('p-sem').textContent && !/Cargando/.test(document.getElementById('pg-lista').textContent));   // esta semana nadie tiene días: «Por pagar» vacía
    await n.click('#p-ant');
    await n.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d) && document.querySelector('#pg-lista .gturno'), dma(D0));
    const pg = await n.$$eval('#pg-lista > *', l => l.map(x => x.classList.contains('gturno') ? '[' + x.dataset.gturno + ']' : x.querySelector('b') ? x.querySelector('b').textContent.split(' ')[0] : '?' + x.className + ':' + x.textContent.slice(0, 60)));
    ok(pg.join(',') === '[D],RAMIRO,[N],ERNESTO,LUCIA,[U],MARTHA', 'los pagos: ' + pg.join(','));
    ok(/2 personas · por pagar \$6,650\.00/.test(await texto(n, '#pg-lista .gturno.N')), 'el turno de noche suma lo de Ernesto y Lucía: ' + await texto(n, '#pg-lista .gturno.N'));
    ok(/\$3,150\.00/.test(await texto(n, '#pg-lista .gturno.D')) && /\$2,100\.00/.test(await texto(n, '#pg-lista .gturno.U')), 'día $3,150.00 y un solo turno $2,100.00');
    ok(/7 días × \$450\.00/.test(await texto(n, '.pago:has(b:text-is("ERNESTO FABIAN QUINTERO LUGO"))')) && /7 días × \$450\.00/.test(await texto(n, '.pago:has(b:text-is("RAMIRO ESTEBAN VILLARREAL DUARTE"))')),
       'el mismo sueldo por día de día y de noche ($450)');
    ok(await n.locator('.pago:has(b:text-is("LUCIA MENDEZ RIOS")) [data-etq-turno=N]').count() === 1, 'la tarjeta dice su turno');
    ok(/\$6,650\.00\s*🌙 Turno de noche \(2\)/.test(await texto(n, '[data-pago-turno=N]')), 'arriba, lo de cada turno: ' + await texto(n, '#p-resumen'));
    await n.click('#ft-pagos button[data-t=N]');
    const pagN = await n.$$eval('#pg-lista .pago b', l => l.filter(b => b.parentElement.classList.contains('t')).map(b => b.textContent.split(' ')[0]));
    ok(pagN.join(',') === 'ERNESTO,LUCIA' && await n.locator('#pg-lista .gturno').count() === 1, 'los pagos con «🌙 Noche»: sólo Ernesto y Lucía');
    await n.click('#p-filtro button[data-f=pag]');
    ok(/Nadie de «🌙 Turno de noche» en «Pagados»/.test(await texto(n, '#pg-lista')) && await n.$eval('#ft-pagos button[data-t=N]', b => b.getAttribute('aria-pressed')) === 'true',
       'se junta con la pestaña «Pagados» (nadie de noche pagado todavía; el filtro se queda en «Noche»)');
    await n.click('#p-filtro button[data-f=pend]');
    await n.click('#ft-pagos button[data-t=""]');
    ok(await n.locator('#pg-lista .pago').count() === 4, '«Todos los turnos»: los 4');
    await n.screenshot({ path: 'tests/referencia/pantalla/asis_turno_dn_pagos.png', fullPage: true });
    // La pestaña Plantas tiene su propia lista (antes Pagos usaba el mismo id y Plantas se quedaba en «Cargando…»)
    await n.click('#pestanas button[data-v=plantas]');
    await n.waitForFunction(() => /CDU/.test(document.getElementById('p-lista').textContent) && !/Cargando/.test(document.getElementById('p-lista').textContent), null, { timeout: 8000 });
    ok(await n.locator('#v-plantas #p-lista').count() === 1 && await n.locator('#v-pagos #pg-lista .gturno').count() === 3, 'Plantas enseña sus plantas y Pagos sigue con lo suyo (cada uno con su lista)');

    // ── Registros: el turno al aprobar Control de acceso (de Hidratación, no) ──
    cdu(`INSERT INTO asis_registros (uid, token, recibido, nombre, estado, consentimiento) VALUES
         ('turno-pant-1', REPEAT('0', 64), NOW(), 'OSCAR IVAN PRUEBA LEAL', 'P', NOW()), ('turno-pant-2', REPEAT('0', 64), NOW() - INTERVAL 1 MINUTE, 'NORA ELENA PRUEBA DIAZ', 'P', NOW())`);
    await n.reload();
    await n.click('#pestanas button[data-v=registros]');
    await n.waitForSelector('.reg button[data-aprobar]');
    const oscar = n.locator('.reg', { hasText: 'OSCAR IVAN PRUEBA LEAL' }), nora = n.locator('.reg', { hasText: 'NORA ELENA PRUEBA DIAZ' });
    ok(await oscar.locator('[data-turno-caja]').isHidden(), 'sin puesto, el turno no se ve');
    await oscar.locator('select[data-puesto-lista]').selectOption('Control de acceso');
    ok(await oscar.locator('[data-turno-caja]').isVisible() && /Turno \(Control de acceso, Supervisores de seguridad y Paramédicos\)/.test(await oscar.locator('[data-turno-caja]').textContent()), 'con Control de acceso: «Turno»');
    await oscar.locator('button[data-aprobar]').click();
    await toast(n, /Elige su turno/);
    ok(((await oscar.locator('select[data-turno-reg]').getAttribute('class')) || '').includes('falta') && cdu("SELECT estado FROM asis_registros WHERE uid = 'turno-pant-1'") === 'P', 'sin turno no se aprueba (la lista en rojo)');
    await oscar.locator('select[data-turno-reg]').selectOption('N');
    await oscar.locator('button[data-aprobar]').click();
    ok(/turno de noche/.test(await toast(n, /Aprobado: OSCAR/)), 'aprobado de noche');
    ok(cdu("SELECT t.turno FROM asis_turnos t JOIN asis_colaboradores c ON c.id = t.colaborador_id WHERE c.nombre = 'OSCAR IVAN PRUEBA LEAL'") === 'N', 'queda de noche en Colaboradores');
    await nora.locator('select[data-puesto-lista]').selectOption('Punto de hidratación');
    ok(await nora.locator('[data-turno-caja]').isHidden(), 'con Hidratación, sin turno');
    await nora.locator('button[data-aprobar]').click();
    ok(!/turno/.test(await toast(n, /Aprobado: NORA/)), 'Hidratación se aprueba sin turno');

    // ── En un teléfono: nada se sale de lado ──
    const t = await pagina(b, CDU, NOMINA, 390);
    await t.goto(CDU + 'asistencia.html');
    await t.click('#pestanas button[data-v=pagos]');
    await t.waitForFunction(() => document.getElementById('p-sem').textContent && !/Cargando/.test(document.getElementById('pg-lista').textContent));
    await t.click('#p-ant');
    await t.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d) && document.querySelector('#pg-lista .gturno'), dma(D0));
    ok(await sinScroll(t), 'teléfono: los pagos separados por turno no se salen de lado');
    await t.screenshot({ path: 'tests/referencia/pantalla/asis_turno_dn_telefono.png', fullPage: true });
    await t.click('#pestanas button[data-v=lista]');
    await t.waitForSelector('#lista .gturno');
    ok(await sinScroll(t), 'teléfono: el pase de lista tampoco');

    // ── ATC: sin turnos ──
    await post(ATC, 'ASIS_PLANTAS', 'tok-nomina');
    const PA = (await post(ATC, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' })).id;
    await post(ATC, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Control de acceso', planta_id: PA });
    const a = await pagina(b, ATC, NOMINA);
    await a.goto(ATC + 'asistencia.html');
    await a.click('#pestanas button[data-v=colab]');
    await a.waitForSelector('#c-lista .reng');
    ok(await a.isHidden('#c-turno') && await a.locator('[data-etq-turno]').count() === 0, 'ATC: Colaboradores sin filtro ni etiquetas de turno');
    ok(await a.isHidden('#ft-lista'), 'ATC: el pase de lista sin el filtro por turno');
    await a.click('#c-lista .reng button[data-c]');
    ok(await a.isHidden('#fc-campo-turno'), 'ATC: la ficha sin «Turno» (aunque sea Control de acceso)');
    await a.click('#pestanas button[data-v=semana]');
    await a.waitForSelector('#s-tabla table');
    ok(await a.locator('#s-tabla tr.turno').count() === 0 && await a.locator('[data-cifra-turno]').count() === 0 && await a.isHidden('#ft-semana'), 'ATC: la semana como antes (sin el filtro)');
    await a.click('#pestanas button[data-v=lista]');
    await a.waitForSelector('#lista .col');
    ok(await a.locator('#lista .gturno').count() === 0, 'ATC: el pase de lista como antes');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
