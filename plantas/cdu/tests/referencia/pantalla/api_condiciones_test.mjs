// API de las CONDICIONES DE TRABAJO de cada persona (api/Requisitos.php, regla ingreso.condiciones de api/plantas/cdu.json). Pedido
// del usuario: «para CDU en la columna BS vamos a encontrar unas leyendas. Ahí se van a poner las condiciones de trabajo. Por ejemplo,
// no apto para alturas. Cuando el supervisor escanee o cuando los del ingreso escaneen, deberá aparecer esa leyenda de no apto para
// alturas. O en su defecto cualquier otra observación que se tenga». La columna se reconoce por su título («CONDICIONES DE TRABAJO»,
// «RESTRICCIONES», «OBSERVACIONES»…) en cualquier hoja y, si una hoja no trae ninguna, la columna BS sin título; con título de otra
// cosa (en GE la BS es el curso «DC3 SGA») no se toma. Viaja con los requisitos (q.ct) a la caseta (PADRON_CAJA, la consulta en línea,
// «Buscar persona») y al supervisor (5.º dato de CURSOS_CAJA y CURSOS_PERSONA). Contra las dos plantas (tests/referencia/plantas.sh):
// CDU la tiene y ATC no. Personas, NSS y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const BASE = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_condiciones_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h } });
  const t = await r.text();
  return Object.assign(JSON.parse(t), { http: r.status, texto: t });
};
const post = async (api, accion, tok, payload = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);

/**
 * La base de ingreso con tres hojas, como la del cliente: GE con una columna «CONDICIONES DE TRABAJO» con título; PARO con la
 * leyenda en la columna BS, sin título; EMERSON con el curso «DC3 SGA» en la columna BS (con título: es un curso, no una leyenda).
 * Cada renglón: [carnet, nombre, empresa, condición (GE: su columna; PARO: la BS; EMERSON: la fecha del curso en la BS)]
 */
function excel(ruta, hojas, carnet = true) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'hojas.json', JSON.stringify(hojas));
  execSync(`python3 - "${ruta}" "${D}hojas.json" "${carnet ? 'CARNET' : 'ID'}" "${dia(-20)}" "${dia(170)}" "${dia(-40)}" "${dia(325)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, hojas, colId, fecha, vig, fcur, vcur = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5], sys.argv[6], sys.argv[7]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
TIT = [colId, 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ',
       'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'DC3 TRABAJOS EN ALTURAS', 'VIGENCIA', 'TIEMPO DE SUSPENSIÓN']
wb = openpyxl.Workbook(); primera = True
for nombre, filas in hojas:
    ws = wb.active if primera else wb.create_sheet()
    ws.title = nombre; primera = False
    for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO'), (11, 'IZAJE')): ws.cell(1, col, t)
    tit = TIT + (['CONDICIONES DE TRABAJO'] if nombre.startswith('GE') else [])
    for j, t in enumerate(tit): ws.cell(2, j + 1, t)
    if nombre == 'EMERSON': ws.cell(2, 71, 'DC3 SGA'); ws.cell(2, 72, 'VIGENCIA')        # la BS de GE en el Excel real: un curso
    for i, r in enumerate(filas):
        fila = 3 + i
        datos = [r[0], '12345678901', 'OK', r[1], r[2], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig), f(fcur), f(vcur), '']
        for j, v in enumerate(datos): ws.cell(fila, j + 1, v)
        if nombre.startswith('GE'): ws.cell(fila, 14, r[3])
        elif nombre == 'PARO': ws.cell(fila, 71, r[3])                                          # la columna BS, sin título
        elif r[3]: ws.cell(fila, 71, f(r[3])); ws.cell(fila, 72, f(vcur))
wb.save(ruta)
EOF`);
}
const cargar = async (api, archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base_ingreso.xlsx');
  return (await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
const GE = [
  ['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'No apto para alturas'],
  ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'NA'],                     // «NA»: nada
  ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', '-'],                         // «-»: nada
  ['AVBA-0004', 'TEODORO SAUCEDO IBARRA', 'MONTAJES DEL GOLFO', 'Sólo trabajos en piso; no espacios confinados'],
  ['AVBA-0005', 'MARTA ELENA QUIROZ SALAS', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0006', 'GERARDO MONTALVO TREJO', 'AVBA INSPECTIONS', 'Ninguna'],                         // «Ninguna»: nada
  ['AVBA-0007', 'PAULINA ROSALES ESCAMILLA', 'AVBA INSPECTIONS', 'NO APTO PARA ESPACIOS CONFINADOS']   // de AVBA: también se enseña
];
const PARO = [
  ['AVBA-4001', 'JULIAN ANDRES BECERRA OLVERA', 'SERVICIOS DEL NORTE', 'NO APTO PARA ALTURAS'],
  ['AVBA-4002', 'ROSA ELENA GALVAN PEÑA', 'SERVICIOS DEL NORTE', '']
];
const EMERSON = [
  ['AVBA-1001', 'LORENZO ADRIAN SEPULVEDA ROCHA', 'INSTRUMENTOS DEL BAJIO', dia(-10)],          // la BS: el curso «DC3 SGA»
  ['AVBA-1002', 'ISAURA BEATRIZ CANTU LOZANO', 'INSTRUMENTOS DEL BAJIO', '']
];

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
let reg = await get(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(((reg.reglas || reg).ingreso || {}).condiciones === true, 'CDU: las reglas de la caseta traen la de las condiciones de trabajo (ingreso.condiciones)');
reg = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(((reg.reglas || reg).ingreso || {}).condiciones === undefined, 'ATC: sus reglas no la traen');

excel(D + 'cdu.xlsx', [['GE Y SUS CONTRATISTAS', GE], ['EMERSON', EMERSON], ['PARO', PARO]]);
let r = await cargar(CDU, D + 'cdu.xlsx', 'revisar');
let q = r.requisitos || {};
ok(r.status === 'success' && (r.hojas || []).filter(h => h.leida).length === 3, 'CDU: la revisión lee las 3 hojas: ' + JSON.stringify((r.hojas || []).map(h => [h.nombre, h.leida, h.personas])));
ok(q.condiciones === 4, 'CDU: la revisión cuenta 4 personas con condiciones de trabajo (RAMIRO, TEODORO, PAULINA y JULIAN de la BS de PARO): ' + q.condiciones);
ok(Array.isArray(q.condiciones_ej) && q.condiciones_ej.includes('NO APTO PARA ALTURAS') && q.condiciones_ej.length <= 3, '…con hasta 3 ejemplos: ' + JSON.stringify(q.condiciones_ej));
r = await cargar(CDU, D + 'cdu.xlsx', 'aplicar');
ok(r.status === 'success', 'CDU: la base se carga: ' + r.message);

// La copia de la base de las tabletas (la caseta): la leyenda en sus requisitos, «ct», en mayúsculas
r = await get(CDU, 'PADRON_CAJA', 'tok-punto1');
const per = r.personas || {};
const ct = c => per[c] && per[c][3] ? per[c][3].ct : 'SIN RENGLÓN';
ok(ct('1') === 'NO APTO PARA ALTURAS', 'CDU: RAMIRO (GE, columna «CONDICIONES DE TRABAJO»): «NO APTO PARA ALTURAS»');
ok(ct('4') === 'SÓLO TRABAJOS EN PISO; NO ESPACIOS CONFINADOS', 'CDU: TEODORO: cualquier otra observación, tal cual y en mayúsculas: ' + ct('4'));
ok(ct('2') === undefined && ct('3') === undefined && ct('5') === undefined && ct('6') === undefined, 'CDU: «NA», «-», vacío o «Ninguna»: sin leyenda');
ok(ct('7') === 'NO APTO PARA ESPACIOS CONFINADOS', 'CDU: PAULINA (de AVBA, entra en verde): su leyenda también');
ok(ct('4001') === 'NO APTO PARA ALTURAS' && ct('4002') === undefined, 'CDU: JULIAN (PARO, la columna BS sin título): «NO APTO PARA ALTURAS»; ROSA, nada');
ok(ct('1001') === undefined && (per['1001'][3].cu || []).some(c => c[0] === 'SGA' && c[2] === dia(-10)), 'CDU: LORENZO (EMERSON, la BS con título «DC3 SGA»): es su curso, no una leyenda');
ok(!(per['1'][3].k || []).includes('ct') && !(per['1'][3].cu || []).some(c => /CONDICION/.test(c[0])) && (per['1'][3].cu || []).some(c => c[0] === 'TRABAJOS EN ALTURAS'),
   'CDU: la columna de las condiciones no se lee como un curso (RAMIRO sigue con su DC-3 de alturas) ni va en «k»');
ok(!/12345678901/.test(r.texto), 'CDU: el N° IMSS no viaja');

// «Buscar persona» y la consulta en línea
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos && r.requisitos.q && r.requisitos.q.ct === 'NO APTO PARA ALTURAS', 'CDU: «Buscar persona» (ACCESOS_PERSONA) la trae en requisitos.q');
ok(!((r.requisitos || {}).estado || []).some(x => /ALTURAS/.test(x[2])), '…sin cambiar el estado de sus requisitos (no es un requisito: es informativa)');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '04001' });
ok(r.persona && r.persona[3] && r.persona[3].ct === 'NO APTO PARA ALTURAS', 'CDU: la consulta en línea (PERSONA_EN_LINEA) la trae');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-medico', { id: '00001' });
ok(r.status === 'success' && !r.texto.includes('ALTURAS'), 'CDU: al servicio médico no le llega (sólo el nombre y la compañía)');

// El supervisor: el 5.º dato de su copia y de la consulta de una persona (con su cuenta o con el enlace especial)
r = await get(CDU, 'CURSOS_CAJA', 'tok-admin');
const pc = r.personas || {};
ok(pc['1'] && pc['1'][4] === 'NO APTO PARA ALTURAS' && Array.isArray(pc['1'][3]), 'CDU: la copia del supervisor (CURSOS_CAJA): [ID, nombre, empresa, cursos, condiciones]');
ok(pc['4001'] && pc['4001'][4] === 'NO APTO PARA ALTURAS', 'CDU: …también la de la BS de PARO');
ok(pc['2'] && pc['2'].length <= 4 && pc['1002'] && pc['1002'].length <= 4, 'CDU: …y quien no tiene leyenda sigue como antes (sin el 5.º dato)');
r = await post(CDU, 'SUP_ENLACE_NUEVO', 'tok-admin', { base: BASE });
const K = String(r.url || '').split('#k=')[1] || '';
ok(K.length >= 20, 'CDU: Administración crea el enlace de los supervisores');
r = await get(CDU, 'CURSOS_PERSONA', '', { id: 'AVBA-0004' }, { 'X-Enlace': K });
ok(r.status === 'success' && r.persona && r.persona[4] === 'SÓLO TRABAJOS EN PISO; NO ESPACIOS CONFINADOS', 'CDU: con el enlace (sin cuenta), CURSOS_PERSONA trae su leyenda (5.º dato)');
ok(!('q' in r) && !r.texto.includes('APROBADO'), '…sin la salud ni la inducción (como siempre)');
r = await get(CDU, 'CURSOS_PERSONA', '', { id: 'AVBA-0005' }, { 'X-Enlace': K });
ok(r.status === 'success' && r.persona && r.persona.length <= 4, 'CDU: sin leyenda, como antes');

// Cambia en el Excel: a RAMIRO se le quita, a LUCIA se le pone; la revisión lo dice y la copia se pone al día
const GE2 = GE.map(x => x[0] === 'AVBA-0001' ? [...x.slice(0, 3), ''] : x[0] === 'AVBA-0002' ? [...x.slice(0, 3), 'No apto para montacargas'] : x);
excel(D + 'cdu2.xlsx', [['GE Y SUS CONTRATISTAS', GE2], ['EMERSON', EMERSON], ['PARO', PARO]]);
r = await cargar(CDU, D + 'cdu2.xlsx', 'revisar');
const camb = JSON.stringify(r.req_cambios || []);
ok(camb.includes('Condiciones de trabajo: NO APTO PARA ALTURAS → (ninguna)'), 'CDU: la revisión dice que a RAMIRO se le quita: «Condiciones de trabajo: NO APTO PARA ALTURAS → (ninguna)»');
ok(camb.includes('Condiciones de trabajo: (ninguna) → NO APTO PARA MONTACARGAS'), 'CDU: …y que a LUCIA se le pone');
ok((r.requisitos || {}).cambian === 2, 'CDU: 2 personas con cambios en sus requisitos: ' + (r.requisitos || {}).cambian);
r = await cargar(CDU, D + 'cdu2.xlsx', 'aplicar');
r = await get(CDU, 'PADRON_CAJA', 'tok-punto1');
ok(r.personas['1'][3].ct === undefined && r.personas['2'][3].ct === 'NO APTO PARA MONTACARGAS', 'CDU: la copia de las tabletas se pone al día');
// La misma carga otra vez: nadie cambia (la leyenda no mueve la huella de quien no la trae)
r = await cargar(CDU, D + 'cdu2.xlsx', 'revisar');
ok((r.requisitos || {}).cambian === 0, 'CDU: el mismo Excel otra vez: nadie cambia');

// ══ ATC: no la tiene ══════════════════════════════════════════════════════════════════════════════════════════════════════
excel(D + 'atc.xlsx', [['GE Y SUS CONTRATISTAS', GE.map(x => [x[0].replace('AVBA-', '0'), ...x.slice(1)])]], false);
r = await cargar(ATC, D + 'atc.xlsx', 'aplicar');
ok(r.status === 'success' && r.requisitos && !r.requisitos.condiciones, 'ATC: la carga no cuenta condiciones de trabajo: ' + JSON.stringify(r.requisitos && r.requisitos.condiciones));
r = await get(ATC, 'PADRON_CAJA', 'tok-punto1');
ok(r.personas && r.personas['1'] && r.personas['1'][3] && !('ct' in r.personas['1'][3]) && !r.texto.includes('NO APTO'), 'ATC: la copia de la base no trae la leyenda');
ok(!(r.personas['1'][3].cu || []).some(c => /CONDICION/.test(c[0])), 'ATC: …ni la toma como un curso: ' + JSON.stringify((r.personas['1'][3].cu || []).map(c => c[0])));
r = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos && r.requisitos.q && !('ct' in r.requisitos.q), 'ATC: «Buscar persona» tampoco');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
