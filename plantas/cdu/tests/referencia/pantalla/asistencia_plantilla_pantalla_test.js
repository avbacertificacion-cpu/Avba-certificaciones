// Pantalla del control de asistencia: la plantilla de la semana (pestaña Semana). Nómina descarga la plantilla de la semana
// pasada (de domingo a sábado: la semana de la nómina), la llena (A o F por día, bonos y descuentos) y la carga: primero se revisa y luego se guarda;
// la semana enseña los días y los montos. API real local; personas INVENTADAS.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const domingoDe = f => dia(f, -new Date(f + 'T12:00:00Z').getUTCDay());     // la semana de la nómina: de domingo a sábado
const DOMINGO = dia(domingoDe(hoy), -7);
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-plantilla-'));
// Llena la plantilla como lo haría Nómina en Excel (openpyxl): {clave: {columna (título): valor}}
const PY = `
import json, sys, openpyxl
d = json.load(sys.stdin)
wb = openpyxl.load_workbook(d['ruta']); ws = wb['Semana']
tit = next(r for r in range(1, 20) if str(ws.cell(r, 3).value or '').upper().startswith('NOMBRE'))
cols = {str(ws.cell(tit, c).value): c for c in range(1, ws.max_column + 1)}
filas = {str(ws.cell(r, 1).value): r for r in range(tit + 1, ws.max_row + 1) if ws.cell(r, 1).value}
for clave, celdas in d['llenar'].items():
    for col, v in celdas.items(): ws.cell(filas[clave], cols[col]).value = v
wb.save(d['salida'])
`;
const SCRIPT = path.join(dir, 'llenar.py'); fs.writeFileSync(SCRIPT, PY);
const llenar = (ruta, salida, llenarCon) => execSync(`python3 -I "${SCRIPT}"`, { input: JSON.stringify({ ruta, salida, llenar: llenarCon }) });
const texto = async (pg, sel) => (await pg.textContent(sel)).replace(/\s+/g, ' ').trim();
const DIAS = [0, 1, 2, 3, 4, 5, 6].map(i => { const f = dia(DOMINGO, i); return ['DOM', 'LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'][new Date(f + 'T12:00:00Z').getUTCDay()] + ' ' + dma(f); });

(async () => {
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'PLANTA NORTE' })).id;
  const alta = async (numero, nombre, puesto) => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id: NORTE, puesto })).id;
  const R = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONTROL DE ACCESO');
  const L = await alta('102', 'LUCIA MENDEZ RIOS', 'PARAMEDICOS');

  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, timezoneId: 'America/Mexico_City', acceptDownloads: true });
  await ctx.addInitScript(() => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' })); sessionStorage.setItem('ya', '1'); } });
  const pg = await ctx.newPage();
  const errores = []; pg.on('pageerror', e => errores.push(e.message));
  const preguntas = []; pg.on('dialog', d => { preguntas.push(d.message()); d.accept(); });

  await pg.goto(B + 'asistencia.html'); await pg.waitForTimeout(1500);
  await pg.click('#pestanas button[data-v="semana"]'); await pg.waitForTimeout(900);
  ok(await pg.isVisible('#s-plantilla-caja') && /¿Contaste una semana a mano\?/.test(await texto(pg, '#s-plantilla-caja')), 'Semana: «¿Contaste una semana a mano?» con sus dos botones');
  await pg.click('#s-ant'); await pg.waitForTimeout(900);
  ok((await texto(pg, '#s-plantilla-sem')).includes('semana de la nómina del domingo ' + dma(DOMINGO) + ' al sábado ' + dma(dia(DOMINGO, 6))), 'dice de qué semana es la plantilla: ' + await texto(pg, '#s-plantilla-sem'));

  // ── Descargar la plantilla ──
  const [baja] = await Promise.all([pg.waitForEvent('download'), pg.click('#s-plantilla')]);
  const plantilla = path.join(dir, 'plantilla.xlsx');
  await baja.saveAs(plantilla);
  ok(/^ASISTENCIA_PLANTILLA_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.xlsx$/.test(baja.suggestedFilename()) && fs.readFileSync(plantilla).slice(0, 2).toString() === 'PK', 'se descarga la plantilla: ' + baja.suggestedFilename());
  await pg.waitForTimeout(300);
  ok(/Plantilla de la semana del .* con 2 colaboradores\./.test(await texto(pg, '#toast')), 'avisa: ' + await texto(pg, '#toast'));

  // ── La llena: RAMIRO 6 A y el sábado F, con bonos; LUCIA el domingo con una X que no se entiende ──
  const llena = path.join(dir, 'semana llena.xlsx');
  const r = {}; DIAS.forEach((d, i) => { r[d] = i === 6 ? 'F' : 'A'; });
  llenar(plantilla, llena, { [R]: { ...r, 'Bonos ($)': 750, 'Descuentos ($)': 200, 'Concepto (bonos o descuentos)': 'Bono semanal; adelanto de sueldo' },
                             [L]: { [DIAS[0]]: 'X', [DIAS[1]]: 'A', [DIAS[2]]: 'F' } });
  const [elegir] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#s-cargar')]);
  await elegir.setFiles(llena); await pg.waitForTimeout(1800);
  ok(await pg.isVisible('#s-carga'), 'se abre la revisión');
  let t = await texto(pg, '#sc-res');
  ok(t.includes('semana llena.xlsx') && t.includes('Semana del domingo ' + dma(DOMINGO) + ' al sábado ' + dma(dia(DOMINGO, 6))), 'la revisión dice el archivo y la semana');
  ok(/2\s*colaboradores\s*9\s*días cambian\s*7\s*a «asistió»\s*2\s*a «falta»\s*1\s*con bonos o descuentos nuevos/.test(await texto(pg, '#sc-res .resumen')), 'el resumen: ' + await texto(pg, '#sc-res .resumen'));
  ok(/Renglón \d+ · LUCIA MENDEZ RIOS: El DOM \d\d\/\d\d dice «X»: escribe A \(asistió\) o F \(falta\)/.test(t), 'lo que no se entiende, en rojo con su renglón');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE · N\.º 101 — queda con 6 días laborados y 1 falta/.test(t) && /Bonos \$750\.00 · Descuentos \$200\.00 · Bono semanal; adelanto de sueldo/.test(t), 'RAMIRO: 6 días laborados, 1 falta, $750 y $200');
  ok(/LUCIA MENDEZ RIOS · N\.º 102 — queda con 1 día laborado y 1 falta/.test(t), 'LUCIA: 1 día laborado y 1 falta');
  ok(await pg.isVisible('#sc-guardar') && +sql('SELECT COUNT(*) FROM asis_marcas') === 0, 'nada se guarda hasta «Cargar a la semana»');
  await pg.screenshot({ path: path.join(__dirname, 'asis_plantilla_revision.png'), fullPage: true });

  // ── Guardar ──
  await pg.click('#sc-guardar'); await pg.waitForTimeout(2000);
  ok(preguntas.some(p => /¿Cargar la semana del .*\n\n9 días cambian \(7 a «asistió» y 2 a «falta»\) y los bonos o descuentos de 1 colaborador\.\n\n1 no se carga/.test(p)), 'antes de guardar pregunta con lo que cambia');
  ok(/Se cargó la semana del domingo/.test(await texto(pg, '#toast')) && await pg.isHidden('#s-carga'), 'guardado: ' + await texto(pg, '#toast'));
  ok(+sql('SELECT COUNT(*) FROM asis_marcas') === 9 && sql(`SELECT CONCAT(bonos, '|', descuentos) FROM asis_montos WHERE colaborador_id = ${R}`) === '750.00|200.00', '9 días y los montos en la base');
  t = await texto(pg, '#s-tabla');
  ok(/Bonos\s*Desc\./.test(t) && /\$750\.00\s*\$200\.00/.test(t) && /💲 Bono semanal; adelanto de sueldo/.test(t), 'la semana enseña los bonos, los descuentos y su concepto');
  ok(/\$750\.00\s*Bonos\s*\$200\.00\s*Descuentos/.test(await texto(pg, '#s-resumen')), 'y sus totales arriba: ' + await texto(pg, '#s-resumen'));
  const fila = await pg.$$eval('#s-tabla tbody tr', l => l.map(tr => tr.textContent.replace(/\s+/g, ' ')).find(x => x.includes('RAMIRO')));
  ok(/✓✓✓✓✓✓✗\s*6\s*1/.test(fila.replace(/\s+(?=[✓✗])/g, '')), 'RAMIRO: 6 ✓ y 1 ✗ en su renglón');
  await pg.screenshot({ path: path.join(__dirname, 'asis_plantilla_semana.png'), fullPage: true });

  // ── Otra vez el mismo archivo: nada que cargar ──
  const [otra] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#s-cargar')]);
  await otra.setFiles(llena); await pg.waitForTimeout(1500);
  ok(/No hay nada que cargar/.test(await texto(pg, '#sc-res')) && await pg.isHidden('#sc-guardar'), 'el mismo archivo otra vez: no hay nada que cargar');
  await pg.click('#sc-cerrar');

  // ── Local o foráneo (Colaboradores) y el apoyo por día laborado a los foráneos (Semana) ──
  await pg.click('#pestanas button[data-v="colab"]'); await pg.waitForTimeout(900);
  await pg.click(`#c-lista button[data-c="${R}"]`); await pg.waitForTimeout(300);
  ok(await pg.$eval('#fc-origen', s => s.value) === '0' && /Foráneo \(recibe apoyo por día laborado\)/.test(await texto(pg, '#fc-origen')), 'la ficha: «Local o foráneo» (empieza en Local)');
  await pg.selectOption('#fc-origen', '1');
  await pg.click('#fc-guardar'); await pg.waitForTimeout(1200);
  ok(sql(`SELECT foraneo FROM asis_origen WHERE colaborador_id = ${R} ORDER BY id DESC LIMIT 1`) === '1', 'se guarda como foráneo');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE.*Foráneo/.test(await texto(pg, '#c-lista')) && !/LUCIA MENDEZ RIOS[^]*?Foráneo[^]*?Editar[^]*?$/.test(await texto(pg, '#c-lista')), 'la lista dice «Foráneo» junto a su nombre');

  // ── Infonavit y otro descuento en la ficha (el monto es opcional: todavía no se sabe cómo se descuenta) ──
  await pg.click(`#c-lista button[data-c="${R}"]`); await pg.waitForTimeout(300);
  ok(await pg.isVisible('#fc-infonavit') && await pg.isVisible('#fc-otro') && await pg.isHidden('#fc-campo-inf') && await pg.isHidden('#fc-campo-otro'),
     'la ficha: «Tiene Infonavit» y «Otro descuento», apagados y sin sus campos');
  await pg.check('#fc-infonavit');
  ok(await pg.isVisible('#fc-inf-monto') && await pg.evaluate(() => document.activeElement.id) === 'fc-inf-monto', 'al encender Infonavit aparece su monto');
  await pg.fill('#fc-inf-monto', '850.50');
  await pg.check('#fc-otro');
  ok(await pg.isVisible('#fc-otro-concepto') && await pg.isVisible('#fc-otro-monto'), 'al encender «Otro descuento»: de qué es y su monto');
  await pg.click('#fc-guardar'); await pg.waitForTimeout(400);
  ok(/de qué es el otro descuento/.test(await texto(pg, '#fc-err')) && sql(`SELECT COUNT(*) FROM asis_descuentos`) === '0', 'sin decir de qué es no se guarda: ' + await texto(pg, '#fc-err'));
  await pg.fill('#fc-otro-concepto', 'Préstamo de nómina'); await pg.fill('#fc-otro-monto', '300');
  await pg.click('#fc-guardar'); await pg.waitForTimeout(1200);
  ok(sql(`SELECT CONCAT_WS('|', infonavit, infonavit_monto, otro, otro_concepto, otro_monto) FROM asis_descuentos WHERE colaborador_id = ${R} ORDER BY id DESC LIMIT 1`) === '1|850.50|1|Préstamo de nómina|300.00',
     'se guarda: Infonavit $850.50 y préstamo de $300');
  t = await texto(pg, '#c-lista');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE[^]*Infonavit \$850\.50[^]*Descuento: Préstamo de nómina \$300\.00/.test(t), 'la lista dice «Infonavit $850.50» y el descuento');
  await pg.click(`#c-lista button[data-c="${R}"]`); await pg.waitForTimeout(300);
  ok(await pg.isChecked('#fc-infonavit') && await pg.inputValue('#fc-inf-monto') === '850.50' && await pg.inputValue('#fc-otro-concepto') === 'Préstamo de nómina'
     && /Último cambio: \d\d\/\d\d\/\d{4} a las \d\d:\d\d/.test(await texto(pg, '#fc-desc-nota')), 'al volver a abrir su ficha: lo guardado y su último cambio');
  await pg.uncheck('#fc-otro');
  await pg.click('#fc-guardar'); await pg.waitForTimeout(1200);
  ok(sql(`SELECT CONCAT_WS('|', infonavit, otro, otro_concepto, IFNULL(otro_monto, 'NULL')) FROM asis_descuentos WHERE colaborador_id = ${R} ORDER BY id DESC LIMIT 1`) === '1|0||NULL'
     && !/Descuento: Préstamo/.test(await texto(pg, '#c-lista')), 'quitarle el otro descuento (Infonavit se queda)');
  await pg.click('#pestanas button[data-v="semana"]'); await pg.waitForTimeout(1200);
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE Foráneo Infonavit \$850\.50/.test(await texto(pg, '#s-tabla')) && /1\s*Con Infonavit/.test(await texto(pg, '#s-resumen')),
     'Semana: la etiqueta de Infonavit junto a su nombre y «Con Infonavit» arriba');
  ok(/Apoyo a foráneos.*todavía no tiene monto.*Los locales no reciben apoyo/.test(await texto(pg, '#s-apoyo-tx')), 'Semana: «Apoyo a foráneos: todavía no tiene monto»: ' + await texto(pg, '#s-apoyo-tx'));
  await pg.click('#s-apoyo-cambiar');
  ok(/Vale desde la semana del domingo .* en adelante; las semanas anteriores se quedan con el monto que tenían/.test(await texto(pg, '#s-apoyo-nota')), 'dice desde cuándo vale');
  await pg.fill('#s-apoyo-monto', '350');
  await pg.click('#s-apoyo-guardar'); await pg.waitForTimeout(1500);
  ok(/Desde la semana del domingo .*\$350\.00 por día laborado/.test(await texto(pg, '#toast')), 'guardado: ' + await texto(pg, '#toast'));
  ok(/Apoyo a foráneos: \$350\.00 por día laborado/.test(await texto(pg, '#s-apoyo-tx')), 'la caja dice el monto');
  t = await texto(pg, '#s-tabla');
  ok(/Apoyo\s*Bonos\s*Desc\./.test(t) && /RAMIRO ESTEBAN VILLARREAL DUARTE Foráneo/.test(t) && /\$2,100\.00/.test(t), 'la columna «Apoyo»: RAMIRO (foráneo, 6 días) $2,100.00');
  // (el apoyo se cuenta igual con Infonavit: son cosas aparte)
  ok(/1\s*Foráneos\s*\$2,100\.00\s*Apoyo a foráneos/.test(await texto(pg, '#s-resumen')), 'y arriba: 1 foráneo y el apoyo total: ' + await texto(pg, '#s-resumen'));
  await pg.screenshot({ path: path.join(__dirname, 'asis_apoyo_semana.png'), fullPage: true });

  // ── Un teléfono: la revisión no se sale de lado ──
  await pg.setViewportSize({ width: 390, height: 800 }); await pg.waitForTimeout(300);
  const [tel] = await Promise.all([pg.waitForEvent('filechooser'), pg.click('#s-cargar')]);
  llenar(plantilla, path.join(dir, 'otra.xlsx'), { [L]: { [DIAS[3]]: 'A' } });
  await tel.setFiles(path.join(dir, 'otra.xlsx')); await pg.waitForTimeout(1500);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'en un teléfono de 390 px la revisión no se sale de lado');
  await pg.screenshot({ path: path.join(__dirname, 'asis_plantilla_telefono.png'), fullPage: false });
  await pg.click('#sc-cerrar');
  await pg.click('#pestanas button[data-v="colab"]'); await pg.waitForTimeout(900);
  await pg.click(`#c-lista button[data-c="${R}"]`); await pg.waitForTimeout(300);
  await pg.check('#fc-otro'); await pg.waitForTimeout(100);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'en el teléfono la ficha con Infonavit y otro descuento no se sale de lado');
  await (await pg.$('#fc-descuentos')).screenshot({ path: path.join(__dirname, 'asis_infonavit_ficha.png') });

  ok(!errores.length, 'sin errores en la página' + (errores.length ? ': ' + errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
