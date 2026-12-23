// La plantilla de la semana en CDU (ASIS_PLANTILLA y ASIS_SEMANA_CARGAR, api/Asistencia.php; cuidado 35) contra la API local. Datos inventados.
// Una semana que se contó a mano: se descarga un Excel, se pone A o F por día (semana corrida de 7 días; la semana de la nómina es de domingo
// a sábado) y bonos o descuentos, y se carga para la nómina; también local o foráneo con su apoyo por día, y el Infonavit y otro descuento de
// la ficha. En CDU cada renglón dice el QR de AVBA de esa persona (o su carnet del cliente, si todavía no lo tiene), lleva la columna Turno (qué
// hace esa columna: api_asistencia_turno_dn_test.mjs) y la hoja es de la planta CDU: la de otra planta no se carga.
// La plantilla se llena aquí con openpyxl (como la llenaría quien la descarga) y, si hay LibreOffice, se revisa que abra y
// que sus fórmulas («Días laborados», «Faltas», «Apoyo») den lo que deben. Las columnas se buscan por su título.
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
const D = 'http://localhost:8794/controlaccesos-cdu/descargar.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const domingoDe = f => dia(f, -new Date(f + 'T12:00:00Z').getUTCDay());     // la semana de la nómina: de domingo a sábado
const DOMINGO = dia(domingoDe(hoy), -7);                    // la semana pasada
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { ...H, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { _http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
const dir = mkdtempSync(join(tmpdir(), 'ca-cdu-plantilla-')), dirPy = mkdtempSync(join(tmpdir(), 'ca-cdu-plantilla-py-'));
process.on('exit', () => [dir, dirPy].forEach(d => rmSync(d, { recursive: true, force: true })));
const subir = async (tok, ruta, modo = 'revisar', extra = {}) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_SEMANA_CARGAR'); fd.append('modo', modo);
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  fd.append('archivo', new Blob([readFileSync(ruta)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'plantilla llena.xlsx');
  const r = await fetch(A, { method: 'POST', headers: { ...H, Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { _http: r.status });
};
// Llena la plantilla con openpyxl: {ruta, salida, celdas: [[renglón de la tabla (por su Clave) | 'nuevo' | '+' (el mismo nuevo), columna (título), valor]], textos: [[celda, texto]]}.
// Regresa {titulos, letras {título: letra de su columna}, tit (el renglón de los títulos), filas {Clave: renglón}, valores {Clave: {título: valor}}, validaciones, arriba}
const PY = `
import json, sys, openpyxl
from openpyxl.utils import get_column_letter
d = json.load(sys.stdin)
wb = openpyxl.load_workbook(d['ruta'])
ws = wb['Semana']
tit = None
for r in range(1, 20):
    if str(ws.cell(r, 3).value or '').upper().startswith('NOMBRE'):
        tit = r; break
cols = {str(ws.cell(tit, c).value): c for c in range(1, ws.max_column + 1)}
filas = {}
for r in range(tit + 1, ws.max_row + 1):
    clave = str(ws.cell(r, 1).value or '')
    if clave: filas[clave] = r
ultimo = ws.max_row
for quien, col, valor in d.get('celdas', []):
    if quien == 'nuevo':
        ultimo += 1; r = ultimo
    elif str(quien).startswith('+'):
        r = ultimo
    else:
        r = filas[str(quien)]
    c = cols[col] if col in cols else int(col)
    ws.cell(r, c).value = valor
for celda, texto in d.get('textos', []):
    ws[celda].value = texto
wb.save(d['salida'])
out = {'titulos': list(cols.keys()), 'letras': {t: get_column_letter(c) for t, c in cols.items()}, 'tit': tit, 'filas': filas,
       'valores': {k: {t: ws.cell(r, c).value for t, c in cols.items()} for k, r in filas.items()},
       'validaciones': [str(v.sqref) + '|' + str(v.formula1) for v in ws.data_validations.dataValidation],
       'arriba': [ws.cell(r, 1).value for r in range(1, tit)]}
print(json.dumps(out, default=str))
`;
const SCRIPT = join(dirPy, 'llenar.py');
writeFileSync(SCRIPT, PY);
const llenar = (ruta, salida, celdas = [], textos = []) => JSON.parse(execSync(`python3 -I "${SCRIPT}"`, { input: JSON.stringify({ ruta, salida, celdas, textos }) }).toString());
const bajar = async (url, tok) => {
  const r = await fetch('http://localhost:8794/controlaccesos-cdu/' + url + '&token=' + encodeURIComponent(tok));
  return { http: r.status, datos: Buffer.from(await r.arrayBuffer()) };
};
// Abre la plantilla en LibreOffice y regresa, calculado, el renglón de quien se diga: {título: valor}. null: no hay LibreOffice
const calculada = (nombre, quien) => {
  if (!existsSync('/usr/bin/soffice')) return null;
  execSync(`cd "${dir}" && rm -f ${nombre}*.csv && soffice -env:UserInstallation=file://${dirPy}/lo --headless --convert-to csv:"Text - txt - csv (StarCalc)":44,34,76,1,,0,false,true,false,false,false,-1 ${nombre}.xlsx >/dev/null 2>&1`, { timeout: 90000 });
  const f = existsSync(join(dir, nombre + '-Semana.csv')) ? join(dir, nombre + '-Semana.csv') : join(dir, nombre + '.csv');
  const l = (existsSync(f) ? readFileSync(f, 'utf8') : '').split('\n').map(r => r.split(','));
  const tit = l.find(r => /^Clave/.test(r[0])) || [], fila = l.find(r => r.includes(quien)) || [];
  return Object.fromEntries(tit.map((t, i) => [t, fila[i]]));
};
const tituloDia = (f) => ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'][(new Date(f + 'T12:00:00Z').getUTCDay() + 6) % 7] + ' ' + f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);

(async () => {
  const D0 = DOMINGO, D1 = dia(DOMINGO, 1), D6 = dia(DOMINGO, 6);
  // ── Plantas y colaboradores (dados de alta HOY: la plantilla de la semana pasada también los trae) ──
  const CDU = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
  const OFI = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'OFICINA' })).id;
  const alta = async (numero, nombre, planta_id, puesto = '') => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id, puesto })).id;
  const N1 = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', CDU, 'Control de acceso');
  const N2 = await alta('102', 'LUCIA MENDEZ RIOS', CDU, 'Paramédicos');
  // ERNESTO llegó por el Excel de altas: todavía no tiene su QR de AVBA; checa con su carnet del cliente
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: 'AVBA-0201', nombre: 'ERNESTO FABIAN QUINTERO LUGO', empresa: 'AVBA INSPECTIONS' });
  const altas = new FormData();
  altas.append('action', 'ASIS_IMPORTAR'); altas.append('modo', 'aplicar');
  altas.append('archivo', new Blob(['NOMBRE,N-ALTA,PUESTO,PLANTA\nERNESTO FABIAN QUINTERO LUGO,201,Punto de hidratación,OFICINA\n'], { type: 'text/csv' }), 'altas.csv');
  await fetch(A, { method: 'POST', headers: { ...H, Authorization: 'Bearer tok-nomina' }, body: altas });
  const S1 = +sql("SELECT IFNULL(MAX(id), 0) FROM asis_colaboradores WHERE numero = '201'");
  const lig = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: S1, clave: '201' }] });
  ok(CDU && OFI && N1 && N2 && S1 && lig.ligadas === 1, 'dos plantas y tres colaboradores (dos con su QR de AVBA y uno todavía con su carnet del cliente)');
  // Lo que ya sabe el sistema: LUCIA con falta el domingo (pase de lista)
  let r = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'plantilla-0001', colaborador_id: N2, estado: 'F', fecha: D0, capturado: `${hoy} 09:00:00` }] });
  ok(r.status === 'success' && r.guardadas === 1, 'LUCIA ya tenía «No asistió» el domingo de la semana pasada');

  // ── Quién puede ──
  r = await post('ASIS_PLANTILLA', 'tok-lista1', { desde: D0 });
  ok(r._http === 403, 'quien pasa lista no descarga la plantilla');
  r = await get('ASIS_PLANTILLA', 'tok-nomina', { desde: D0 });
  ok(r._http === 405, 'la plantilla se pide por POST');
  r = await post('ASIS_PLANTILLA', 'tok-cliente', { desde: D0 });
  ok(r._http === 403 || r.status === 'error', 'el cliente no: ' + r.message);

  // ── La plantilla: siempre de domingo a sábado (la semana de la nómina) ──
  r = await post('ASIS_PLANTILLA', 'tok-nomina', { desde: dia(D0, 3), planta_id: 0 });
  ok(r.status === 'success' && r.desde === D0 && r.hasta === D6 && r.personas === 3, `plantilla de la semana pasada (pedida desde el miércoles): ${r.desde} a ${r.hasta}, ${r.personas} personas`);
  ok(/^ASISTENCIA_PLANTILLA_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.xlsx$/.test(r.archivo), 'el archivo: ' + r.archivo);
  let b = await bajar(r.url, 'tok-nomina');
  ok(b.http === 200 && b.datos.slice(0, 2).toString() === 'PK', 'Nómina la descarga (.xlsx)');
  ok((await bajar(r.url, 'tok-lista1')).http === 403, 'quien pasa lista no la descarga');
  const PLANTILLA = join(dir, 'plantilla.xlsx');
  writeFileSync(PLANTILLA, b.datos);
  let x = llenar(PLANTILLA, join(dir, 'sin-cambios.xlsx'));
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map(i => tituloDia(dia(D0, i)));
  ok(JSON.stringify(x.titulos) === JSON.stringify(['Clave (no la cambies)', 'N.º', 'Nombre', 'Puesto', 'Turno', 'Planta', 'QR o credencial', ...DIAS, 'Días laborados', 'Faltas', 'Local o foráneo', 'Bonos ($)', 'Descuentos ($)', 'Concepto (bonos o descuentos)']),
     'los títulos: ' + x.titulos.join(' | '));
  ok(Object.keys(x.filas).length === 3 && x.filas[N1] && x.filas[N2] && x.filas[S1], 'un renglón por colaborador, con su Clave');
  ok(x.valores[N1]['QR o credencial'] === 'QR AVBA 90001' && x.valores[N2]['QR o credencial'] === 'QR AVBA 90002' && x.valores[S1]['QR o credencial'] === '00201',
     'cada quien con su QR de AVBA; ERNESTO, que todavía no lo tiene, con su carnet del cliente: ' + [N1, N2, S1].map(c => x.valores[c]['QR o credencial']).join(', '));
  ok(x.valores[N2][DIAS[0]] === 'F' && x.valores[N2][DIAS[1]] === null && x.valores[N1][DIAS[0]] === null, 'lo que ya sabía el sistema viene escrito (la F de LUCIA el domingo)');
  const cuentaDias = que => `=COUNTIF(${x.letras[DIAS[0]]}${x.filas[N1]}:${x.letras[DIAS[6]]}${x.filas[N1]},"${que}")`;
  ok(x.valores[N1]['Días laborados'] === cuentaDias('A') && x.valores[N1]['Faltas'] === cuentaDias('F'), 'Días laborados y Faltas con fórmula, del domingo al sábado: ' + x.valores[N1]['Días laborados']);
  const listaDe = t => (x.validaciones.find(v => new RegExp('^' + x.letras[t] + '\\d').test(v)) || '|').split('|')[1];
  ok(DIAS.every(d => listaDe(d) === '"A,F"') && listaDe('Local o foráneo') === '"LOCAL,FORÁNEO"', 'cada día con su lista para elegir A o F (y «Local o foráneo» con la suya)');
  ok(x.arriba.some(t => /Semana de la nómina del domingo \d\d\/\d\d\/\d{4} al sábado/.test(t || '')) && x.arriba.some(t => /control de accesos de la planta CDU$/.test(t || '')), 'arriba: la semana y la planta');
  // ¿Abre en una hoja de cálculo de verdad y sus fórmulas dan?
  let calc = calculada('plantilla', 'LUCIA MENDEZ RIOS');
  if (calc) ok(calc['Días laborados'] === '0' && calc['Faltas'] === '1', `LibreOffice la abre y calcula: LUCIA, 0 días laborados y 1 falta (${calc['Días laborados']} y ${calc['Faltas']})`);
  else console.log('(sin LibreOffice: no se revisan las fórmulas)');

  // ── Cargarla sin cambios: nada que cargar ──
  r = await subir('tok-nomina', join(dir, 'sin-cambios.xlsx'));
  ok(r.status === 'success' && r.cuenta.marcas === 0 && r.cuenta.iguales === 1 && r.total_cambios === 0, 'sin cambios: nada que cargar (la F de LUCIA ya estaba)');
  r = await subir('tok-nomina', join(dir, 'sin-cambios.xlsx'), 'aplicar');
  ok(r.status === 'error' && /No hay nada que cargar/.test(r.message), r.message);

  // ── Llena: RAMIRO toda la semana con A y el domingo F (y bonos); LUCIA de martes a domingo A; ERNESTO con lo que no se entiende ──
  const llena = join(dir, 'llena.xlsx');
  const celdas = [];
  DIAS.forEach((d, i) => celdas.push([N1, d, i === 6 ? 'F' : 'A']));
  DIAS.slice(1).forEach(d => celdas.push([N2, d, 'A']));
  celdas.push([S1, DIAS[0], 'X'], [S1, DIAS[1], 'a'], [S1, DIAS[2], 'Falta']);
  celdas.push([N1, 'Bonos ($)', 500], [N1, 'Descuentos ($)', '$120.50'], [N1, 'Concepto (bonos o descuentos)', 'Bono de puntualidad; préstamo']);
  celdas.push([S1, 'Bonos ($)', 'abc']);
  celdas.push(['nuevo', 'Nombre', 'PERSONA QUE NO EXISTE'], ['+', DIAS[0], 'A']);                       // no está en Colaboradores
  celdas.push(['nuevo', 'Clave (no la cambies)', String(S1)], ['+', 'Nombre', 'OTRA PERSONA INVENTADA'], ['+', DIAS[0], 'A']);   // la clave de otro
  llenar(PLANTILLA, llena, celdas);
  const antes = +sql('SELECT COUNT(*) FROM asis_marcas');
  r = await subir('tok-nomina', llena);
  ok(r.status === 'success' && r.desde === D0 && r.hasta === D6, 'revisión de la semana ' + r.desde);
  ok(r.cuenta.personas === 3 && r.cuenta.marcas === 7 + 6 + 2 && r.cuenta.asistencias === 6 + 6 + 1 && r.cuenta.faltas === 2, `cambian ${r.cuenta.marcas} días (${r.cuenta.asistencias} A y ${r.cuenta.faltas} F) de 3 personas`);
  ok(r.cuenta.montos === 1, 'los bonos y descuentos de RAMIRO (los de ERNESTO no se entienden)');
  const txt = r.problemas.map(p => p.motivo).join(' / ');
  ok(/dice «X»: escribe A \(asistió\) o F \(falta\)/.test(txt), 'la X no se entiende: ese día no se carga');
  ok(/«abc» no es una cantidad en pesos/.test(txt), 'los bonos «abc» no se entienden');
  ok(/No está en Colaboradores/.test(txt), 'quien no está en Colaboradores no se carga');
  ok(/es de ERNESTO FABIAN QUINTERO LUGO, no de OTRA PERSONA INVENTADA/.test(txt), 'una Clave con el nombre de otra persona no se carga');
  const ram = r.cambios.find(c => c.id === N1);
  ok(ram && ram.quedan.A === 6 && ram.quedan.F === 1 && ram.montos && ram.montos.ahora.bonos === 500 && ram.montos.ahora.descuentos === 120.5, 'RAMIRO: quedan 6 asistencias, 1 falta, $500 de bonos y $120.50 de descuentos');
  const luc = r.cambios.find(c => c.id === N2);
  ok(luc && luc.quedan.A === 6 && luc.quedan.F === 1 && luc.dias.length === 6, 'LUCIA: su F del domingo se queda (en la plantilla) y 6 asistencias');
  ok(+sql('SELECT COUNT(*) FROM asis_marcas') === antes && +sql('SELECT COUNT(*) FROM asis_montos') === 0, 'revisar no guarda nada');

  // ── Guardar ──
  r = await subir('tok-nomina', llena, 'aplicar');
  ok(r.status === 'success' && r.aplicado && /Se cargó la semana del domingo \d\d\/\d\d\/\d{4} al sábado \d\d\/\d\d\/\d{4}: 15 días \(13 asistencias y 2 faltas\) y los bonos o descuentos de 1 colaborador\./.test(r.message), r.message);
  ok(+sql('SELECT COUNT(*) FROM asis_marcas') === antes + 15, '15 marcas nuevas');
  ok(sql(`SELECT COUNT(*) FROM asis_marcas WHERE usuario_nombre LIKE '%(plantilla de la semana)%' AND uid LIKE 'xls-%'`) === '15', 'cada una dice que salió de la plantilla');
  ok(sql(`SELECT CONCAT(bonos, '|', descuentos, '|', concepto) FROM asis_montos WHERE colaborador_id = ${N1} AND semana = '${D0}'`) === '500.00|120.50|Bono de puntualidad; préstamo', 'los montos de RAMIRO guardados para la semana del domingo ' + D0);
  ok(sql(`SELECT planta_id FROM asis_marcas WHERE colaborador_id = ${S1} AND uid LIKE 'xls-%' LIMIT 1`) === String(OFI), 'la marca va en la planta de esa persona');
  // La semana lo dice
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: D0 });
  const sem = id => r.colaboradores.find(c => c.id === id) || {};
  ok(sem(N1).asistencias === 6 && sem(N1).faltas === 1 && sem(N1).bonos === 500 && sem(N1).descuentos === 120.5 && /puntualidad/.test(sem(N1).concepto), 'Semana: RAMIRO 6 asistencias, 1 falta, $500 y $120.50');
  ok(sem(N2).asistencias === 6 && sem(N2).faltas === 1 && sem(N2).bonos === null, 'Semana: LUCIA 6 y 1, sin montos');
  ok(sem(S1).asistencias === 1 && sem(S1).faltas === 1, 'Semana: ERNESTO, el martes A («a») y el miércoles F («Falta»)');
  ok(r.con_montos === true && r.hay_montos === true && r.totales.bonos === 500 && r.totales.descuentos === 120.5, 'Semana: los totales de bonos y descuentos');
  const r2 = await get('ASIS_SEMANA', 'tok-nomina', { desde: dia(D0, 2) });
  ok(r2.con_montos === false && (r2.colaboradores.find(c => c.id === N1) || {}).bonos === null, 'con la semana desde otro día no se mezclan los montos');
  // Otra vez el mismo archivo: ya no hay nada
  r = await subir('tok-nomina', llena, 'aplicar');
  ok(r.status === 'error' && /No hay nada que cargar/.test(r.message), 'el mismo archivo otra vez: ' + r.message);
  // El Excel de la semana trae los montos
  r = await post('ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: D0 });
  b = await bajar(r.url, 'tok-nomina');
  writeFileSync(join(dir, 'semana.xlsx'), b.datos);
  const tSem = execSync(`python3 -I -c "import openpyxl,sys; ws=openpyxl.load_workbook(sys.argv[1])['Semana']; print([c.value for c in ws[5]][-3:]); print([[c.value for c in r][-3:] for r in ws.iter_rows(min_row=6) if 'RAMIRO' in str(r[1].value)])" "${join(dir, 'semana.xlsx')}"`).toString();
  ok(/'Bonos \(\$\)', 'Descuentos \(\$\)', 'Concepto'/.test(tSem) && /500, 120\.5, 'Bono de puntualidad/.test(tSem), 'el Excel de la semana trae Bonos, Descuentos y Concepto');
  // La plantilla nueva ya trae lo cargado
  r = await post('ASIS_PLANTILLA', 'tok-nomina', { desde: D0, planta_id: CDU });
  writeFileSync(join(dir, 'plantilla2.xlsx'), (await bajar(r.url, 'tok-nomina')).datos);
  x = llenar(join(dir, 'plantilla2.xlsx'), join(dir, 'plantilla2b.xlsx'));
  ok(r.personas === 2 && !x.filas[S1] && DIAS.map(d => x.valores[N1][d]).join('') === 'AAAAAAF' && x.valores[N1]['Local o foráneo'] === 'LOCAL' && x.valores[N1]['Bonos ($)'] === 500 && x.valores[N1]['Descuentos ($)'] === 120.5,
     'la plantilla de la planta CDU ya trae lo cargado (y sólo su gente)');
  // Un monto en 0 lo quita; en blanco no cambia
  llenar(join(dir, 'plantilla2.xlsx'), join(dir, 'cero.xlsx'), [[N1, 'Bonos ($)', 0]]);
  r = await subir('tok-nomina', join(dir, 'cero.xlsx'), 'aplicar');
  ok(r.status === 'success' && r.cuenta.montos === 1 && r.cuenta.marcas === 0, 'bonos en 0: ' + r.message);
  ok(sql(`SELECT CONCAT(bonos, '|', descuentos) FROM asis_montos WHERE colaborador_id = ${N1} ORDER BY id DESC LIMIT 1`) === '0.00|120.50', 'los bonos quedan en 0 y los descuentos como estaban');

  // ── Lo que no se carga ──
  const renglonPlanta = x.arriba.findIndex(t => /control de accesos de la planta CDU$/.test(t || '')) + 1;
  llenar(PLANTILLA, join(dir, 'otra-planta.xlsx'), [[N1, DIAS[0], 'F']], [['A' + renglonPlanta, 'Generada el 01/12/2026 10:00 por ALGUIEN · control de accesos de la planta ATC']]);
  r = await subir('tok-nomina', join(dir, 'otra-planta.xlsx'), 'aplicar');
  ok(renglonPlanta > 0 && r.status === 'error' && /es del control de accesos de la planta ATC y aquí es la planta CDU/.test(r.message) && r.cuenta === undefined, 'una plantilla de otra planta no se carga: ' + r.message);
  // Una semana que todavía no llega: nada de lo escrito se carga
  const prox = dia(domingoDe(hoy), 7);
  const fut = [0, 1, 2, 3, 4, 5, 6].map(i => tituloDia(dia(prox, i)));
  llenar(PLANTILLA, join(dir, 'futura.xlsx'), [[N1, DIAS[0], 'A']], DIAS.map((d, i) => [x.letras[d] + x.tit, fut[i]]));
  r = await subir('tok-nomina', join(dir, 'futura.xlsx'));
  ok(r.status === 'success' && r.cuenta.marcas === 0 && /todavía no llega/.test(r.problemas.map(p => p.motivo).join(' ')), 'un día que todavía no llega no se carga');
  r = await post('ASIS_PLANTILLA', 'tok-nomina', { desde: prox });
  ok(r.status === 'error' && /todavía no empieza/.test(r.message), 'la plantilla de una semana que no empieza: ' + r.message);
  // Sin la tabla
  writeFileSync(join(dir, 'otro.csv'), 'algo,otra cosa\n1,2\n');
  const fd = new FormData(); fd.append('action', 'ASIS_SEMANA_CARGAR'); fd.append('modo', 'revisar'); fd.append('archivo', new Blob([readFileSync(join(dir, 'otro.csv'))]), 'otro.csv');
  r = await (await fetch(A, { method: 'POST', headers: { ...H, Authorization: 'Bearer tok-nomina' }, body: fd })).json();
  ok(r.status === 'error' && /No encontré la tabla de la plantilla/.test(r.message), 'un archivo que no es la plantilla: ' + r.message);
  // Quien pasa lista y la vista previa: no cargan
  r = await subir('tok-lista1', llena);
  ok(r._http === 403, 'quien pasa lista no carga la plantilla');
  const idLista = sql(`SELECT id FROM usuarios WHERE usuario = 'lista1'`);
  r = await subir('tok-nomina', llena, 'revisar', { como: idLista });
  ok(r.status === 'error' && /Vista previa/.test(r.message), 'en la vista previa no se carga: ' + r.message);
  // ── Local o foráneo y el apoyo por día laborado a los foráneos (los locales no reciben) ──
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, foraneo: 1 });
  ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', foraneo, origen) FROM asis_origen WHERE colaborador_id = ${N1} ORDER BY id DESC LIMIT 1`) === '1|colaborador', 'RAMIRO pasa a foráneo desde su ficha');
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  ok(r.colaboradores.find(c => c.id === N1).foraneo === true && r.colaboradores.find(c => c.id === N2).foraneo === false, 'Colaboradores dice quién es foráneo (sin marcar: local)');
  r = await post('ASIS_APOYO_GUARDAR', 'tok-lista1', { monto: 350, desde: D0 });
  ok(r._http === 403, 'quien pasa lista no pone el apoyo');
  r = await post('ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 'abc', desde: D0 });
  ok(r.status === 'error' && /apoyo por día en pesos/.test(r.message), 'un monto que no es número no se guarda');
  r = await post('ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: '$350', desde: dia(D0, 3) });
  ok(r.status === 'success' && r.apoyo.desde === D0 && r.apoyo.monto === 350 && /Desde la semana del domingo .*\$350\.00 por día laborado/.test(r.message), 'el apoyo: $350 por día desde la semana del domingo ' + D0 + ': ' + r.message);
  r = await post('ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 400, desde: dia(D0, 7) });
  ok(r.status === 'success' && r.apoyo.desde === dia(D0, 7), 'desde la semana siguiente, $400');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: D0 });
  const s2 = id => r.colaboradores.find(c => c.id === id) || {};
  ok(r.apoyo.monto === 350 && s2(N1).foraneo === true && s2(N1).apoyo === 6 * 350 && s2(N2).apoyo === null && r.totales.apoyo === 2100 && r.totales.foraneos === 1,
     'Semana: RAMIRO (foráneo, 6 días) $2,100 de apoyo; LUCIA (local), nada; la semana siguiente no cambia ésta');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: dia(D0, -7) });
  ok(r.apoyo === null && (r.colaboradores.find(c => c.id === N1) || { apoyo: null }).apoyo === null, 'antes del primer monto no hay apoyo');
  // La plantilla trae «Local o foráneo» y el apoyo con su fórmula
  r = await post('ASIS_PLANTILLA', 'tok-nomina', { desde: D0, planta_id: CDU });
  writeFileSync(join(dir, 'plantilla3.xlsx'), (await bajar(r.url, 'tok-nomina')).datos);
  x = llenar(join(dir, 'plantilla3.xlsx'), join(dir, 'plantilla3b.xlsx'));
  const celda = t => x.letras[t] + x.filas[N1];
  ok(x.titulos.slice(x.titulos.indexOf(DIAS[6]) + 1).join('|') === 'Días laborados|Faltas|Local o foráneo|Apoyo ($)|Bonos ($)|Descuentos ($)|Concepto (bonos o descuentos)' && x.valores[N1]['Local o foráneo'] === 'FORÁNEO' && x.valores[N2]['Local o foráneo'] === 'LOCAL'
     && x.valores[N1]['Apoyo ($)'] === `=IF(LEFT(UPPER(${celda('Local o foráneo')}),1)="F",${celda('Días laborados')}*350,0)`, 'la plantilla: «Local o foráneo» y «Apoyo ($)» con su fórmula: ' + x.valores[N1]['Apoyo ($)']);
  ok(x.validaciones.some(v => v.endsWith('"LOCAL,FORÁNEO"')) && x.arriba.some(t => /Apoyo a foráneos: \$350\.00 por día laborado/.test(t || '')), 'con su lista LOCAL/FORÁNEO y el monto arriba');
  calc = calculada('plantilla3', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  if (calc) ok(calc['Apoyo ($)'] === '2100', 'LibreOffice calcula el apoyo de RAMIRO: 6 × $350 = ' + calc['Apoyo ($)']);
  // Cargar: LUCIA pasa a foráneo; un valor que no se entiende
  const celdas2 = [[N2, 'Local o foráneo', 'Foráneo'], [N1, 'Local o foráneo', 'quizá']];
  llenar(join(dir, 'plantilla3.xlsx'), join(dir, 'origen.xlsx'), celdas2);
  r = await subir('tok-nomina', join(dir, 'origen.xlsx'));
  const lu = r.cambios.find(c => c.id === N2);
  ok(r.cuenta.origen === 1 && lu && lu.origen.antes === false && lu.origen.ahora === true && lu.apoyo === 6 * 350, 'revisión: LUCIA, local → foráneo, con su apoyo de $2,100');
  ok(/Local o foráneo: «quizá» no se entiende/.test(r.problemas.map(p => p.motivo).join(' ')), 'lo que no se entiende se avisa');
  r = await subir('tok-nomina', join(dir, 'origen.xlsx'), 'aplicar');
  ok(r.aplicado && /si es local o foráneo de 1 colaborador/.test(r.message) && sql(`SELECT CONCAT_WS('|', foraneo, origen) FROM asis_origen WHERE colaborador_id = ${N2} ORDER BY id DESC LIMIT 1`) === '1|plantilla', 'guardado: ' + r.message);
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: D0 });
  ok(r.totales.apoyo === 4200 && r.totales.foraneos === 2, 'la semana: dos foráneos, $4,200 de apoyo');
  r = await post('ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: D0 });
  writeFileSync(join(dir, 'semana2.xlsx'), (await bajar(r.url, 'tok-nomina')).datos);
  const tSem2 = execSync(`python3 -I -c "import openpyxl,sys; ws=openpyxl.load_workbook(sys.argv[1])['Semana']; c=[x.value for x in ws[5]]; print(c); print([[x.value for x in r] for r in ws.iter_rows(min_row=6) if 'LUCIA' in str(r[1].value)])" "${join(dir, 'semana2.xlsx')}"`).toString();
  ok(/'Local o foráneo', 'Apoyo \(\$\)'/.test(tSem2) && /'FORÁNEO', 2100/.test(tSem2), 'el Excel de la semana: «Local o foráneo» y «Apoyo ($)»');

  // ── Infonavit y otro descuento en la ficha (con su monto, opcional) ──
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  let cN1 = r.colaboradores.find(c => c.id === N1);
  ok(cN1.infonavit === false && cN1.infonavit_monto === null && cN1.otro_descuento === false && !cN1.descuentos_cambio, 'sin marcar: sin Infonavit ni otro descuento');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, infonavit: 1, infonavit_monto: '' });
  ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', infonavit, IFNULL(infonavit_monto, 'NULL'), otro, origen) FROM asis_descuentos WHERE colaborador_id = ${N1} ORDER BY id DESC LIMIT 1`) === '1|NULL|0|colaborador',
     'RAMIRO tiene Infonavit, todavía sin monto (es opcional)');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, infonavit: 1, infonavit_monto: '$1,250.50' });
  ok(r.status === 'success' && sql(`SELECT infonavit_monto FROM asis_descuentos WHERE colaborador_id = ${N1} ORDER BY id DESC LIMIT 1`) === '1250.50', 'su monto: $1,250.50 (con «$» y comas también)');
  const nDesc = sql(`SELECT COUNT(*) FROM asis_descuentos WHERE colaborador_id = ${N1}`);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', infonavit: 1, infonavit_monto: '1250.5' });
  ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM asis_descuentos WHERE colaborador_id = ${N1}`) === nDesc, 'guardar sin cambiarlo no agrega otro renglón');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, infonavit: 1, infonavit_monto: 'mil' });
  ok(r.status === 'error' && /monto de Infonavit va en pesos/.test(r.message), 'un monto que no es número: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, infonavit: 1, infonavit_monto: '-5' });
  ok(r.status === 'error', 'un monto negativo no');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N2, otro_descuento: 1, otro_concepto: '  ', otro_monto: '300' });
  ok(r.status === 'error' && /de qué es el otro descuento/.test(r.message), 'otro descuento sin decir de qué es: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N2, infonavit: 0, infonavit_monto: 'cualquier cosa', otro_descuento: 1, otro_concepto: 'Préstamo de nómina', otro_monto: '300' });
  ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', infonavit, IFNULL(infonavit_monto, 'NULL'), otro, otro_concepto, otro_monto) FROM asis_descuentos WHERE colaborador_id = ${N2} ORDER BY id DESC LIMIT 1`) === '0|NULL|1|Préstamo de nómina|300.00',
     'LUCIA: otro descuento (préstamo, $300); con Infonavit apagado su monto no cuenta');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-lista1', { id: N2, infonavit: 1 });
  ok(r._http === 403 || r.status === 'error', 'quien pasa lista no lo cambia');
  // Uno nuevo con Infonavit desde el alta
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '103', nombre: 'MARTHA ISELA GARZA ORTIZ', planta_id: CDU, infonavit: 1, infonavit_monto: '640' });
  const N3 = r.id;
  ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', infonavit, infonavit_monto) FROM asis_descuentos WHERE colaborador_id = ${N3}`) === '1|640.00', 'al dar de alta a alguien también');
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  cN1 = r.colaboradores.find(c => c.id === N1);
  const cN2 = r.colaboradores.find(c => c.id === N2);
  ok(cN1.infonavit === true && cN1.infonavit_monto === 1250.5 && cN1.descuentos_cambio && /\d{4}-\d\d-\d\d \d\d:\d\d/.test(cN1.descuentos_cambio.cuando), 'Colaboradores: RAMIRO con Infonavit $1,250.50 y cuándo se cambió');
  ok(cN2.infonavit === false && cN2.otro_descuento === true && cN2.otro_concepto === 'Préstamo de nómina' && cN2.otro_monto === 300, 'Colaboradores: LUCIA con su préstamo');
  // Dar de baja no lo toca (no manda los campos)
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N3, activo: 0 });
  ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM asis_descuentos WHERE colaborador_id = ${N3}`) === '1', 'dar de baja no cambia sus descuentos');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: D0 });
  ok(r.colaboradores.find(c => c.id === N1).infonavit === true && r.colaboradores.find(c => c.id === N1).infonavit_monto === 1250.5 && r.totales.infonavit === 1 && r.totales.otro_descuento === 1,
     'la semana: quién tiene Infonavit (1) y otro descuento (1)');
  r = await post('ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: D0 });
  writeFileSync(join(dir, 'semana3.xlsx'), (await bajar(r.url, 'tok-nomina')).datos);
  const tSem3 = execSync(`python3 -I -c "import openpyxl,sys; ws=openpyxl.load_workbook(sys.argv[1])['Semana']; c=[x.value for x in ws[5]]; print(c[-4:]); print([[x.value for x in r][-4:] for r in ws.iter_rows(min_row=6) if 'RAMIRO' in str(r[1].value) or 'LUCIA' in str(r[1].value)]); print(ws['A2'].value)" "${join(dir, 'semana3.xlsx')}"`).toString();
  ok(/\['Infonavit', 'Infonavit \(\$\)', 'Otro descuento', 'Otro descuento \(\$\)'\]/.test(tSem3) && /\['SÍ', 1250\.5, None, None\]/.test(tSem3) && /\[None, None, 'Préstamo de nómina', 300\]/.test(tSem3)
     && /Infonavit y otro descuento: lo anotado en la ficha/.test(tSem3), 'el Excel de la semana: Infonavit y otro descuento con sus montos');
  // Se apaga: queda el historial
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, infonavit: 0, infonavit_monto: '1250.5' });
  ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', infonavit, IFNULL(infonavit_monto, 'NULL')) FROM asis_descuentos WHERE colaborador_id = ${N1} ORDER BY id DESC LIMIT 1`) === '0|NULL'
     && +sql(`SELECT COUNT(*) FROM asis_descuentos WHERE colaborador_id = ${N1}`) === +nDesc + 1, 'quitarle el Infonavit: el historial se queda');

  // Administración AVBA también
  r = await subir('tok-admin', join(dir, 'cero.xlsx'));
  ok(r.status === 'success', 'Administración AVBA también la revisa');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
