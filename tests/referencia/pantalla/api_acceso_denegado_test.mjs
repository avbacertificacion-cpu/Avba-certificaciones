// API del «ACCESO DENEGADO» de la base de ingreso (api/Requisitos.php, regla ingreso.accesoDenegado de api/plantas/cdu.json; cuidado 46).
// Pedido del usuario: «Si en la columna CN aparece una leyenda "acceso denegado: después de los dos puntos debe existir una
// justificación" se debe negar el acceso a esa persona y mostrar el por qué, la leyenda de acceso denegado siempre va al inicio y puede
// ser en mayúsculas o minúsculas». Cuenta cualquier celda del renglón que EMPIECE con la leyenda (en «GE Y SUS CONTRATISTAS», la CN; en
// PARO, la BS sin título; en EMERSON, otra): viaja con los requisitos (q.dn: el motivo, '' si no trae) a la caseta (PADRON_CAJA, la
// consulta en línea, «Buscar persona»), el estado la pone primero como critico (también al personal de AVBA), una ENTRADA que llega de
// un teléfono que no lo sabía responde `denegado`, el intento es la incidencia DENEGADO (no pinta a la persona después) y la revisión de
// la carga la cuenta. Contra las dos plantas (tests/referencia/plantas.sh): CDU la tiene y ATC no. Personas, NSS y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const D = '/tmp/ca_denegado_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: tok ? { Authorization: 'Bearer ' + tok } : {} });
  const t = await r.text();
  return Object.assign(JSON.parse(t), { http: r.status, texto: t });
};
const post = async (api, accion, tok, payload = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
// La hora de la planta de hace unos minutos («AAAA-MM-DD HH:MM:SS»): así la prueba sirve a cualquier hora (nada en el futuro)
const hace = min => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(Date.now() - min * 60000)).replace('T', ' ');
let n = 0; const uid = p => p + '-den-' + Date.now().toString(36) + '-' + (++n);

/**
 * La base de ingreso con tres hojas, como la del cliente: GE con la leyenda en la columna CN (sin título, la primera libre después de
 * «TIEMPO DE SUSPENSIÓN»); PARO con la leyenda en la BS (sin título: ahí también van las condiciones de trabajo); EMERSON en otra.
 * Cada renglón: [carnet, nombre, empresa, la celda de la leyenda (o de la condición), la celda de las sanciones]
 */
function excel(ruta, hojas, carnet = true) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'hojas.json', JSON.stringify(hojas));
  execSync(`python3 - "${ruta}" "${D}hojas.json" "${carnet ? 'CARNET' : 'ID'}" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, hojas, colId, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
TIT = [colId, 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ',
       'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'SANCIONES APLICADAS', 'TIEMPO DE SUSPENSIÓN']
COL = {'GE Y SUS CONTRATISTAS': 92, 'PARO': 71, 'EMERSON': 75}         # CN, BS y BW (1 = A)
wb = openpyxl.Workbook(); primera = True
for nombre, filas in hojas:
    ws = wb.active if primera else wb.create_sheet()
    ws.title = nombre; primera = False
    for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO')): ws.cell(1, col, t)
    for j, t in enumerate(TIT): ws.cell(2, j + 1, t)
    for i, r in enumerate(filas):
        fila = 3 + i
        datos = [r[0], '12345678901', 'OK', r[1], r[2], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig), r[4], '']
        for j, v in enumerate(datos): ws.cell(fila, j + 1, v)
        if r[3]: ws.cell(fila, COL[nombre], r[3])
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
  ['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'Acceso denegado: no presentó su alta del IMSS', ''],   // en minúsculas
  ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'ACCESO DENEGADO', ''],                                     // sin el motivo
  ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', '', ''],
  ['AVBA-0004', 'TEODORO SAUCEDO IBARRA', 'MONTAJES DEL GOLFO', 'ACCESO PERMITIDO', ''],                                         // no es la leyenda
  ['AVBA-0005', 'GERARDO MONTALVO TREJO', 'AVBA INSPECTIONS', 'ACCESO DENEGADO: SUSPENDIDO POR SEGURIDAD', ''],                  // de AVBA: también
  ['AVBA-0006', 'MARTA ELENA QUIROZ SALAS', 'MONTAJES DEL GOLFO', '', 'ACCESO DENEGADO: REINCIDENCIA']                           // en la columna de sanciones
];
const PARO = [
  ['AVBA-4001', 'JULIAN ANDRES BECERRA OLVERA', 'SERVICIOS DEL NORTE', 'acceso denegado - falta su inducción', ''],  // en la BS (la de las condiciones)
  ['AVBA-4002', 'ROSA ELENA GALVAN PEÑA', 'SERVICIOS DEL NORTE', 'NO APTO PARA ALTURAS', '']                        // una condición de trabajo, no la leyenda
];
const EMERSON = [
  ['AVBA-1001', 'LORENZO ADRIAN SEPULVEDA ROCHA', 'INSTRUMENTOS DEL BAJIO', 'ACCESO DENEGADO: DOCUMENTOS ALTERADOS', ''],
  ['AVBA-1002', 'ISAURA BEATRIZ CANTU LOZANO', 'INSTRUMENTOS DEL BAJIO', '', '']
];

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
let reg = await get(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(((reg.reglas || reg).ingreso || {}).accesoDenegado === true, 'CDU: las reglas de la caseta traen la del ACCESO DENEGADO (ingreso.accesoDenegado)');
reg = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(((reg.reglas || reg).ingreso || {}).accesoDenegado === undefined, 'ATC: sus reglas no la traen');

excel(D + 'cdu.xlsx', [['GE Y SUS CONTRATISTAS', GE], ['EMERSON', EMERSON], ['PARO', PARO]]);
let r = await cargar(CDU, D + 'cdu.xlsx', 'revisar');
let q = r.requisitos || {};
ok(r.status === 'success' && (r.hojas || []).filter(h => h.leida).length === 3, 'CDU: la revisión lee las 3 hojas');
ok(q.denegados === 6 && q.denegados_sin_motivo === 1, 'CDU: la revisión cuenta 6 con ACCESO DENEGADO (de ellas 1 sin el motivo): ' + q.denegados + ' / ' + q.denegados_sin_motivo);
ok(Array.isArray(q.denegados_ej) && q.denegados_ej.includes('NO PRESENTÓ SU ALTA DEL IMSS') && q.denegados_ej.length === 3, '…con 3 motivos de ejemplo: ' + JSON.stringify(q.denegados_ej));
ok(q.condiciones === 1, 'CDU: …y la condición de trabajo de ROSA sigue contando aparte: ' + q.condiciones);
r = await cargar(CDU, D + 'cdu.xlsx', 'aplicar');
ok(r.status === 'success', 'CDU: la base se carga: ' + r.message);

// La copia de la base de las tabletas (la caseta): el motivo en sus requisitos, «dn»
r = await get(CDU, 'PADRON_CAJA', 'tok-punto1');
const per = r.personas || {};
const q3 = c => (per[c] && per[c][3]) || {};
ok(q3('1').dn === 'NO PRESENTÓ SU ALTA DEL IMSS', 'CDU: RAMIRO (GE, columna CN, en minúsculas): el motivo en mayúsculas, sin la leyenda: ' + q3('1').dn);
ok(q3('2').dn === '', 'CDU: LUCIA («ACCESO DENEGADO» sin dos puntos): negado, sin el motivo');
ok(!('dn' in q3('3')) && !('dn' in q3('4')), 'CDU: NORMA (nada) y TEODORO («ACCESO PERMITIDO»): sin ACCESO DENEGADO');
ok(q3('5').dn === 'SUSPENDIDO POR SEGURIDAD', 'CDU: GERARDO (AVBA): también');
ok(q3('6').dn === 'REINCIDENCIA' && !('sa' in q3('6')), 'CDU: MARTA (la leyenda en la columna de SANCIONES): es su ACCESO DENEGADO, no una sanción');
ok(q3('4001').dn === 'FALTA SU INDUCCIÓN' && !('ct' in q3('4001')), 'CDU: JULIAN (PARO, la BS: «acceso denegado - …»): su ACCESO DENEGADO, no una condición de trabajo');
ok(q3('4002').ct === 'NO APTO PARA ALTURAS' && !('dn' in q3('4002')), 'CDU: ROSA (PARO, la BS): su condición de trabajo, como siempre');
ok(q3('1001').dn === 'DOCUMENTOS ALTERADOS' && !('dn' in q3('1002')), 'CDU: LORENZO (EMERSON, otra columna): también; ISAURA no');
ok(!(q3('1').k || []).includes('dn'), 'CDU: «dn» no va en «k» (quien no la trae se queda igual)');
ok(!/12345678901/.test(r.texto), 'CDU: el N° IMSS no viaja');

// «Buscar persona» y la consulta en línea: el ACCESO DENEGADO primero, critico
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === 'dn|critico|ACCESO DENEGADO: NO PRESENTÓ SU ALTA DEL IMSS', 'CDU: «Buscar persona» a RAMIRO: ACCESO DENEGADO primero, critico');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00002' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === 'dn|critico|ACCESO DENEGADO (la base no trae el motivo)', 'CDU: LUCIA: «ACCESO DENEGADO (la base no trae el motivo)»');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00005' });
ok((r.requisitos || {}).exenta === 'AVBA' && ((r.requisitos || {}).estado || [])[0][0] === 'dn', 'CDU: GERARDO es de AVBA (exenta) y aun así trae su ACCESO DENEGADO');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00003' });
ok(!((r.requisitos || {}).estado || []).some(x => x[0] === 'dn'), 'CDU: NORMA, sin ACCESO DENEGADO');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00001' });
ok(r.persona && r.persona[3] && r.persona[3].dn === 'NO PRESENTÓ SU ALTA DEL IMSS', 'CDU: la consulta en línea (PERSONA_EN_LINEA) lo trae');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-medico', { id: '00001' });
ok(r.status === 'success' && !r.texto.includes('ALTA DEL IMSS'), 'CDU: al servicio médico no le llega (sólo el nombre y la compañía)');

// Una ENTRADA que llega de un teléfono que no lo sabía (sin señal, con la base de antes): se registra (ya entró) y se avisa
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(30), lugar: 'ACCESO', codigo: 'AVBA-0001', origen: 'tarjeta' });
ok(r.status === 'success' && r.denegado === 'ACCESO DENEGADO: NO PRESENTÓ SU ALTA DEL IMSS' && !r.ruta_critica, 'CDU: la entrada de RAMIRO se registra y el servidor avisa: ' + r.denegado);
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'salida', capturado: hace(20), lugar: 'ACCESO', codigo: 'AVBA-0001', origen: 'tarjeta' });
ok(r.status === 'success' && !('denegado' in r), 'CDU: su SALIDA se registra sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(29), lugar: 'ACCESO', codigo: 'AVBA-0002', origen: 'tarjeta' });
ok(r.status === 'success' && r.denegado === 'ACCESO DENEGADO (la base no trae el motivo)', 'CDU: la de LUCIA (sin motivo), con el aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(28), lugar: 'ACCESO', codigo: 'AVBA-0005', origen: 'tarjeta' });
ok(r.status === 'success' && r.denegado === 'ACCESO DENEGADO: SUSPENDIDO POR SEGURIDAD', 'CDU: la de GERARDO (AVBA), también con el aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(27), lugar: 'ACCESO', codigo: 'AVBA-0003', origen: 'tarjeta' });
ok(r.status === 'success' && !('denegado' in r), 'CDU: la de NORMA, sin aviso');

// El intento de entrar: una incidencia (la anota la caseta sola), que NO pinta a la persona después (ni amarillo ni morado)
r = await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'DENEGADO', detalle: 'ACCESO DENEGADO: NO PRESENTÓ SU ALTA DEL IMSS', capturado: hace(25), lugar: 'ACCESO', codigo: '00001', origen: 'tarjeta' });
ok(r.status === 'success' && /Intentó entrar con acceso denegado en la base/.test(r.message), 'CDU: el intento de RAMIRO queda como incidencia: ' + r.message);
await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: hace(24), lugar: 'ACCESO', codigo: '00003', origen: 'tarjeta' });
r = await get(CDU, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: '' });
const incp = r.incp || [];
ok(incp.some(x => x.tipo === 'ALCOHOLIMETRO') && !incp.some(x => x.tipo === 'DENEGADO'), 'CDU: a las tabletas les llegan las incidencias que pintan, sin el intento del ACCESO DENEGADO');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00001' });
ok(Array.isArray(r.inc) && !r.inc.length, 'CDU: tampoco en la consulta en línea (RAMIRO no queda en morado cuando le quiten el ACCESO DENEGADO)');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-admin', { id: '00001' });
ok((r.incidencias || []).some(x => x.tipo === 'DENEGADO' && /acceso denegado en la base/.test(x.tipo_nombre || '')), 'CDU: «Buscar persona» sí enseña el intento en su historial');
r = await get(CDU, 'TABLERO', 'tok-admin', { periodo: 'hoy' });
const tr = (r.incidencias_tipo || []).find(x => x.tipo === 'DENEGADO');
ok(tr && tr.n === 1 && tr.nombre === 'Intentó entrar con acceso denegado en la base', 'CDU: el tablero cuenta los intentos con su nombre: ' + JSON.stringify(tr));

// Cambia en el Excel: a RAMIRO se le quita, a NORMA se le pone; la revisión lo dice (y el color de la caseta) y la copia se pone al día
const GE2 = GE.map(x => x[0] === 'AVBA-0001' ? [...x.slice(0, 3), '', ''] : x[0] === 'AVBA-0003' ? [...x.slice(0, 3), 'ACCESO DENEGADO: Revisión de seguridad', ''] : x);
excel(D + 'cdu2.xlsx', [['GE Y SUS CONTRATISTAS', GE2], ['EMERSON', EMERSON], ['PARO', PARO]]);
r = await cargar(CDU, D + 'cdu2.xlsx', 'revisar');
const camb = r.req_cambios || [];
const de = c => camb.find(x => x.carnet === c) || {};
ok((de('AVBA-0001').que || []).includes('Acceso denegado: «NO PRESENTÓ SU ALTA DEL IMSS» → (no)') && de('AVBA-0001').antes === 'rojo' && de('AVBA-0001').ahora === 'verde',
   'CDU: la revisión dice que a RAMIRO se le quita (de rojo a verde): ' + JSON.stringify(de('AVBA-0001')));
ok((de('AVBA-0003').que || []).includes('Acceso denegado: (no) → «REVISIÓN DE SEGURIDAD»') && de('AVBA-0003').antes === 'verde' && de('AVBA-0003').ahora === 'rojo',
   'CDU: …y que a NORMA se le pone (de verde a rojo)');
ok((r.requisitos || {}).cambian === 2, 'CDU: 2 personas con cambios en sus requisitos: ' + (r.requisitos || {}).cambian);
r = await cargar(CDU, D + 'cdu2.xlsx', 'aplicar');
r = await get(CDU, 'PADRON_CAJA', 'tok-punto1');
ok(!('dn' in r.personas['1'][3]) && r.personas['3'][3].dn === 'REVISIÓN DE SEGURIDAD', 'CDU: la copia de las tabletas se pone al día');
r = await cargar(CDU, D + 'cdu2.xlsx', 'revisar');
ok((r.requisitos || {}).cambian === 0, 'CDU: el mismo Excel otra vez: nadie cambia');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(5), lugar: 'ACCESO', codigo: 'AVBA-0001', origen: 'tarjeta' });
ok(r.status === 'success' && !('denegado' in r), 'CDU: sin la leyenda, la entrada de RAMIRO ya no avisa');

// ══ ATC: no la tiene ══════════════════════════════════════════════════════════════════════════════════════════════════════
excel(D + 'atc.xlsx', [['GE Y SUS CONTRATISTAS', GE.map(x => [x[0].replace('AVBA-', '0'), ...x.slice(1)])]], false);
r = await cargar(ATC, D + 'atc.xlsx', 'aplicar');
ok(r.status === 'success' && r.requisitos && !r.requisitos.denegados, 'ATC: la carga no cuenta ACCESO DENEGADO: ' + JSON.stringify(r.requisitos && r.requisitos.denegados));
r = await get(ATC, 'PADRON_CAJA', 'tok-punto1');
const pa = r.personas || {};
ok(pa['1'] && pa['1'][3] && !('dn' in pa['1'][3]) && !('dn' in ((pa['5'] || [])[3] || {})), 'ATC: la copia de la base no trae «dn»');
ok(pa['6'] && pa['6'][3] && pa['6'][3].sa === 'ACCESO DENEGADO: REINCIDENCIA', 'ATC: lo de la columna de sanciones sigue siendo una sanción (como siempre)');
r = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(!((r.requisitos || {}).estado || []).some(x => x[0] === 'dn' || x[1] === 'critico'), 'ATC: «Buscar persona» no dice nada del ACCESO DENEGADO');
r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hace(10), lugar: 'ACCESO', codigo: '00001', origen: 'tarjeta' });
ok(r.status === 'success' && !('denegado' in r), 'ATC: la entrada se registra sin aviso');
r = await post(ATC, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'DENEGADO', capturado: hace(9), lugar: 'ACCESO', codigo: '00001', origen: 'tarjeta' });
ok(r.status === 'error', 'ATC: el tipo de incidencia DENEGADO no existe');
r = await get(ATC, 'TABLERO', 'tok-admin', { periodo: 'hoy' });
ok(!(r.incidencias_tipo || []).some(x => x.tipo === 'DENEGADO') && (r.incidencias_tipo || []).some(x => x.tipo === 'VETADO'), 'ATC: el tablero sigue con sus mismos tipos de incidencia');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
