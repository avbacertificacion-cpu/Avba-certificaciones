// Los requisitos de ingreso de cada persona por la API (api/Requisitos.php), en CDU: la base de ingreso del cliente trae, por persona, su
// IMSS y su SUA, el certificado médico, el antidoping, la inducción (fecha, calificación y vigencia), los cursos DC-3 con su vigencia y las
// sanciones. Se leen al cargar el Excel en «Personal y permisos» (encabezados agrupados arriba y los títulos abajo, como en el del cliente):
// la revisión dice cuántos están vigentes, vencidos, denegados o no aplican; se guardan por persona, viajan a las tabletas con la copia de la
// base (que sube de versión aunque sólo cambie un requisito) y «Buscar persona» los enseña como están hoy, con sus cursos.
// Las fechas van con el mes en letra (05/nov/2026: se leen tal cual) y se arman a partir de hoy. Cómo se decide una fecha escrita con números
// que se puede leer de dos formas: php/fechas_mes_dia.php y php/requisitos_lectura.php. La ruta crítica (sin IMSS o SUA no entra):
// api_ruta_critica_test.mjs. Qué cambia de una carga a la siguiente: api_carga_ultima_test.mjs.
// Contra la copia local con base de prueba. Personas, NSS y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
const D = fs.mkdtempSync(tmpdir() + '/ca-cdu-requisitos-') + '/';
process.on('exit', () => fs.rmSync(D, { recursive: true, force: true }));
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (accion, tok, q = {}) => (await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })).json();
const cargar = async (archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base_ingreso.xlsx');
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
/** Cómo están hoy los requisitos de alguien en «Buscar persona»: «mal:SIN INDUCCIÓN | …» (sin el IMSS y el SUA) */
const estado = r => ((r.requisitos || {}).estado || []).filter(x => x[0] !== 'im' && x[0] !== 'su').map(x => x[1] + ':' + x[2]).join(' | ');
// Fechas desde hoy, el de la hora de México (la del servidor de prueba); meses como los suma el servidor (31 de agosto + 6 = 3 de marzo)
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const masMeses = (f, m) => { const [y, mo, d] = f.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + m, d)).toISOString().slice(0, 10); };

/** El Excel: [CARNET, IMSS, SUA, NOMBRE, EMPRESA, CERTIFICADO, ANTIDOPING, F INDUCCION, CALIFICACION, VIG INDUCCION, ALTURAS, VIG ALTURAS, IZAJE, VIG IZAJE, NOM-006, SANCIONES] */
function excel(ruta, filas) {
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas = sys.argv[1], json.load(open(sys.argv[2]))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO'), (11, 'ALTURAS'), (13, 'IZAJE '), (15, 'OTROS ')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE  2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION',
           'DC-3 ALTURAS', 'VIGENCIA DC3 ALTURAS', 'DC-3 IZAJE', 'VIGENCIA DC3 IZAJE ', ' NOM-006-STPS', 'SANCIONES APLICADAS'])
def v(x):
    if isinstance(x, str) and len(x) == 10 and x[4] == '-' and x[7] == '-': return datetime.datetime.strptime(x, '%Y-%m-%d')
    return x
for f in filas:
    ws.append([v(x) for x in f])
    for c in ws[ws.max_row]:
        if isinstance(c.value, datetime.datetime): c.number_format = 'dd/mmm/yyyy'
wb.save(ruta)
EOF`);
}
const FILAS = [
  ['AVBA-0287', '12345678901', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA', dia(-30), dia(-20), dia(-10), 'APROBADO', dia(170), dia(-100), dia(265), dia(-400), dia(-35), dia(-30), ''],
  ['AVBA-0412', '12345678902', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'GE-ATENSA', 'VENCIDO ', dia(-200), null, null, null, null, null, null, null, null, null],
  ['AVBA-0555', '12345678903', 'OK', 'JUAN CARLOS PEREZ LOPEZ', 'GE-OLAGUE', masMeses(dia(5), -12), null, dia(-3), 'REPROBADO', null, null, null, null, null, null, 'SUSPENDIDO 3 DIAS'],
  ['AVBA-0600', '12345678904', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'GE VERNOVA', dia(-10), dia(-10), dia(-172), 'APROBADO', dia(10), null, null, null, null, null, null]
];

try {
  excel(D + 'ingreso.xlsx', FILAS);
  // ── Revisar: qué requisitos trae y cómo están hoy ──
  let r = await cargar(D + 'ingreso.xlsx', 'revisar');
  ok(r.status === 'success' && r.renglones === 4 && r.mapa.id === 0 && r.mapa.nombre === 3 && r.mapa.empresa === 4, 'la base de ingreso se reconoce (carnet, nombre y empresa) con sus encabezados agrupados');
  const q = r.requisitos || {};
  ok(q.induccion && q.medico && q.antidoping && q.tipos_curso === 3 && q.sanciones && q.imss && q.sua, 'reconoce el IMSS y el SUA, la inducción, el certificado médico, el antidoping, 3 cursos (ALTURAS, IZAJE, NOM-006) y las sanciones');
  ok(q.personas === 4 && q.induccion_vigente === 2 && q.sin_induccion === 1 && q.induccion_vencida === 1, 'inducción: 2 vigentes (una vence pronto), 1 sin inducción y 1 no aprobada');
  ok(q.medico_vencido === 1 && q.sin_medico === 0 && q.antidoping_vencido === 1 && q.sin_antidoping === 1, 'certificado médico «VENCIDO» y antidoping de hace más de 6 meses: vencidos; sin antidoping: 1');
  ok(q.cursos === 3 && q.con_sancion === 1 && q.cambian === 4, '3 cursos registrados, 1 con sanción; la primera vez, los 4 cambian');

  // ── Cargar: se guardan por persona y la copia de la caseta los trae ──
  r = await cargar(D + 'ingreso.xlsx', 'aplicar');
  ok(r.status === 'success' && r.aplicado && /Requisitos de ingreso al día de 4 personas/.test(r.message), 'al cargar: ' + r.message);
  let caja = await get('PADRON_CAJA', 'tok-punto1');
  const p287 = (caja.personas || {})['287'] || [];
  ok(p287[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && p287[3] && p287[3].k.slice().sort().join(',') === 'ad,im,in,me,su' && p287[3].in.v === dia(170) && p287[3].in.c === 'APROBADO'
     && p287[3].me.f === dia(-30) && p287[3].ad.f === dia(-20), 'la copia de la caseta trae los requisitos de cada persona (4.º dato): IMSS, SUA, inducción, certificado y antidoping, cada fecha tal cual');
  ok(p287[3].cu.length === 3 && p287[3].cu.some(c => c[0] === 'ALTURAS' && c[1] === 'ALTURAS' && c[2] === dia(-100) && c[3] === dia(265)) &&
     p287[3].cu.some(c => c[0] === 'NOM-006-STPS' && c[1] === 'OTROS' && c[3] === ''), 'y sus cursos con su grupo, fecha y vigencia («DC-3 ALTURAS» → ALTURAS; la NOM-006 sin columna de vigencia)');
  const p412 = caja.personas['412'] || [];
  ok(p412[3] && p412[3].me.t === 'VENCIDO' && p412[3].ad.f === dia(-200) && !p412[3].in, 'LUCIA: certificado «VENCIDO», antidoping con su fecha y sin inducción');

  // ── Sólo cambia un requisito (JUAN ya tiene su antidoping), con el mismo nombre y empresa: las tabletas lo bajan ──
  const v1 = caja.version;
  FILAS[2][6] = dia(-1);
  excel(D + 'ingreso2.xlsx', FILAS);
  r = await cargar(D + 'ingreso2.xlsx', 'aplicar');
  caja = await get('PADRON_CAJA', 'tok-punto1', { version: v1 });
  ok(/4 sin cambios\. Requisitos de ingreso al día de 1 persona\./.test(r.message) && caja.version !== v1 && !caja.sin_cambios && caja.personas['555'][3].ad.f === dia(-1),
     'aunque sólo cambie un requisito de una persona, sube la versión de la base: las tabletas lo bajan (' + v1 + ' → ' + caja.version + ')');

  // ── «Buscar persona»: sus requisitos de hoy y sus cursos (vigentes primero) ──
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  const est = (r.requisitos.estado || []).map(x => x[1] + ':' + x[2]).join(' | ');
  ok(est === `bien:IMSS y SUA: al corriente | bien:Inducción vigente hasta ${dmy(dia(170))} | bien:Certificado médico vigente hasta ${dmy(masMeses(dia(-30), 12))} | bien:Antidoping vigente hasta ${dmy(masMeses(dia(-20), 6))}`,
     'RAMIRO: IMSS y SUA, inducción, certificado y antidoping vigentes: ' + est);
  ok((r.requisitos.cursos || []).map(c => c[0] + ':' + c[4] + (c[5] ? ':calculada' : '')).join(',') === 'ALTURAS:vigente,NOM-006-STPS:vigente:calculada,IZAJE:vencido',
     'sus cursos: ALTURAS vigente, NOM-006 vigente (12 meses desde que lo tomó) e IZAJE vencido, los vigentes primero');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '412' });
  ok(estado(r) === `mal:SIN INDUCCIÓN | mal:CERTIFICADO MÉDICO VENCIDO | mal:ANTIDOPING VENCIDO (es del ${dmy(dia(-200))})`, 'LUCIA: sin inducción, certificado médico vencido y antidoping vencido');
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '555' });
  ok(estado(r) === `mal:INDUCCIÓN NO APROBADA (REPROBADO) | aviso:Certificado médico: vence el ${dmy(masMeses(masMeses(dia(5), -12), 12))} | bien:Antidoping vigente hasta ${dmy(masMeses(dia(-1), 6))} | mal:SANCIÓN: SUSPENDIDO 3 DIAS`,
     'JUAN: inducción no aprobada, certificado por vencer, antidoping vigente y su sanción: ' + estado(r));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '600' });
  ok(estado(r).startsWith(`aviso:Inducción: vence el ${dmy(dia(10))} | `), 'NORMA: su inducción vence en 10 días (se avisa): ' + estado(r));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '999' });
  ok(r.status === 'success' && r.requisitos === null, 'quien no tiene requisitos: nada');

  // ── Un Excel sin requisitos (una lista de personas) no toca los que ya están ──
  execSync(`python3 -c "
import openpyxl; wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA']); ws.append(['AVBA-0287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA SERVICIOS']); wb.save('${D}simple.xlsx')"`);
  r = await cargar(D + 'simple.xlsx', 'aplicar');
  caja = await get('PADRON_CAJA', 'tok-punto1');
  ok(r.status === 'success' && !r.requisitos && caja.personas['287'][2] === 'GE VERNOVA SERVICIOS' && caja.personas['287'][3].in.v === dia(170) && Object.values(caja.personas).every(x => x[3]),
     'un Excel sin esas columnas cambia la empresa y no dice nada de requisitos: los que ya están se quedan, los de todos');

  // ── Un resultado que dice que NO pasó («DENEGADO», «NO APTO», «POSITIVO») es ✖, como vencido; «APTO CONDICIONADO» y «NEGATIVO», aviso ──
  const NEG = [
    ['AVBA-0701', '12345678905', 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL BAJIO', 'NO APTO', 'DENEGADO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['AVBA-0702', '12345678906', 'OK', 'PEDRO VEGA CRUZ', 'SERVICIOS DEL BAJIO', 'APTO CONDICIONADO', 'NEGATIVO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['AVBA-0703', '12345678907', 'OK', 'ANA SOFIA RUIZ PAEZ', 'SERVICIOS DEL BAJIO', dia(-5), 'POSITIVO', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    // «NA» = no aplica: no se le pide; «-» es que no lo tiene
    ['AVBA-0704', '12345678908', 'OK', 'MARTA ELENA QUIROZ SALAS', 'SERVICIOS DEL BAJIO', dia(-5), 'NA', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null],
    ['AVBA-0705', '12345678909', 'OK', 'FIDEL ARMANDO TAPIA NUÑEZ', 'SERVICIOS DEL BAJIO', 'N/A', '-', dia(-5), 'APROBADO', dia(175), null, null, null, null, null, null]
  ];
  excel(D + 'ingreso3.xlsx', FILAS.concat(NEG));                       // la base del cliente llega completa: los de antes y los nuevos
  r = await cargar(D + 'ingreso3.xlsx', 'revisar');
  const qn = r.requisitos || {};
  ok(r.cuenta.nuevos === 5 && qn.personas === 9 && qn.medico_denegado === 1 && qn.medico_vencido === 1 && qn.antidoping_denegado === 2 && qn.antidoping_vencido === 1 &&
     qn.sin_antidoping === 1 && qn.antidoping_no_aplica === 1 && qn.medico_no_aplica === 1 && qn.sin_medico === 0,
     'la revisión de la carga los cuenta aparte de los vencidos (1 y 1): 1 certificado «no apto», 2 antidoping denegados o positivos, 1 y 1 «no aplica» y 1 sin antidoping');
  r = await cargar(D + 'ingreso3.xlsx', 'aplicar');
  const IND = `bien:Inducción vigente hasta ${dmy(dia(175))} | `;
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '701' });
  ok(estado(r) === IND + 'mal:CERTIFICADO MÉDICO: NO APTO | mal:ANTIDOPING: DENEGADO', 'certificado «NO APTO» y antidoping «DENEGADO»: ✖ (como vencidos): ' + estado(r));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '702' });
  ok(estado(r) === IND + 'aviso:Certificado médico: «APTO CONDICIONADO» | aviso:Antidoping: «NEGATIVO»', '«APTO CONDICIONADO» y «NEGATIVO» siguen como aviso');
  const SANO = IND + `bien:Certificado médico vigente hasta ${dmy(masMeses(dia(-5), 12))} | `;
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '703' });
  ok(estado(r) === SANO + 'mal:ANTIDOPING: POSITIVO', 'antidoping «POSITIVO»: ✖');
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '704' });
  ok(estado(r) === SANO + 'bien:Antidoping: no aplica', 'antidoping «NA»: no aplica (no se avisa): ' + estado(r));
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '705' });
  ok(estado(r) === IND + 'bien:Certificado médico: no aplica | mal:SIN ANTIDOPING', 'certificado «N/A»: no aplica; antidoping «-»: no lo tiene (✖ SIN ANTIDOPING)');
  caja = await get('PADRON_CAJA', 'tok-punto1');
  ok(JSON.stringify(caja.personas['704'][3].ad) === '{"t":"NO APLICA"}' && !caja.personas['705'][3].ad, 'la copia de la caseta trae «NO APLICA» (y nada de quien no lo tiene)');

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
