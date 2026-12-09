// API de la RUTA CRÍTICA: el N° IMSS y el SUA (api/Requisitos.php, regla ingreso.rutaCritica de api/plantas/cdu.json). Pedido del
// usuario: «La validación de la plataforma debe tomar como ruta crítica el IMSS y el SUA que vienen en las bases… Si no los tienen,
// ya debe marcar en rojo porque es la ruta crítica». Se leen al cargar el Excel (del IMSS sólo si lo tiene, nunca el número), viajan
// a las tabletas con la copia de la base (y en la consulta en línea), «Buscar persona» los enseña, el servidor avisa si entró alguien
// sin ellos desde un teléfono que no lo sabía y el intento de entrar queda como incidencia (que no lo pone en amarillo después). Contra
// las dos plantas (tests/referencia/plantas.sh): CDU la tiene y ATC no. Personas, NSS y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const D = '/tmp/ca_ruta_critica_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  const t = await r.text();
  return Object.assign(JSON.parse(t), { http: r.status, texto: t });
};
const post = async (api, accion, tok, payload = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const hoy = dia(0);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const dmyCorto = f => f.slice(8, 10) + '-' + f.slice(5, 7) + '-' + f.slice(2, 4);          // «01-02-27», como en la base del cliente
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;

/** La base de ingreso como la del cliente: el carnet (o el ID), el N° IMSS y una columna del SUA por mes, junto al nombre */
function excel(ruta, conCarnet) {
  const id = k => conCarnet ? 'AVBA-' + String(k).padStart(4, '0') : String(k).padStart(5, '0');
  const filas = [
    [id(1), '12-34-56-7890-1', '', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE'],            // lo tiene todo: entra
    [id(2), '', '', '', 'LUCIA FERNANDA OCHOA MIRELES'],                                   // sin IMSS ni SUA: NO ENTRA
    [id(3), '12345678903', '', '', 'NORMA ISELA TREVIÑO GARZA'],                           // con IMSS y sin SUA: NO ENTRA
    [id(4), '', '', 'PRE ALTA ' + dmyCorto(dia(-3)), 'TEODORO SAUCEDO IBARRA'],            // pre alta: entra en verde
    [id(5), 'ACE', '', 'VENCE ' + dmyCorto(dia(-30)), 'MARTA ELENA QUIROZ SALAS'],          // póliza vencida: NO ENTRA
    [id(6), '1234567890', 'ALTA ' + dmyCorto(dia(-60)), '', 'JULIAN ANDRES BECERRA OLVERA'], // el SUA del mes anterior: entra
    [id(7), 'POLIZA DE SEGURO', '', 'VENCE ' + dmyCorto(dia(200)), 'ROSA ELENA GALVAN PEÑA'], // póliza vigente: entra
    // (CDU) el personal de AVBA entra en verde aunque le falte algo (regla ingreso.exentas); [6]: la empresa, [7]: sin antidoping
    [id(8), '', '', '', 'GERARDO MONTALVO TREJO', 'AVBA'],                                   // de AVBA, sin IMSS ni SUA: ENTRA
    [id(9), '12345678909', '', 'OK', 'PAULINA ROSALES ESCAMILLA', 'AVBA INSPECTIONS', 1],     // de AVBA, sin antidoping: entra
    [id(10), '', '', '', 'OSCAR DANIEL AVENDAÑO RIOS', 'AVBAR SA DE CV'],                     // AVBAR no es AVBA: NO ENTRA
    // ACE es la póliza del EXTRANJERO (respuesta del usuario: «cuando les aparece que es ACE, es porque es extranjero… si tienen esa
    // leyenda, debería de estar correcto. Ellos no cuentan con IMSS ni con SUA»): la leyenda en la columna del SUA, como en la base
    [id(11), 'POLIZA DE SEGURO', '', 'ACE\nVENCE ' + dmyCorto(dia(54)), 'LORENZO ADRIAN SEPULVEDA ROCHA'],   // ACE vigente: entra
    [id(12), '', '', 'ACE VENCE ' + dmyCorto(dia(-10)), 'ISAURA BEATRIZ CANTU LOZANO'],                      // ACE vencida: NO ENTRA
    [id(13), '', '', 'ACE VENCE ' + dmyCorto(dia(90)), 'MATIAS IGNACIO FUENTES ARAYA']                       // el IMSS vacío y ACE: entra
  ];
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${conCarnet ? 'CARNET' : 'ID'}" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, colId, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (7, 'SALUD (EXAMENES MEDICOS)'), (9, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append([colId, 'N° IMSS', 'SUA SEPTIEMBRE 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas: ws.append(r[:5] + [r[5] if len(r) > 5 else 'MONTAJES DEL GOLFO', f(fecha), None if len(r) > 6 and r[6] else f(fecha), f(fecha), 'APROBADO', f(vig)])
wb.save(ruta)
EOF`);
}
const cargar = async (api, archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base_ingreso.xlsx');
  return (await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
let reg = await get(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
const ing = (reg.reglas || reg).ingreso || {};
ok(ing.rutaCritica === true && ing.induccion && ing.induccion.meses === 6, 'CDU: las reglas de la caseta traen la ruta crítica (ingreso.rutaCritica) con las demás del ingreso');
ok(JSON.stringify(ing.exentas) === '["AVBA"]', 'CDU: …y las empresas exentas (ingreso.exentas: AVBA entra en verde aunque le falte algo)');
reg = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(((reg.reglas || reg).ingreso || {}).rutaCritica === undefined && ((reg.reglas || reg).ingreso || {}).exentas === undefined, 'ATC: sus reglas no traen ni la ruta crítica ni las empresas exentas');
excel(D + 'cdu.xlsx', true);
let r = await cargar(CDU, D + 'cdu.xlsx', 'revisar');
const q = r.requisitos || {};
ok(r.status === 'success' && q.imss === true && q.sua === true, 'CDU: la revisión de la carga reconoce el N° IMSS y el SUA');
ok(q.con_ruta === 13 && q.ruta_critica === 5 && q.sin_imss === 2 && q.sin_sua === 3 && q.poliza_vencida === 2,
   'CDU: de 13 personas, 5 NO podrán entrar (2 sin IMSS, 3 sin SUA, 2 con la póliza vencida —una de ellas ACE—; el de AVBA y los extranjeros con su ACE vigente no cuentan): ' + JSON.stringify([q.con_ruta, q.ruta_critica, q.sin_imss, q.sin_sua, q.poliza_vencida]));
ok(q.pre_alta === 1 && q.con_poliza === 5 && q.ruta_revisar === 0, 'CDU: 1 en pre alta, 5 con póliza de seguro (3 con ACE en el SUA) y ninguno «por revisar»: ' + JSON.stringify([q.pre_alta, q.con_poliza, q.ruta_revisar]));
ok(q.exentos === 2 && q.ruta_exentos === 1 && JSON.stringify(q.exentas) === '["AVBA"]', 'CDU: la revisión dice que 2 son de AVBA (1 sin su IMSS ni SUA, entra de todos modos): ' + JSON.stringify([q.exentos, q.ruta_exentos]));
r = await cargar(CDU, D + 'cdu.xlsx', 'aplicar');
ok(r.status === 'success', 'CDU: la base se carga: ' + r.message);

// La copia de la base de las tabletas: los requisitos con el IMSS y el SUA, sin ningún número del IMSS
r = await get(CDU, 'PADRON_CAJA', 'tok-punto1');
const per = r.personas || {};
ok(per['1'] && per['1'][3] && per['1'][3].k.includes('im') && per['1'][3].k.includes('su') && JSON.stringify(per['1'][3].im) === '{"e":"s"}' && per['1'][3].su.e === 'ok',
   'CDU: la copia de la base trae de cada persona si tiene IMSS ({e: s}) y su SUA');
ok(!/12345678903|1234567890|7890|12-34-56/.test(r.texto), 'CDU: en la copia de las tabletas no va ningún número del IMSS');
ok(!/12345678903|1234567890/.test(execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "SELECT GROUP_CONCAT(datos) FROM personal_requisitos"`).toString()), 'CDU: tampoco se guarda en la base de datos');
ok(per['2'][3].k.includes('im') && !per['2'][3].im && !per['2'][3].su, 'CDU: de LUCIA, que no tiene ninguno, sólo que el archivo los trae (k)');
ok(per['6'][3].su && per['6'][3].su.e === 'alta' && per['6'][3].su.f === dia(-60), 'CDU: de JULIAN cuenta el SUA del mes anterior (el de octubre viene vacío)');

// «Buscar persona»: la ruta crítica primero, en critico
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00002' });
const est2 = ((r.requisitos || {}).estado || []).map(x => x[0] + ':' + x[1] + ':' + x[2]);
ok(est2[0] === 'im:critico:SIN IMSS' && est2[1] === 'su:critico:SIN SUA', 'CDU: «Buscar persona» a LUCIA: SIN IMSS y SIN SUA (critico), primero: ' + est2.slice(0, 3).join(' | '));
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00005' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === `im|critico|PÓLIZA DE SEGURO VENCIDA (${dmy(dia(-30))})`, 'CDU: MARTA: la póliza de seguro vencida');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00007' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === `im|bien|Póliza de seguro vigente hasta ${dmy(dia(200))}`, 'CDU: ROSA: la póliza de seguro vigente');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00004' });
ok(((r.requisitos || {}).estado || [])[0][1] === 'bien' && /pre alta/.test(((r.requisitos || {}).estado || [])[0][2]), 'CDU: TEODORO: pre alta (entra)');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === 'su|bien|IMSS y SUA: al corriente', 'CDU: RAMIRO: «IMSS y SUA: al corriente»');
// Los extranjeros con ACE en la columna del SUA
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00011' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === `im|bien|Póliza de seguro (ACE) vigente hasta ${dmy(dia(54))}`, 'CDU: LORENZO («ACE VENCE …» en el SUA): la póliza de seguro (ACE) vigente, con su fecha');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00013' });
const est13 = ((r.requisitos || {}).estado || []).filter(x => x[0] === 'im' || x[0] === 'su');
ok(est13.length === 1 && est13[0].join('|') === `im|bien|Póliza de seguro (ACE) vigente hasta ${dmy(dia(90))}`, 'CDU: MATIAS (el IMSS vacío y ACE en el SUA): la póliza vigente, sin «SIN IMSS»');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00012' });
ok(((r.requisitos || {}).estado || [])[0].join('|') === `im|critico|PÓLIZA DE SEGURO VENCIDA (${dmy(dia(-10))})`, 'CDU: ISAURA (ACE vencida): la póliza de seguro vencida');

// La consulta en línea trae lo mismo
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00003' });
ok(r.persona && r.persona[3] && r.persona[3].k.includes('su') && r.persona[3].im && r.persona[3].im.e === 's' && !r.persona[3].su, 'CDU: la consulta en línea trae la ruta crítica de NORMA (IMSS sí, SUA no)');

// Una ENTRADA que llega de un teléfono que no lo sabía (sin señal, con la base de antes): se registra (ya entró) y se avisa
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:00:00`, lugar: 'ACCESO', codigo: 'AVBA-0002', origen: 'tarjeta' });
ok(r.status === 'success' && r.ruta_critica === 'SIN IMSS · SIN SUA', 'CDU: la entrada de LUCIA se registra y el servidor avisa: ' + r.ruta_critica);
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'salida', capturado: `${hoy} 08:30:00`, lugar: 'ACCESO', codigo: 'AVBA-0002', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'CDU: su SALIDA se registra sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:01:00`, lugar: 'ACCESO', codigo: 'AVBA-0001', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'CDU: la de RAMIRO, sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:02:00`, lugar: 'ACCESO', codigo: 'AVBA-0004', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'CDU: la de TEODORO (pre alta), sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:05:00`, lugar: 'ACCESO', codigo: 'AVBA-0013', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'CDU: la de MATIAS (extranjero: el IMSS vacío y ACE vigente), sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:06:00`, lugar: 'ACCESO', codigo: 'AVBA-0012', origen: 'tarjeta' });
ok(r.status === 'success' && r.ruta_critica === `PÓLIZA DE SEGURO VENCIDA (${dmy(dia(-10))})`, 'CDU: la de ISAURA (ACE vencida), con el aviso: ' + r.ruta_critica);

// El personal de AVBA entra en verde aunque le falte algo (regla ingreso.exentas). Pedido del usuario: «En el ingreso, los que vengan
// con la compañía Avba deben aparecer en verde aún cuando les falte algo, solo los de Avba»
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:03:00`, lugar: 'ACCESO', codigo: 'AVBA-0008', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'CDU: la entrada de GERARDO (AVBA, sin IMSS ni SUA) se registra sin aviso');
r = await post(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:04:00`, lugar: 'ACCESO', codigo: 'AVBA-0010', origen: 'tarjeta' });
ok(r.status === 'success' && r.ruta_critica === 'SIN IMSS · SIN SUA', 'CDU: la de OSCAR (AVBAR: no es AVBA), con el aviso: ' + r.ruta_critica);
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00008' });
ok((r.requisitos || {}).exenta === 'AVBA' && ((r.requisitos || {}).estado || [])[0].join('|') === 'im|critico|SIN IMSS',
   'CDU: «Buscar persona» a GERARDO: es personal de AVBA (exenta) y sigue diciendo qué le falta (SIN IMSS)');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00009' });
ok((r.requisitos || {}).exenta === 'AVBA' && ((r.requisitos || {}).estado || []).some(x => x.join('|') === 'ad|mal|SIN ANTIDOPING'), 'CDU: PAULINA (AVBA INSPECTIONS, sin antidoping): también es de AVBA');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00010' });
ok((r.requisitos || {}).exenta === '', 'CDU: OSCAR (AVBAR) no es de AVBA');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00008' });
ok(r.persona && r.persona[2] === 'AVBA', 'CDU: la consulta en línea trae su empresa (la caseta decide con ella, también sin señal con la copia)');

// El intento de entrar sin IMSS o SUA: una incidencia (la anota la caseta sola), que NO lo pone en amarillo después
r = await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'RUTA_CRITICA', detalle: 'Ruta crítica: SIN SUA', capturado: `${hoy} 09:00:00`, lugar: 'ACCESO', codigo: '00003', origen: 'tarjeta' });   // (la caseta manda el ID de la base)
ok(r.status === 'success' && /Intentó entrar sin IMSS o SUA/.test(r.message), 'CDU: el intento de NORMA queda como incidencia: ' + r.message);
await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: `${hoy} 09:05:00`, lugar: 'ACCESO', codigo: '00006', origen: 'tarjeta' });
r = await get(CDU, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: '' });
const incp = r.incp || [];
ok(incp.some(x => x.tipo === 'ALCOHOLIMETRO') && !incp.some(x => x.tipo === 'RUTA_CRITICA'), 'CDU: a las tabletas les llegan las incidencias que pintan amarillo, sin el intento de la ruta crítica');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00003' });
ok(Array.isArray(r.inc) && !r.inc.length, 'CDU: tampoco en la consulta en línea (NORMA no queda en amarillo cuando le pongan su SUA)');
r = await get(CDU, 'ACCESOS_PERSONA', 'tok-admin', { id: '00003' });
ok((r.incidencias || []).some(x => x.tipo === 'RUTA_CRITICA' && /Intentó entrar sin IMSS o SUA/.test(x.tipo_nombre || '')), 'CDU: «Buscar persona» sí enseña el intento en su historial (Administración lo puede quitar)');
r = await get(CDU, 'TABLERO', 'tok-admin', { periodo: 'hoy' });
const tr = (r.incidencias_tipo || []).find(x => x.tipo === 'RUTA_CRITICA');
ok(tr && tr.n === 1 && tr.nombre === 'Intentó entrar sin IMSS o SUA (ruta crítica)', 'CDU: el tablero cuenta los intentos con su nombre');

// ══ ATC: no la tiene ══════════════════════════════════════════════════════════════════════════════════════════════════════
excel(D + 'atc.xlsx', false);
r = await cargar(ATC, D + 'atc.xlsx', 'aplicar');
ok(r.status === 'success' && r.requisitos && !r.requisitos.imss && !r.requisitos.sua && r.requisitos.con_ruta === 0, 'ATC: la carga no lee el IMSS ni el SUA (como siempre)');
r = await get(ATC, 'PADRON_CAJA', 'tok-punto1');
ok(r.personas && r.personas['2'] && r.personas['2'][3] && !r.personas['2'][3].k.includes('im') && !('im' in r.personas['2'][3]) && !('su' in r.personas['2'][3]), 'ATC: la copia de la base no trae la ruta crítica');
r = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00002' });
ok(!((r.requisitos || {}).estado || []).some(x => x[1] === 'critico'), 'ATC: «Buscar persona» no dice nada del IMSS ni del SUA');
r = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00009' });
ok((r.requisitos || {}).exenta === '' && ((r.requisitos || {}).estado || []).some(x => x.join('|') === 'ad|mal|SIN ANTIDOPING'), 'ATC: el personal de AVBA no es exento (sigue como siempre)');
r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 08:00:00`, lugar: 'ACCESO', codigo: '00002', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'ATC: la entrada se registra sin aviso');
r = await post(ATC, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'RUTA_CRITICA', capturado: `${hoy} 09:00:00`, lugar: 'ACCESO', codigo: '00002', origen: 'tarjeta' });
ok(r.status === 'error', 'ATC: el tipo de incidencia de la ruta crítica no existe');
r = await get(ATC, 'TABLERO', 'tok-admin', { periodo: 'hoy' });
ok(!(r.incidencias_tipo || []).some(x => x.tipo === 'RUTA_CRITICA') && (r.incidencias_tipo || []).some(x => x.tipo === 'VETADO'), 'ATC: el tablero sigue con sus mismos tipos de incidencia');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
