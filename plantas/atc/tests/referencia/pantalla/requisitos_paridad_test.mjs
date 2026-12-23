// PARIDAD caseta ↔ servidor de los requisitos de ingreso (sin base de datos ni servidor): la caseta (accesos.html: estadoRequisitos,
// estadoCurso) y el supervisor (supervisor.html: estadoCurso) deciden con la MISMA regla que el servidor (api/Requisitos.php: estado,
// curso), también sin señal. php/requisitos_banco.php arma miles de requisitos (leídos de renglones inventados como la base de ingreso
// de CDU y armados a mano: la inducción y su calificación, la salud con fechas dudosas, posteriores al día en que se guardó el Excel o
// conservadas de una carga anterior, los cursos y la ruta crítica) con lo que dice el servidor; aquí se sacan esas funciones de las
// páginas y se comparan, en CDU y en ATC, con varios «hoy» y dos zonas horarias. Datos inventados.
// Uso: node requisitos_paridad_test.mjs atc
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PLANTA = process.argv[2] || 'atc', CON_REGLAS = PLANTA !== 'atc';      // CDU y TMZ tienen las reglas de la base de ingreso
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };

/** El texto de una función de la página (de «function nombre(» hasta su llave de cierre). */
function extraer(src, nombre) {
  const i = src.indexOf('function ' + nombre + '(');
  if (i < 0) throw new Error('no está ' + nombre);
  let n = 0, k = src.indexOf('{', i);
  for (; k < src.length; k++) { const ch = src[k]; if (ch === '{') n++; else if (ch === '}' && !--n) break; }
  return src.slice(i, k + 1);
}
/** Una variable de la página (var NOMBRE = …;), también un objeto de varios renglones. */
function variable(src, nombre) {
  const i = src.indexOf('var ' + nombre + ' =');
  if (i < 0) throw new Error('no está ' + nombre);
  const j = src[src.indexOf('=', i) + 2] === '{' ? src.indexOf('};', i) + 2 : src.indexOf(';\n', i) + 1;
  return src.slice(i, j);
}
const modulo = (codigo, exporta) => { const m = { exports: {} }; new Function('module', codigo + '\nmodule.exports = { ' + exporta + ' };')(m); return m.exports; };

const acc = readFileSync(path.join(RAIZ, 'accesos.html'), 'utf8');
const sup = readFileSync(path.join(RAIZ, 'supervisor.html'), 'utf8');
const caseta = () => modulo([variable(acc, 'REGLAS_INGRESO'), variable(acc, 'POLIZA_RE'),
  ...['dos', 'fechaDe', 'mezclarIngreso', 'masMeses', 'diasEntre', 'negativoSalud', 'estadoInduccion', 'vigenciaInduccion', 'menosUnDia', 'notaInduccion', 'calificacionDe', 'estadoRequisitos', 'nombrePoliza',
      'polizaEnSua', 'conVencimiento', 'estadoRuta', 'estadoCurso', 'fechaCorta', 'textoDenegado', 'textoLimite', 'estadoDocumentos'].map(n => extraer(acc, n))].join('\n'),
  'mezclarIngreso, estadoRequisitos, estadoCurso, REGLAS_INGRESO');
const supervisor = () => modulo([variable(sup, 'R_CURSOS'), ...['dos', 'fechaDe', 'mezclarIngreso', 'masMeses', 'diasEntre', 'estadoCurso'].map(n => extraer(sup, n))].join('\n'),
  'mezclarIngreso, estadoCurso');

const js = JSON.stringify;
for (const tz of ['America/Mexico_City', 'UTC']) {
  process.env.TZ = tz;
  for (const planta of [PLANTA]) for (const hoy of ['2026-12-09', '2026-12-24', '2027-06-01']) {
    const banco = JSON.parse(execFileSync('php', [path.join(RAIZ, 'tests/referencia/php/requisitos_banco.php'), planta, hoy], { maxBuffer: 64 << 20 }).toString());
    const A = caseta(), S = supervisor();
    A.mezclarIngreso(banco.reglas); S.mezclarIngreso(banco.reglas);   // las reglas como le llegan a la caseta (ACCESOS_TARJETA_REGLAS)
    let dif = 0, difC = 0, difS = 0, nc = 0;
    for (const c of banco.casos) {
      const e = A.estadoRequisitos(c.q, hoy);
      if (js(e) !== js(c.php)) { if (++dif <= 5) console.log('   distinto:', js(c.q), '\n     servidor', js(c.php), '\n     caseta  ', js(e)); }
      (c.q.cu || []).forEach((cu, i) => {
        nc++;
        if (js(A.estadoCurso(cu, hoy)) !== js(c.cursos[i])) { if (++difC <= 5) console.log('   curso caseta:', js(cu), js(c.cursos[i]), js(A.estadoCurso(cu, hoy))); }
        if (js(S.estadoCurso(cu, hoy)) !== js(c.cursos[i])) { if (++difS <= 5) console.log('   curso supervisor:', js(cu), js(c.cursos[i]), js(S.estadoCurso(cu, hoy))); }
      });
    }
    ok(!dif && !difC && !difS, `${planta.toUpperCase()} · hoy ${hoy} · ${tz}: ${banco.casos.length} requisitos y ${nc} cursos, la caseta y el supervisor dicen lo mismo que el servidor` +
       (dif + difC + difS ? ` (distintos: ${dif} estados, ${difC} cursos de la caseta, ${difS} del supervisor)` : ''));
    // La regla de la calificación de la inducción le llega a la caseta sólo en CDU
    if (hoy === '2026-12-09' && tz === 'UTC') ok(A.REGLAS_INGRESO.calificacionEstricta === CON_REGLAS, `${planta.toUpperCase()}: la caseta recibe calificacionEstricta = ${A.REGLAS_INGRESO.calificacionEstricta}`);
    // …y el tope de la inducción (6 meses) también
    if (hoy === '2026-12-09' && tz === 'UTC') ok(A.REGLAS_INGRESO.induccion.maxMeses === (CON_REGLAS ? 6 : 0), `${planta.toUpperCase()}: la caseta recibe induccion.maxMeses = ${A.REGLAS_INGRESO.induccion.maxMeses}`);
    // …y la leyenda «ACCESO DENEGADO» de la base (sólo CDU)
    if (hoy === '2026-12-09' && tz === 'UTC') ok(A.REGLAS_INGRESO.accesoDenegado === CON_REGLAS, `${planta.toUpperCase()}: la caseta recibe accesoDenegado = ${A.REGLAS_INGRESO.accesoDenegado}`);
  }
}
// Algunos que deben estar en el banco (que no se quede vacío por un error al armarlo)
if (CON_REGLAS) {
const b = JSON.parse(execFileSync('php', [path.join(RAIZ, 'tests/referencia/php/requisitos_banco.php'), PLANTA, '2026-12-09'], { maxBuffer: 64 << 20 }).toString());
const textos = b.casos.flatMap(c => c.php.map(e => e[1] + ' ' + e[2]));
for (const t of ['mal INDUCCIÓN NO APROBADA (DESAPROBADO)', 'aviso Antidoping: la fecha 28/05/2027 es posterior a cuando se guardó el Excel (09/12/2026): revisa',
                 'critico PÓLIZA DE SEGURO CANCELADA', 'aviso Inducción: la calificación dice «VENCIDO»', 'bien Antidoping: no aplica',
                 'bien Inducción vigente hasta 07/06/2027 (el Excel dice hasta 08/12/2027: la inducción vale 6 meses)', 'bien Inducción vigente hasta 05/06/2027',
                 // (versión 2 de las fechas, base 3_37)
                 'mal SIN INDUCCIÓN (PENDIENTE LLEGADA)', 'bien Antidoping vigente hasta 28/05/2027 (la fecha del Excel es su vencimiento)',
                 'bien Antidoping vigente hasta 25/05/2027 (el Excel dice 25/11/2028: el año venía mal escrito)', 'aviso IMSS: la base no trae su número (su SUA sí viene)',
                 'bien Inducción vigente hasta 09/06/2027',
                 // (15/12/2026) las celdas de salud con un error de dedo
                 'bien Antidoping vigente hasta 01/05/2027 (el Excel dice «31/1072026»: tenía un error de dedo)',
                 'bien Antidoping vigente hasta 20/03/2027 (el Excel dice 20/09/2826: el año venía mal escrito)',
                 'mal ANTIDOPING VENCIDO (es del 31/01/2026) (el Excel dice «31/0172026»: tenía un error de dedo)',
                 // (17/12/2026) «ACCESO DENEGADO: <motivo>» de la base
                 'critico ACCESO DENEGADO: NO PRESENTÓ SU ALTA', 'critico ACCESO DENEGADO: REINCIDENCIA', 'critico ACCESO DENEGADO: FALTA DE PAGO',
                 'critico ACCESO DENEGADO (la base no trae el motivo)',
                 // (21/12/2026, TMZ) los documentos del control documental
                 'critico FALTA: ALTA EN EL IMSS', 'critico EN REVISIÓN: CERTIFICADO MÉDICO', 'critico POR CORREGIR: DC-3 ALTURAS',
                 'critico RECHAZADO: ACTA CONSTITUTIVA (DE LA EMPRESA)', 'critico VENCIDO: PÓLIZA (DE LA EMPRESA) (venció el 05/12/2026)',
                 'aviso Opinión del SAT (de la empresa): vence el 20/12/2026', 'bien Documentos: 1 al día', 'critico DADO DE BAJA POR SU EMPRESA (20/12/2026)'])
  ok(textos.some(x => x.startsWith(t)), 'el banco trae «' + t + '»');
ok(b.casos.every(c => !c.q.me || !('r' in c.q.me)), 'lo que se compara es lo que llega al teléfono (sin «r»)');
}

console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
