// Requisitos de ingreso (api/Requisitos.php): la base de ingreso trae, por persona, el certificado médico, el antidoping, la
// inducción (fecha, calificación y vigencia), los cursos DC-3 con su vigencia y las sanciones. Se leen al cargar el Excel en
// «Personal y permisos» (encabezados agrupados arriba, títulos abajo, como el del cliente), se guardan por persona, viajan a la
// caseta con la copia de la base y «Buscar persona» los enseña con sus cursos. Personas, NSS y fechas inventados; las fechas
// se arman a partir de hoy.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const B = 'http://localhost:8794/';
const A = B + 'api/index.php';
const D = '/tmp/ca_requisitos_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const cargar = async (archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base_ingreso.xlsx');
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
// Fechas desde hoy, el de la hora de México (la del servidor de prueba); meses como los suma el servidor (31 de agosto + 6 = 3 de marzo)
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const masMeses = (f, m) => { const [y, mo, d] = f.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + m, d)).toISOString().slice(0, 10); };

/** El Excel: [ID, IMSS, NOMBRE, EMPRESA, CERTIFICADO, ANTIDOPING, F INDUCCION, CALIFICACION, VIG INDUCCION, ALTURAS, VIG ALTURAS, IZAJE, VIG IZAJE, NOM-006, SANCIONES] */
function excel(ruta, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas = sys.argv[1], json.load(open(sys.argv[2]))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (5, 'SALUD (EXAMENES MEDICOS)'), (7, 'INDUCCION INGRESO'), (10, 'ALTURAS'), (12, 'IZAJE '), (14, 'OTROS ')): ws.cell(1, col, t)
ws.append(['ID', 'N° IMSS', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION',
           'DC-3 ALTURAS', 'VIGENCIA DC3 ALTURAS', 'DC-3 IZAJE', 'VIGENCIA DC3 IZAJE ', ' NOM-006-STPS', 'SANCIONES APLICADAS'])
def v(x):
    if isinstance(x, str) and len(x) == 10 and x[4] == '-' and x[7] == '-': return datetime.datetime.strptime(x, '%Y-%m-%d')
    return x
for f in filas: ws.append([v(x) for x in f])
wb.save(ruta)
EOF`);
}
const FILAS = [
  ['00287', '12345678901', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA', dia(-30), dia(-20), dia(-10), 'APROBADO', dia(170), dia(-100), dia(265), dia(-400), dia(-35), dia(-30), ''],
  ['00412', '12345678902', 'LUCIA FERNANDA OCHOA MIRELES', 'GE-ATENSA', 'VENCIDO ', dia(-200), null, null, null, null, null, null, null, null, null],
  ['00555', '12345678903', 'JUAN CARLOS PEREZ LOPEZ', 'GE-OLAGUE', masMeses(dia(5), -12), null, dia(-3), 'REPROBADO', null, null, null, null, null, null, 'SUSPENDIDO 3 DIAS'],
  ['00600', '12345678904', 'NORMA ISELA TREVIÑO GARZA', 'GE VERNOVA', dia(-10), dia(-10), dia(-172), 'APROBADO', dia(10), null, null, null, null, null, null]
];

try {
  excel(D + 'ingreso.xlsx', FILAS);
  // ── Revisar: qué requisitos trae y cómo están hoy ──
  let r = await cargar(D + 'ingreso.xlsx', 'revisar');
  ok(r.status === 'success' && r.renglones === 4 && r.mapa.id === 0 && r.mapa.nombre === 2 && r.mapa.empresa === 3, 'la base de ingreso se reconoce (ID, nombre y empresa) con sus encabezados agrupados');
  const q = r.requisitos || {};
  ok(q.induccion && q.medico && q.antidoping && q.tipos_curso === 3 && q.sanciones, 'reconoce inducción, certificado médico, antidoping, 3 cursos (ALTURAS, IZAJE, NOM-006) y sanciones: ' + JSON.stringify(q));
  ok(q.personas === 4 && q.induccion_vigente === 2 && q.sin_induccion === 1 && q.induccion_vencida === 1, 'inducción: 2 vigentes (una vence pronto), 1 sin inducción y 1 no aprobada');
  ok(q.medico_vencido === 1 && q.sin_medico === 0 && q.antidoping_vencido === 1 && q.sin_antidoping === 1, 'certificado médico «VENCIDO» y antidoping de hace más de 6 meses: vencidos; sin antidoping: 1');
  ok(q.cursos === 3 && q.con_sancion === 1 && q.cambian === 4, '3 cursos registrados, 1 con sanción; la primera vez, los 4 cambian');
  ok(JSON.stringify(r).indexOf('12345678901') < 0, 'el N° IMSS no sale en la respuesta');

  // ── Cargar: se guardan por persona (sin el N° IMSS) y la copia de la caseta los trae ──
  r = await cargar(D + 'ingreso.xlsx', 'aplicar');
  ok(r.status === 'success' && r.aplicado && /Requisitos de ingreso al día de 4 personas/.test(r.message), 'al cargar: ' + r.message);
  ok(sql('SELECT COUNT(*) FROM personal_requisitos') === '4' && sql("SELECT COUNT(*) FROM personal_requisitos WHERE datos LIKE '%1234567890%'") === '0',
     'se guardan los requisitos de las 4 personas (sin el N° IMSS)');
  let caja = await get('PADRON_CAJA', 'tok-punto1');
  const p287 = (caja.personas || {})['287'] || [];
  ok(p287[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && p287[3] && p287[3].k.join(',') === 'in,me,ad' && p287[3].in.v === dia(170) && p287[3].in.c === 'APROBADO',
     'la copia de la caseta trae los requisitos de cada persona (4.º dato): inducción, certificado y antidoping');
  ok(p287[3].cu.length === 3 && p287[3].cu.some(c => c[0] === 'ALTURAS' && c[1] === 'ALTURAS' && c[2] === dia(-100) && c[3] === dia(265)) &&
     p287[3].cu.some(c => c[0] === 'NOM-006-STPS' && c[1] === 'OTROS' && c[3] === ''), 'y sus cursos con su grupo, fecha y vigencia («DC-3 ALTURAS» → ALTURAS; la NOM-006 sin columna de vigencia)');
  const p412 = caja.personas['412'] || [];
  ok(p412[3] && p412[3].me.t === 'VENCIDO' && p412[3].ad.f === dia(-200) && !p412[3].in, 'LUCIA: certificado «VENCIDO», antidoping con su fecha y sin inducción');
  const v1 = caja.version;

  // ── Otra vez el mismo archivo: nada cambia; con un dato distinto, sólo esa persona (y las tabletas lo bajan) ──
  r = await cargar(D + 'ingreso.xlsx', 'revisar');
  ok(r.requisitos.cambian === 0 && r.cuenta.iguales === 4, 'el mismo archivo otra vez: sin cambios en los requisitos');
  FILAS[2][5] = dia(-1);                                        // JUAN ya tiene su antidoping
  excel(D + 'ingreso2.xlsx', FILAS);
  r = await cargar(D + 'ingreso2.xlsx', 'revisar');
  ok(r.requisitos.cambian === 1 && r.cuenta.iguales === 4 && r.requisitos.sin_antidoping === 0, 'sólo JUAN cambia (su antidoping), aunque su nombre y empresa son iguales');
  r = await cargar(D + 'ingreso2.xlsx', 'aplicar');
  ok(/Requisitos de ingreso al día de 1 persona\./.test(r.message), 'al cargar: ' + r.message);
  caja = await get('PADRON_CAJA', 'tok-punto1', { version: v1 });
  ok(caja.version !== v1 && !caja.sin_cambios && caja.personas['555'][3].ad.f === dia(-1), 'la versión de la base cambia: las tabletas bajan el requisito nuevo');

  // ── «Buscar persona»: sus requisitos de hoy y sus cursos (vigentes primero) ──
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  const req = r.requisitos || {};
  const est = (req.estado || []).map(x => x[0] + ':' + x[1] + ':' + x[2]);
  ok(est.join(' | ') === `in:bien:Inducción vigente hasta ${dmy(dia(170))} | me:bien:Certificado médico vigente hasta ${dmy(masMeses(dia(-30), 12))} | ad:bien:Antidoping vigente hasta ${dmy(masMeses(dia(-20), 6))}`,
     'RAMIRO: inducción, certificado y antidoping vigentes: ' + est.join(' | '));
  ok((req.cursos || []).map(c => c[0] + ':' + c[4] + (c[5] ? ':calculada' : '')).join(',') === 'ALTURAS:vigente,NOM-006-STPS:vigente:calculada,IZAJE:vencido',
     'sus cursos: ALTURAS vigente, NOM-006 vigente (12 meses desde que lo tomó) e IZAJE vencido, los vigentes primero');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '412' });
  ok((r.requisitos.estado || []).map(x => x[1] + ':' + x[2]).join(' | ') === `mal:SIN INDUCCIÓN | mal:CERTIFICADO MÉDICO VENCIDO | mal:ANTIDOPING VENCIDO (es del ${dmy(dia(-200))})`,
     'LUCIA: sin inducción, certificado médico vencido y antidoping vencido');
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '555' });
  ok((r.requisitos.estado || []).map(x => x[1] + ':' + x[2]).join(' | ') === `mal:INDUCCIÓN NO APROBADA (REPROBADO) | aviso:Certificado médico: vence el ${dmy(masMeses(masMeses(dia(5), -12), 12))} | bien:Antidoping vigente hasta ${dmy(masMeses(dia(-1), 6))} | mal:SANCIÓN: SUSPENDIDO 3 DIAS`,
     'JUAN: inducción no aprobada, certificado por vencer, antidoping vigente y su sanción: ' + (r.requisitos.estado || []).map(x => x[2]).join(' | '));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '600' });
  ok((r.requisitos.estado || [])[0].join('|') === `in|aviso|Inducción: vence el ${dmy(dia(10))}`, 'NORMA: su inducción vence en 10 días (se avisa)');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '999' });
  ok(r.status === 'success' && r.requisitos === null, 'quien no tiene requisitos: nada');

  // ── Un Excel sin requisitos (la base de siempre) no toca los que ya están ──
  execSync(`python3 -c "
import openpyxl; wb = openpyxl.Workbook(); ws = wb.active
ws.append(['ID', 'NOMBRE', 'EMPRESA']); ws.append(['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA']); wb.save('${D}simple.xlsx')"`);
  r = await cargar(D + 'simple.xlsx', 'aplicar');
  ok(r.status === 'success' && !r.requisitos && sql('SELECT COUNT(*) FROM personal_requisitos') === '4', 'un Excel sin esas columnas no dice nada de requisitos y no borra los que ya están');

  // ── Un resultado que dice que NO pasó («DENEGADO», «NO APTO», «POSITIVO») es ✖, como vencido; «APTO CONDICIONADO» y «NEGATIVO», aviso ──
  const NEG = [
    ['00701', '12345678905', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL BAJIO', 'NO APTO', 'DENEGADO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['00702', '12345678906', 'PEDRO VEGA CRUZ', 'SERVICIOS DEL BAJIO', 'APTO CONDICIONADO', 'NEGATIVO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['00703', '12345678907', 'ANA SOFIA RUIZ PAEZ', 'SERVICIOS DEL BAJIO', dia(-5), 'POSITIVO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    // «NA» = no aplica (respuesta del usuario): no se le pide; «-» es que no lo tiene
    ['00704', '12345678908', 'MARTA ELENA QUIROZ SALAS', 'SERVICIOS DEL BAJIO', dia(-5), 'NA', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['00705', '12345678909', 'FIDEL ARMANDO TAPIA NUÑEZ', 'SERVICIOS DEL BAJIO', 'N/A', '-', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null]
  ];
  excel(D + 'negativos.xlsx', NEG);
  r = await cargar(D + 'negativos.xlsx', 'revisar');
  const qn = r.requisitos || {};
  ok(qn.medico_denegado === 1 && qn.medico_vencido === 0 && qn.antidoping_denegado === 2 && qn.antidoping_vencido === 0 && qn.sin_antidoping === 1 &&
     qn.antidoping_no_aplica === 1 && qn.medico_no_aplica === 1 && qn.sin_medico === 0,
     'la revisión de la carga los cuenta aparte: 1 certificado «no apto», 2 antidoping denegados o positivos, 1 y 1 «no aplica», 1 sin antidoping: ' + JSON.stringify(qn));
  r = await cargar(D + 'negativos.xlsx', 'aplicar');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '701' });
  ok((r.requisitos.estado || []).slice(1).map(x => x[1] + ':' + x[2]).join(' | ') === 'mal:CERTIFICADO MÉDICO: NO APTO | mal:ANTIDOPING: DENEGADO',
     'certificado «NO APTO» y antidoping «DENEGADO»: ✖ (como vencidos): ' + (r.requisitos.estado || []).map(x => x[2]).join(' | '));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '702' });
  ok((r.requisitos.estado || []).slice(1).map(x => x[1] + ':' + x[2]).join(' | ') === 'aviso:Certificado médico: «APTO CONDICIONADO» | aviso:Antidoping: «NEGATIVO»',
     '«APTO CONDICIONADO» y «NEGATIVO» siguen como aviso');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '703' });
  ok((r.requisitos.estado || [])[2].join('|') === 'ad|mal|ANTIDOPING: POSITIVO', 'antidoping «POSITIVO»: ✖');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '704' });
  ok((r.requisitos.estado || [])[2].join('|') === 'ad|bien|Antidoping: no aplica', 'antidoping «NA»: no aplica (no se avisa): ' + (r.requisitos.estado || []).map(x => x[2]).join(' | '));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '705' });
  ok((r.requisitos.estado || []).slice(1).map(x => x[1] + ':' + x[2]).join(' | ') === 'bien:Certificado médico: no aplica | mal:SIN ANTIDOPING',
     'certificado «N/A»: no aplica; antidoping «-»: no lo tiene (✖ SIN ANTIDOPING)');
  let cajaN = await get('PADRON_CAJA', 'tok-punto1');
  ok(JSON.stringify(cajaN.personas['704'][3].ad) === '{"t":"NO APLICA"}' && !cajaN.personas['705'][3].ad, 'la copia de la caseta trae «NO APLICA» (y nada de quien no lo tiene)');

  // ── Las reglas (cuánto dura lo que viene sólo con su fecha) llegan a la caseta ──
  r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  const ing = r.reglas.ingreso || {};
  ok(ing.induccion.meses === 6 && ing.certificadoMedico.meses === 12 && ing.antidoping.meses === 6 && ing.cursos.meses === 12 && ing.cursos.avisoDias === 30,
     'la regla «ingreso» llega a la caseta: inducción 6 meses, certificado 12, antidoping 6, cursos 12 (aviso 30 días antes)');
} catch (e) {
  fallas++; console.log('FALLA ' + (e && e.stack || e));
}
console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
