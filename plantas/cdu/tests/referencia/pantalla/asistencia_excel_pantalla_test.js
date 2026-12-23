// Pantalla del control de asistencia: «Cargar Excel» en Colaboradores (la base de altas). Se elige el archivo, se
// revisa (a qué planta va cada hoja, quién es nuevo, qué renglones no se cargan) y se guarda. API real local; el Excel
// tiene la forma del real (una hoja por planta, un bloque por puesto) con personas INVENTADAS.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-altas-'));
const excel = (nombre, hojas) => {
  const ruta = path.join(dir, nombre);
  execSync(`python3 "${path.join(__dirname, 'excel_altas.py')}"`, { input: JSON.stringify({ ruta, hojas }) });
  return { name: nombre, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync(ruta) };
};
const T = t => [null, t, 'NSS', 'N-ALTA ', 'CURP', 'OBERSVACIONES ', 'SEGURO', 'ZAPATO ', 'PLAYERA '];
const p = (n, nombre, nss, num, curp) => [n, nombre, nss, num, curp, null, 'ALTA ', 8, 'M'];
const ALTAS = excel('BASE_DE_ALTAS.xlsx', [
  { nombre: 'PLANTA NORTE ', filas: [
    [], T('CONTROL DE ACCESOS '),
    p(1, 'OCTAVIO RENATO BELTRAN SOLIS ', 12345678901, '007', 'BESO800101HDFLLC01'),
    p(2, 'MARISOL IVONNE CASTRO NAVA', 12345678902, '018', 'CANM850202MDFSVR02'),
    p(3, 'FAUSTO DANIEL OROZCO PINEDA', 12345678903, '415/416', 'OOPF790303HDFRNS03'),
    [4, 'pendiente'], [5],
    T('HSE'),
    p(1, 'HILARIO TOMAS GALVAN ROSAS', 12345678906, '220', 'GARH750606HDFLSL06'),
  ] },
  { nombre: 'LISTA NORTE ', filas: [[], [null, 'CONTROL DE ACCESOS ', 24, 25, 26], [1, 'OCTAVIO RENATO BELTRAN SOLIS ']] },
  { nombre: 'PLANTA SUR', filas: [
    [null, 'CONTROL DE ACCESOS ', 'NSS', 'N EMPLEADO ', 'CURP'],
    p(1, 'ERNESTO FABIAN QUINTERO LUGO', 12345678931, '201', 'QULE800101HDFNGR01'),               // ya está en la plataforma, sin puesto
    p(2, 'ABELARDO JESUS FRANCO MEZA', 12345678909, '0314', 'FAMA810909HDFRZB09'),
  ] },
]);
const texto = async (pg, sel) => (await pg.textContent(sel)).replace(/\s+/g, ' ').trim();

(async () => {
  const SUR = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Sur' })).id;
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '201', nombre: 'ERNESTO FABIAN QUINTERO LUGO', planta_id: SUR, puesto: '' });

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' })); sessionStorage.setItem('ya', '1'); } });
  const pg = await ctx.newPage();
  const errores = []; pg.on('pageerror', e => errores.push(e.message));
  const preguntas = []; pg.on('dialog', d => { preguntas.push(d.message()); d.accept(); });

  await pg.goto(B + 'asistencia.html'); await pg.waitForTimeout(1500);
  await pg.click('#pestanas button[data-v="colab"]'); await pg.waitForTimeout(900);
  ok(await pg.isVisible('#c-excel') && (await texto(pg, '#c-excel')) === 'Cargar Excel' && await pg.isHidden('#c-carga'), 'Colaboradores: botón «Cargar Excel»');

  // ── Se elige el Excel de altas con el botón: primero se revisa ──
  const [elegir] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#c-excel')]);
  await elegir.setFiles(ALTAS); await pg.waitForTimeout(1800);
  ok(await pg.isVisible('#c-carga') && /no se guardan/.test(await texto(pg, '#c-carga .nota')), 'se abre la revisión y dice que el NSS y el CURP no se guardan');
  let t = await texto(pg, '#cg-res');
  ok(/BASE_DE_ALTAS\.xlsx/.test(t) && /Hoja «PLANTA NORTE»\s*4 personas/.test(t) && /Hoja «PLANTA SUR»\s*2 personas/.test(t), 'una hoja por planta, con cuántas personas trae cada una');
  const sel = await pg.$$eval('#cg-res select[data-g]', l => l.map(s => ({ v: s.value, txt: s.options[s.selectedIndex].text, ops: [...s.options].map(o => o.text) })));
  ok(sel.length === 2 && sel[0].v === 'nueva' && sel[0].txt === 'Crear la planta «PLANTA NORTE»' && sel[1].v === String(SUR) && sel[1].txt === 'En «PLANTA SUR» (ya existe)' && sel[1].ops.includes('No cargar') && !sel[1].ops.some(o => /Crear/.test(o)),
     'la hoja nueva propone crear su planta; la que ya existe va a su planta: ' + sel.map(s => s.txt).join(' | '));
  ok(/Hoja «LISTA NORTE»: No se encontró un renglón de títulos/.test(t), 'la hoja de la lista de asistencia se avisa que no se carga');
  ok(/5\s*nuevos\s*1\s*con cambios\s*0\s*sin cambios\s*1\s*no se carga/.test(await texto(pg, '#cg-res .resumen')), 'el resumen: ' + await texto(pg, '#cg-res .resumen'));
  ok(/Hoja «PLANTA NORTE», renglón 6: PENDIENTE — No parece el nombre de una persona/.test(t), 'el renglón que no se carga, con su hoja y su número de renglón de Excel');
  ok(/renglón 5: FAUSTO DANIEL OROZCO PINEDA — El número «415\/416» no es un solo número/.test(t) && /ERNESTO FABIAN QUINTERO LUGO · N\.º 201 — Puesto: \(vacío\) → CONTROL DE ACCESOS/.test(t),
     'lo que hay que revisar (dos números en una celda) y el cambio de quien ya estaba');
  ok(/OCTAVIO RENATO BELTRAN SOLIS · N\.º 007 · PLANTA NORTE · CONTROL DE ACCESOS/.test(t) && /HILARIO TOMAS GALVAN ROSAS · N\.º 220 · PLANTA NORTE · HSE/.test(t) && /FAUSTO DANIEL OROZCO PINEDA · sin número/.test(t),
     'los nuevos con su número, planta y puesto');
  ok(!/12345678|BESO800101|QULE800101/.test(await pg.content()), 'en la pantalla no aparece ningún NSS ni CURP');
  ok((await texto(pg, '#cg-guardar')) === 'Guardar 6 colaboradores' && await pg.isEnabled('#cg-guardar'), 'botón «Guardar 6 colaboradores»');
  ok(sql('SELECT COUNT(*) FROM asis_colaboradores') === '1', 'todavía no se guardó nada');
  await pg.screenshot({ path: D + 'asis_excel_revision.png', fullPage: true });

  // ── Cambiar a qué planta va una hoja vuelve a revisar ──
  await pg.selectOption('#cg-res select[data-g="0"]', '0'); await pg.waitForTimeout(1500);
  ok(/1\s*nuevo\s*1\s*con cambios/.test(await texto(pg, '#cg-res .resumen')) && (await texto(pg, '#cg-guardar')) === 'Guardar 2 colaboradores', '«No cargar» la hoja de PLANTA NORTE: quedan 1 nuevo y 1 con cambios');
  await pg.selectOption('#cg-res select[data-g="0"]', 'nueva'); await pg.waitForTimeout(1500);
  ok((await texto(pg, '#cg-guardar')) === 'Guardar 6 colaboradores', 'y al volver a «Crear la planta», otra vez 6');

  // ── Guardar ──
  await pg.click('#cg-guardar'); await pg.waitForTimeout(2200);
  ok(preguntas.length === 1 && /¿Guardar 6 colaboradores \(5 nuevos, 1 con cambios\)\?/.test(preguntas[0]), 'antes de guardar pregunta: ' + preguntas[0]);
  ok(await pg.isHidden('#c-carga') && /Colaboradores cargados: 5 nuevos, 1 con cambios y 0 sin cambios\. 1 renglón no se cargó/.test(await texto(pg, '#toast')), 'guardado: ' + await texto(pg, '#toast'));
  ok(sql('SELECT COUNT(*) FROM asis_colaboradores WHERE activo = 1') === '6' && sql("SELECT COUNT(*) FROM asis_plantas WHERE nombre = 'PLANTA NORTE' AND activo = 1") === '1'
     && sql("SELECT puesto FROM asis_colaboradores WHERE numero = '201'") === 'CONTROL DE ACCESOS', 'en la base: 6 colaboradores, la planta nueva y el puesto de quien ya estaba');
  t = await texto(pg, '#c-lista');
  ok(/6 colaboradores activos/.test(await texto(pg, '#c-n')) && /OCTAVIO RENATO BELTRAN SOLIS\s*N\.º 007 · PLANTA NORTE · CONTROL DE ACCESOS/.test(t) && /ABELARDO JESUS FRANCO MEZA\s*N\.º 0314 · PLANTA SUR/.test(t), 'la lista de colaboradores ya los trae');
  ok(sql("SELECT GROUP_CONCAT(CONCAT(p.nombre, ':', (SELECT COUNT(*) FROM asis_colaboradores c WHERE c.planta_id = p.id)) ORDER BY p.nombre) FROM asis_plantas p") === 'PLANTA NORTE:4,PLANTA SUR:2',
     'se guardó con las plantas que se vieron en la revisión (4 en la nueva PLANTA NORTE, 2 en PLANTA SUR)');
  await pg.click('#pestanas button[data-v="lista"]'); await pg.waitForTimeout(1500);
  ok(/PLANTA NORTE/.test(await texto(pg, '#v-lista')), 'y en «Pase de lista» ya está la planta nueva');

  // ── El mismo archivo otra vez: nada que guardar; y un archivo que no es una lista ──
  await pg.click('#pestanas button[data-v="colab"]'); await pg.waitForTimeout(900);
  await pg.setInputFiles('#c-archivo', ALTAS); await pg.waitForTimeout(1800);
  ok(/0\s*nuevos\s*0\s*con cambios\s*6\s*sin cambios/.test(await texto(pg, '#cg-res .resumen')) && (await texto(pg, '#cg-guardar')) === 'Nada que guardar' && await pg.isDisabled('#cg-guardar'), 'el mismo Excel otra vez: 6 sin cambios y nada que guardar');
  await pg.setInputFiles('#c-archivo', { name: 'ventas.csv', mimeType: 'text/csv', buffer: Buffer.from('Fecha,Total\n2026-01-01,5\n') }); await pg.waitForTimeout(1500);
  ok(await pg.isVisible('#cg-err') && /No encontré colaboradores/.test(await texto(pg, '#cg-err')) && await pg.isHidden('#cg-guardar'), 'un archivo que no es una lista de personas: ' + await texto(pg, '#cg-err'));
  await pg.click('#cg-cerrar'); await pg.waitForTimeout(200);
  ok(await pg.isHidden('#c-carga'), '«Cancelar» cierra la revisión');

  // ── Una hoja de una planta cerrada: se abre en «Plantas» y al volver la revisión ya lo sabe ──
  const BODEGA = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Bodega' })).id;
  await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: BODEGA, activo: false });
  const CERRADA = { name: 'bodega.csv', mimeType: 'text/csv', buffer: Buffer.from('Nombre,N.º de empleado,Planta\nODILIA ROSA VERA LIRA,504,Bodega\n') };
  await pg.setInputFiles('#c-archivo', CERRADA); await pg.waitForTimeout(1500);
  ok(/La planta «BODEGA» está cerrada/.test(await texto(pg, '#cg-res .hoja .mot')) && await pg.isDisabled('#cg-guardar') && (await pg.inputValue('#cg-res select[data-g="0"]')) === '', 'una planta cerrada: se avisa, hay que elegir y Guardar espera');
  await pg.click('#pestanas button[data-v="plantas"]'); await pg.waitForTimeout(600);
  await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: BODEGA, activo: true });                       // se vuelve a abrir la planta
  await pg.click('#pestanas button[data-v="colab"]'); await pg.waitForTimeout(1800);
  ok(await pg.isVisible('#c-carga') && (await pg.inputValue('#cg-res select[data-g="0"]')) === String(BODEGA) && await pg.isEnabled('#cg-guardar') && (await texto(pg, '#cg-guardar')) === 'Guardar 1 colaborador',
     'al volver de «Plantas» la revisión se actualiza sola: la hoja ya va a su planta y se puede guardar');
  await pg.click('#cg-guardar'); await pg.waitForTimeout(2000);
  ok(await pg.isHidden('#c-carga') && sql("SELECT COUNT(*) FROM asis_colaboradores WHERE numero = '504' AND planta_id = " + BODEGA) === '1' && await pg.isEnabled('#c-excel'), 'y se guarda en la planta reabierta');

  // ── En un teléfono no se desborda a lo ancho (tampoco con un nombre de archivo largo y sin espacios) ──
  await pg.setViewportSize({ width: 390, height: 844 });
  await pg.setInputFiles('#c-archivo', Object.assign({}, ALTAS, { name: 'BASE_DE_ALTAS_ACTUALIZADA_NOVIEMBRE_2026_VERSION_FINAL.xlsx' })); await pg.waitForTimeout(1800);
  ok(await pg.isVisible('#cg-res .resumen') && await pg.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'la revisión cabe en un teléfono (sin desplazamiento a lo ancho)');
  await pg.screenshot({ path: D + 'asis_excel_telefono.png', fullPage: true });
  ok(!errores.length, 'sin errores de JavaScript' + (errores.length ? ': ' + errores.join(' | ') : ''));

  // ── Quien pasa lista no ve la carga ──
  const c2 = await b.newContext({ viewport: { width: 390, height: 844 } });
  await c2.addInitScript(() => localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE' })));
  const p2 = await c2.newPage();
  await p2.goto(B + 'asistencia.html'); await p2.waitForTimeout(1500);
  ok(await p2.isHidden('#c-excel') && await p2.isHidden('#pestanas'), 'quien pasa lista no tiene «Cargar Excel»');
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
